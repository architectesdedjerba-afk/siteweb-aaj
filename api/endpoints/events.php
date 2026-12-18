<?php
declare(strict_types=1);

require_once __DIR__ . '/../lib/rate_limit.php';

/**
 * /api/events — évènements & formations.
 *
 *   GET    /api/events                       (public) évènements ouverts / à venir
 *   GET    /api/events/mine                  (adhérent) mes inscriptions
 *   POST   /api/events/{id}/signup           (public ou adhérent) { fullName, email, phone, pay: card|onsite }
 *   DELETE /api/events/{id}/signup           (adhérent) annuler son inscription non payée
 *   --- gestion (events_manage) ---
 *   GET    /api/events/admin                 tous les évènements + compteurs
 *   POST   /api/events/admin                 créer
 *   PUT    /api/events/admin/{id}            modifier
 *   DELETE /api/events/admin/{id}            supprimer (sans inscription)
 *   GET    /api/events/admin/{id}/signups    inscrits
 *   POST   /api/events/admin/{id}/signups    inscrire quelqu'un { fullName, email, phone, price? }
 *   POST   /api/events/admin/signups/{sid}/{paid|unpaid|cancel|checkin|uncheckin}
 */
function handle_events(string $method, array $rest): void
{
    events_ensure_tables();
    $a = $rest[0] ?? '';
    $u = current_user();

    if ($a === '' && $method === 'GET') { events_public_list($u); return; }
    if ($a === 'mine' && $method === 'GET') { events_mine(require_auth()); return; }

    if ($a === 'admin') {
        $u = require_auth();
        if (!event_can_manage($u)) json_error('forbidden', 'Permission requise : events_manage', 403);
        $b = $rest[1] ?? '';
        if ($b === '' && $method === 'GET') { events_admin_list(); return; }
        if ($b === '' && $method === 'POST') { events_admin_save($u, null); return; }
        if ($b === 'signups' && isset($rest[2], $rest[3]) && $method === 'POST') { events_admin_signup_action($u, (int)$rest[2], (string)$rest[3]); return; }
        if ($b !== '' && !isset($rest[2]) && $method === 'PUT') { events_admin_save($u, $b); return; }
        if ($b !== '' && !isset($rest[2]) && $method === 'DELETE') { events_admin_delete($b); return; }
        if ($b !== '' && ($rest[2] ?? '') === 'signups' && $method === 'GET') { events_admin_signups($b); return; }
        if ($b !== '' && ($rest[2] ?? '') === 'signups' && $method === 'POST') { events_admin_add_signup($b); return; }
    }

    if ($a !== '' && ($rest[1] ?? '') === 'signup') {
        if ($method === 'POST') { events_signup($u, $a); return; }
        if ($method === 'DELETE') { events_cancel_own(require_auth(), $a); return; }
    }
    json_error('not_found', 'Endpoint events inconnu.', 404);
}

function events_is_member(?array $u): bool
{
    return $u && !is_partner_account($u) && ($u['status'] ?? '') === 'active';
}

function events_public_list(?array $u): void
{
    $rows = db()->query(
        "SELECT * FROM events WHERE status IN ('open','closed')
            AND starts_at > (UTC_TIMESTAMP() - INTERVAL 1 DAY) ORDER BY starts_at ASC LIMIT 100"
    )->fetchAll();
    $mine = [];
    if ($u) {
        $stmt = db()->prepare("SELECT * FROM event_signups WHERE uid = ? AND status <> 'cancelled'");
        $stmt->execute([$u['uid']]);
        foreach ($stmt->fetchAll() as $s) $mine[$s['event_id']] = event_signup_view($s);
    }
    $items = [];
    foreach ($rows as $e) {
        $v = event_view($e);
        // Visiteurs : seulement les évènements ouverts au public.
        if (!events_is_member($u) && $v['pricePublic'] === null) continue;
        $v['mySignup'] = $mine[$e['id']] ?? null;
        $items[] = $v;
    }
    json_response([
        'items'    => $items,
        'isMember' => events_is_member($u),
        'cardPayment' => clictopay_available() && (clictopay_config()['mode'] === 'prod' || ($u && is_admin($u))),
    ]);
}

function events_mine(array $u): void
{
    $stmt = db()->prepare(
        'SELECT s.*, e.title, e.starts_at, e.location FROM event_signups s JOIN events e ON e.id = s.event_id
          WHERE s.uid = ? ORDER BY e.starts_at DESC LIMIT 50'
    );
    $stmt->execute([$u['uid']]);
    $items = [];
    foreach ($stmt->fetchAll() as $s) {
        $items[] = event_signup_view($s) + ['eventTitle' => $s['title'], 'eventStartsAt' => event_iso($s['starts_at']), 'eventLocation' => $s['location']];
    }
    json_response(['items' => $items]);
}

