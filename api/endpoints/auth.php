<?php
declare(strict_types=1);

function handle_auth(string $method, array $rest): void
{
    $sub = $rest[0] ?? '';

    if ($sub === 'card') {
        require_once __DIR__ . '/card_login.php';
        handle_card_login($method, array_slice($rest, 1));
        return;
    }
    if ($sub === 'login' && $method === 'POST') {
        auth_login(); return;
    }
    if ($sub === 'logout' && $method === 'POST') {
        auth_logout(); return;
    }
    if ($sub === 'refresh' && $method === 'POST') {
        auth_refresh(); return;
    }
    if ($sub === 'resume' && $method === 'GET') {
        auth_resume_info(); return;
    }
    if ($sub === 'resume' && $method === 'POST') {
        auth_resume(); return;
    }
    if ($sub === 'me' && $method === 'GET') {
        auth_me(); return;
    }
    if ($sub === 'password-reset') {
        $action = $rest[1] ?? '';
        if ($action === 'request' && $method === 'POST') { auth_reset_request(); return; }
        if ($action === 'verify' && $method === 'POST') { auth_reset_verify(); return; }
        if ($action === 'confirm' && $method === 'POST') { auth_reset_confirm(); return; }
    }
    if ($sub === 'accounts' && $method === 'POST') {
        auth_create_account(); return;
    }
    if ($sub === 'password' && $method === 'POST') {
        auth_password_change(); return;
    }
    if ($sub === 'access-campaign') {
        auth_access_campaign($method, $rest[1] ?? ''); return;
    }
    if ($sub === 'test-mail' && $method === 'POST') {
        auth_test_mail(); return;
    }

    json_error('not_found', 'Endpoint auth inconnu.', 404);
}

function auth_login(): void
{
    $body = read_json_body();
    $email = strtolower(trim((string)($body['email'] ?? '')));
    $password = (string)($body['password'] ?? '');
    if ($email === '' || $password === '') {
        json_error('invalid_credentials', 'Email et mot de passe requis.', 400);
    }

    // Anti force brute : 8 échecs par compte ou 30 par adresse IP en 15 min.
    require_once __DIR__ . '/../lib/rate_limit.php';
    $ip = rate_limit_client_ip();
    $tooMany = 'Trop de tentatives de connexion. Réessayez dans quelques minutes.';
    rate_limit_check('login_email', $email, 8, 900, $tooMany);
    rate_limit_check('login_ip', $ip, 30, 900, $tooMany);

    $stmt = db()->prepare('SELECT * FROM users WHERE email = ? LIMIT 1');
    $stmt->execute([$email]);
    $user = $stmt->fetch();
    if (!$user || !$user['password_hash'] || !password_verify($password, (string)$user['password_hash'])) {
        rate_limit_record('login_email', $email);
        rate_limit_record('login_ip', $ip);
        json_error('invalid_credentials', 'Identifiants invalides.', 401);
    }
    rate_limit_clear('login_email', $email);

    // When card login is mandatory, members can no longer use a password:
    // only admins keep it (they validate the card logins the AI is unsure of).
    if (card_login_required_for($user)) {
        json_error(
            'card_login_required',
            'La connexion se fait désormais avec votre carte adhérent.',
            403
        );
    }

    auth_open_session($user);

    json_response([
        'ok'      => true,
        'user'    => user_profile_view($user),
        'role'    => load_role_for_user($user),
    ]);
}

function auth_logout(): void
{
    // Déconnexion depuis l'application : libère le téléphone, pour qu'un
    // autre téléphone puisse se connecter.
    $user = current_user();
    $payload = $GLOBALS['auth_token_payload'] ?? [];
    if ($user && ($payload['kind'] ?? '') === 'app' && !empty($payload['asid'])) {
        auth_release_app_device((string)$user['uid'], (string)$payload['asid']);
    }
    jwt_cookie_clear();
    // Mise en veille après 30 min d'inactivité : on garde le cookie de
    // reprise (mot de passe seul pendant 8 h). Déconnexion volontaire : on
    // l'efface, la prochaine connexion sera complète.
    $body = read_json_body();
    if (empty($body['keepResume'])) resume_cookie_clear();
    json_response(['ok' => true]);
}

