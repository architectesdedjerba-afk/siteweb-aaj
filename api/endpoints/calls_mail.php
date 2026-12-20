<?php
declare(strict_types=1);

/**
 * /api/calls-mail — envoi groupé d'un ou plusieurs appels à candidatures
 * par email aux adhérents choisis par le gestionnaire.
 *
 *   GET  /api/calls-mail/recipients
 *        → { members: [{ uid, name, email, category, optedOut }] }
 *          Adhérents actifs autorisés à consulter les appels.
 *
 *   POST /api/calls-mail/send
 *        { callIds: string[], uids: string[], subject, message, test?: bool }
 *        → { ok: true, queued, skipped }
 *          Un seul email par adhérent, qui reprend le message personnalisé
 *          puis une fiche par appel. Avec test = true, l'email part
 *          uniquement à l'expéditeur.
 *
 * Dans l'objet et le message, {prenom} et {nom} sont remplacés pour chaque
 * destinataire. Les emails passent par la file (email_queue).
 */

const CALLS_MAIL_MAX_CALLS = 20;
const CALLS_MAIL_MAX_RECIPIENTS = 3000;

function handle_calls_mail(string $method, array $rest): void
{
    $action = $rest[0] ?? '';
    if ($method === 'GET' && $action === 'recipients') { calls_mail_recipients(); return; }
    if ($method === 'POST' && $action === 'send') { calls_mail_send(); return; }
    json_error('not_found', 'Endpoint inconnu.', 404);
}

function calls_mail_require_manager(): array
{
    $user = require_auth();
    if (!calls_can_manage($user)) json_error('forbidden', 'Réservé aux gestionnaires des appels.', 403);
    return $user;
}

/**
 * Adhérents pouvant recevoir un appel : actifs, avec la permission
 * calls_view. Indexés par uid.
 * @return array<string, array{uid: string, name: string, firstName: string, lastName: string, email: string, category: string}>
 */
function calls_mail_eligible(): array
{
    $uids = [];
    foreach (calls_users_with_permission('calls_view') as $u) $uids[] = (string)$u['uid'];
    $uids = array_values(array_unique($uids));
    if (!$uids) return [];
    $out = [];
    foreach (array_chunk($uids, 500) as $chunk) {
        $in = implode(',', array_fill(0, count($chunk), '?'));
        $stmt = db()->prepare(
            "SELECT uid, email, display_name, first_name, last_name, category, member_type
               FROM users WHERE uid IN ($in)"
        );
        $stmt->execute($chunk);
        foreach ($stmt->fetchAll() as $r) {
            $email = strtolower(trim((string)($r['email'] ?? '')));
            if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) continue;
            $first = trim((string)($r['first_name'] ?? ''));
            $last = trim((string)($r['last_name'] ?? ''));
            $name = trim($first . ' ' . $last) ?: trim((string)($r['display_name'] ?? '')) ?: $email;
            $category = trim((string)($r['category'] ?? '')) ?: trim((string)($r['member_type'] ?? ''));
            $out[(string)$r['uid']] = [
                'uid'       => (string)$r['uid'],
                'name'      => $name,
                'firstName' => $first ?: trim((string)($r['display_name'] ?? '')),
                'lastName'  => $last,
                'email'     => $email,
                'category'  => $category,
            ];
        }
    }
    return $out;
}

function calls_mail_recipients(): void
{
    calls_mail_require_manager();
    $members = [];
    foreach (calls_mail_eligible() as $m) {
        $members[] = [
            'uid'      => $m['uid'],
            'name'     => $m['name'],
            'email'    => $m['email'],
            'category' => $m['category'],
            'optedOut' => !notification_email_opted_in($m['uid'], 'call'),
        ];
    }
    usort($members, fn($a, $b) => strcasecmp($a['name'], $b['name']));
    json_response(['members' => $members]);
}

function calls_mail_esc(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
}

