<?php
declare(strict_types=1);

/**
 * Campagne d'accès par mot de passe (connexion classique temporaire).
 *
 * Le super-admin coupe la « Connexion par carte », puis lance la campagne
 * depuis Paramètres. Pour chaque compte actif (sauf super-admin) :
 *   - mot de passe temporaire régénéré (à changer à la première connexion),
 *     sessions PC / téléphone fermées, liens de réinitialisation annulés ;
 *   - e-mail avec les identifiants, mis en file d'attente ;
 *   - cotisation à jour (année en cours, ou délai de grâce) : accès normal,
 *     qui court jusqu'au 31 mars de l'année suivant la dernière cotisation
 *     payée (règle cotisation_required existante) ;
 *   - cotisation non réglée : essai d'un mois, compté à partir de la
 *     première connexion (après le changement du mot de passe), avec
 *     rappels à J-7 et J-1, puis fermeture jusqu'au paiement.
 *   - comptes sans e-mail : non modifiés, listés pour un traitement manuel.
 *
 * Le traitement se fait par lots (le hachage des mots de passe est lent sur
 * un hébergement mutualisé) ; access_campaign_log permet de reprendre une
 * campagne interrompue sans renvoyer deux fois les identifiants.
 */

const ACCESS_CAMPAIGN_TRIAL_DAYS = 30;
const ACCESS_CAMPAIGN_BATCH = 20;
const TRIAL_REMINDER_BATCH = 10;

/** Comptes visés : actifs, non archivés, hors super-administrateurs. */
function access_campaign_targets(): array
{
    $where = "status = 'active'";
    if (column_exists('users', 'archived_at')) $where .= ' AND archived_at IS NULL';
    $rows = db()->query("SELECT * FROM users WHERE $where ORDER BY last_name, first_name, email")->fetchAll();
    return array_values(array_filter($rows, fn(array $u) => !is_super_admin($u)));
}

/** exempt (admins, bureau, partenaires…) | paid (cotisation à jour) | trial (essai d'un mois). */
function access_campaign_kind(array $u): string
{
    if (in_array((string)($u['role'] ?? 'member'), COTISATION_EXEMPT_ROLES, true)) return 'exempt';
    return cotisation_access_ok($u) ? 'paid' : 'trial';
}

/** Dernière année de cotisation payée qui ouvre l'accès en ce moment. */
function access_campaign_paid_year(array $u): ?int
{
    $now = new DateTimeImmutable('now', new DateTimeZone('Africa/Tunis'));
    $year = (int)$now->format('Y');
    $cot = !empty($u['cotisations']) ? json_decode((string)$u['cotisations'], true) : [];
    if (!is_array($cot)) $cot = [];
    if (!empty($cot[(string)$year]['paid'])) return $year;
    if (!empty($cot[(string)($year - 1)]['paid'])) return $year - 1;
    return null;
}

function access_campaign_has_email(array $u): bool
{
    $email = trim((string)($u['email'] ?? ''));
    return $email !== '' && filter_var($email, FILTER_VALIDATE_EMAIL) !== false;
}

function access_campaign_name(array $u): string
{
    $full = trim(trim((string)($u['first_name'] ?? '')) . ' ' . trim((string)($u['last_name'] ?? '')));
    return $full !== '' ? $full : (trim((string)($u['display_name'] ?? '')) ?: (string)($u['email'] ?? ''));
}

function access_campaign_login_url(): string
{
    global $CONFIG;
    return rtrim((string)($CONFIG['site']['url'] ?? ''), '/') . '/espace-adherents';
}

/** La connexion par mot de passe est-elle refusée aux membres en ce moment ? */
function access_campaign_card_blocks(): bool
{
    $cfg = card_login_config();
    return !empty($cfg['enabled']) && (!empty($cfg['require_for_members']) || !empty($cfg['require_for_admins']));
}