function events_signup(?array $u, string $id): void
{
    $e = event_load($id);
    if (!$e) json_error('not_found', 'Évènement introuvable.', 404);
    if (!event_registration_open($e)) json_error('closed', 'Les inscriptions sont fermées pour cet évènement.', 400);
    $member = events_is_member($u);
    if (!$member) {
        rate_limit_check('event_signup', rate_limit_client_ip(), 10, 3600, 'Trop d\'inscriptions depuis cette connexion : réessayez plus tard.');
        if ($e['price_public'] === null) json_error('members_only', 'Évènement réservé aux adhérents : connectez-vous.', 403);
    }
    $p = read_json_body();
    if ($member) {
        $name = trim((string)($u['display_name'] ?? '')) ?: trim(($u['first_name'] ?? '') . ' ' . ($u['last_name'] ?? ''));
        $email = (string)$u['email'];
        $phone = mb_substr(trim((string)($p['phone'] ?? ($u['mobile'] ?? ''))), 0, 40);
        $price = (float)$e['price_member'];
    } else {
        $name = mb_substr(trim((string)($p['fullName'] ?? '')), 0, 200);
        $email = mb_strtolower(trim((string)($p['email'] ?? '')));
        $phone = mb_substr(trim((string)($p['phone'] ?? '')), 0, 40);
        $price = (float)$e['price_public'];
        if (mb_strlen($name) < 3) json_error('invalid_input', 'Nom complet requis.', 400);
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) json_error('invalid_input', 'Adresse e-mail invalide.', 400);
    }
    $pay = (string)($p['pay'] ?? 'onsite');
    $cardOk = clictopay_available() && (clictopay_config()['mode'] === 'prod' || ($u && is_admin($u)));
    if ($price > 0 && $pay === 'card' && !$cardOk) json_error('unavailable', "Le paiement par carte n'est pas disponible.", 400);
    if ($price > 0 && $pay !== 'card' && !(bool)$e['allow_onsite']) json_error('card_only', 'Cet évènement se règle uniquement par carte.', 400);

    $lock = 'aaj_event_' . $id;
    db()->query("SELECT GET_LOCK(" . db()->quote($lock) . ", 5)");
    try {
        $stmt = db()->prepare('SELECT * FROM event_signups WHERE event_id = ? AND email = ? LIMIT 1');
        $stmt->execute([$id, $email]);
        $existing = $stmt->fetch();
        if ($existing && $existing['status'] !== 'cancelled') {
            // Déjà inscrit et pas encore payé par carte : on relance le paiement.
            if (!($existing['status'] === 'pending' && $pay === 'card')) {
                json_error('already', 'Vous êtes déjà inscrit(e) à cet évènement.', 409);
            }
            $sid = (int)$existing['id'];
        } else {
            if ($e['capacity'] !== null && event_taken($id) >= (int)$e['capacity']) {
                json_error('full', 'Plus aucune place disponible.', 409);
            }
            $status = $price > 0 ? 'pending' : 'free';
            if ($existing) {
                db()->prepare(
                    "UPDATE event_signups SET uid = ?, full_name = ?, phone = ?, price = ?, status = ?, pay_method = ?,
                        payment_ref = NULL, receipt_no = NULL, paid_at = NULL, checked_in_at = NULL, created_at = UTC_TIMESTAMP() WHERE id = ?"
                )->execute([$member ? $u['uid'] : '', $name, $phone ?: null, $price, $status, $price > 0 ? ($pay === 'card' ? 'carte' : 'sur_place') : null, $existing['id']]);
                $sid = (int)$existing['id'];
            } else {
                db()->prepare(
                    'INSERT INTO event_signups (event_id, uid, full_name, email, phone, price, status, pay_method, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())'
                )->execute([$id, $member ? $u['uid'] : '', $name, $email, $phone ?: null, $price, $status,
                    $price > 0 ? ($pay === 'card' ? 'carte' : 'sur_place') : null]);
                $sid = (int)db()->lastInsertId();
            }
            if (!$member) rate_limit_record('event_signup', rate_limit_client_ip());
        }
    } finally {
        db()->query("SELECT RELEASE_LOCK(" . db()->quote($lock) . ")");
    }

    $stmt = db()->prepare('SELECT * FROM event_signups WHERE id = ?');
    $stmt->execute([$sid]);
    $s = $stmt->fetch();
    if ($price > 0 && $pay === 'card') {
        $r = online_payment_start([
            'uid' => $member ? (string)$u['uid'] : '', 'kind' => 'event', 'ref' => (string)$sid,
            'year' => (int)gmdate('Y', (int)strtotime($e['starts_at'] . ' UTC')), 'amount' => $price,
            'payer_name' => $name, 'payer_email' => $email,
            'description' => mb_substr('AAJ - ' . $e['title'] . ' - ' . $name, 0, 99),
        ]);
        json_response(['signup' => event_signup_view($s), 'formUrl' => $r['formUrl']]);
    }
    event_send_confirmation($s);
    try {
        $managers = [];
        foreach (db()->query("SELECT * FROM users WHERE status = 'active'")->fetchAll() as $row) {
            if (event_can_manage($row)) $managers[] = (string)$row['uid'];
        }
        push_notifications_to_users($managers, [
            'type' => 'event', 'title' => 'Inscription : ' . $e['title'], 'body' => $name . ($price > 0 ? ' — à régler sur place' : ''),
            'link' => '/espace-adherents?tab=admin-events', 'icon' => 'bell', 'priority' => 'low', 'data' => ['eventId' => $id],
        ]);
    } catch (Throwable $ex) {
        error_log('[events] notify: ' . $ex->getMessage());
    }
    json_response(['signup' => event_signup_view($s)]);
}