/** Rend cliquables les adresses http(s) d'un texte déjà échappé. */
function calls_mail_autolink(string $escaped): string
{
    return preg_replace_callback('~https?://[^\s<>"\']+~u', function ($x) {
        $url = rtrim($x[0], '.,;:!?)');
        $tail = substr($x[0], strlen($url));
        return '<a href="' . $url . '" style="color:#1e40af">' . $url . '</a>' . $tail;
    }, $escaped) ?? $escaped;
}

/** Remplace {prenom} / {nom} (insensible à la casse, accents tolérés). */
function calls_mail_personalize(string $text, array $m): string
{
    return preg_replace_callback('/\{\s*(pr[ée]nom|nom|name)\s*\}/iu', function ($x) use ($m) {
        $k = mb_strtolower($x[1]);
        if ($k === 'nom') return $m['lastName'] !== '' ? $m['lastName'] : $m['name'];
        if ($k === 'name') return $m['name'];
        return $m['firstName'] !== '' ? $m['firstName'] : $m['name'];
    }, $text) ?? $text;
}

/** Fiche HTML d'un appel dans l'email. */
function calls_mail_call_block(array $c): string
{
    $url = calls_site_url('/espace-adherents?tab=calls&open=' . rawurlencode((string)$c['id']));
    $rows = [];
    if (!empty($c['category']))  $rows[] = ['Catégorie', (string)$c['category']];
    if (!empty($c['organizer'])) $rows[] = ['Organisateur', (string)$c['organizer']];
    if (!empty($c['location']))  $rows[] = ['Lieu', (string)$c['location']];
    $rows[] = ['Date limite', calls_format_date($c['deadline'] ?? null)];

    $summary = trim((string)($c['description'] ?? ''));
    if (mb_strlen($summary) > 700) $summary = rtrim(mb_substr($summary, 0, 700)) . '…';

    $h = "<div style='border:1px solid #e2e8f0;border-radius:6px;padding:16px 18px;margin:18px 0;background:#ffffff'>";
    $h .= "<p style='margin:0 0 10px;font-size:16px;font-weight:bold;color:#0f172a'>" . calls_mail_esc((string)$c['title']) . "</p>";
    $h .= "<table style='border-collapse:collapse;font-size:13px;color:#334155'>";
    foreach ($rows as [$k, $v]) {
        $h .= "<tr><td style='padding:2px 12px 2px 0;color:#64748b;white-space:nowrap'>" . calls_mail_esc($k)
            . "</td><td style='padding:2px 0'><strong>" . calls_mail_esc($v) . "</strong></td></tr>";
    }
    $h .= "</table>";
    if ($summary !== '') {
        $h .= "<p style='font-size:13px;line-height:1.55;color:#334155;margin:12px 0 0'>" . nl2br(calls_mail_esc($summary)) . "</p>";
    }
    $files = calls_decode_attachments($c);
    if ($files) {
        $h .= "<p style='font-size:12px;color:#64748b;margin:12px 0 4px'>Pièces jointes :</p><ul style='margin:0;padding-left:18px;font-size:12px'>";
        foreach ($files as $f) {
            $fu = calls_site_url('/api/files/' . rawurlencode($f['fileId']));
            $h .= "<li><a href=\"" . calls_mail_esc($fu) . "\">" . calls_mail_esc($f['fileName'] ?: 'Document') . "</a></li>";
        }
        $h .= "</ul>";
    }
    $h .= "<p style='margin:14px 0 0'><a href=\"" . calls_mail_esc($url) . "\" style='display:inline-block;background:#0f172a;color:#ffffff;"
        . "text-decoration:none;padding:9px 16px;border-radius:4px;font-size:12px;font-weight:bold'>Consulter l'appel et candidater</a></p>";
    if (!empty($c['external_link'])) {
        $h .= "<p style='font-size:12px;margin:8px 0 0'><a href=\"" . calls_mail_esc((string)$c['external_link']) . "\">Lien externe</a></p>";
    }
    $h .= "</div>";
    return $h;
}