/** @return array{0:string,1:string} [objet, html] */
function access_campaign_mail(array $u, string $kind, string $tempPassword): array
{
    $h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
    $prenom = trim((string)($u['first_name'] ?? '')) ?: access_campaign_name($u);
    $url = access_campaign_login_url();

    if ($kind === 'paid') {
        $y = access_campaign_paid_year($u) ?? (int)date('Y');
        $status = "<p>Votre cotisation <strong>$y</strong> est réglée : votre accès est ouvert "
            . 'jusqu\'au <strong>31 mars ' . ($y + 1) . '</strong>. Il sera prolongé automatiquement '
            . "dès le règlement de la cotisation " . ($y + 1) . '.</p>';
    } elseif ($kind === 'trial') {
        $status = '<p>Votre cotisation de l\'année n\'est pas encore réglée. Vous bénéficiez d\'un '
            . '<strong>accès d\'essai d\'un mois</strong>, qui commence à votre première connexion. '
            . 'Vous recevrez un rappel avant la fin de cette période ; sans règlement, l\'accès sera '
            . 'ensuite suspendu jusqu\'au paiement de la cotisation.</p>'
            . cotisation_payment_contacts_html();
    } else {
        $status = '<p>Votre accès à l\'espace adhérents est actif.</p>';
    }

    $html = '<p>Bonjour ' . $h($prenom) . ',</p>'
        . '<p>L\'espace adhérents de l\'Association des Architectes de Jerba passe temporairement '
        . 'à une connexion classique par adresse e-mail et mot de passe. Vos accès ont été réinitialisés ; '
        . 'voici vos nouveaux identifiants :</p>'
        . '<table style="border-collapse:collapse;margin:16px 0;font-size:15px">'
        . '<tr><td style="padding:6px 12px;color:#64748b">Adresse e-mail</td><td style="padding:6px 12px"><strong>'
        . $h((string)$u['email']) . '</strong></td></tr>'
        . '<tr><td style="padding:6px 12px;color:#64748b">Mot de passe temporaire</td>'
        . '<td style="padding:6px 12px;font-family:monospace;font-size:17px"><strong>' . $h($tempPassword) . '</strong></td></tr>'
        . '</table>'
        . '<p style="margin:20px 0"><a href="' . $h($url) . '" style="background:#0b3d91;color:#fff;padding:12px 20px;'
        . 'border-radius:4px;text-decoration:none;font-weight:bold">Me connecter</a></p>'
        . '<p>À la première connexion, vous devrez choisir votre propre mot de passe. En cas d\'oubli, '
        . 'utilisez le lien « Mot de passe oublié » sur la page de connexion.</p>'
        . $status
        . '<p>L\'équipe AAJ</p>';

    return ['AAJ — Vos nouveaux identifiants de l\'espace adhérents', $html];
}

/** Aperçu : répartition des comptes, comptes sans e-mail, dernière campagne. */
function access_campaign_preview(): array
{
    $counts = ['total' => 0, 'paid' => 0, 'trial' => 0, 'exempt' => 0, 'noEmail' => 0];
    $noEmail = [];
    $targets = access_campaign_targets();
    foreach ($targets as $u) {
        $counts['total']++;
        if (!access_campaign_has_email($u)) {
            $counts['noEmail']++;
            $noEmail[] = [
                'uid'    => (string)$u['uid'],
                'name'   => access_campaign_name($u),
                'mobile' => (string)($u['mobile'] ?? ''),
                'kind'   => access_campaign_kind($u),
            ];
            continue;
        }
        $counts[access_campaign_kind($u)]++;
    }

    $last = null;
    $row = db()->query(
        'SELECT campaign, COUNT(*) AS done, SUM(queued) AS queued, MIN(created_at) AS started, MAX(created_at) AS ended
           FROM access_campaign_log GROUP BY campaign ORDER BY MAX(created_at) DESC LIMIT 1'
    )->fetch();
    if ($row) {
        $last = [
            'id'        => (string)$row['campaign'],
            'done'      => (int)$row['done'],
            'queued'    => (int)$row['queued'],
            'remaining' => access_campaign_remaining((string)$row['campaign'], $targets),
            'startedAt' => iso_datetime($row['started']),
            'endedAt'   => iso_datetime($row['ended']),
        ];
    }

    return [
        'counts'           => $counts,
        'noEmail'          => $noEmail,
        'cardLoginBlocks'  => access_campaign_card_blocks(),
        'trialDays'        => ACCESS_CAMPAIGN_TRIAL_DAYS,
        'lastCampaign'     => $last,
        'queue'            => access_campaign_queue_status(),
    ];
}

/** État des e-mails de la campagne dans la file d'envoi. */
function access_campaign_queue_status(): array
{
    $out = ['pending' => 0, 'sent' => 0, 'failed' => 0, 'lastError' => null];
    $rows = db()->query(
        "SELECT status, COUNT(*) AS n FROM email_queue WHERE event = 'access_campaign' GROUP BY status"
    )->fetchAll();
    foreach ($rows as $r) {
        if (isset($out[$r['status']])) $out[$r['status']] = (int)$r['n'];
    }
    $err = db()->query(
        "SELECT last_error FROM email_queue WHERE event = 'access_campaign' AND last_error IS NOT NULL
          ORDER BY id DESC LIMIT 1"
    )->fetchColumn();
    if ($err) $out['lastError'] = mb_substr((string)$err, 0, 300);
    return $out;
}