/**
 * Session PC en veille : qui peut la reprendre avec son seul mot de passe ?
 * Renvoie user = null s'il n'y a rien à reprendre (plus de 8 h d'inactivité,
 * déconnexion volontaire, ou membre obligé de se connecter par carte).
 */
function auth_resume_info(): void
{
    $user = resume_cookie_user();
    if (!$user || empty($user['password_hash']) || card_login_required_for($user)) {
        json_response(['user' => null]);
    }
    $first = trim((string)($user['first_name'] ?? ''));
    $name = trim((string)($user['display_name'] ?? ''));
    if ($name === '') $name = trim($first . ' ' . (string)($user['last_name'] ?? ''));
    json_response([
        'user' => [
            'email'       => $user['email'],
            'displayName' => $name,
            'firstName'   => $first !== '' ? $first : null,
        ],
    ]);
}

/** Reprend une session PC en veille avec le seul mot de passe. */
function auth_resume(): void
{
    $user = resume_cookie_user();
    if (!$user) {
        json_error('resume_expired', 'Votre session a expiré. Veuillez vous reconnecter.', 401);
    }
    $email = strtolower((string)$user['email']);
    $password = (string)(read_json_body()['password'] ?? '');

    // Mêmes limites anti force brute que la connexion classique.
    require_once __DIR__ . '/../lib/rate_limit.php';
    $ip = rate_limit_client_ip();
    $tooMany = 'Trop de tentatives de connexion. Réessayez dans quelques minutes.';
    rate_limit_check('login_email', $email, 8, 900, $tooMany);
    rate_limit_check('login_ip', $ip, 30, 900, $tooMany);

    if ($password === '' || empty($user['password_hash'])
        || !password_verify($password, (string)$user['password_hash'])) {
        rate_limit_record('login_email', $email);
        rate_limit_record('login_ip', $ip);
        json_error('invalid_credentials', 'Mot de passe incorrect.', 401);
    }
    rate_limit_clear('login_email', $email);

    if (card_login_required_for($user)) {
        json_error(
            'card_login_required',
            'La connexion se fait désormais avec votre carte adhérent.',
            403
        );
    }

    auth_open_session($user);
    json_response([
        'ok'   => true,
        'user' => user_profile_view($user),
        'role' => load_role_for_user($user),
    ]);
}

/**
 * Prolonge la session. Appelé par le navigateur quand le membre est actif
 * (souris, clavier, toucher) : les requêtes automatiques (notifications,
 * compteurs) n'appellent pas cette route et ne prolongent donc pas une
 * session PC inactive. Dans l'application, vérifie aussi que ce téléphone
 * est toujours celui qui est enregistré pour le compte.
 */
function auth_refresh(): void
{
    $user = current_user();
    if (!$user) {
        json_response([
            'user'   => null,
            'reason' => $GLOBALS['auth_reject_reason'] ?? 'expired',
        ]);
    }
    $payload = $GLOBALS['auth_token_payload'] ?? [];
    $claims = [];
    if (!empty($payload['amr'])) $claims['amr'] = $payload['amr'];
    $sameDevice = ($payload['kind'] ?? '') === 'app' && !empty($payload['asid']);
    if ($sameDevice) $claims['asid'] = $payload['asid'];
    auth_open_session($user, $claims, !$sameDevice);
    $app = is_app_request();
    json_response([
        'user'        => true,
        'kind'        => $app ? 'app' : 'web',
        'idleSeconds' => $app ? null : session_web_idle_seconds(),
    ]);
}

function auth_me(): void
{
    $user = current_user();
    if (!$user) {
        json_response(['user' => null, 'role' => null]);
    }
    json_response([
        'user' => user_profile_view($user),
        'role' => load_role_for_user($user),
    ]);
}

