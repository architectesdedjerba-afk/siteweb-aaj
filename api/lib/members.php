<?php
declare(strict_types=1);

/**
 * Gestion des adhérents — compléments à « Gérer adhésions » :
 *   - journal des modifications (qui a marqué payé, suspendu, archivé…) ;
 *   - numérotation des reçus de cotisation (une série par année) ;
 *   - e-mail du reçu de cotisation ;
 *   - historique des relances manuelles.
 *
 * Les tables sont créées à la première utilisation (CREATE IF NOT EXISTS).
 */

const MEMBER_AUDIT_PROFILE_FIELDS = [
    'email'          => 'e-mail',
    'display_name'   => 'nom affiché',
    'first_name'     => 'prénom',
    'last_name'      => 'nom',
    'mobile'         => 'téléphone',
    'category'       => 'catégorie',
    'license_number' => 'matricule',
    'address'        => 'adresse',
    'photo_url'      => 'photo',
];

const PAYMENT_METHOD_LABELS = [
    'especes'  => 'Espèces',
    'virement' => 'Virement',
    'cheque'   => 'Chèque',
    'carte'    => 'Carte bancaire (en ligne)',
    'autre'    => 'Autre',
];

/* ---------------------------------------------------------------- tables */

function member_audit_ensure_table(): void
{
    static $done = false;
    if ($done) return;
    db()->exec(
        'CREATE TABLE IF NOT EXISTS member_audit (
            `id`         BIGINT       NOT NULL AUTO_INCREMENT,
            `uid`        VARCHAR(64)  NOT NULL,
            `actor_uid`  VARCHAR(64)  NULL,
            `actor_name` VARCHAR(200) NULL,
            `action`     VARCHAR(40)  NOT NULL,
            `details`    TEXT         NULL,
            `created_at` DATETIME     NOT NULL,
            PRIMARY KEY (`id`),
            KEY idx_member_audit_uid (`uid`, `created_at`),
            KEY idx_member_audit_created (`created_at`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    $done = true;
}

function cotisation_reminder_log_ensure_table(): void
{
    static $done = false;
    if ($done) return;
    db()->exec(
        'CREATE TABLE IF NOT EXISTS cotisation_reminder_log (
            `id`       BIGINT      NOT NULL AUTO_INCREMENT,
            `year`     SMALLINT    NOT NULL,
            `uid`      VARCHAR(64) NOT NULL,
            `by_uid`   VARCHAR(64) NULL,
            `email_ok` TINYINT(1)  NOT NULL DEFAULT 0,
            `sent_at`  DATETIME    NOT NULL,
            PRIMARY KEY (`id`),
            KEY idx_crl_year_uid (`year`, `uid`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    $done = true;
}

/* ----------------------------------------------------------------- audit */

function member_audit_log(?array $actor, string $uid, string $action, array $details = []): void
{
    try {
        member_audit_ensure_table();
        db()->prepare(
            'INSERT INTO member_audit (`uid`, `actor_uid`, `actor_name`, `action`, `details`, `created_at`)
             VALUES (?, ?, ?, ?, ?, ?)'
        )->execute([
            $uid,
            $actor['uid'] ?? null,
            $actor ? ((string)($actor['display_name'] ?? '') ?: (string)($actor['email'] ?? '')) : null,
            $action,
            $details ? json_encode($details, JSON_UNESCAPED_UNICODE) : null,
            gmdate('Y-m-d H:i:s'),
        ]);
    } catch (Throwable $e) {
        error_log('[member_audit] ' . $e->getMessage());
    }
}

function member_cotisations_of(array $row): array
{
    $c = !empty($row['cotisations']) ? json_decode((string)$row['cotisations'], true) : [];
    return is_array($c) ? $c : [];
}

/** Compare deux états d'un compte et journalise ce qui a changé. */
function member_audit_on_update(array $actor, array $old, array $new): void
{
    $memberName = (string)($new['display_name'] ?? '') ?: (string)($new['email'] ?? '');
    $base = ['memberName' => $memberName];

    // Cotisations, année par année.
    $oc = member_cotisations_of($old);
    $nc = member_cotisations_of($new);
    $years = array_unique(array_merge(array_keys($oc), array_keys($nc)));
    sort($years);
    foreach ($years as $y) {
        $o = is_array($oc[$y] ?? null) ? $oc[$y] : [];
        $n = is_array($nc[$y] ?? null) ? $nc[$y] : [];
        $wasPaid = !empty($o['paid']);
        $isPaid = !empty($n['paid']);
        $pay = array_filter([
            'amount'     => $n['amount'] ?? null,
            'method'     => $n['method'] ?? null,
            'reference'  => $n['reference'] ?? null,
            'receivedBy' => $n['receivedBy'] ?? null,
            'receiptNo'  => $n['receiptNo'] ?? null,
        ], fn($v) => $v !== null && $v !== '');
        if (!$wasPaid && $isPaid) {
            member_audit_log($actor, (string)$new['uid'], 'cotisation_paid', $base + ['year' => (string)$y] + $pay);
            continue;
        }
        if ($wasPaid && !$isPaid) {
            member_audit_log($actor, (string)$new['uid'], 'cotisation_unpaid', $base + ['year' => (string)$y]
                + array_filter(['receiptNo' => $o['receiptNo'] ?? null], fn($v) => $v !== null && $v !== ''));
            continue;
        }
        $changes = [];
        foreach (['amount', 'don', 'method', 'reference', 'receivedBy', 'paidAt'] as $k) {
            $ov = $o[$k] ?? null;
            $nv = $n[$k] ?? null;
            if ((string)($ov ?? '') !== (string)($nv ?? '')) $changes[$k] = ['from' => $ov, 'to' => $nv];
        }
        if ($changes) {
            member_audit_log($actor, (string)$new['uid'], 'cotisation_updated', $base + ['year' => (string)$y, 'changes' => $changes]);
        }
    }

    if (($old['status'] ?? '') !== ($new['status'] ?? '')) {
        member_audit_log($actor, (string)$new['uid'], 'status', $base + ['from' => $old['status'] ?? null, 'to' => $new['status'] ?? null]);
    }
    if (($old['role'] ?? '') !== ($new['role'] ?? '')) {
        member_audit_log($actor, (string)$new['uid'], 'role', $base + ['from' => $old['role'] ?? null, 'to' => $new['role'] ?? null]);
    }
    $fields = [];
    foreach (MEMBER_AUDIT_PROFILE_FIELDS as $col => $label) {
        if ((string)($old[$col] ?? '') !== (string)($new[$col] ?? '')) $fields[] = $label;
    }
    if ($fields) {
        member_audit_log($actor, (string)$new['uid'], 'profile', $base + ['fields' => $fields]);
    }
}

/* -------------------------------------------------------------- reçus */

/** Prochain numéro de reçu pour l'année (atomique) : « 2026-0001 ». */
function receipt_next_number(int $year): string
{
    $pdo = db();
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS receipt_counters (
            `year` SMALLINT NOT NULL,
            `last` INT      NOT NULL DEFAULT 0,
            PRIMARY KEY (`year`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    $pdo->prepare(
        'INSERT INTO receipt_counters (`year`, `last`) VALUES (?, LAST_INSERT_ID(1))
         ON DUPLICATE KEY UPDATE `last` = LAST_INSERT_ID(`last` + 1)'
    )->execute([$year]);
    $n = (int)$pdo->query('SELECT LAST_INSERT_ID()')->fetchColumn();
    return sprintf('%d-%04d', $year, $n);
}

/**
 * beforeUpdate des comptes : attribue un numéro de reçu à chaque année
 * nouvellement payée, conserve celui d'une année déjà payée, et le retire
 * d'une année repassée « non payée ». Le client ne choisit jamais le numéro.
 */
function receipts_assign_numbers(array $oldRow, array $patch): array
{
    if (!isset($patch['cotisations']) || !is_array($patch['cotisations'])) return $patch;
    $old = member_cotisations_of($oldRow);
    foreach ($patch['cotisations'] as $year => $entry) {
        if (!is_array($entry)) continue;
        $prev = is_array($old[$year] ?? null) ? $old[$year] : [];
        if (empty($entry['paid'])) {
            unset($entry['receiptNo']);
        } elseif (!empty($prev['paid']) && !empty($prev['receiptNo'])) {
            $entry['receiptNo'] = $prev['receiptNo'];
        } elseif (ctype_digit((string)$year)) {
            try {
                $entry['receiptNo'] = receipt_next_number((int)$year);
            } catch (Throwable $e) {
                error_log('[receipt] ' . $e->getMessage());
                unset($entry['receiptNo']);
            }
        }
        $patch['cotisations'][$year] = $entry;
    }
    return $patch;
}

function send_cotisation_receipt(array $u, int $year): bool
{
    global $CONFIG;
    $email = (string)($u['email'] ?? '');
    if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) return false;
    $entry = member_cotisations_of($u)[(string)$year] ?? null;
    if (!is_array($entry) || empty($entry['paid'])) return false;

    $h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
    $name = trim((string)($u['display_name'] ?? '')) ?: trim(($u['first_name'] ?? '') . ' ' . ($u['last_name'] ?? ''));
    $paidTs = !empty($entry['paidAt']) ? strtotime((string)$entry['paidAt']) : false;
    $rows = [
        'Reçu n°'        => $entry['receiptNo'] ?? '—',
        'Adhérent'       => $name,
        'Matricule'      => $u['license_number'] ?? '',
        'Cotisation'     => "Année $year",
        'Montant'        => isset($entry['amount']) && $entry['amount'] !== '' ? number_format((float)$entry['amount'], 3, ',', ' ') . ' DT' : '',
        'Mode'           => PAYMENT_METHOD_LABELS[$entry['method'] ?? ''] ?? '',
        'Référence'      => $entry['reference'] ?? '',
        'Date'           => $paidTs ? gmdate('d/m/Y', $paidTs) : '',
        'Reçu par'       => $entry['receivedBy'] ?? '',
    ];
    $table = '';
    foreach ($rows as $label => $value) {
        if ((string)$value === '') continue;
        $table .= '<tr><td style="padding:6px 12px;color:#64748b">' . $h($label)
            . '</td><td style="padding:6px 12px;font-weight:bold">' . $h($value) . '</td></tr>';
    }
    $siteUrl = rtrim((string)($CONFIG['site']['url'] ?? ''), '/');
    $link = $siteUrl !== '' ? $siteUrl . '/espace-adherents?tab=settings' : '';

    $subject = "AAJ — Reçu de cotisation $year" . (!empty($entry['receiptNo']) ? ' n° ' . $entry['receiptNo'] : '');
    $html = '<p>Bonjour ' . $h($name) . ',</p>'
        . "<p>Nous vous remercions pour le règlement de votre cotisation <strong>$year</strong> "
        . "à l'Association des Architectes de Jerba.</p>"
        . '<table style="border-collapse:collapse;border:1px solid #e2e8f0">' . $table . '</table>'
        . ($link !== ''
            ? '<p>Vous pouvez télécharger ce reçu en PDF depuis <a href="' . $h($link) . '">votre espace adhérent</a> (Mon profil → Cotisations &amp; dons).</p>'
            : '')
        . "<p>L'équipe AAJ</p>";
    [$subject, $html] = email_template_apply('receipt', [
        'prenom'  => trim((string)($u['first_name'] ?? '')) ?: $name,
        'nom'     => $name,
        'annee'   => (string)$year,
        'montant' => (string)$rows['Montant'],
        'recu'    => (string)($entry['receiptNo'] ?? ''),
        'lien'    => $link,
        'details' => '<table style="border-collapse:collapse;border:1px solid #e2e8f0">' . $table . '</table>',
    ], $subject, $html);
    return send_mail($email, $name, $subject, $html);
}
