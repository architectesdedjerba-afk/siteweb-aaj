<?php
declare(strict_types=1);

/**
 * /api/members — compléments à « Gérer adhésions » (members_manage requis) :
 *
 *   GET  /api/members/audit?uid=&limit=     journal des modifications
 *   GET  /api/members/reminders?year=       dernières relances par adhérent
 *   POST /api/members/receipt  {uid, year}  envoie le reçu de cotisation par e-mail
 *
 *   Déclarations de paiement (l'adhérent signale un virement / chèque) :
 *   POST /api/members/declarations           (adhérent) déclarer un paiement
 *   GET  /api/members/declarations/mine      (adhérent) ses déclarations
 *   GET  /api/members/declarations?status=   (gestion)  liste
 *   POST /api/members/declarations/{id}/approve  {receivedBy?}
 *   POST /api/members/declarations/{id}/reject   {reason?}
 */

function handle_members(string $method, array $rest): void
{
    $u = require_auth();
    $action = $rest[0] ?? '';

    // Routes de l'adhérent lui-même (déclaration de paiement).
    if ($action === 'declarations' && ($rest[1] ?? '') === 'mine' && $method === 'GET') { declarations_mine($u); return; }
    if ($action === 'declarations' && !isset($rest[1]) && $method === 'POST') { declarations_create($u); return; }

    if (!is_admin($u) && !user_has_permission($u, 'members_manage')) {
        json_error('forbidden', 'Permission requise : members_manage', 403);
    }
    if ($action === 'declarations' && !isset($rest[1]) && $method === 'GET') { declarations_list(); return; }
    if ($action === 'declarations' && isset($rest[1], $rest[2]) && $method === 'POST') {
        if ($rest[2] === 'approve') { declarations_approve($u, (int)$rest[1]); return; }
        if ($rest[2] === 'reject')  { declarations_reject($u, (int)$rest[1]); return; }
    }
    if ($method === 'GET'  && $action === 'audit')     { members_audit_list();       return; }
    if ($method === 'GET'  && $action === 'reminders') { members_reminders_list();   return; }
    if ($method === 'POST' && $action === 'receipt')   { members_send_receipt();     return; }
    json_error('not_found', 'Endpoint members inconnu.', 404);
}

function members_audit_list(): void
{
    member_audit_ensure_table();
    $uid = trim((string)($_GET['uid'] ?? ''));
    $limit = max(1, min(500, (int)($_GET['limit'] ?? 200)));
    $sql = 'SELECT id, uid, actor_uid, actor_name, action, details, created_at FROM member_audit';
    $params = [];
    if ($uid !== '') { $sql .= ' WHERE uid = ?'; $params[] = $uid; }
    $sql .= " ORDER BY created_at DESC, id DESC LIMIT $limit";
    $stmt = db()->prepare($sql);
    $stmt->execute($params);
    $items = [];
    while ($r = $stmt->fetch()) {
        $items[] = [
            'id'        => (int)$r['id'],
            'uid'       => $r['uid'],
            'actorUid'  => $r['actor_uid'],
            'actorName' => $r['actor_name'],
            'action'    => $r['action'],
            'details'   => $r['details'] ? json_decode((string)$r['details'], true) : null,
            'createdAt' => gmdate('c', (int)strtotime($r['created_at'] . ' UTC')),
        ];
    }
    json_response(['items' => $items]);
}

/** Dernière relance (manuelle ou automatique de décembre) par adhérent. */
function members_reminders_list(): void
{
    $year = (int)($_GET['year'] ?? gmdate('Y'));
    $out = [];
    $add = function (string $uid, string $at, bool $auto) use (&$out) {
        $iso = gmdate('c', (int)strtotime($at . ' UTC'));
        if (!isset($out[$uid])) $out[$uid] = ['uid' => $uid, 'lastSentAt' => $iso, 'count' => 0, 'auto' => $auto];
        $out[$uid]['count']++;
        if ($iso > $out[$uid]['lastSentAt']) {
            $out[$uid]['lastSentAt'] = $iso;
            $out[$uid]['auto'] = $auto;
        }
    };
    cotisation_reminder_log_ensure_table();
    $stmt = db()->prepare('SELECT uid, sent_at FROM cotisation_reminder_log WHERE `year` = ?');
    $stmt->execute([$year]);
    while ($r = $stmt->fetch()) $add((string)$r['uid'], (string)$r['sent_at'], false);
    if (table_exists('cotisation_reminders_grace')) {
        $stmt = db()->prepare('SELECT uid, sent_at FROM cotisation_reminders_grace WHERE `year` = ? AND email_ok = 1');
        $stmt->execute([$year]);
        while ($r = $stmt->fetch()) $add((string)$r['uid'], (string)$r['sent_at'], true);
    }
    if (table_exists('cotisation_reminders')) {
        $stmt = db()->prepare('SELECT uid, sent_at FROM cotisation_reminders WHERE `year` = ? AND email_ok = 1');
        $stmt->execute([$year]);
        while ($r = $stmt->fetch()) $add((string)$r['uid'], (string)$r['sent_at'], true);
    }
    json_response(['items' => array_values($out)]);
}