function auth_reset_request(): void
{
    global $CONFIG;
    $body = read_json_body();
    $email = strtolower(trim((string)($body['email'] ?? '')));
    if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        json_error('invalid_email', 'Email invalide.', 400);
    }

    // Anti envoi en masse : 3 demandes par email et 10 par adresse IP par heure.
    require_once __DIR__ . '/../lib/rate_limit.php';
    $ip = rate_limit_client_ip();
    $tooMany = 'Trop de demandes de réinitialisation. Réessayez dans un moment.';
    rate_limit_check('reset_email', $email, 3, 3600, $tooMany);
    rate_limit_check('reset_ip', $ip, 10, 3600, $tooMany);
    rate_limit_record('reset_email', $email);
    rate_limit_record('reset_ip', $ip);

    $stmt = db()->prepare('SELECT * FROM users WHERE email = ? LIMIT 1');
    $stmt->execute([$email]);
    $user = $stmt->fetch();

    // Always answer ok (don't leak account existence), but only send if user exists.
    if ($user) {
        $token = new_token(32);
        $expires = gmdate('Y-m-d H:i:s', time() + 3600); // 1h TTL
        $ins = db()->prepare(
            'INSERT INTO password_resets (token, uid, email, expires_at) VALUES (?, ?, ?, ?)'
        );
        $ins->execute([$token, $user['uid'], $user['email'], $expires]);

        $url = rtrim((string)$CONFIG['site']['url'], '/')
             . ($CONFIG['site']['reset_path'] ?? '/reset-password')
             . '?oobCode=' . urlencode($token);

        if (notification_event_enabled('password_reset')) {
            $vars = [
                'name'     => (string)($user['display_name'] ?? ''),
                'email'    => (string)$user['email'],
                'resetUrl' => $url,
            ];
            $subject = notification_render('password_reset', 'subject', $vars);
            $html    = notification_render('password_reset', 'html', $vars);
            send_mail($user['email'], $user['display_name'] ?? '', $subject, $html);
        }
    }

    json_response(['ok' => true]);
}

function auth_reset_verify(): void
{
    $body = read_json_body();
    $token = (string)($body['oobCode'] ?? $body['token'] ?? '');
    if ($token === '') json_error('invalid_token', 'Jeton manquant.', 400);

    $stmt = db()->prepare('SELECT * FROM password_resets WHERE token = ? LIMIT 1');
    $stmt->execute([$token]);
    $row = $stmt->fetch();
    if (!$row || $row['used_at'] !== null || strtotime((string)$row['expires_at']) < time()) {
        json_error('invalid_token', 'Lien invalide ou expiré.', 400);
    }
    json_response(['ok' => true, 'email' => $row['email']]);
}