function events_cancel_own(array $u, string $id): void
{
    $stmt = db()->prepare("SELECT * FROM event_signups WHERE event_id = ? AND uid = ? AND status <> 'cancelled' LIMIT 1");
    $stmt->execute([$id, $u['uid']]);
    $s = $stmt->fetch();
    if (!$s) json_error('not_found', 'Inscription introuvable.', 404);
    if ($s['status'] === 'paid') json_error('paid', 'Inscription déjà payée : contactez l\'association pour l\'annuler.', 400);
    db()->prepare("UPDATE event_signups SET status = 'cancelled' WHERE id = ?")->execute([$s['id']]);
    json_response(['ok' => true]);
}

/* ---------------------------------------------------------------- gestion */

function events_admin_list(): void
{
    $rows = db()->query('SELECT * FROM events ORDER BY starts_at DESC LIMIT 300')->fetchAll();
    json_response(['items' => array_map(fn($e) => event_view($e, true), $rows)]);
}

function events_parse_dt($v, bool $required = false): ?string
{
    $v = trim((string)$v);
    if ($v === '') {
        if ($required) json_error('invalid_input', 'Date de début requise.', 400);
        return null;
    }
    $ts = strtotime($v);
    if (!$ts) json_error('invalid_input', 'Date invalide.', 400);
    return gmdate('Y-m-d H:i:s', $ts);
}

function events_admin_save(array $u, ?string $id): void
{
    $p = read_json_body();
    $title = mb_substr(trim((string)($p['title'] ?? '')), 0, 300);
    if (mb_strlen($title) < 3) json_error('invalid_input', 'Titre requis.', 400);
    $status = (string)($p['status'] ?? 'draft');
    if (!in_array($status, EVENT_STATUSES, true)) json_error('invalid_input', 'Statut invalide.', 400);
    $starts = events_parse_dt($p['startsAt'] ?? '', true);
    $ends = events_parse_dt($p['endsAt'] ?? '');
    $deadline = events_parse_dt($p['deadline'] ?? '');
    $cap = isset($p['capacity']) && $p['capacity'] !== '' && $p['capacity'] !== null ? max(1, (int)$p['capacity']) : null;
    $pm = max(0, round((float)($p['priceMember'] ?? 0), 3));
    $pp = isset($p['pricePublic']) && $p['pricePublic'] !== '' && $p['pricePublic'] !== null ? max(0, round((float)$p['pricePublic'], 3)) : null;
    $vals = [
        $title, mb_substr(trim((string)($p['description'] ?? '')), 0, 20000) ?: null,
        mb_substr(trim((string)($p['location'] ?? '')), 0, 300) ?: null,
        $starts, $ends, $deadline, $cap, $pm, $pp, !empty($p['allowOnsite']) ? 1 : 0, $status,
        mb_substr(trim((string)($p['imageUrl'] ?? '')), 0, 2000) ?: null,
    ];
    if ($id === null) {
        $id = bin2hex(random_bytes(8));
        db()->prepare(
            'INSERT INTO events (title, description, location, starts_at, ends_at, deadline, capacity, price_member, price_public,
                allow_onsite, status, image_url, id, created_by, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())'
        )->execute(array_merge($vals, [$id, $u['uid']]));
    } else {
        if (!event_load($id)) json_error('not_found', 'Évènement introuvable.', 404);
        db()->prepare(
            'UPDATE events SET title = ?, description = ?, location = ?, starts_at = ?, ends_at = ?, deadline = ?, capacity = ?,
                price_member = ?, price_public = ?, allow_onsite = ?, status = ?, image_url = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?'
        )->execute(array_merge($vals, [$id]));
    }
    json_response(['item' => event_view(event_load($id), true)]);
}