function members_send_receipt(): void
{
    $p = read_json_body();
    $uid = trim((string)($p['uid'] ?? ''));
    $year = (int)($p['year'] ?? 0);
    if ($uid === '' || $year < 2000 || $year > 2100) json_error('invalid_input', 'uid et year requis.', 400);
    $stmt = db()->prepare('SELECT * FROM users WHERE uid = ? LIMIT 1');
    $stmt->execute([$uid]);
    $row = $stmt->fetch();
    if (!$row) json_error('not_found', 'Adhérent introuvable.', 404);
    $entry = member_cotisations_of($row)[(string)$year] ?? null;
    if (!is_array($entry) || empty($entry['paid'])) {
        json_error('not_paid', "La cotisation $year n'est pas marquée payée.", 400);
    }
    $ok = send_cotisation_receipt($row, $year);
    json_response(['ok' => true, 'emailSent' => $ok, 'receiptNo' => $entry['receiptNo'] ?? null]);
}

/* ============================================================ déclarations */

function declarations_ensure_table(): void
{
    static $done = false;
    if ($done) return;
    db()->exec(
        'CREATE TABLE IF NOT EXISTS payment_declarations (
            `id`            BIGINT        NOT NULL AUTO_INCREMENT,
            `uid`           VARCHAR(64)   NOT NULL,
            `year`          SMALLINT      NOT NULL,
            `amount`        DECIMAL(10,3) NULL,
            `method`        VARCHAR(16)   NULL,
            `reference`     VARCHAR(120)  NULL,
            `paid_at`       DATE          NULL,
            `proof_file_id` VARCHAR(64)   NULL,
            `note`          TEXT          NULL,
            `status`        VARCHAR(16)   NOT NULL DEFAULT \'pending\',
            `created_at`    DATETIME      NOT NULL,
            `reviewed_by`   VARCHAR(64)   NULL,
            `reviewed_name` VARCHAR(200)  NULL,
            `reviewed_at`   DATETIME      NULL,
            `review_note`   TEXT          NULL,
            PRIMARY KEY (`id`),
            KEY idx_pd_status (`status`, `created_at`),
            KEY idx_pd_uid (`uid`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    $done = true;
}

function declaration_view(array $r): array
{
    return [
        'id'           => (int)$r['id'],
        'uid'          => $r['uid'],
        'year'         => (int)$r['year'],
        'amount'       => $r['amount'] !== null ? (float)$r['amount'] : null,
        'method'       => $r['method'],
        'reference'    => $r['reference'],
        'paidAt'       => $r['paid_at'],
        'proofFileId'  => $r['proof_file_id'],
        'proofUrl'     => $r['proof_file_id']
            ? rtrim((string)($GLOBALS['CONFIG']['site']['uploads_base'] ?? '/api/files'), '/') . '/' . rawurlencode((string)$r['proof_file_id'])
            : null,
        'note'         => $r['note'],
        'status'       => $r['status'],
        'createdAt'    => gmdate('c', (int)strtotime($r['created_at'] . ' UTC')),
        'reviewedName' => $r['reviewed_name'],
        'reviewedAt'   => $r['reviewed_at'] ? gmdate('c', (int)strtotime($r['reviewed_at'] . ' UTC')) : null,
        'reviewNote'   => $r['review_note'],
    ];
}

/** Destinataires des alertes « nouvelle déclaration » : gestionnaires des adhésions. */
function declarations_managers(): array
{
    $out = [];
    foreach (db()->query("SELECT * FROM users WHERE status = 'active'")->fetchAll() as $row) {
        if (is_admin($row) || user_has_permission($row, 'members_manage')) $out[] = (string)$row['uid'];
    }
    return $out;
}

function declarations_create(array $u): void
{
    declarations_ensure_table();
    $p = read_json_body();
    $nowYear = (int)(new DateTimeImmutable('now', new DateTimeZone('Africa/Tunis')))->format('Y');
    $year = (int)($p['year'] ?? $nowYear);
    if ($year < $nowYear - 1 || $year > $nowYear + 1) json_error('invalid_input', 'Année invalide.', 400);
    $method = (string)($p['method'] ?? '');
    if (!array_key_exists($method, PAYMENT_METHOD_LABELS)) json_error('invalid_input', 'Mode de paiement invalide.', 400);
    $amount = isset($p['amount']) && $p['amount'] !== '' ? (float)$p['amount'] : null;
    if ($amount !== null && ($amount < 0 || $amount > 100000)) json_error('invalid_input', 'Montant invalide.', 400);
    $ref = mb_substr(trim((string)($p['reference'] ?? '')), 0, 120);
    $note = mb_substr(trim((string)($p['note'] ?? '')), 0, 1000);
    $paidAt = null;
    if (!empty($p['paidAt']) && ($ts = strtotime((string)$p['paidAt']))) $paidAt = gmdate('Y-m-d', $ts);
    $proof = trim((string)($p['proofFileId'] ?? ''));
    if ($proof !== '') {
        $f = db()->prepare("SELECT id FROM files WHERE id = ? AND owner_uid = ? AND folder = 'payment_proofs' LIMIT 1");
        $f->execute([$proof, $u['uid']]);
        if (!$f->fetchColumn()) json_error('invalid_input', 'Justificatif introuvable.', 400);
    } else {
        $proof = null;
    }

    if (!empty(member_cotisations_of($u)[(string)$year]['paid'])) {
        json_error('already_paid', "Votre cotisation $year est déjà enregistrée comme payée.", 400);
    }
    // Une seule déclaration en attente par année : la nouvelle remplace l'ancienne.
    db()->prepare("UPDATE payment_declarations SET status = 'replaced' WHERE uid = ? AND `year` = ? AND status = 'pending'")
        ->execute([$u['uid'], $year]);
    db()->prepare(
        'INSERT INTO payment_declarations (uid, `year`, amount, method, reference, paid_at, proof_file_id, note, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, \'pending\', ?)'
    )->execute([$u['uid'], $year, $amount, $method, $ref ?: null, $paidAt, $proof, $note ?: null, gmdate('Y-m-d H:i:s')]);
    $id = (int)db()->lastInsertId();

    $name = (string)($u['display_name'] ?? '') ?: (string)$u['email'];
    try {
        push_notifications_to_users(declarations_managers(), [
            'type'     => 'payment_declaration',
            'title'    => "Paiement déclaré : $name",
            'body'     => "Cotisation $year — " . PAYMENT_METHOD_LABELS[$method]
                . ($amount !== null ? ' — ' . rtrim(rtrim(number_format($amount, 3, '.', ''), '0'), '.') . ' DT' : '')
                . '. À vérifier dans Gérer adhésions.',
            'link'     => '/espace-adherents?tab=admin-members',
            'icon'     => 'bell',
            'priority' => 'high',
            'data'     => ['declarationId' => $id, 'uid' => $u['uid'], 'year' => $year],
        ]);
    } catch (Throwable $e) {
        error_log('[declarations] notify: ' . $e->getMessage());
    }
    member_audit_log($u, (string)$u['uid'], 'declaration', ['memberName' => $name, 'year' => (string)$year, 'method' => $method, 'amount' => $amount, 'reference' => $ref]);

    $stmt = db()->prepare('SELECT * FROM payment_declarations WHERE id = ?');
    $stmt->execute([$id]);
    json_response(['item' => declaration_view($stmt->fetch())]);
}

function declarations_mine(array $u): void
{
    declarations_ensure_table();
    $stmt = db()->prepare("SELECT * FROM payment_declarations WHERE uid = ? AND status <> 'replaced' ORDER BY created_at DESC LIMIT 20");
    $stmt->execute([$u['uid']]);
    json_response(['items' => array_map('declaration_view', $stmt->fetchAll())]);
}

function declarations_list(): void
{
    declarations_ensure_table();
    $status = (string)($_GET['status'] ?? 'pending');
    if ($status === 'all') {
        $stmt = db()->query("SELECT * FROM payment_declarations WHERE status <> 'replaced' ORDER BY created_at DESC LIMIT 300");
    } else {
        $stmt = db()->prepare('SELECT * FROM payment_declarations WHERE status = ? ORDER BY created_at DESC LIMIT 300');
        $stmt->execute([$status]);
    }
    json_response(['items' => array_map('declaration_view', $stmt->fetchAll())]);
}

function declaration_load_pending(int $id): array
{
    declarations_ensure_table();
    $stmt = db()->prepare('SELECT * FROM payment_declarations WHERE id = ? LIMIT 1');
    $stmt->execute([$id]);
    $d = $stmt->fetch();
    if (!$d) json_error('not_found', 'Déclaration introuvable.', 404);
    if ($d['status'] !== 'pending') json_error('already_reviewed', 'Cette déclaration a déjà été traitée.', 409);
    return $d;
}

function declarations_approve(array $admin, int $id): void
{
    $d = declaration_load_pending($id);
    $p = read_json_body();
    $stmt = db()->prepare('SELECT * FROM users WHERE uid = ? LIMIT 1');
    $stmt->execute([$d['uid']]);
    $old = $stmt->fetch();
    if (!$old) json_error('not_found', 'Adhérent introuvable.', 404);

    $year = (string)$d['year'];
    $cot = member_cotisations_of($old);
    $entry = is_array($cot[$year] ?? null) ? $cot[$year] : [];
    $amount = isset($p['amount']) && $p['amount'] !== '' ? (float)$p['amount'] : ($d['amount'] !== null ? (float)$d['amount'] : null);
    $entry = array_merge($entry, array_filter([
        'paid'       => true,
        'paidAt'     => $d['paid_at'] ? gmdate('c', (int)strtotime($d['paid_at'] . ' 12:00:00 UTC')) : gmdate('c'),
        'amount'     => $amount,
        'method'     => $d['method'],
        'reference'  => $d['reference'],
        'receivedBy' => trim((string)($p['receivedBy'] ?? '')) ?: ((string)($admin['display_name'] ?? '') ?: null),
    ], fn($v) => $v !== null && $v !== ''));
    $cot[$year] = $entry;
    $patch = receipts_assign_numbers($old, ['cotisations' => $cot]);
    db()->prepare('UPDATE users SET cotisations = ? WHERE uid = ?')
        ->execute([json_encode($patch['cotisations'], JSON_UNESCAPED_UNICODE), $d['uid']]);
    $stmt->execute([$d['uid']]);
    $fresh = $stmt->fetch();
    member_audit_on_update($admin, $old, $fresh);

    db()->prepare("UPDATE payment_declarations SET status = 'approved', reviewed_by = ?, reviewed_name = ?, reviewed_at = ? WHERE id = ?")
        ->execute([$admin['uid'], (string)($admin['display_name'] ?? ''), gmdate('Y-m-d H:i:s'), $id]);

    $emailSent = send_cotisation_receipt($fresh, (int)$year);
    create_notification((string)$d['uid'], [
        'type'     => 'payment_declaration',
        'title'    => "Cotisation $year validée",
        'body'     => 'Votre paiement a été confirmé. Votre reçu est disponible dans Mon profil.',
        'link'     => '/espace-adherents?tab=settings',
        'icon'     => 'bell',
        'priority' => 'normal',
        'data'     => ['year' => (int)$year],
    ]);
    json_response(['ok' => true, 'emailSent' => $emailSent, 'user' => user_profile_view($fresh)]);
}

function declarations_reject(array $admin, int $id): void
{
    $d = declaration_load_pending($id);
    $p = read_json_body();
    $reason = mb_substr(trim((string)($p['reason'] ?? '')), 0, 500);
    db()->prepare("UPDATE payment_declarations SET status = 'rejected', reviewed_by = ?, reviewed_name = ?, reviewed_at = ?, review_note = ? WHERE id = ?")
        ->execute([$admin['uid'], (string)($admin['display_name'] ?? ''), gmdate('Y-m-d H:i:s'), $reason ?: null, $id]);

    $stmt = db()->prepare('SELECT * FROM users WHERE uid = ? LIMIT 1');
    $stmt->execute([$d['uid']]);
    $member = $stmt->fetch();
    $year = (int)$d['year'];
    if ($member) {
        member_audit_log($admin, (string)$d['uid'], 'declaration_rejected', [
            'memberName' => (string)($member['display_name'] ?? ''), 'year' => (string)$year, 'reason' => $reason,
        ]);
        create_notification((string)$d['uid'], [
            'type'     => 'payment_declaration',
            'title'    => "Paiement $year non confirmé",
            'body'     => $reason !== '' ? "Motif : $reason" : "Le trésorier n'a pas pu rapprocher votre paiement. Merci de le contacter.",
            'link'     => '/espace-adherents?tab=settings',
            'icon'     => 'bell',
            'priority' => 'high',
            'data'     => ['year' => $year],
        ]);
        $h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
        $name = (string)($member['display_name'] ?? '');
        send_mail((string)$member['email'], $name, "AAJ — Paiement de cotisation $year non confirmé",
            '<p>Bonjour ' . $h($name) . ',</p>'
            . "<p>Le trésorier n'a pas pu confirmer le paiement de votre cotisation <strong>$year</strong> que vous avez déclaré.</p>"
            . ($reason !== '' ? '<p><strong>Motif :</strong> ' . $h($reason) . '</p>' : '')
            . '<p>Vous pouvez faire une nouvelle déclaration depuis votre espace adhérent, ou contacter le trésorier :</p>'
            . cotisation_payment_contacts_html()
            . "<p>L'équipe AAJ</p>");
    }
    json_response(['ok' => true]);
}