function calls_mail_send(): void
{
    $user = calls_mail_require_manager();
    $body = read_json_body();

    $callIds = array_values(array_unique(array_filter(array_map('strval', (array)($body['callIds'] ?? [])))));
    $callIds = array_slice($callIds, 0, CALLS_MAIL_MAX_CALLS);
    if (!$callIds) json_error('invalid_input', 'Sélectionnez au moins un appel.', 400);

    $subject = trim((string)($body['subject'] ?? ''));
    $message = trim((string)($body['message'] ?? ''));
    if ($subject === '') json_error('invalid_input', "L'objet de l'email est obligatoire.", 400);
    if (mb_strlen($subject) > 300) $subject = mb_substr($subject, 0, 300);
    if (mb_strlen($message) > 20000) $message = mb_substr($message, 0, 20000);

    // Appels, dans l'ordre choisi ; les brouillons ne partent pas.
    $in = implode(',', array_fill(0, count($callIds), '?'));
    $stmt = db()->prepare("SELECT * FROM calls WHERE id IN ($in)");
    $stmt->execute($callIds);
    $byId = [];
    foreach ($stmt->fetchAll() as $r) $byId[(string)$r['id']] = $r;
    $calls = [];
    foreach ($callIds as $id) {
        if (isset($byId[$id]) && ($byId[$id]['status'] ?? '') !== 'draft') $calls[] = $byId[$id];
    }
    if (!$calls) json_error('invalid_input', 'Aucun appel publié dans la sélection.', 400);

    $blocks = implode('', array_map('calls_mail_call_block', $calls));

    $test = !empty($body['test']);
    if ($test) {
        $first = trim((string)($user['first_name'] ?? ''));
        $recipients = [[
            'uid'       => (string)$user['uid'],
            'name'      => trim($first . ' ' . (string)($user['last_name'] ?? '')) ?: (string)($user['display_name'] ?? ''),
            'firstName' => $first ?: (string)($user['display_name'] ?? ''),
            'lastName'  => (string)($user['last_name'] ?? ''),
            'email'     => strtolower(trim((string)($user['email'] ?? ''))),
        ]];
    } else {
        $wanted = array_values(array_unique(array_filter(array_map('strval', (array)($body['uids'] ?? [])))));
        if (!$wanted) json_error('invalid_input', 'Sélectionnez au moins un destinataire.', 400);
        if (count($wanted) > CALLS_MAIL_MAX_RECIPIENTS) json_error('invalid_input', 'Trop de destinataires.', 400);
        $eligible = calls_mail_eligible();
        $recipients = [];
        foreach ($wanted as $uid) {
            if (isset($eligible[$uid])) $recipients[] = $eligible[$uid];
        }
    }

    $queued = 0;
    $skipped = 0;
    $seen = [];
    foreach ($recipients as $m) {
        if ($m['email'] === '' || isset($seen[$m['email']])) { $skipped++; continue; }
        $seen[$m['email']] = true;
        $msgHtml = $message !== '' ? nl2br(calls_mail_autolink(calls_mail_esc(calls_mail_personalize($message, $m)))) : '';
        $html = "<div style='font-family:Arial,Helvetica,sans-serif;color:#0f172a;max-width:640px'>"
            . ($test ? "<p style='background:#fef3c7;color:#92400e;padding:8px 12px;border-radius:4px;font-size:12px'>"
                . "Email de test — seul vous l'avez reçu.</p>" : '')
            . ($msgHtml !== '' ? "<div style='font-size:14px;line-height:1.6'>" . $msgHtml . "</div>" : '')
            . $blocks
            . "<p style='color:#94a3b8;font-size:11px;margin-top:24px'>Association des Architectes de Jerba — "
            . "Les appels sont aussi disponibles dans votre espace adhérent.</p>"
            . "</div>";
        $subj = ($test ? '[TEST] ' : '') . calls_mail_personalize($subject, $m);
        if (email_queue_add($m['email'], $m['name'], $subj, $html, 'call_mailing')) $queued++;
        else $skipped++;
    }

    json_response(['ok' => true, 'queued' => $queued, 'skipped' => $skipped, 'calls' => count($calls)]);
}