function auth_reset_confirm(): void
{
    $body = read_json_body();
    $token = (string)($body['oobCode'] ?? $body['token'] ?? '');
    $password = (string)($body['password'] ?? '');
    if ($token === '' || strlen($password) < 6) {
        json_error('invalid_input', 'Jeton manquant ou mot de passe trop court (6 caractères min).', 400);
    }

    $pdo = db();
    $pdo->beginTransaction();
    try {
        $stmt = $pdo->prepare('SELECT * FROM password_resets WHERE token = ? FOR UPDATE');
        $stmt->execute([$token]);
        $row = $stmt->fetch();
        if (!$row || $row['used_at'] !== null || strtotime((string)$row['expires_at']) < time()) {
            $pdo->rollBack();
            json_error('invalid_token', 'Lien invalide ou expiré.', 400);
        }

        $hash = password_hash($password, PASSWORD_BCRYPT);
        $pdo->prepare('UPDATE users SET password_hash = ?, must_reset = 0 WHERE uid = ?')
            ->execute([$hash, $row['uid']]);
        $pdo->prepare('UPDATE password_resets SET used_at = NOW() WHERE token = ?')->execute([$token]);
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    json_response(['ok' => true]);
}

/**
 * Generate a readable temporary password (no ambiguous characters like 0/O, 1/l/I).
 * Used for admin-created accounts; the user is forced to replace it on first login.
 */
function generate_temp_password(int $length = 12): string
{
    $alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    $max = strlen($alphabet) - 1;
    $out = '';
    for ($i = 0; $i < $length; $i++) {
        $out .= $alphabet[random_int(0, $max)];
    }
    return $out;
}

function send_welcome_email(string $toEmail, string $toName, string $tempPassword): bool
{
    if (!notification_event_enabled('account_created')) return true;

    global $CONFIG;
    $loginUrl = rtrim((string)$CONFIG['site']['url'], '/') . '/espace-adherents';

    $vars = [
        'name'         => $toName !== '' ? $toName : $toEmail,
        'email'        => $toEmail,
        'tempPassword' => $tempPassword,
        'loginUrl'     => $loginUrl,
    ];
    $subject = notification_render('account_created', 'subject', $vars);
    $html    = notification_render('account_created', 'html', $vars);

    return send_mail($toEmail, $toName, $subject, $html);
}

/**
 * Create a new account — used by admins from the espace-adhérent.
 * Requires `accounts.create` permission.
 *
 * The password is always generated server-side and emailed to the new user;
 * the account is flagged `must_reset = 1` so the frontend forces a password
 * change on the first successful login.
 */
function auth_create_account(): void
{
    $actor = require_auth();
    require_permission($actor, 'accounts_create');

    $body = read_json_body();
    $email = strtolower(trim((string)($body['email'] ?? '')));
    $displayName = trim((string)($body['displayName'] ?? ''));
    if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        json_error('invalid_email', 'Email invalide.', 400);
    }
    if ($displayName === '') $displayName = $email;

    $pdo = db();
    $exists = $pdo->prepare('SELECT 1 FROM users WHERE email = ? LIMIT 1');
    $exists->execute([$email]);
    if ($exists->fetch()) {
        json_error('email_taken', 'Un compte existe déjà avec cet email.', 409);
    }

    $tempPassword = generate_temp_password(12);

    $uid = new_id(24);
    $letter = $body['memberTypeLetter'] ?? null;
    if ($letter !== null) $letter = strtoupper(substr((string)$letter, 0, 1));

    // 24h trial flag — when set, the new account starts the trial countdown
    // on first dashboard use. The column is created on demand for legacy DBs.
    $trialStartedAt = null;
    if (!empty($body['trialStartedAt'])) {
        ensure_column('users', 'trial_started_at', 'DATETIME NULL');
        ensure_column('users', 'trial_first_used_at', 'DATETIME NULL');
        $ts = strtotime((string)$body['trialStartedAt']);
        $trialStartedAt = $ts ? gmdate('Y-m-d H:i:s', $ts) : gmdate('Y-m-d H:i:s');
    }

    $pdo->prepare(
        'INSERT INTO users
            (uid, email, password_hash, must_reset, display_name, first_name, last_name,
             role, status, category, member_type, member_type_letter, birth_date,
             license_number, mobile, address, cotisations, created_at)
         VALUES
            (:uid, :email, :password_hash, 1, :display_name, :first_name, :last_name,
             :role, :status, :category, :member_type, :member_type_letter, :birth_date,
             :license_number, :mobile, :address, :cotisations, NOW())'
    )->execute([
        ':uid' => $uid,
        ':email' => $email,
        ':password_hash' => password_hash($tempPassword, PASSWORD_BCRYPT),
        ':display_name' => $displayName,
        ':first_name' => $body['firstName'] ?? null,
        ':last_name' => $body['lastName'] ?? null,
        ':role' => (string)($body['role'] ?? 'member'),
        ':status' => (string)($body['status'] ?? 'active'),
        ':category' => $body['category'] ?? null,
        ':member_type' => $body['memberType'] ?? null,
        ':member_type_letter' => $letter,
        ':birth_date' => $body['birthDate'] ?? null,
        ':license_number' => $body['licenseNumber'] ?? null,
        ':mobile' => $body['mobile'] ?? null,
        ':address' => $body['address'] ?? null,
        ':cotisations' => isset($body['cotisations']) ? json_encode($body['cotisations'], JSON_UNESCAPED_UNICODE) : null,
    ]);

    if ($trialStartedAt !== null) {
        $pdo->prepare('UPDATE users SET trial_started_at = ? WHERE uid = ?')
            ->execute([$trialStartedAt, $uid]);
    }

    // Import groupé : l'administrateur peut créer les comptes sans envoyer
    // tout de suite les identifiants (le membre utilisera « mot de passe
    // oublié », ou l'invitation sera envoyée plus tard).
    $sendWelcome = !array_key_exists('sendWelcomeEmail', $body) || !empty($body['sendWelcomeEmail']);
    $emailSent = $sendWelcome ? send_welcome_email($email, $displayName, $tempPassword) : false;

    $row = $pdo->prepare('SELECT * FROM users WHERE uid = ? LIMIT 1');
    $row->execute([$uid]);
    json_response([
        'ok'           => true,
        'user'         => user_profile_view($row->fetch()),
        'emailSent'    => $emailSent,
        // The admin that just created the account is allowed to see the
        // one-shot password — they need it to pass on if the welcome email
        // fails (spam, SPF/DKIM issues, typo, etc.). The account is
        // `must_reset=1` anyway so this value is only usable for first login.
        'tempPassword' => $tempPassword,
    ]);
}

