<?php
declare(strict_types=1);

/**
 * /api/members — compléments à « Gérer adhésions » (members_manage requis) :
 *
 *   GET  /api/members/audit?uid=&limit=     journal des modifications
 *   GET  /api/members/reminders?year=       dernières relances par adhérent
 *   POST /api/members/receipt  {uid, year}  envoie le reçu de cotisation par e-mail
 */

function handle_members(string $method, array $rest): void
{
    $u = require_auth();
    if (!is_admin($u) && !user_has_permission($u, 'members_manage')) {
        json_error('forbidden', 'Permission requise : members_manage', 403);
    }
    $action = $rest[0] ?? '';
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
