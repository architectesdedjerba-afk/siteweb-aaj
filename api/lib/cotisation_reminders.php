<?php
declare(strict_types=1);

/**
 * Rappel automatique de cotisation annuelle.
 *
 * Une semaine avant le 31/12 (à partir du 24 décembre, heure de Tunis), chaque
 * adhérent actif dont la cotisation de l'année suivante n'est pas encore
 * payée reçoit UN e-mail de rappel + une notification in-app.
 *
 * Pas besoin de cron : la fonction est appelée à chaque requête API, mais ne
 * fait quasiment rien en dehors de la fenêtre 24–31 décembre (une simple
 * comparaison de date). Dans la fenêtre, elle envoie au plus
 * COTISATION_REMINDER_BATCH e-mails par requête, sous verrou MySQL, et
 * journalise chaque envoi dans `cotisation_reminders` — un adhérent n'est
 * donc jamais relancé deux fois pour la même année.
 *
 * Peut aussi être lancée depuis un cron cPanel :
 *   php ~/public_html/api/scripts/cotisation-reminders.php
 */

const COTISATION_REMINDER_BATCH = 10;
const COTISATION_REMINDER_NON_MEMBER_ROLES = ['super-admin', 'agent-administration', 'partner'];

/** Année à rappeler si l'on est dans la fenêtre du 24 au 31 décembre, sinon null. */
function cotisation_reminder_target_year(?DateTimeImmutable $now = null): ?int
{
    $cfg = email_templates_config();
    if (empty($cfg['decemberEnabled'])) return null;
    $now = $now ?? new DateTimeImmutable('now', new DateTimeZone('Africa/Tunis'));
    if ((int)$now->format('n') !== 12 || (int)$now->format('j') < (int)$cfg['decemberStartDay']) return null;
    return (int)$now->format('Y') + 1;
}