/**
 * Super-admin SMTP diagnostic. Attempts to send a minimal test email to the
 * address supplied in the request (or the caller's own email) and returns
 * whether it worked + any buffered error_log lines. Used from the admin UI
 * when welcome / reset emails are not arriving.
 */
function auth_test_mail(): void
{
    global $CONFIG;
    $actor = require_auth();
    require_super_admin($actor);

    $body = read_json_body();
    $to = strtolower(trim((string)($body['to'] ?? $actor['email'] ?? '')));
    if ($to === '' || !filter_var($to, FILTER_VALIDATE_EMAIL)) {
        json_error('invalid_email', 'Email destinataire invalide.', 400);
    }

    // Give the diagnostic a hard budget so we always return JSON. send_mail's
    // internal 15s-per-read loop can otherwise pile up past max_execution_time
    // when the SMTP server hangs, which shows as "Failed to fetch" in the UI.
    @set_time_limit(30);

    $host = (string)($CONFIG['smtp']['host'] ?? '');
    $port = (int)($CONFIG['smtp']['port'] ?? 0);
    $encryption = strtolower((string)($CONFIG['smtp']['encryption'] ?? ''));

    $buffer = [];
    $tmpLog = @tempnam(sys_get_temp_dir(), 'aaj-mail-');
    $originalErrorLog = (string)ini_get('error_log');
    if ($tmpLog !== false) @ini_set('error_log', $tmpLog);

    $tcpOk = null;
    $tcpErrno = 0;
    $tcpErrstr = '';
    $elapsedMs = 0;
    $ok = false;

    // Swallow any stray output from mail.php warnings so the JSON stays clean.
    if (ob_get_level() === 0) ob_start();

    try {
        // 1. Fast TCP pre-check (3s) — skipped if host/port look wrong.
        if ($host !== '' && $port > 0) {
            $remote = $encryption === 'ssl' ? "ssl://$host:$port" : "$host:$port";
            $ctx = stream_context_create();
            $t0 = microtime(true);
            $probe = @stream_socket_client($remote, $tcpErrno, $tcpErrstr, 3, STREAM_CLIENT_CONNECT, $ctx);
            $tcpOk = (bool)$probe;
            if ($probe) fclose($probe);
            if (!$tcpOk) {
                $buffer[] = "TCP probe failed: $tcpErrstr (errno=$tcpErrno)";
            }
        } else {
            $buffer[] = 'SMTP host/port not configured.';
        }

        // 2. Full SMTP send — only attempted if the probe succeeded.
        if ($tcpOk) {
            $t0 = microtime(true);
            $ok = @send_mail(
                $to,
                (string)($actor['display_name'] ?? ''),
                'Test SMTP — Architectes de Jerba',
                '<p>Ceci est un email de test envoyé depuis l\'espace admin AAJ.</p>'
                . '<p>Si vous recevez ce message, la configuration SMTP fonctionne.</p>'
            );
            $elapsedMs = (int)round((microtime(true) - $t0) * 1000);
        }
    } catch (Throwable $e) {
        $buffer[] = 'Exception: ' . $e->getMessage();
    }

    // Drop any captured output (SSL warnings, etc.) so the response is pure JSON.
    if (ob_get_level() > 0) { $stray = ob_get_clean(); if ($stray !== false && $stray !== '') $buffer[] = 'stdout: ' . trim($stray); }

    if ($tmpLog !== false) {
        @ini_set('error_log', $originalErrorLog);
        $raw = @file_get_contents($tmpLog);
        if ($raw !== false) {
            foreach (explode("\n", $raw) as $line) {
                $line = trim($line);
                if ($line !== '') $buffer[] = $line;
            }
        }
        @unlink($tmpLog);
    }

    json_response([
        'ok'        => $ok,
        'to'        => $to,
        'tcpOk'     => $tcpOk,
        'elapsedMs' => $elapsedMs,
        'smtp'      => [
            'host'       => $host,
            'port'       => $port,
            'encryption' => $encryption,
            'from_email' => (string)($CONFIG['smtp']['from_email'] ?? ''),
            'from_name'  => (string)($CONFIG['smtp']['from_name'] ?? ''),
            'has_password' => !empty($CONFIG['smtp']['password']),
        ],
        'log'       => $buffer,
    ]);
}