/** Comptes avec e-mail pas encore traités par cette campagne. */
function access_campaign_remaining(string $campaign, ?array $targets = null): int
{
    $targets = $targets ?? access_campaign_targets();
    $stmt = db()->prepare('SELECT uid FROM access_campaign_log WHERE campaign = ?');
    $stmt->execute([$campaign]);
    $done = array_flip($stmt->fetchAll(PDO::FETCH_COLUMN));
    $n = 0;
    foreach ($targets as $u) {
        if (access_campaign_has_email($u) && !isset($done[(string)$u['uid']])) $n++;
    }
    return $n;
}

/** Réinitialise un compte et met son e-mail en file. Renvoie le type d'accès. */
function access_campaign_reset_user(array $u, string $campaign): string
{
    $pdo = db();
    $kind = access_campaign_kind($u);
    $temp = generate_temp_password(10);
    $now = gmdate('Y-m-d H:i:s');

    $sets = ['password_hash = ?', 'must_reset = 1'];
    $params = [password_hash($temp, PASSWORD_BCRYPT)];
    // Fermer toutes les sessions : PC, reprise de veille et téléphone.
    if (array_key_exists('session_epoch', $u)) $sets[] = 'session_epoch = session_epoch + 1';
    foreach (['app_session_id', 'app_session_expires_at', 'app_card_asid', 'app_card_verified_at'] as $col) {
        if (array_key_exists($col, $u)) $sets[] = "`$col` = NULL";
    }
    if ($kind === 'trial') {
        $sets[] = 'trial_started_at = ?';
        $sets[] = 'trial_first_used_at = NULL';
        $sets[] = 'trial_days = ?';
        $params[] = $now;
        $params[] = ACCESS_CAMPAIGN_TRIAL_DAYS;
    }
    $params[] = $u['uid'];

    $pdo->beginTransaction();
    try {
        $pdo->prepare('UPDATE users SET ' . implode(', ', $sets) . ' WHERE uid = ?')->execute($params);
        $pdo->prepare('DELETE FROM password_resets WHERE uid = ?')->execute([$u['uid']]);
        [$subject, $html] = access_campaign_mail($u, $kind, $temp);
        $queued = email_queue_add((string)$u['email'], access_campaign_name($u), $subject, $html, 'access_campaign');
        $pdo->prepare(
            'INSERT INTO access_campaign_log (campaign, uid, kind, email, queued, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        )->execute([$campaign, $u['uid'], $kind, $u['email'], $queued ? 1 : 0, $now]);
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
    return $kind;
}

/** Traite le lot suivant d'une campagne. */
function access_campaign_run_batch(string $campaign, int $limit = ACCESS_CAMPAIGN_BATCH): array
{
    $pdo = db();
    $lock = $pdo->query("SELECT GET_LOCK('aaj_access_campaign', 0)")->fetchColumn();
    if ((int)$lock !== 1) json_error('busy', 'Un lot est déjà en cours de traitement. Réessayez dans un instant.', 409);

    $processed = ['paid' => 0, 'trial' => 0, 'exempt' => 0];
    try {
        @set_time_limit(120);
        $targets = access_campaign_targets();
        $stmt = $pdo->prepare('SELECT uid FROM access_campaign_log WHERE campaign = ?');
        $stmt->execute([$campaign]);
        $done = array_flip($stmt->fetchAll(PDO::FETCH_COLUMN));
        $n = 0;
        foreach ($targets as $u) {
            if ($n >= $limit) break;
            if (!access_campaign_has_email($u) || isset($done[(string)$u['uid']])) continue;
            $processed[access_campaign_reset_user($u, $campaign)]++;
            $n++;
        }
        $remaining = access_campaign_remaining($campaign, access_campaign_targets());
    } finally {
        $pdo->query("SELECT RELEASE_LOCK('aaj_access_campaign')");
    }
    return ['campaign' => $campaign, 'processed' => $processed, 'remaining' => $remaining];
}

/* ------------------------------------------------------------------------
 * Fin de l'essai d'un mois : rappels à J-7 et J-1, puis avis de fermeture.
 * Appelé à chaque requête API ; ne regarde que les essais proches de la fin.
 * --------------------------------------------------------------------- */

function run_trial_reminders(int $batch = TRIAL_REMINDER_BATCH): int
{
    $pdo = db();
    $rows = $pdo->query(
        "SELECT u.* FROM users u
          WHERE u.trial_days > 0
            AND u.trial_first_used_at IS NOT NULL
            AND u.status = 'active'
            AND DATE_ADD(u.trial_first_used_at, INTERVAL (u.trial_days - 7) DAY) <= UTC_TIMESTAMP()
            AND NOT EXISTS (SELECT 1 FROM trial_reminders r
                             WHERE r.uid = u.uid AND r.trial_start = u.trial_first_used_at AND r.stage = 'closed')
          LIMIT 50"
    )->fetchAll();
    if (!$rows) return 0;

    $lock = $pdo->query("SELECT GET_LOCK('aaj_trial_reminders', 0)")->fetchColumn();
    if ((int)$lock !== 1) return 0;
    $sent = 0;
    try {
        $has = $pdo->prepare('SELECT stage FROM trial_reminders WHERE uid = ? AND trial_start = ?');
        $log = $pdo->prepare('INSERT IGNORE INTO trial_reminders (uid, trial_start, stage, sent_at) VALUES (?, ?, ?, ?)');
        foreach ($rows as $u) {
            if ($sent >= $batch) break;
            $start = (string)$u['trial_first_used_at'];
            $now = gmdate('Y-m-d H:i:s');
            // Cotisation réglée entre-temps : plus de rappel.
            if (!trial_applies($u)) {
                $log->execute([$u['uid'], $start, 'closed', $now]);
                continue;
            }
            $end = trial_ends_at($u);
            if ($end === null) continue;
            $left = $end - time();
            $stage = $left <= 0 ? 'closed' : ($left <= 86400 ? 'j1' : ($left <= 7 * 86400 ? 'j7' : null));
            if ($stage === null) continue;
            $has->execute([$u['uid'], $start]);
            $already = $has->fetchAll(PDO::FETCH_COLUMN);
            if (in_array($stage, $already, true)) continue;
            // Un rappel manqué (aucune visite) n'est pas rattrapé : on envoie
            // seulement l'étape actuelle et on marque les précédentes.
            foreach (['j7', 'j1', 'closed'] as $s) {
                $log->execute([$u['uid'], $start, $s, $now]);
                if ($s === $stage) break;
            }
            send_trial_reminder($u, $stage, $end);
            $sent++;
        }
    } finally {
        $pdo->query("SELECT RELEASE_LOCK('aaj_trial_reminders')");
    }
    return $sent;
}

function send_trial_reminder(array $u, string $stage, int $endTs): void
{
    $h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
    $prenom = trim((string)($u['first_name'] ?? '')) ?: access_campaign_name($u);
    $endDate = (new DateTimeImmutable('@' . $endTs))->setTimezone(new DateTimeZone('Africa/Tunis'));
    $months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    $dateTxt = $endDate->format('j') . ' ' . $months[(int)$endDate->format('n') - 1] . ' ' . $endDate->format('Y');
    $year = (int)(new DateTimeImmutable('now', new DateTimeZone('Africa/Tunis')))->format('Y');

    if ($stage === 'closed') {
        $subject = 'AAJ — Votre accès d\'essai est terminé';
        $title = 'Accès suspendu';
        $intro = '<p>Votre mois d\'essai de l\'espace adhérents est terminé et votre cotisation n\'est pas encore '
            . 'réglée : <strong>votre accès est suspendu</strong>. Il sera rouvert automatiquement dès le '
            . 'règlement de votre cotisation.</p>'
            . '<p>Vous pouvez toujours vous connecter pour payer en ligne ou déclarer un paiement déjà effectué.</p>';
        $body = "Votre mois d'essai est terminé : accès suspendu jusqu'au règlement de la cotisation.";
    } else {
        $when = $stage === 'j1' ? 'demain' : 'dans une semaine';
        $subject = "AAJ — Votre accès d'essai se termine $when";
        $title = "Fin de l'essai $when";
        $intro = '<p>Votre mois d\'essai de l\'espace adhérents se termine le <strong>' . $h($dateTxt) . '</strong>. '
            . 'Sans règlement de votre cotisation d\'ici là, votre accès sera suspendu jusqu\'au paiement.</p>';
        $body = "Votre accès d'essai se termine le $dateTxt. Réglez votre cotisation pour le conserver.";
    }
    $html = '<p>Bonjour ' . $h($prenom) . ',</p>' . $intro
        . cotisation_payment_contacts_html()
        . online_payment_email_block($year)
        . '<p><a href="' . $h(access_campaign_login_url()) . '">Accéder à mon espace adhérent</a></p>'
        . '<p>Si vous avez déjà réglé votre cotisation, merci d\'ignorer ce message.</p>'
        . '<p>L\'équipe AAJ</p>';

    if (access_campaign_has_email($u)) {
        email_queue_add((string)$u['email'], access_campaign_name($u), $subject, $html, 'trial_reminder');
    }
    try {
        create_notification((string)$u['uid'], [
            'type'     => 'cotisation_reminder',
            'title'    => $title,
            'body'     => $body,
            'link'     => '/espace-adherents?tab=settings',
            'icon'     => 'bell',
            'priority' => 'high',
            'data'     => ['stage' => $stage],
        ]);
    } catch (Throwable $e) {
        error_log('[trial_reminders] ' . $e->getMessage());
    }
}
