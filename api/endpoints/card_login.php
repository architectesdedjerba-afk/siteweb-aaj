<?php
declare(strict_types=1);

/**
 * /api/auth/card/* — connexion par carte adhérent.
 *
 * PC (navigateur qui veut se connecter) — authentifié par `X-Card-Login: <pcSecret>` :
 *   POST /auth/card/start                → crée la demande, renvoie id + secrets du QR
 *   GET  /auth/card/status?id=…          → état ; quand validée, pose le cookie de session
 *   POST /auth/card/cancel               → annule
 *
 * Téléphone — authentifié par `X-Card-Phone: <phoneSecret>` après le scan :
 *   POST /auth/card/claim                → { id, token } du QR → appareil demandeur + consignes
 *   POST /auth/card/pair                 → { id, pairCode } : code à 2 chiffres lu sur le PC
 *   POST /auth/card/verify               → multipart : pairCode, frames[], steps (JSON)
 *   GET  /auth/card/phone-status?id=…    → état (attente de validation admin)
 *   POST /auth/card/retry  { id }         → refaire la capture (X-Card-Phone)
 *   POST /auth/card/app-approve { id, pairCode } → autoriser l'ordinateur depuis l'application (sans carte)
 *   GET  /auth/card/app-state             → l'application peut-elle autoriser sans carte ?
 *
 * Admin (permission members_manage) :
 *   GET  /auth/card/admin/requests?status=review|all
 *   GET  /auth/card/admin/frame/{id}/{n}
 *   POST /auth/card/admin/requests/{id}/decision   { decision: approve|reject, matricule? }
 *   GET  /auth/card/admin/members?q=…
 *   POST /auth/card/admin/card            { uid, action: revoke|restore|logout|validity, validity? }
 *   POST /auth/card/admin/template/analyze { mode: corners|layout, image } → analyse du modèle de carte
 *
 * Super-admin (écran Paramètres) :
 *   GET  /auth/card/admin/settings        → état (la clé n'est jamais renvoyée)
 *   POST /auth/card/admin/settings        { apiKey?, clearKey?, model?, enabled?, requireForMembers? }
 *   POST /auth/card/admin/settings/test   → appel test à Gemini
 */

function handle_card_login(string $method, array $rest): void
{
    $cfg = card_login_config();
    $sub = $rest[0] ?? '';

    if ($sub === 'config' && $method === 'GET') {
        json_response([
            'enabled'           => $cfg['enabled'],
            'requiredForMembers'=> $cfg['enabled'] && $cfg['require_for_members'],
            // Computer sessions follow the site rule: 30 min of inactivity.
            'sessionIdleMinutes'=> (int)round(session_web_idle_seconds() / 60),
        ]);
    }

    if ($sub === 'admin') {
        card_admin_route($method, array_slice($rest, 1));
        return;
    }

    if (!$cfg['enabled']) {
        json_error('card_login_disabled', 'La connexion par carte n\'est pas activée.', 403);
    }

    if ($sub === 'start' && $method === 'POST') { card_start(); return; }
    if ($sub === 'status' && $method === 'GET') { card_status(); return; }
    if ($sub === 'cancel' && $method === 'POST') { card_cancel(); return; }
    if ($sub === 'claim' && $method === 'POST') { card_claim(); return; }
    if ($sub === 'pair' && $method === 'POST') { card_pair(); return; }
    if ($sub === 'verify' && $method === 'POST') { card_verify(); return; }
    if ($sub === 'phone-status' && $method === 'GET') { card_phone_status(); return; }
    if ($sub === 'release-request' && $method === 'POST') { card_release_request(); return; }
    if ($sub === 'retry' && $method === 'POST') { card_retry(); return; }
    if ($sub === 'app-approve' && $method === 'POST') { card_app_approve(); return; }
    if ($sub === 'app-state' && $method === 'GET') { json_response(card_login_app_approval_state()); }
    if ($sub === 'sessions' && $method === 'GET') { card_sessions_list(); return; }
    if ($sub === 'sessions' && $method === 'POST' && ($rest[1] ?? '') === 'revoke') { card_sessions_revoke(); return; }

    json_error('not_found', 'Endpoint carte inconnu.', 404);
}

// ----------------------------------------------------------------------
// Shared helpers
// ----------------------------------------------------------------------

function card_load(string $id, bool $forUpdate = false): ?array
{
    if ($id === '' || !preg_match('/^[A-Za-z0-9]{10,32}$/', $id)) return null;
    $stmt = db()->prepare('SELECT * FROM card_login_requests WHERE id = ? LIMIT 1' . ($forUpdate ? ' FOR UPDATE' : ''));
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) return null;

    // Lazy expiry.
    $now = time();
    $status = (string)$row['status'];
    $expired = ($status === 'pending' && strtotime($row['scan_expires_at'] . ' UTC') < $now)
        || (in_array($status, ['scanned', 'analyzing', 'review', 'approved'], true) && strtotime($row['expires_at'] . ' UTC') < $now);
    if ($expired) {
        db()->prepare("UPDATE card_login_requests SET status = 'expired' WHERE id = ?")->execute([$id]);
        $row['status'] = 'expired';
    }
    return $row;
}

function card_require_secret(array $row, string $column, string $header): void
{
    $key = 'HTTP_' . strtoupper(str_replace('-', '_', $header));
    $secret = (string)($_SERVER[$key] ?? '');
    if ($secret === '' || empty($row[$column]) || !hash_equals((string)$row[$column], card_login_hash($secret))) {
        json_error('forbidden', 'Demande de connexion invalide.', 403);
    }
}

function card_status_message(string $status): string
{
    switch ($status) {
        case 'pending':   return 'Scannez le QR code avec votre téléphone.';
        case 'scanned':   return 'QR code scanné. Suivez les instructions sur votre téléphone.';
        case 'analyzing': return 'Vérification de la carte en cours…';
        case 'review':    return 'Vérification par un administrateur en cours. Merci de patienter.';
        case 'approved':  return 'Carte vérifiée. Connexion…';
        case 'consumed':  return 'Connexion effectuée.';
        case 'rejected':  return 'Connexion refusée.';
        case 'cancelled': return 'Demande annulée.';
        case 'expired':   return 'Demande expirée. Recommencez.';
        case 'device_conflict':
            return 'Carte vérifiée, mais votre compte est déjà connecté sur un autre téléphone.';
        case 'release_requested':
            return 'Demande envoyée à l\'administration. Restez sur cet écran : vous serez connecté dès que l\'ancien téléphone sera déconnecté.';
        default:          return '';
    }
}

// ----------------------------------------------------------------------
// PC side
// ----------------------------------------------------------------------