/**
 * Change the current user's password. Used both for the forced first-login
 * change (must_reset = 1, no current password required — the temp password
 * was just used to log in) and for voluntary password changes (which require
 * the current password to be supplied).
 */
function auth_password_change(): void
{
    $user = require_auth();
    $body = read_json_body();
    $newPassword = (string)($body['password'] ?? $body['newPassword'] ?? '');
    $currentPassword = (string)($body['currentPassword'] ?? '');

    if (strlen($newPassword) < 6) {
        json_error('weak_password', 'Mot de passe trop court (6 caractères min).', 400);
    }

    $mustReset = (int)($user['must_reset'] ?? 0) === 1;
    if (!$mustReset) {
        if ($currentPassword === '' ||
            !password_verify($currentPassword, (string)($user['password_hash'] ?? ''))) {
            json_error('invalid_current_password', 'Mot de passe actuel incorrect.', 401);
        }
    }

    $hash = password_hash($newPassword, PASSWORD_BCRYPT);
    db()->prepare('UPDATE users SET password_hash = ?, must_reset = 0 WHERE uid = ?')
        ->execute([$hash, $user['uid']]);

    $get = db()->prepare('SELECT * FROM users WHERE uid = ? LIMIT 1');
    $get->execute([$user['uid']]);
    json_response(['ok' => true, 'user' => user_profile_view($get->fetch())]);
}

/**
 * Campagne d'accès par mot de passe — super-admin uniquement.
 *   GET  /auth/access-campaign        aperçu (répartition, comptes sans e-mail)
 *   POST /auth/access-campaign/test   e-mails d'exemple à l'adresse du super-admin
 *   POST /auth/access-campaign/run    { campaign?, confirm: "REINITIALISER" } — lot suivant
 */
function auth_access_campaign(string $method, string $action): void
{
    $actor = require_auth();
    require_super_admin($actor);

    if ($method === 'GET' && $action === '') {
        json_response(access_campaign_preview());
    }
    if ($method === 'POST' && $action === 'test') {
        if (!access_campaign_has_email($actor)) json_error('no_email', 'Votre compte n\'a pas d\'adresse e-mail.', 400);
        $sent = 0;
        $sample = $actor;
        foreach (['paid', 'trial'] as $kind) {
            [$subject, $html] = access_campaign_mail($sample, $kind, 'Exemple7xQ2');
            if (send_mail((string)$actor['email'], access_campaign_name($actor), '[TEST] ' . $subject, $html)) $sent++;
        }
        json_response(['ok' => $sent === 2, 'sent' => $sent, 'to' => $actor['email']]);
    }
    if ($method === 'POST' && $action === 'flush') {
        @set_time_limit(120);
        $r = email_queue_process(15);
        json_response(['sent' => $r['sent'], 'failed' => $r['failed'], 'queue' => access_campaign_queue_status()]);
    }
    if ($method === 'POST' && $action === 'retry') {
        $n = db()->exec(
            "UPDATE email_queue SET status = 'pending', attempts = 0 WHERE event = 'access_campaign' AND status = 'failed'"
        );
        json_response(['retried' => (int)$n, 'queue' => access_campaign_queue_status()]);
    }
    if ($method === 'POST' && $action === 'run') {
        $body = read_json_body();
        if (($body['confirm'] ?? '') !== 'REINITIALISER') {
            json_error('confirm_required', 'Confirmation manquante.', 400);
        }
        if (access_campaign_card_blocks()) {
            json_error(
                'card_login_on',
                'La connexion par carte est encore obligatoire : désactivez-la d\'abord, sinon les adhérents ne pourront pas utiliser leur mot de passe.',
                409
            );
        }
        $campaign = (string)($body['campaign'] ?? '');
        if ($campaign === '') {
            $campaign = 'c' . gmdate('YmdHis');
        } elseif (!preg_match('/^c\d{14}$/', $campaign)) {
            json_error('invalid_campaign', 'Campagne inconnue.', 400);
        }
        json_response(access_campaign_run_batch($campaign));
    }
    json_error('not_found', 'Endpoint inconnu.', 404);
}