function events_admin_delete(string $id): void
{
    if (event_taken($id) > 0) json_error('has_signups', 'Des inscriptions existent : annulez l\'évènement plutôt que de le supprimer.', 409);
    db()->prepare("DELETE FROM event_signups WHERE event_id = ? AND status = 'cancelled'")->execute([$id]);
    db()->prepare('DELETE FROM events WHERE id = ?')->execute([$id]);
    json_response(['ok' => true]);
}

function events_admin_signups(string $id): void
{
    $stmt = db()->prepare('SELECT * FROM event_signups WHERE event_id = ? ORDER BY created_at ASC');
    $stmt->execute([$id]);
    json_response(['items' => array_map('event_signup_view', $stmt->fetchAll())]);
}

function events_admin_add_signup(string $id): void
{
    $e = event_load($id);
    if (!$e) json_error('not_found', 'Évènement introuvable.', 404);
    $p = read_json_body();
    $name = mb_substr(trim((string)($p['fullName'] ?? '')), 0, 200);
    $email = mb_strtolower(trim((string)($p['email'] ?? '')));
    if (mb_strlen($name) < 3 || !filter_var($email, FILTER_VALIDATE_EMAIL)) json_error('invalid_input', 'Nom et e-mail valides requis.', 400);
    $uid = '';
    $stmt = db()->prepare('SELECT uid FROM users WHERE LOWER(email) = ? LIMIT 1');
    $stmt->execute([$email]);
    if ($r = $stmt->fetchColumn()) $uid = (string)$r;
    $price = isset($p['price']) && $p['price'] !== '' ? max(0, (float)$p['price']) : (float)($uid !== '' ? $e['price_member'] : ($e['price_public'] ?? $e['price_member']));
    try {
        db()->prepare(
            'INSERT INTO event_signups (event_id, uid, full_name, email, phone, price, status, pay_method, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())'
        )->execute([$id, $uid, $name, $email, mb_substr(trim((string)($p['phone'] ?? '')), 0, 40) ?: null, $price,
            $price > 0 ? 'pending' : 'free', $price > 0 ? 'sur_place' : null]);
    } catch (PDOException $ex) {
        json_error('already', 'Cette personne est déjà inscrite.', 409);
    }
    events_admin_signups($id);
}

function events_admin_signup_action(array $u, int $sid, string $action): void
{
    $stmt = db()->prepare('SELECT * FROM event_signups WHERE id = ? LIMIT 1');
    $stmt->execute([$sid]);
    $s = $stmt->fetch();
    if (!$s) json_error('not_found', 'Inscription introuvable.', 404);
    $p = read_json_body();
    switch ($action) {
        case 'paid':
            $method = in_array($p['method'] ?? '', ['especes', 'virement', 'cheque', 'carte', 'autre'], true) ? $p['method'] : 'especes';
            $ref = mb_substr(trim((string)($p['reference'] ?? '')), 0, 100);
            $by = (string)($u['display_name'] ?? '');
            event_signup_set_paid($sid, $method, $ref !== '' ? ($by !== '' ? "$ref — $by" : $ref) : $by);
            $stmt->execute([$sid]);
            event_send_confirmation($stmt->fetch());
            break;
        case 'unpaid':
            db()->prepare("UPDATE event_signups SET status = IF(price > 0, 'pending', 'free'), receipt_no = NULL, paid_at = NULL, payment_ref = NULL WHERE id = ?")->execute([$sid]);
            break;
        case 'cancel':
            db()->prepare("UPDATE event_signups SET status = 'cancelled' WHERE id = ?")->execute([$sid]);
            break;
        case 'checkin':
            db()->prepare('UPDATE event_signups SET checked_in_at = UTC_TIMESTAMP() WHERE id = ?')->execute([$sid]);
            break;
        case 'uncheckin':
            db()->prepare('UPDATE event_signups SET checked_in_at = NULL WHERE id = ?')->execute([$sid]);
            break;
        default:
            json_error('not_found', 'Action inconnue.', 404);
    }
    $stmt->execute([$sid]);
    json_response(['item' => event_signup_view($stmt->fetch())]);
}