function card_start(): void
{
    $cfg = card_login_config();
    card_login_housekeeping();

    $ip = card_login_client_ip();
    $cnt = db()->prepare(
        'SELECT COUNT(*) FROM card_login_requests
          WHERE pc_ip = ? AND created_at > (UTC_TIMESTAMP() - INTERVAL 1 HOUR)'
    );
    $cnt->execute([$ip]);
    if ((int)$cnt->fetchColumn() >= $cfg['max_starts_per_ip_per_hour']) {
        json_error('rate_limited', 'Trop de tentatives. Réessayez dans un moment.', 429);
    }

    $id = new_id(24);
    $pcSecret = new_token(32);
    $scanToken = new_token(24);
    $pairCode = str_pad((string)random_int(10, 99), 2, '0', STR_PAD_LEFT);
    $now = time();

    db()->prepare(
        'INSERT INTO card_login_requests
            (id, pc_secret_hash, scan_token_hash, pair_code, challenge, status,
             pc_ip, pc_user_agent, created_at, scan_expires_at, expires_at)
         VALUES (?, ?, ?, ?, ?, \'pending\', ?, ?, ?, ?, ?)'
    )->execute([
        $id,
        card_login_hash($pcSecret),
        card_login_hash($scanToken),
        $pairCode,
        json_encode(card_login_new_challenge(), JSON_UNESCAPED_UNICODE),
        $ip,
        card_login_user_agent(),
        gmdate('Y-m-d H:i:s', $now),
        gmdate('Y-m-d H:i:s', $now + $cfg['scan_ttl_seconds']),
        gmdate('Y-m-d H:i:s', $now + $cfg['request_ttl_seconds']),
    ]);

    json_response([
        'id'            => $id,
        'pcSecret'      => $pcSecret,
        'scanToken'     => $scanToken,
        'pairCode'      => $pairCode,
        'scanExpiresAt' => gmdate('c', $now + $cfg['scan_ttl_seconds']),
        'expiresAt'     => gmdate('c', $now + $cfg['request_ttl_seconds']),
    ]);
}

function card_status(): void
{
    $id = (string)($_GET['id'] ?? '');
    $row = card_load($id);
    if (!$row) json_error('not_found', 'Demande introuvable.', 404);
    card_require_secret($row, 'pc_secret_hash', 'X-Card-Login');

    $status = (string)$row['status'];
    $payload = [
        'status'  => $status,
        'message' => card_status_message($status),
    ];
    if ($status === 'rejected') {
        $payload['reason'] = card_public_reason($row);
    }

    if ($status === 'approved' && !empty($row['uid'])) {
        $pdo = db();
        $pdo->beginTransaction();
        try {
            $locked = card_load($id, true);
            if (!$locked || $locked['status'] !== 'approved') {
                $pdo->rollBack();
                json_response(['status' => $locked['status'] ?? 'expired', 'message' => card_status_message($locked['status'] ?? 'expired')]);
            }
            $u = $pdo->prepare('SELECT * FROM users WHERE uid = ? LIMIT 1');
            $u->execute([$locked['uid']]);
            $user = $u->fetch();
            if (!$user || ($user['status'] ?? '') !== 'active' || !empty($user['card_revoked_at'])) {
                $pdo->prepare("UPDATE card_login_requests SET status = 'rejected', decision_reason = 'Compte inactif ou carte désactivée.' WHERE id = ?")
                    ->execute([$id]);
                $pdo->commit();
                json_response(['status' => 'rejected', 'message' => card_status_message('rejected'), 'reason' => 'Compte inactif ou carte désactivée.']);
            }
            // Application : le premier téléphone garde la session. La carte
            // est vérifiée, mais un autre téléphone occupe le compte : on
            // garde la demande pour que le membre puisse demander à
            // l'administration de déconnecter l'ancien téléphone.
            // Re-checking the card from the phone that already holds this
            // member's app session (every 6 months): not a new phone.
            $sameApp = card_login_current_app_session();
            $sameAppAsid = ($sameApp && (string)$sameApp[0]['uid'] === (string)$user['uid']) ? $sameApp[1] : null;
            if ($sameAppAsid === null && auth_app_device_busy($user)) {
                $pdo->prepare("UPDATE card_login_requests SET status = 'device_conflict' WHERE id = ?")
                    ->execute([$id]);
                $pdo->commit();
                json_response([
                    'status'  => 'device_conflict',
                    'message' => card_status_message('device_conflict'),
                ]);
            }
            $pdo->prepare("UPDATE card_login_requests SET status = 'consumed', consumed_at = UTC_TIMESTAMP() WHERE id = ?")
                ->execute([$id]);
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }

        card_login_open_session($user, $sameAppAsid, $row);

        $byApp = ($row['ai_verdict'] ?? '') === 'app';
        create_notification((string)$user['uid'], [
            'type'  => 'system',
            'title' => $byApp ? 'Nouvelle connexion autorisée depuis votre téléphone' : 'Nouvelle connexion avec votre carte',
            'body'  => 'Connexion depuis ' . card_login_describe_device($row['pc_user_agent'])
                     . ' le ' . gmdate('d/m/Y à H:i', time()) . ' (UTC). Si ce n\'est pas vous, prévenez l\'administration.',
            'icon'  => 'shield',
        ]);

        json_response([
            'status'      => 'consumed',
            'message'     => card_status_message('consumed'),
            'user'        => user_profile_view($user),
            'role'        => load_role_for_user($user),
            'sessionIdleMinutes' => (int)round(session_web_idle_seconds() / 60),
        ]);
    }

    json_response($payload);
}

function card_cancel(): void
{
    $body = read_json_body();
    $row = card_load((string)($body['id'] ?? ''));
    if (!$row) json_response(['ok' => true]);
    card_require_secret($row, 'pc_secret_hash', 'X-Card-Login');
    if (in_array($row['status'], ['pending', 'scanned', 'review'], true)) {
        db()->prepare("UPDATE card_login_requests SET status = 'cancelled' WHERE id = ?")->execute([$row['id']]);
        card_login_delete_frames((string)$row['id']);
    }
    json_response(['ok' => true]);
}

/** Durée pendant laquelle l'administration peut traiter une demande de libération. */
const CARD_RELEASE_REQUEST_TTL_SECONDS = 7 * 86400;

/**
 * Téléphone perdu ou changé : le membre, dont la carte vient d'être
 * vérifiée sur le nouveau téléphone, demande à l'administration de
 * déconnecter l'ancien. La vérification de la carte (images + analyse)
 * sert de preuve d'identité ; l'admin la voit dans « Connexions par carte ».
 */
function card_release_request(): void
{
    $body = read_json_body();
    $row = card_load((string)($body['id'] ?? ''));
    if (!$row) json_error('not_found', 'Demande introuvable.', 404);
    card_require_secret($row, 'pc_secret_hash', 'X-Card-Login');
    if ($row['status'] === 'release_requested') {
        json_response(['status' => 'release_requested', 'message' => card_status_message('release_requested')]);
    }
    if ($row['status'] !== 'device_conflict' || empty($row['uid'])) {
        json_error('bad_state', 'Cette demande ne peut plus être envoyée. Recommencez la connexion.', 409);
    }
    $upd = db()->prepare(
        "UPDATE card_login_requests
            SET status = 'release_requested', expires_at = ?,
                decision_reason = CONCAT(COALESCE(decision_reason, ''), ?)
          WHERE id = ? AND status = 'device_conflict'"
    );
    $upd->execute([
        gmdate('Y-m-d H:i:s', time() + CARD_RELEASE_REQUEST_TTL_SECONDS),
        ' — Demande de déconnexion de l\'ancien téléphone.',
        $row['id'],
    ]);
    if ($upd->rowCount() !== 1) {
        json_error('bad_state', 'Cette demande a déjà été traitée.', 409);
    }

    global $CONFIG;
    $u = db()->prepare('SELECT display_name, license_number FROM users WHERE uid = ? LIMIT 1');
    $u->execute([$row['uid']]);
    $m = $u->fetch() ?: [];
    $who = trim((string)($m['display_name'] ?? '') . ' (' . (string)($m['license_number'] ?? '?') . ')');
    $link = '/espace-adherents?tab=admin-card-logins';
    try {
        push_notifications_to_users(admin_recipient_uids(), [
            'type'     => 'system',
            'title'    => 'Téléphone à déconnecter',
            'body'     => "$who a vérifié sa carte sur un nouveau téléphone et demande la déconnexion de l'ancien.",
            'link'     => $link,
            'icon'     => 'shield',
            'priority' => 'high',
        ]);
        $url = rtrim((string)($CONFIG['site']['url'] ?? ''), '/') . $link;
        foreach (admin_notify_emails() as $email) {
            send_mail(
                $email,
                '',
                'AAJ — demande de déconnexion d\'un téléphone',
                '<p>' . htmlspecialchars($who) . ' a vérifié sa carte adhérent sur un nouveau téléphone '
                . 'et demande la déconnexion de son ancien téléphone (perdu ou changé).</p>'
                . '<p><a href="' . htmlspecialchars($url) . '">Ouvrir la demande</a> pour comparer les images de la carte et valider.</p>'
            );
        }
    } catch (Throwable $e) {
        error_log('[card-login] notify admins release: ' . $e->getMessage());
    }

    json_response(['status' => 'release_requested', 'message' => card_status_message('release_requested')]);
}

/** Reason shown to the member: never leak AI internals beyond the summary. */
function card_public_reason(array $row): string
{
    $r = (string)($row['decision_reason'] ?? '');
    return $r !== '' ? $r : 'La carte n\'a pas pu être vérifiée.';
}

// ----------------------------------------------------------------------
// Phone side
// ----------------------------------------------------------------------

function card_claim(): void
{
    $body = read_json_body();
    $id = (string)($body['id'] ?? '');
    $token = (string)($body['token'] ?? '');

    $pdo = db();
    $pdo->beginTransaction();
    try {
        $row = card_load($id, true);
        if (!$row || $token === '' || !hash_equals((string)$row['scan_token_hash'], card_login_hash($token))) {
            $pdo->rollBack();
            json_error('invalid_qr', 'QR code invalide.', 404);
        }
        if ($row['status'] === 'expired') {
            $pdo->commit();
            json_error('expired', 'Ce QR code a expiré. Relancez la connexion sur votre ordinateur.', 410);
        }
        if ($row['status'] !== 'pending') {
            // Single use: a second scan (even by the same phone) is refused.
            $pdo->rollBack();
            json_error('already_used', 'Ce QR code a déjà été utilisé.', 409);
        }

        $phoneSecret = new_token(32);
        $pdo->prepare(
            "UPDATE card_login_requests
                SET status = 'scanned', phone_secret_hash = ?, phone_ip = ?, phone_user_agent = ?,
                    scanned_at = UTC_TIMESTAMP()
              WHERE id = ?"
        )->execute([card_login_hash($phoneSecret), card_login_client_ip(), card_login_user_agent(), $id]);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }

    json_response([
        'phoneSecret' => $phoneSecret,
        'device'      => card_login_describe_device($row['pc_user_agent']),
        'requestedAt' => iso_datetime((string)$row['created_at']),
        'steps'       => json_decode((string)$row['challenge'], true) ?: [],
        // Scanned from the AAJ app whose card was checked < 6 months ago:
        // the member may approve the computer without showing the card.
        'appApproval' => card_login_app_approval_state(),
    ]);
}

/**
 * Anti-phishing: the member types the 2-digit code displayed on the computer
 * that asked to log in. A wrong code kills the request — if someone sent the
 * member a QR code from *their own* computer, the member cannot know its code.
 */
function card_check_pair_code(array $row, string $pair): void
{
    if (hash_equals((string)$row['pair_code'], $pair)) return;
    db()->prepare(
        "UPDATE card_login_requests SET status = 'rejected', decided_at = UTC_TIMESTAMP(),
                decision_reason = 'Le code saisi ne correspond pas à celui affiché sur l''ordinateur.'
          WHERE id = ?"
    )->execute([$row['id']]);
    json_error('pair_mismatch',
        'Le code ne correspond pas. Si vous n\'avez pas lancé cette connexion vous-même sur votre ordinateur, ne continuez pas : quelqu\'un essaie peut-être d\'accéder à votre compte.',
        403);
}

function card_pair(): void
{
    $body = read_json_body();
    $row = card_load((string)($body['id'] ?? ''));
    if (!$row) json_error('not_found', 'Demande introuvable.', 404);
    card_require_secret($row, 'phone_secret_hash', 'X-Card-Phone');
    if ($row['status'] === 'expired') json_error('expired', 'Demande expirée. Recommencez depuis votre ordinateur.', 410);
    if ($row['status'] !== 'scanned') json_error('bad_state', 'Cette demande a déjà été traitée.', 409);
    card_check_pair_code($row, (string)($body['pairCode'] ?? ''));
    json_response(['ok' => true]);
}

function card_verify(): void
{
    @set_time_limit(90);

    $id = (string)($_POST['id'] ?? '');
    $row = card_load($id);
    if (!$row) json_error('not_found', 'Demande introuvable.', 404);
    card_require_secret($row, 'phone_secret_hash', 'X-Card-Phone');
    if ($row['status'] === 'expired') json_error('expired', 'Demande expirée. Recommencez depuis votre ordinateur.', 410);
    if ($row['status'] !== 'scanned') json_error('bad_state', 'Cette demande a déjà été traitée.', 409);

    $pdo = db();
    card_check_pair_code($row, (string)($_POST['pairCode'] ?? ''));

    $challenge = json_decode((string)$row['challenge'], true) ?: [];
    $validSteps = array_map(fn($s) => (string)$s['id'], $challenge);
    $frameSteps = json_decode((string)($_POST['steps'] ?? '[]'), true);
    $files = $_FILES['frames'] ?? null;
    if (!is_array($frameSteps) || !$files || !is_array($files['tmp_name'] ?? null)) {
        json_error('invalid_input', 'Images manquantes.', 400);
    }
    $n = count($files['tmp_name']);
    if ($n < count($validSteps) || $n > 16 || count($frameSteps) !== $n) {
        json_error('invalid_input', 'Nombre d\'images invalide.', 400);
    }
    // Every step of the challenge must be covered by at least one frame.
    foreach ($frameSteps as $s) {
        if (!in_array((string)$s, $validSteps, true)) json_error('invalid_input', 'Étape inconnue.', 400);
    }
    foreach ($validSteps as $s) {
        if (!in_array($s, $frameSteps, true)) json_error('invalid_input', 'Une étape n\'a pas été filmée.', 400);
    }

    $dir = card_login_frames_dir($id);
    if (!is_dir($dir) && !@mkdir($dir, 0750, true)) {
        error_log('[card-login] cannot create ' . $dir);
        json_error('server_error', 'Stockage indisponible.', 500);
    }
    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $paths = [];
    for ($i = 0; $i < $n; $i++) {
        $tmp = (string)$files['tmp_name'][$i];
        if (($files['error'][$i] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || !is_uploaded_file($tmp)) {
            json_error('invalid_input', 'Image invalide.', 400);
        }
        if ((int)$files['size'][$i] > 2 * 1024 * 1024 || $finfo->file($tmp) !== 'image/jpeg') {
            json_error('invalid_input', 'Image invalide (JPEG, 2 Mo max).', 400);
        }
        $dest = $dir . DIRECTORY_SEPARATOR . $i . '.jpg';
        if (!move_uploaded_file($tmp, $dest)) json_error('server_error', 'Stockage impossible.', 500);
        $paths[] = $dest;
    }

    $pdo->prepare(
        "UPDATE card_login_requests
            SET status = 'analyzing', frames_dir = ?, frame_count = ?, submitted_at = UTC_TIMESTAMP(),
                attempts = attempts + 1
          WHERE id = ? AND status = 'scanned'"
    )->execute([basename($dir), $n, $id]);

    $ai = card_login_ai_analyze($paths, array_map('strval', $frameSteps));
    $decision = card_login_decide($ai, count($validSteps));

    // Repeated refusals for the same member within 24h → always human review.
    if ($decision['decision'] === 'approved' && $decision['uid']) {
        $rej = $pdo->prepare(
            "SELECT COUNT(*) FROM card_login_requests
              WHERE uid = ? AND status = 'rejected' AND created_at > (UTC_TIMESTAMP() - INTERVAL 1 DAY)"
        );
        $rej->execute([$decision['uid']]);
        if ((int)$rej->fetchColumn() >= 3) {
            $decision['decision'] = 'review';
            $decision['reason'] = 'Plusieurs refus récents pour ce membre : validation humaine requise. ' . $decision['reason'];
        }
    }

    $pdo->prepare(
        'UPDATE card_login_requests
            SET status = ?, uid = ?, matricule_read = ?, ai_verdict = ?, ai_result = ?,
                decision_reason = ?, decided_at = IF(? = \'review\', NULL, UTC_TIMESTAMP())
          WHERE id = ?'
    )->execute([
        $decision['decision'],
        $decision['uid'],
        $decision['matricule'] !== '' ? $decision['matricule'] : null,
        isset($ai['error']) ? 'error' : (string)($ai['verdict'] ?? ''),
        json_encode($ai, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        $decision['reason'],
        $decision['decision'],
        $id,
    ]);

    card_login_ai_health_after($ai);

    if ($decision['decision'] === 'approved') {
        // Card checked from the member's own app: this phone is re-validated
        // for the next 6 months too.
        $app = card_login_current_app_session();
        if ($app && (string)$app[0]['uid'] === (string)$decision['uid']) {
            card_login_mark_app_verified((string)$decision['uid']);
        }
        // Nothing left to review: don't keep pictures of the card.
        card_login_delete_frames($id);
        $pdo->prepare('UPDATE card_login_requests SET frames_dir = NULL WHERE id = ?')->execute([$id]);
    } elseif ($decision['decision'] === 'review') {
        card_notify_admins_review($id, $decision);
    }

    json_response([
        'status'  => $decision['decision'],
        'message' => card_phone_message($decision['decision']),
        'reason'  => $decision['decision'] === 'rejected' ? $decision['reason'] : null,
        'hints'   => $decision['decision'] === 'approved' ? [] : card_login_member_hints(card_load($id) ?? []),
        'canRetry'=> card_can_retry(card_load($id) ?? []),
    ]);
}

function card_phone_message(string $status): string
{
    switch ($status) {
        case 'approved':
        case 'consumed': return 'Carte vérifiée ! Votre ordinateur est maintenant connecté.';
        case 'review':   return 'Un administrateur doit confirmer votre carte. Gardez cette page ouverte ; votre ordinateur se connectera automatiquement.';
        case 'rejected': return 'Connexion refusée.';
        case 'expired':  return 'Demande expirée. Recommencez depuis votre ordinateur.';
        case 'cancelled':return 'Demande annulée depuis l\'ordinateur.';
        case 'analyzing':return 'Vérification de la carte en cours…';
        default:         return '';
    }
}

function card_phone_status(): void
{
    $row = card_load((string)($_GET['id'] ?? ''));
    if (!$row) json_error('not_found', 'Demande introuvable.', 404);
    card_require_secret($row, 'phone_secret_hash', 'X-Card-Phone');
    $status = (string)$row['status'];
    json_response([
        'status'  => $status,
        'message' => card_phone_message($status),
        'reason'  => $status === 'rejected' ? card_public_reason($row) : null,
        'hints'   => in_array($status, ['review', 'rejected'], true) ? card_login_member_hints($row) : [],
        'canRetry'=> card_can_retry($row),
    ]);
}

const CARD_LOGIN_MAX_ATTEMPTS = 3;

/** « Mes ordinateurs connectés » : computers logged in with the card / the app. */
function card_sessions_list(): void
{
    $user = current_user();
    if (!$user) json_error('unauthenticated', 'Connexion requise.', 401);
    $payload = $GLOBALS['auth_token_payload'] ?? [];
    $current = (string)($payload['sid'] ?? '');
    json_response(['items' => array_map(fn($r) => [
        'id'       => (string)$r['sid'],
        'via'      => (string)$r['via'],
        'device'   => (string)($r['device'] ?? ''),
        'since'    => iso_datetime((string)$r['created_at']),
        'lastSeen' => iso_datetime((string)$r['last_seen_at']),
        'current'  => $current !== '' && hash_equals((string)$r['sid'], $current),
    ], card_login_sessions_active((string)$user['uid']))]);
}

function card_sessions_revoke(): void
{
    $user = current_user();
    if (!$user) json_error('unauthenticated', 'Connexion requise.', 401);
    $body = read_json_body();
    $sid = !empty($body['all']) ? null : (string)($body['id'] ?? '');
    if ($sid !== null && !preg_match('/^[a-f0-9]{32}$/', $sid)) json_error('invalid_input', 'Session inconnue.', 400);
    $n = card_login_session_revoke((string)$user['uid'], $sid);
    json_response(['ok' => true, 'revoked' => $n]);
}

/**
 * The member approves the computer from the AAJ app (phone whose card was
 * checked less than 6 months ago), after typing the 2-digit code: no card.
 */
function card_app_approve(): void
{
    $body = read_json_body();
    $id = (string)($body['id'] ?? '');
    $row = card_load($id);
    if (!$row) json_error('not_found', 'Demande introuvable.', 404);
    card_require_secret($row, 'phone_secret_hash', 'X-Card-Phone');
    if ($row['status'] === 'expired') json_error('expired', 'Demande expirée. Recommencez depuis votre ordinateur.', 410);
    if ($row['status'] !== 'scanned') json_error('bad_state', 'Cette demande a déjà été traitée.', 409);
    card_check_pair_code($row, (string)($body['pairCode'] ?? ''));

    $state = card_login_app_approval_state();
    if (!$state['ok']) {
        $msg = [
            'not_app'       => 'L\'autorisation sans carte se fait depuis l\'application AAJ.',
            'not_logged_in' => 'Connectez-vous d\'abord à l\'application AAJ.',
            'card_required' => 'Vérifiez d\'abord votre carte dans l\'application.',
            'card_expired'  => 'Votre carte doit être revérifiée (tous les 6 mois).',
            'card_revoked'  => 'Compte inactif ou carte désactivée.',
        ][$state['code']] ?? 'Autorisation impossible.';
        json_error('app_' . $state['code'], $msg, 403);
    }
    [$user] = card_login_current_app_session();

    $upd = db()->prepare(
        "UPDATE card_login_requests
            SET status = 'approved', uid = ?, ai_verdict = 'app', submitted_at = UTC_TIMESTAMP(),
                decided_at = UTC_TIMESTAMP(),
                decision_reason = 'Autorisée depuis l''application AAJ (téléphone vérifié par la carte).'
          WHERE id = ? AND status = 'scanned'"
    );
    $upd->execute([(string)$user['uid'], $id]);
    if ($upd->rowCount() !== 1) json_error('bad_state', 'Cette demande a déjà été traitée.', 409);
    json_response([
        'status'  => 'approved',
        'message' => 'Connexion autorisée. Votre ordinateur est maintenant connecté.',
    ]);
}

/**
 * A new capture is allowed while the request waits for an administrator
 * (analysis unsure or unavailable), within its lifetime and up to
 * CARD_LOGIN_MAX_ATTEMPTS. Never after a refusal: refusals stay recorded
 * (they feed the "3 refusals in 24 h" rule).
 */
function card_can_retry(array $row): bool
{
    if ((string)($row['status'] ?? '') !== 'review') return false;
    if ((int)($row['attempts'] ?? 0) >= CARD_LOGIN_MAX_ATTEMPTS) return false;
    if (strtotime((string)$row['expires_at'] . ' UTC') < time()) return false;
    return true;
}

function card_retry(): void
{
    $body = read_json_body();
    $id = (string)($body['id'] ?? '');
    $row = card_load($id);
    if (!$row) json_error('not_found', 'Demande introuvable.', 404);
    card_require_secret($row, 'phone_secret_hash', 'X-Card-Phone');
    if (!card_can_retry($row)) {
        json_error('retry_not_allowed', 'Plus d\'essai possible pour cette demande. Relancez la connexion depuis votre ordinateur.', 409);
    }
    card_login_delete_frames($id);
    $challenge = card_login_new_challenge();
    $upd = db()->prepare(
        "UPDATE card_login_requests
            SET status = 'scanned', challenge = ?, frames_dir = NULL, frame_count = 0,
                uid = NULL, matricule_read = NULL, ai_verdict = NULL, ai_result = NULL,
                decision_reason = NULL, decided_at = NULL
          WHERE id = ? AND status = 'review'"
    );
    $upd->execute([json_encode($challenge, JSON_UNESCAPED_UNICODE), $id]);
    if ($upd->rowCount() !== 1) json_error('bad_state', 'Cette demande a déjà été traitée.', 409);
    json_response(['steps' => $challenge, 'attemptsLeft' => CARD_LOGIN_MAX_ATTEMPTS - (int)$row['attempts']]);
}

function card_notify_admins_review(string $id, array $decision): void
{
    global $CONFIG;
    $who = $decision['matricule'] !== '' ? $decision['matricule'] : 'matricule illisible';
    $link = '/espace-adherents?tab=admin-card-logins';
    try {
        push_notifications_to_users(admin_recipient_uids(), [
            'type'     => 'system',
            'title'    => 'Connexion par carte à valider',
            'body'     => "Un membre ($who) attend la validation de sa carte. " . $decision['reason'],
            'link'     => $link,
            'icon'     => 'shield',
            'priority' => 'high',
        ]);
        $url = rtrim((string)($CONFIG['site']['url'] ?? ''), '/') . $link;
        foreach (admin_notify_emails() as $email) {
            send_mail(
                $email,
                '',
                'AAJ — connexion par carte à valider',
                '<p>Un membre (' . htmlspecialchars($who) . ') attend la validation de sa carte adhérent pour se connecter.</p>'
                . '<p>' . htmlspecialchars($decision['reason']) . '</p>'
                . '<p><a href="' . htmlspecialchars($url) . '">Ouvrir la validation</a> (la demande expire après quelques minutes).</p>'
            );
        }
    } catch (Throwable $e) {
        error_log('[card-login] notify admins: ' . $e->getMessage());
    }
}

// ----------------------------------------------------------------------
// Admin side
// ----------------------------------------------------------------------

function card_admin_route(string $method, array $rest): void
{
    $actor = require_auth();
    require_permission($actor, 'members_manage');
    $sub = $rest[0] ?? '';

    if ($sub === 'requests' && $method === 'GET' && !isset($rest[1])) { card_admin_list(); return; }
    if ($sub === 'requests' && $method === 'POST' && ($rest[2] ?? '') === 'decision') {
        card_admin_decide($actor, (string)$rest[1]); return;
    }
    if ($sub === 'frame' && $method === 'GET') { card_admin_frame((string)($rest[1] ?? ''), (string)($rest[2] ?? '')); return; }
    if ($sub === 'members' && $method === 'GET') { card_admin_members(); return; }
    if ($sub === 'card' && $method === 'POST') { card_admin_card($actor); return; }
    if ($sub === 'template' && ($rest[1] ?? '') === 'analyze' && $method === 'POST') { card_admin_template_analyze(); return; }
    if ($sub === 'settings') {
        require_super_admin($actor);
        if (($rest[1] ?? '') === 'test' && $method === 'POST') {
            json_response(card_login_gemini_test());
        }
        if (!isset($rest[1]) && $method === 'GET') { card_settings_view(); return; }
        if (!isset($rest[1]) && $method === 'POST') { card_settings_save($actor); return; }
        if (($rest[1] ?? '') === 'renew-cards' && $method === 'POST') { card_settings_renew_cards(); return; }
    }
    if ($sub === 'stats' && $method === 'GET') { card_admin_stats(); return; }

    json_error('not_found', 'Endpoint admin carte inconnu.', 404);
}

function card_admin_view(array $r): array
{
    $ai = json_decode((string)($r['ai_result'] ?? ''), true);
    return [
        'id'            => $r['id'],
        'status'        => $r['status'],
        'uid'           => $r['uid'],
        'memberName'    => $r['member_name'] ?? null,
        'memberMatricule' => $r['member_matricule'] ?? null,
        'matriculeRead' => $r['matricule_read'],
        'aiVerdict'     => $r['ai_verdict'],
        'ai'            => is_array($ai) ? $ai : null,
        'reason'        => $r['decision_reason'],
        'device'        => card_login_describe_device($r['pc_user_agent']),
        'phone'         => card_login_describe_device($r['phone_user_agent']),
        'pcIp'          => $r['pc_ip'],
        'phoneIp'       => $r['phone_ip'],
        'frameCount'    => $r['frames_dir'] ? (int)$r['frame_count'] : 0,
        'steps'         => json_decode((string)$r['challenge'], true) ?: [],
        'createdAt'     => iso_datetime($r['created_at']),
        'expiresAt'     => iso_datetime($r['expires_at']),
        'decidedAt'     => iso_datetime($r['decided_at']),
        'reviewedBy'    => $r['reviewed_by'],
    ];
}

function card_admin_list(): void
{
    card_login_housekeeping();
    $status = (string)($_GET['status'] ?? 'review');
    $where = $status === 'all'
        ? "r.status NOT IN ('pending')"
        : "r.status IN ('review', 'release_requested')";
    $rows = db()->query(
        "SELECT r.*, u.display_name AS member_name, u.license_number AS member_matricule
           FROM card_login_requests r
           LEFT JOIN users u ON u.uid = r.uid
          WHERE $where
          ORDER BY r.created_at DESC
          LIMIT 100"
    )->fetchAll();
    json_response(['items' => array_map('card_admin_view', $rows)]);
}

function card_admin_frame(string $id, string $n): void
{
    $row = card_load($id);
    if (!$row || !$row['frames_dir'] || !ctype_digit($n) || (int)$n >= (int)$row['frame_count']) {
        json_error('not_found', 'Image introuvable.', 404);
    }
    $path = card_login_frames_dir($id) . DIRECTORY_SEPARATOR . (int)$n . '.jpg';
    if (!is_file($path)) json_error('not_found', 'Image introuvable.', 404);
    header('Content-Type: image/jpeg');
    header('Cache-Control: private, no-store');
    header('Content-Length: ' . filesize($path));
    readfile($path);
    exit;
}

function card_admin_decide(array $actor, string $id): void
{
    $body = read_json_body();
    $decision = (string)($body['decision'] ?? '');
    if (!in_array($decision, ['approve', 'reject'], true)) {
        json_error('invalid_input', 'Décision invalide.', 400);
    }

    $pdo = db();
    $pdo->beginTransaction();
    try {
        $row = card_load($id, true);
        if (!$row) { $pdo->rollBack(); json_error('not_found', 'Demande introuvable.', 404); }
        if ($row['status'] === 'release_requested') {
            $pdo->rollBack();
            card_admin_decide_release($actor, $id, $decision);
            return;
        }
        if ($row['status'] !== 'review') {
            $pdo->rollBack();
            json_error('bad_state', $row['status'] === 'expired'
                ? 'La demande a expiré : le membre doit recommencer.'
                : 'Cette demande a déjà été traitée.', 409);
        }

        $uid = $row['uid'];
        if ($decision === 'approve') {
            // Nobody validates their own card login (admins included).
            if ($uid !== null && $uid === (string)$actor['uid']) {
                $pdo->rollBack();
                json_error('self_review', 'Vous ne pouvez pas valider votre propre connexion : un autre administrateur doit le faire.', 403);
            }
            // The admin may correct a matricule the AI misread.
            $mat = card_login_normalize_matricule((string)($body['matricule'] ?? ''));
            if ($mat !== '') {
                $s = $pdo->prepare(
                    "SELECT uid FROM users WHERE UPPER(REPLACE(REPLACE(license_number, ' ', ''), '-', '')) = ? LIMIT 2"
                );
                $s->execute([$mat]);
                $found = $s->fetchAll();
                if (count($found) !== 1) {
                    $pdo->rollBack();
                    json_error('unknown_member', 'Aucun membre unique avec ce matricule.', 404);
                }
                $uid = (string)$found[0]['uid'];
                if ($uid === (string)$actor['uid']) {
                    $pdo->rollBack();
                    json_error('self_review', 'Vous ne pouvez pas valider votre propre connexion : un autre administrateur doit le faire.', 403);
                }
            }
            if (!$uid) {
                $pdo->rollBack();
                json_error('unknown_member', 'Indiquez le matricule du membre pour valider.', 400);
            }
            $u = $pdo->prepare('SELECT status, card_revoked_at, archived_at FROM users WHERE uid = ? LIMIT 1');
            $u->execute([$uid]);
            $user = $u->fetch();
            if (!$user || $user['status'] !== 'active' || !empty($user['archived_at']) || !empty($user['card_revoked_at'])) {
                $pdo->rollBack();
                json_error('inactive_member', 'Compte inactif ou carte désactivée.', 409);
            }
        }

        $who = (string)($actor['display_name'] ?: $actor['email']);
        $pdo->prepare(
            'UPDATE card_login_requests
                SET status = ?, uid = ?, reviewed_by = ?, decided_at = UTC_TIMESTAMP(),
                    decision_reason = CONCAT(COALESCE(decision_reason, \'\'), ?)
              WHERE id = ?'
        )->execute([
            $decision === 'approve' ? 'approved' : 'rejected',
            $uid,
            (string)$actor['uid'],
            $decision === 'approve' ? " — Validée par $who." : " — Refusée par $who.",
            $id,
        ]);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }

    json_response(['ok' => true]);
}

/**
 * Décision sur une demande de déconnexion de l'ancien téléphone.
 * Validée : l'ancien téléphone est déconnecté et la demande repasse en
 * « approved », ce qui connecte le nouveau téléphone s'il attend encore ;
 * sinon le membre se reconnecte simplement avec sa carte.
 */
function card_admin_decide_release(array $actor, string $id, string $decision): void
{
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $row = card_load($id, true);
        if (!$row || $row['status'] !== 'release_requested') {
            $pdo->rollBack();
            json_error('bad_state', 'Cette demande a déjà été traitée ou a expiré.', 409);
        }
        $uid = (string)$row['uid'];
        if ($uid === (string)$actor['uid']) {
            $pdo->rollBack();
            json_error('self_review', 'Vous ne pouvez pas traiter votre propre demande : un autre administrateur doit le faire.', 403);
        }
        $who = (string)($actor['display_name'] ?: $actor['email']);
        $approve = $decision === 'approve';
        $pdo->prepare(
            'UPDATE card_login_requests
                SET status = ?, reviewed_by = ?, decided_at = UTC_TIMESTAMP(), expires_at = ?,
                    decision_reason = CONCAT(COALESCE(decision_reason, \'\'), ?)
              WHERE id = ?'
        )->execute([
            $approve ? 'approved' : 'rejected',
            (string)$actor['uid'],
            gmdate('Y-m-d H:i:s', time() + card_login_config()['request_ttl_seconds']),
            $approve ? " — Ancien téléphone déconnecté par $who." : " — Déconnexion refusée par $who.",
            $id,
        ]);
        if ($approve) auth_release_app_device($uid);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }

    // Le membre n'a peut-être plus l'application ouverte : on le prévient par e-mail.
    try {
        $u = db()->prepare('SELECT email, display_name FROM users WHERE uid = ? LIMIT 1');
        $u->execute([$uid]);
        $m = $u->fetch();
        if ($m && !empty($m['email'])) {
            send_mail(
                (string)$m['email'],
                (string)($m['display_name'] ?? ''),
                $approve ? 'AAJ — ancien téléphone déconnecté' : 'AAJ — demande de déconnexion refusée',
                $approve
                    ? '<p>Votre ancien téléphone a été déconnecté de l\'application AAJ Adhérents.</p>'
                      . '<p>Si l\'écran de connexion est encore ouvert sur votre nouveau téléphone, la connexion se fait automatiquement. '
                      . 'Sinon, connectez-vous avec votre carte adhérent.</p>'
                    : '<p>Votre demande de déconnexion de votre ancien téléphone a été refusée par l\'administration. '
                      . 'Contactez l\'administration pour plus d\'informations.</p>'
            );
        }
    } catch (Throwable $e) {
        error_log('[card-login] notify member release: ' . $e->getMessage());
    }

    json_response(['ok' => true]);
}

function card_admin_members(): void
{
    $q = trim((string)($_GET['q'] ?? ''));
    if (mb_strlen($q) < 2) json_response(['items' => []]);
    $like = '%' . str_replace(['%', '_'], ['\\%', '\\_'], $q) . '%';
    $stmt = db()->prepare(
        'SELECT uid, display_name, first_name, last_name, email, license_number, status,
                card_revoked_at, card_validity
           FROM users
          WHERE display_name LIKE ? OR email LIKE ? OR license_number LIKE ?
             OR CONCAT(COALESCE(first_name, \'\'), \' \', COALESCE(last_name, \'\')) LIKE ?
          ORDER BY display_name
          LIMIT 20'
    );
    $stmt->execute([$like, $like, $like, $like]);
    $items = array_map(fn($r) => [
        'uid'          => $r['uid'],
        'name'         => $r['display_name'] ?: trim(($r['first_name'] ?? '') . ' ' . ($r['last_name'] ?? '')),
        'email'        => $r['email'],
        'matricule'    => $r['license_number'],
        'status'       => $r['status'],
        'cardRevokedAt'=> iso_datetime($r['card_revoked_at']),
        'cardValidity' => $r['card_validity'],
    ], $stmt->fetchAll());
    json_response(['items' => $items]);
}

function card_admin_card(array $actor): void
{
    $body = read_json_body();
    $uid = (string)($body['uid'] ?? '');
    $action = (string)($body['action'] ?? '');
    $pdo = db();
    $exists = $pdo->prepare('SELECT 1 FROM users WHERE uid = ? LIMIT 1');
    $exists->execute([$uid]);
    if (!$exists->fetch()) json_error('not_found', 'Membre introuvable.', 404);

    switch ($action) {
        case 'revoke':
            // Card lost: refuse it and log the member out everywhere.
            $pdo->prepare('UPDATE users SET card_revoked_at = UTC_TIMESTAMP(), session_epoch = session_epoch + 1 WHERE uid = ?')
                ->execute([$uid]);
            auth_release_app_device($uid);
            $pdo->prepare('UPDATE users SET app_card_asid = NULL, app_card_verified_at = NULL WHERE uid = ?')->execute([$uid]);
            break;
        case 'restore':
            $pdo->prepare('UPDATE users SET card_revoked_at = NULL WHERE uid = ?')->execute([$uid]);
            break;
        case 'logout':
            $pdo->prepare('UPDATE users SET session_epoch = session_epoch + 1 WHERE uid = ?')->execute([$uid]);
            // Libère aussi le téléphone (perdu, changé) pour en connecter un autre.
            auth_release_app_device($uid);
            break;
        case 'validity':
            $v = trim((string)($body['validity'] ?? ''));
            if ($v === '') {
                $pdo->prepare('UPDATE users SET card_validity = NULL WHERE uid = ?')->execute([$uid]);
            } else {
                $p = card_login_parse_validity($v);
                if (!$p) json_error('invalid_input', 'Format attendu : 2026-2027.', 400);
                $pdo->prepare('UPDATE users SET card_validity = ? WHERE uid = ?')
                    ->execute([$p[0] . '-' . $p[1], $uid]);
            }
            break;
        default:
            json_error('invalid_input', 'Action inconnue.', 400);
    }
    json_response(['ok' => true]);
}

// ----------------------------------------------------------------------
// Super-admin settings
// ----------------------------------------------------------------------

function card_settings_view(): void
{
    $cfg = card_login_config();
    $key = $cfg['gemini']['api_key'];
    $db = card_login_db_settings();
    json_response([
        'enabled'           => $cfg['enabled'],
        'requireForMembers' => $cfg['require_for_members'],
        'requireForAdmins'  => $cfg['require_for_admins'],
        'model'             => $cfg['gemini']['model'],
        'hasKey'            => $key !== '',
        // Only the last 4 characters, to recognise which key is in place.
        'keyHint'           => $key !== '' ? '…' . substr($key, -4) : null,
        'keySource'         => $cfg['gemini']['key_source'], // admin | config | none
        'keyUnreadable'     => !empty($db['gemini_api_key_enc']) && $cfg['gemini']['key_source'] !== 'admin',
        'grace'             => [
            'endYear' => $cfg['grace_end_year'] ?: null,
            'until'   => $cfg['grace_until'] !== '' ? $cfg['grace_until'] : null,
            'active'  => $cfg['grace_end_year'] > 0 && card_login_grace_covers($cfg['grace_end_year']),
        ],
        'cardValidities'    => card_validity_counts(),
        'aiAlert'           => (function () {
            $a = card_login_alert_state();
            return !empty($a['down']) ? ['since' => gmdate('c', (int)($a['alerted_at'] ?? time())), 'error' => (string)($a['error'] ?? '')] : null;
        })(),
    ]);
}

/** Members per card validity (« 2026-2027 » → 120, « » → 4…), active members with a matricule. */
function card_validity_counts(): array
{
    try {
        $rows = db()->query(
            "SELECT COALESCE(NULLIF(card_validity, ''), '') AS v, COUNT(*) AS n FROM users
              WHERE status = 'active' AND license_number IS NOT NULL AND license_number <> ''
              GROUP BY v ORDER BY v"
        )->fetchAll();
    } catch (Throwable $e) {
        return [];
    }
    return array_map(fn($r) => ['validity' => (string)$r['v'], 'members' => (int)$r['n']], $rows);
}

/**
 * Card renewal: new cards were issued with validity `validity` — record it
 * for the members (all, or those still on `from`). Their previous card is
 * then refused, unless the provisional extension covers it.
 */
function card_settings_renew_cards(): void
{
    $body = read_json_body();
    $v = card_login_parse_validity((string)($body['validity'] ?? ''));
    if (!$v) json_error('invalid_input', 'Format attendu : 2028-2029.', 400);
    $sql = "UPDATE users SET card_validity = ?
             WHERE status = 'active' AND license_number IS NOT NULL AND license_number <> ''";
    $args = [$v[0] . '-' . $v[1]];
    $from = trim((string)($body['from'] ?? ''));
    if ($from === 'none') {
        $sql .= " AND (card_validity IS NULL OR card_validity = '')";
    } elseif ($from !== '' && $from !== 'all') {
        $f = card_login_parse_validity($from);
        if (!$f) json_error('invalid_input', 'Validité de départ invalide.', 400);
        $sql .= ' AND card_validity = ?';
        $args[] = $f[0] . '-' . $f[1];
    }
    $st = db()->prepare($sql);
    $st->execute($args);
    json_response(['ok' => true, 'updated' => $st->rowCount(), 'cardValidities' => card_validity_counts()]);
}

function card_settings_save(array $actor): void
{
    $body = read_json_body();
    $db = card_login_db_settings(true);

    if (!empty($body['clearKey'])) {
        unset($db['gemini_api_key_enc']);
    }
    if (isset($body['apiKey'])) {
        $key = trim((string)$body['apiKey']);
        if ($key !== '') {
            if (strlen($key) < 20 || strlen($key) > 200 || preg_match('/\s/', $key)) {
                json_error('invalid_input', 'Clé API invalide.', 400);
            }
            $db['gemini_api_key_enc'] = app_secret_encrypt($key);
        }
    }
    if (array_key_exists('model', $body)) {
        $model = trim((string)$body['model']);
        if ($model !== '' && !preg_match('/^[A-Za-z0-9._-]{3,80}$/', $model)) {
            json_error('invalid_input', 'Nom de modèle invalide.', 400);
        }
        $db['gemini_model'] = $model;
    }
    if (array_key_exists('enabled', $body)) $db['enabled'] = (bool)$body['enabled'];
    if (array_key_exists('requireForMembers', $body)) $db['require_for_members'] = (bool)$body['requireForMembers'];
    if (array_key_exists('requireForAdmins', $body)) $db['require_for_admins'] = (bool)$body['requireForAdmins'];
    if (array_key_exists('grace', $body)) {
        $g = $body['grace'];
        if ($g === null) {
            unset($db['grace_end_year'], $db['grace_until']);
        } else {
            $year = (int)($g['endYear'] ?? 0);
            $until = (string)($g['until'] ?? '');
            $d = DateTimeImmutable::createFromFormat('!Y-m-d', $until);
            if ($year < 2000 || $year > 2100 || !$d || $d->format('Y-m-d') !== $until) {
                json_error('invalid_input', 'Prolongation : année et date (AAAA-MM-JJ) requises.', 400);
            }
            $db['grace_end_year'] = $year;
            $db['grace_until'] = $until;
        }
    }

    card_login_save_db_settings($db, (string)$actor['uid']);
    card_settings_view();
}

// ----------------------------------------------------------------------
// Statistics (admin tab)
// ----------------------------------------------------------------------

function card_admin_stats(): void
{
    $days = max(1, min(365, (int)($_GET['days'] ?? 30)));
    $since = gmdate('Y-m-d H:i:s', time() - $days * 86400);
    $st = db()->prepare(
        'SELECT id, status, uid, ai_verdict, ai_result, challenge, decision_reason, reviewed_by, attempts
           FROM card_login_requests
          WHERE submitted_at IS NOT NULL AND submitted_at >= ?'
    );
    $st->execute([$since]);
    $rows = $st->fetchAll();

    $c = ['total' => 0, 'auto' => 0, 'app' => 0, 'admin_ok' => 0, 'admin_ko' => 0,
          'refused' => 0, 'pending' => 0, 'ai_errors' => 0, 'retried' => 0, 'other' => 0];
    $hints = [];
    $gestures = [];
    $pool = card_login_gesture_pool();
    foreach ($rows as $r) {
        $c['total']++;
        $status = (string)$r['status'];
        $ok = in_array($status, ['approved', 'consumed', 'device_conflict', 'release_requested'], true);
        if ((int)($r['attempts'] ?? 0) > 1) $c['retried']++;
        if (($r['ai_verdict'] ?? '') === 'error') $c['ai_errors']++;
        if (($r['ai_verdict'] ?? '') === 'app') { $c['app']++; continue; }
        if ($status === 'review') $c['pending']++;
        elseif ($ok && !empty($r['reviewed_by'])) $c['admin_ok']++;
        elseif ($ok) $c['auto']++;
        elseif ($status === 'rejected' && !empty($r['reviewed_by'])) $c['admin_ko']++;
        elseif ($status === 'rejected') $c['refused']++;
        else $c['other']++;

        // Second-step gesture: how often it was recognised.
        $challenge = json_decode((string)($r['challenge'] ?? ''), true) ?: [];
        $ai = json_decode((string)($r['ai_result'] ?? ''), true);
        $gid = (string)($challenge[1]['id'] ?? '');
        if ($gid !== '' && is_array($ai) && !isset($ai['error'])) {
            $gestures[$gid] ??= ['id' => $gid, 'label' => $pool[$gid][1] ?? $gid, 'total' => 0, 'missed' => 0];
            $gestures[$gid]['total']++;
        }
        if (!$ok) {
            foreach (card_login_member_hint_items($r) as [$key, $text]) {
                if (str_starts_with($key, 'gesture:')) {
                    $g = substr($key, 8);
                    if (isset($gestures[$g])) $gestures[$g]['missed']++;
                    $key = 'gesture';
                    $text = 'Geste demandé non reconnu';
                }
                $hints[$key] ??= ['key' => $key, 'label' => card_stats_hint_label($key, $text), 'count' => 0];
                $hints[$key]['count']++;
            }
        }
    }
    usort($hints, fn($a, $b) => $b['count'] <=> $a['count']);
    $gestures = array_values($gestures);
    usort($gestures, fn($a, $b) => ($b['missed'] / max(1, $b['total'])) <=> ($a['missed'] / max(1, $a['total'])));
    json_response(['days' => $days, 'counts' => $c, 'hints' => $hints, 'gestures' => $gestures]);
}

function card_stats_hint_label(string $key, string $text): string
{
    return [
        'ai_error'             => 'Analyse automatique indisponible (Gemini)',
        'many_refusals'        => 'Plusieurs refus en 24 h',
        'card_not_seen'        => 'Carte mal cadrée ou trop loin',
        'template'             => 'Modèle de carte non reconnu',
        'not_physical'         => 'Pas reconnue comme vraie carte (écran, copie, reflets)',
        'card_changed'         => 'Carte pas visible pendant toute la capture',
        'matricule_unreadable' => 'Matricule illisible',
        'matricule_unknown'    => 'Matricule inconnu',
        'validity_unreadable'  => 'Validité illisible',
        'name_mismatch'        => 'Nom différent du compte',
        'gesture'              => 'Geste demandé non reconnu',
        'unclear'              => 'Images pas assez nettes',
        'low_confidence'       => 'Analyse pas assez sûre',
    ][$key] ?? $text;
}