function cotisation_reminders_ensure_table(): void
{
    if (table_exists('cotisation_reminders')) return;
    db()->exec(
        'CREATE TABLE IF NOT EXISTS cotisation_reminders (
            `year`     SMALLINT     NOT NULL,
            `uid`      VARCHAR(64)  NOT NULL,
            `email_ok` TINYINT(1)   NOT NULL DEFAULT 0,
            `sent_at`  DATETIME     NOT NULL,
            PRIMARY KEY (`year`, `uid`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
}

/**
 * Envoie les rappels en attente. Retourne le nombre d'adhérents traités
 * pendant cet appel (0 hors fenêtre).
 */
function run_cotisation_reminders(int $batch = COTISATION_REMINDER_BATCH, ?DateTimeImmutable $now = null): int
{
    $year = cotisation_reminder_target_year($now);
    if ($year === null) return 0;

    $pdo = db();
    cotisation_reminders_ensure_table();

    // Un seul processus à la fois (requêtes concurrentes / cron).
    $lock = $pdo->query("SELECT GET_LOCK('aaj_cotisation_reminders', 0)")->fetchColumn();
    if ((int)$lock !== 1) return 0;

    $done = 0;
    try {
        $placeholders = implode(',', array_fill(0, count(COTISATION_REMINDER_NON_MEMBER_ROLES), '?'));
        $stmt = $pdo->prepare(
            "SELECT u.uid, u.email, u.display_name, u.first_name, u.cotisations
               FROM users u
          LEFT JOIN cotisation_reminders r ON r.uid = u.uid AND r.year = ?
              WHERE r.uid IS NULL
                AND u.status = 'active'
                AND u.role NOT IN ($placeholders)
           ORDER BY u.created_at"
        );
        $stmt->execute(array_merge([$year], COTISATION_REMINDER_NON_MEMBER_ROLES));

        $log = $pdo->prepare(
            'INSERT IGNORE INTO cotisation_reminders (`year`, `uid`, `email_ok`, `sent_at`) VALUES (?, ?, ?, ?)'
        );

        while ($done < $batch && ($u = $stmt->fetch())) {
            $cot = !empty($u['cotisations']) ? json_decode((string)$u['cotisations'], true) : [];
            $alreadyPaid = !empty($cot[(string)$year]['paid']);

            $emailOk = 0;
            if (!$alreadyPaid) {
                $emailOk = send_cotisation_reminder($u, $year) ? 1 : 0;
                create_notification((string)$u['uid'], [
                    'type'     => 'cotisation_reminder',
                    'title'    => "Cotisation $year à régler",
                    'body'     => "Votre cotisation AAJ $year arrive à échéance le 1er janvier. Merci de la régler auprès du trésorier.",
                    'link'     => '/espace-adherents?tab=settings',
                    'icon'     => 'bell',
                    'priority' => 'high',
                    'data'     => ['year' => $year],
                ]);
            }
            // Journalisé dans les deux cas : un adhérent déjà à jour n'est
            // plus réexaminé, un adhérent relancé ne l'est qu'une fois.
            $log->execute([$year, $u['uid'], $emailOk, gmdate('Y-m-d H:i:s')]);
            $done++;
        }
    } finally {
        $pdo->query("SELECT RELEASE_LOCK('aaj_cotisation_reminders')");
    }
    return $done;
}

/**
 * $overdue = true : relance manuelle d'une cotisation déjà échue (année en
 * cours ou passée), envoyée depuis « Gérer adhésions ».
 */
function send_cotisation_reminder(array $u, int $year, bool $overdue = false, bool $graceDeadline = false): bool
{
    global $CONFIG;
    $email = (string)($u['email'] ?? '');
    if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) return false;

    $name = trim((string)($u['first_name'] ?? '')) ?: trim((string)($u['display_name'] ?? ''));
    $siteUrl = rtrim((string)($CONFIG['site']['url'] ?? ''), '/');
    $link = $siteUrl !== '' ? $siteUrl . '/espace-adherents' : '';
    $h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');

    $subject = "AAJ — Rappel : cotisation $year";
    $intro = $overdue
        ? "<p>Sauf erreur de notre part, votre cotisation à l'Association des Architectes de Jerba "
            . "pour l'année <strong>$year</strong> n'est pas encore réglée.</p>"
            . ($graceDeadline
                ? "<p><strong>Sans règlement avant le 31 mars $year, votre accès à l'espace adhérents "
                    . "sera suspendu le 1er avril.</strong></p>"
                : '')
        : "<p>Votre cotisation à l'Association des Architectes de Jerba pour l'année <strong>$year</strong> "
            . "arrive à échéance le <strong>1er janvier $year</strong>.</p>";
    $html = '<p>Bonjour ' . $h($name) . ',</p>'
        . $intro
        . "<p>Pour conserver votre accès à l'espace adhérents et votre place dans l'annuaire, "
        . "merci de la régler auprès du trésorier de l'association.</p>"
        . cotisation_payment_contacts_html()
        . ($link !== '' ? '<p><a href="' . $h($link) . '">Accéder à mon espace adhérent</a></p>' : '')
        . "<p>Si vous avez déjà réglé votre cotisation, merci d'ignorer ce message.</p>"
        . "<p>L'équipe AAJ</p>";

    [$subject, $html] = email_template_apply(
        $graceDeadline ? 'grace' : ($overdue ? 'overdue' : 'reminder'),
        [
            'prenom'   => $name,
            'nom'      => trim((string)($u['display_name'] ?? '')) ?: $name,
            'annee'    => (string)$year,
            'lien'     => $link,
            'contacts' => cotisation_payment_contacts_html(),
            'paiement' => online_payment_email_block($year),
        ],
        $subject,
        $html
    );
    // Lien « Payer par carte » ajouté même si le modèle personnalisé ne le prévoit pas.
    $pay = online_payment_email_block($year);
    if ($pay !== '' && strpos($html, $pay) === false) {
        $html = preg_replace('#(<p>L\'équipe AAJ</p>)#u', $pay . '$1', $html, 1, $n) ?? $html;
        if (!$n) $html .= $pay;
    }
    if (!empty($u['uid'])) {
        $site = rtrim((string)($CONFIG['site']['url'] ?? ''), '/');
        $sms = $overdue
            ? "AAJ : votre cotisation $year n'est pas encore reglee" . ($graceDeadline ? " (acces suspendu le 1er avril)" : '') . '.'
            : "AAJ : votre cotisation $year arrive a echeance le 1er janvier.";
        if (online_payment_email_block($year) !== '' && $site !== '') $sms .= " Payer en ligne : $site/espace-adherents?tab=settings";
        sms_notify_user((string)$u['uid'], $sms, 'cotisation');
    }
    return send_mail($email, $name, $subject, $html);
}

/* ------------------------------------------------------------------------
 * Modèles d'e-mails modifiables depuis « Gérer adhésions » (config/emailTemplates).
 *
 *   { reminder|overdue|grace|receipt: {subject, body},
 *     decemberEnabled, decemberStartDay, graceEnabled, graceStartDay, graceEndDay }
 *
 * Le corps est du texte : une ligne vide sépare les paragraphes. Variables :
 * {prenom} {nom} {annee} {montant} {recu} {lien} {contacts} {details} {paiement}.
 * Un modèle vide garde le texte par défaut.
 * --------------------------------------------------------------------- */

function email_templates_config(): array
{
    static $cache = null;
    if ($cache !== null) return $cache;
    $data = [];
    try {
        $stmt = db()->prepare("SELECT value FROM config WHERE id = 'emailTemplates' LIMIT 1");
        $stmt->execute();
        $raw = $stmt->fetchColumn();
        if ($raw) $data = json_decode((string)$raw, true) ?: [];
    } catch (Throwable $e) {
        $data = [];
    }
    $int = fn($v, int $def, int $min, int $max) => is_numeric($v) ? max($min, min($max, (int)$v)) : $def;
    $data['decemberEnabled']  = array_key_exists('decemberEnabled', $data) ? !empty($data['decemberEnabled']) : true;
    $data['graceEnabled']     = array_key_exists('graceEnabled', $data) ? !empty($data['graceEnabled']) : true;
    $data['decemberStartDay'] = $int($data['decemberStartDay'] ?? null, 24, 1, 31);
    $data['graceStartDay']    = $int($data['graceStartDay'] ?? null, 1, 1, 31);
    $data['graceEndDay']      = max($data['graceStartDay'], $int($data['graceEndDay'] ?? null, 15, 1, 31));
    return $cache = $data;
}

/**
 * Applique le modèle $key s'il est renseigné. $vars : valeurs texte, sauf
 * `lien` (URL), `contacts` et `details` (HTML déjà construit).
 * Retourne [objet, html].
 */
function email_template_apply(string $key, array $vars, string $defaultSubject, string $defaultHtml): array
{
    $tpl = email_templates_config()[$key] ?? null;
    if (!is_array($tpl)) return [$defaultSubject, $defaultHtml];
    $h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
    $text = [];
    foreach ($vars as $k => $v) {
        if (in_array($k, ['contacts', 'details'], true)) continue;
        $text['{' . $k . '}'] = (string)$v;
    }
    $subject = trim((string)($tpl['subject'] ?? ''));
    $subject = $subject !== '' ? strtr($subject, $text) : $defaultSubject;

    $body = trim(str_replace("\r", '', (string)($tpl['body'] ?? '')));
    if ($body === '') return [$subject, $defaultHtml];

    $raw = [
        '{contacts}' => (string)($vars['contacts'] ?? ''),
        '{details}'  => (string)($vars['details'] ?? ''),
        '{lien}'     => !empty($vars['lien'])
            ? '<a href="' . $h((string)$vars['lien']) . '">' . $h((string)$vars['lien']) . '</a>'
            : '',
    ];
    $safe = [];
    foreach ($text as $k => $v) if ($k !== '{lien}') $safe[$h($k)] = $h($v);
    $html = '';
    foreach (preg_split("/\n\s*\n/", $body) as $para) {
        $para = trim($para);
        if ($para === '') continue;
        if (isset($raw[$para]) && in_array($para, ['{contacts}', '{details}'], true)) {
            $html .= $raw[$para];
            continue;
        }
        $html .= '<p>' . strtr(nl2br(strtr($h($para), $safe), false), $raw) . '</p>';
    }
    // Les détails du reçu restent toujours présents.
    if (isset($vars['details']) && strpos($body, '{details}') === false) $html .= (string)$vars['details'];
    return [$subject, $html];
}

/**
 * Bloc HTML « trésoriers + RIB » lu depuis la section Comité directeur
 * (config/pageComite) — vide si rien n'est renseigné.
 */
function cotisation_payment_contacts_html(): string
{
    try {
        $stmt = db()->prepare("SELECT value FROM config WHERE id = 'pageComite' LIMIT 1");
        $stmt->execute();
        $raw = $stmt->fetchColumn();
    } catch (Throwable $e) {
        return '';
    }
    if (!$raw) return '';
    $data = json_decode((string)$raw, true);
    $c = is_array($data['content'] ?? null) ? $data['content'] : (is_array($data) ? $data : []);
    $h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');

    $items = '';
    foreach ((array)($c['members'] ?? []) as $m) {
        if (!is_array($m) || empty($m['treasurer'])) continue;
        $line = $h(trim((string)($m['name'] ?? '')));
        if (!empty($m['city']))  $line .= ' (' . $h((string)$m['city']) . ')';
        if (!empty($m['phone'])) $line .= ' — ' . $h((string)$m['phone']);
        if (trim($line) !== '') $items .= '<li>' . $line . '</li>';
    }
    $out = $items !== '' ? '<p><strong>Trésoriers :</strong></p><ul>' . $items . '</ul>' : '';
    if (!empty($c['rib'])) {
        $bank = !empty($c['bankName']) ? ' — ' . $h((string)$c['bankName']) : '';
        $out .= '<p><strong>Virement bancaire' . $bank . ' :</strong> RIB ' . $h((string)$c['rib']) . '</p>';
    }
    return $out;
}

/* ------------------------------------------------------------------------
 * Rappel de fin de délai de grâce (1er – 15 mars, heure de Tunis) : chaque
 * adhérent actif dont la cotisation de l'année en cours n'est pas payée
 * reçoit UN rappel avant la suspension de l'accès au 1er avril.
 * Journalisé dans `cotisation_reminders_grace` (une fois par an et par adhérent).
 * --------------------------------------------------------------------- */

function cotisation_grace_reminder_year(?DateTimeImmutable $now = null): ?int
{
    $cfg = email_templates_config();
    if (empty($cfg['graceEnabled'])) return null;
    $now = $now ?? new DateTimeImmutable('now', new DateTimeZone('Africa/Tunis'));
    $day = (int)$now->format('j');
    if ((int)$now->format('n') !== 3 || $day < (int)$cfg['graceStartDay'] || $day > (int)$cfg['graceEndDay']) return null;
    return (int)$now->format('Y');
}

function run_cotisation_grace_reminders(int $batch = COTISATION_REMINDER_BATCH, ?DateTimeImmutable $now = null): int
{
    $year = cotisation_grace_reminder_year($now);
    if ($year === null) return 0;

    $pdo = db();
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS cotisation_reminders_grace (
            `year`     SMALLINT    NOT NULL,
            `uid`      VARCHAR(64) NOT NULL,
            `email_ok` TINYINT(1)  NOT NULL DEFAULT 0,
            `sent_at`  DATETIME    NOT NULL,
            PRIMARY KEY (`year`, `uid`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    $lock = $pdo->query("SELECT GET_LOCK('aaj_cotisation_grace_reminders', 0)")->fetchColumn();
    if ((int)$lock !== 1) return 0;

    $done = 0;
    try {
        $placeholders = implode(',', array_fill(0, count(COTISATION_REMINDER_NON_MEMBER_ROLES), '?'));
        $stmt = $pdo->prepare(
            "SELECT u.uid, u.email, u.display_name, u.first_name, u.cotisations
               FROM users u
          LEFT JOIN cotisation_reminders_grace r ON r.uid = u.uid AND r.year = ?
              WHERE r.uid IS NULL
                AND u.status = 'active'
                AND u.role NOT IN ($placeholders)
           ORDER BY u.created_at"
        );
        $stmt->execute(array_merge([$year], COTISATION_REMINDER_NON_MEMBER_ROLES));
        $log = $pdo->prepare(
            'INSERT IGNORE INTO cotisation_reminders_grace (`year`, `uid`, `email_ok`, `sent_at`) VALUES (?, ?, ?, ?)'
        );
        while ($done < $batch && ($u = $stmt->fetch())) {
            $cot = !empty($u['cotisations']) ? json_decode((string)$u['cotisations'], true) : [];
            $emailOk = 0;
            if (empty($cot[(string)$year]['paid'])) {
                $emailOk = send_cotisation_reminder($u, $year, true, true) ? 1 : 0;
                create_notification((string)$u['uid'], [
                    'type'     => 'cotisation_reminder',
                    'title'    => "Cotisation $year : dernier rappel",
                    'body'     => "Sans règlement avant le 31 mars, votre accès à l'espace adhérents sera suspendu le 1er avril.",
                    'link'     => '/espace-adherents?tab=settings',
                    'icon'     => 'bell',
                    'priority' => 'high',
                    'data'     => ['year' => $year],
                ]);
            }
            $log->execute([$year, $u['uid'], $emailOk, gmdate('Y-m-d H:i:s')]);
            $done++;
        }
    } finally {
        $pdo->query("SELECT RELEASE_LOCK('aaj_cotisation_grace_reminders')");
    }
    return $done;
}
