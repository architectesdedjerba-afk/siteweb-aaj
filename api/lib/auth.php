<?php
declare(strict_types=1);

/**
 * Auth helpers — load the current user from the JWT cookie.
 */

function current_user(): ?array
{
    static $cache = null;
    if ($cache !== null) return $cache ?: null;

    $token = jwt_cookie_read();
    if (!$token) {
        $cache = false;
        return null;
    }
    $payload = jwt_verify($token);
    if (!$payload || !isset($payload['uid'])) {
        $cache = false;
        return null;
    }

    $stmt = db()->prepare('SELECT * FROM users WHERE uid = ? LIMIT 1');
    $stmt->execute([$payload['uid']]);
    $user = $stmt->fetch();
    if (!$user) {
        $cache = false;
        return null;
    }
    // Session revocation: bumping users.session_epoch (card lost / revoked)
    // invalidates every token signed before. Tokens without `ep` predate the
    // feature and count as epoch 0.
    if (array_key_exists('session_epoch', $user)
        && (int)$user['session_epoch'] !== (int)($payload['ep'] ?? 0)) {
        $cache = false;
        return null;
    }
    // Application mobile : un seul téléphone connecté à la fois. Le jeton doit
    // correspondre au téléphone enregistré dans users.app_session_id (libéré
    // à la déconnexion, ou par un admin via « Déconnecter partout »).
    $kind = (string)($payload['kind'] ?? '');
    if ($kind === 'app' && array_key_exists('app_session_id', $user)
        && !hash_equals((string)($user['app_session_id'] ?? ''), (string)($payload['asid'] ?? ''))) {
        $GLOBALS['auth_reject_reason'] = 'device_released';
        $cache = false;
        return null;
    }
    // Jetons émis avant les règles PC 30 min / téléphone unique : sur PC on
    // ne les garde que s'ils ont moins de 30 min ; dans l'application ils
    // restent valides jusqu'au prochain /auth/refresh, qui les convertit.
    if ($kind === '' && !is_app_request()
        && (int)($payload['iat'] ?? 0) + session_web_idle_seconds() <= time()) {
        $cache = false;
        return null;
    }
    $GLOBALS['auth_token_payload'] = $payload;
    // Essai 24h — démarrage du compteur côté serveur, dès la première requête
    // authentifiée après le changement du mot de passe temporaire. Le client
    // ne peut donc ni l'éviter ni choisir l'heure.
    if (trial_applies($user)
        && empty($user['trial_first_used_at'])
        && (int)($user['must_reset'] ?? 0) === 0) {
        $now = gmdate('Y-m-d H:i:s');
        db()->prepare('UPDATE users SET trial_first_used_at = ? WHERE uid = ? AND trial_first_used_at IS NULL')
            ->execute([$now, $user['uid']]);
        $user['trial_first_used_at'] = $now;
    }
    // Essai expiré : le compte est traité comme non connecté, sauf pour les
    // quelques routes nécessaires à l'écran "Période d'essai expirée"
    // (auth/me, déconnexion, lecture de son propre profil).
    if (trial_expired($user) && !trial_route_allowed((string)$user['uid'])) {
        $cache = false;
        return null;
    }
    // Cotisation de l'année non réglée (hors délai de grâce) : même traitement
    // que l'essai expiré — seules les routes de l'écran « Cotisation requise »
    // restent accessibles ; partout ailleurs le compte est vu comme anonyme.
    if (cotisation_required($user) && !trial_route_allowed((string)$user['uid'])) {
        $cache = false;
        return null;
    }
    $cache = $user;
    return $user;
}

const TRIAL_DURATION_SECONDS = 86400;

/** Durée de l'essai de ce compte : users.trial_days (essai d'un mois), sinon 24h. */
function trial_duration_seconds(array $user): int
{
    $days = (int)($user['trial_days'] ?? 0);
    return $days > 0 ? $days * 86400 : TRIAL_DURATION_SECONDS;
}

/** Date de fin d'essai (timestamp UTC), ou null si le compteur n'a pas démarré. */
function trial_ends_at(array $user): ?int
{
    if (empty($user['trial_first_used_at'])) return null;
    $start = strtotime((string)$user['trial_first_used_at'] . ' UTC');
    return $start ? $start + trial_duration_seconds($user) : null;
}

// ----------------------------------------------------------------------
// Sessions : PC (navigateur) = 30 min d'inactivité ; application mobile =
// session longue, un seul téléphone à la fois.
// ----------------------------------------------------------------------

/** La requête vient-elle de l'application Android (user-agent « AAJApp ») ? */
function is_app_request(): bool
{
    return stripos((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 'AAJApp') !== false;
}

/** Inactivité tolérée sur PC avant déconnexion (30 min par défaut). */
function session_web_idle_seconds(): int
{
    global $CONFIG;
    return max(300, (int)($CONFIG['jwt']['web_idle_seconds'] ?? 1800));
}

/**
 * Veille de session PC : après 30 min d'inactivité la session est fermée,
 * mais pendant 8 h (depuis la dernière activité) le membre peut la reprendre
 * en retapant seulement son mot de passe. Au-delà, reconnexion complète.
 */
function session_web_resume_seconds(): int
{
    global $CONFIG;
    return max(session_web_idle_seconds(), (int)($CONFIG['jwt']['web_resume_seconds'] ?? 8 * 3600));
}

function resume_cookie_name(): string
{
    global $CONFIG;
    return (string)$CONFIG['jwt']['cookie_name'] . '_resume';
}

/** Pose (ou prolonge) le cookie de reprise du PC. */
function resume_cookie_set(array $user): void
{
    global $CONFIG;
    $ttl = session_web_resume_seconds();
    $token = jwt_sign([
        'uid'  => $user['uid'],
        'kind' => 'resume',
        'ep'   => (int)($user['session_epoch'] ?? 0),
        'iat'  => time(),
        'exp'  => time() + $ttl,
    ]);
    setcookie(resume_cookie_name(), $token, [
        'expires'  => time() + $ttl,
        'path'     => '/',
        'secure'   => (bool)$CONFIG['jwt']['cookie_secure'],
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function resume_cookie_clear(): void
{
    global $CONFIG;
    setcookie(resume_cookie_name(), '', [
        'expires'  => time() - 3600,
        'path'     => '/',
        'secure'   => (bool)$CONFIG['jwt']['cookie_secure'],
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

/** Membre dont la session PC est en veille (cookie de reprise valide), sinon null. */
function resume_cookie_user(): ?array
{
    $token = (string)($_COOKIE[resume_cookie_name()] ?? '');
    if ($token === '') return null;
    $payload = jwt_verify($token);
    if (!$payload || ($payload['kind'] ?? '') !== 'resume' || empty($payload['uid'])) return null;
    $stmt = db()->prepare('SELECT * FROM users WHERE uid = ? LIMIT 1');
    $stmt->execute([$payload['uid']]);
    $user = $stmt->fetch();
    if (!$user) return null;
    // Carte perdue / « Déconnecter partout » : la reprise n'est plus possible.
    if (array_key_exists('session_epoch', $user)
        && (int)$user['session_epoch'] !== (int)($payload['ep'] ?? 0)) {
        return null;
    }
    return $user;
}

/** Durée d'une session de l'application, prolongée à chaque ouverture (1 an par défaut). */
function session_app_ttl_seconds(): int
{
    global $CONFIG;
    return max(86400, (int)($CONFIG['jwt']['app_ttl_seconds'] ?? 365 * 86400));
}

/**
 * Ouvre (ou prolonge) la session du membre et pose le cookie.
 *
 * Depuis l'application, $newDevice réserve le compte pour ce téléphone :
 * c'est le premier téléphone connecté qui garde la session. Tant qu'il ne
 * s'est pas déconnecté (ou que sa session n'a pas expiré), un autre
 * téléphone est refusé (erreur 409 device_already_connected).
 */
function auth_open_session(array $user, array $claims = [], bool $newDevice = true): string
{
    $base = [
        'uid'   => $user['uid'],
        'email' => $user['email'],
        'ep'    => (int)($user['session_epoch'] ?? 0),
    ];
    if (is_app_request()) {
        $ttl = session_app_ttl_seconds();
        $now = gmdate('Y-m-d H:i:s');
        $until = gmdate('Y-m-d H:i:s', time() + $ttl);
        $asid = (string)($claims['asid'] ?? '');
        try {
            if ($newDevice || $asid === '') {
                $asid = bin2hex(random_bytes(16));
                $stmt = db()->prepare(
                    'UPDATE users SET app_session_id = ?, app_session_expires_at = ?
                      WHERE uid = ?
                        AND (app_session_id IS NULL OR app_session_id = \'\'
                             OR app_session_expires_at IS NULL OR app_session_expires_at <= ?)'
                );
                $stmt->execute([$asid, $until, $user['uid'], $now]);
                if ($stmt->rowCount() === 0) {
                    json_error(
                        'device_already_connected',
                        'Votre compte est déjà connecté sur un autre téléphone. '
                        . 'Déconnectez-vous d\'abord de ce téléphone pour vous connecter ici.',
                        409
                    );
                }
            } else {
                db()->prepare('UPDATE users SET app_session_expires_at = ? WHERE uid = ? AND app_session_id = ?')
                    ->execute([$until, $user['uid'], $asid]);
            }
        } catch (PDOException $e) {
            // Colonnes pas encore créées (migration 029) : la session marche,
            // seule la règle « un seul téléphone » attend la migration.
            error_log('[auth] app_session: ' . $e->getMessage());
        }
        $claims = array_merge($claims, ['kind' => 'app', 'asid' => $asid]);
    } else {
        $ttl = session_web_idle_seconds();
        unset($claims['asid']);
        $claims['kind'] = 'web';
        resume_cookie_set($user);
    }
    $token = jwt_sign(array_merge($base, $claims, ['iat' => time(), 'exp' => time() + $ttl]));
    jwt_cookie_set($token, $ttl);
    return $token;
}

/**
 * Un autre téléphone occupe-t-il déjà le compte (session d'application
 * enregistrée et non expirée) ? Vrai seulement pour une requête venant de
 * l'application.
 */
function auth_app_device_busy(array $user): bool
{
    if (!is_app_request()) return false;
    if (empty($user['app_session_id'])) return false;
    $until = (string)($user['app_session_expires_at'] ?? '');
    return $until === '' || strtotime($until . ' UTC') > time();
}

/** Libère le téléphone du membre (déconnexion depuis l'application, ou par un admin). */
function auth_release_app_device(string $uid, ?string $asid = null): void
{
    try {
        if ($asid === null) {
            db()->prepare('UPDATE users SET app_session_id = NULL, app_session_expires_at = NULL WHERE uid = ?')
                ->execute([$uid]);
        } else {
            db()->prepare('UPDATE users SET app_session_id = NULL, app_session_expires_at = NULL WHERE uid = ? AND app_session_id = ?')
                ->execute([$uid, $asid]);
        }
    } catch (PDOException $e) {
        error_log('[auth] app_session release: ' . $e->getMessage());
    }
}

/** Rôles qui ne paient pas de cotisation (et ne sont jamais bloqués). */
const COTISATION_EXEMPT_ROLES = ['admin', 'super-admin', 'representative', 'agent-administration', 'partner'];

/** Dernier mois (1 = janvier) du délai de grâce — miroir de src/lib/cotisation.ts. */
const COTISATION_GRACE_LAST_MONTH = 3;

/**
 * Le compte doit-il être bloqué faute de cotisation ? Vrai pour un simple
 * membre actif dont la cotisation de l'année en cours n'est pas payée, sauf
 * pendant le délai de grâce (1er janvier → 31 mars) si l'année précédente
 * l'est. Les comptes en essai 24h sont gérés par trial_applies/trial_expired.
 */
function cotisation_required(array $user, ?DateTimeImmutable $now = null): bool
{
    if (($user['status'] ?? '') !== 'active') return false;
    if (in_array((string)($user['role'] ?? 'member'), COTISATION_EXEMPT_ROLES, true)) return false;
    if (function_exists('load_role_for_user')) {
        $role = load_role_for_user($user);
        if ($role && !empty($role['isAllAccess'])) return false;
    }
    if (trial_applies($user)) return false;
    return !cotisation_access_ok($user, $now);
}

/**
 * Cotisation à jour pour l'accès : année en cours payée, ou année précédente
 * payée pendant le délai de grâce (1er janvier → 31 mars).
 */
function cotisation_access_ok(array $user, ?DateTimeImmutable $now = null): bool
{
    $now = $now ?? new DateTimeImmutable('now', new DateTimeZone('Africa/Tunis'));
    $year = (int)$now->format('Y');
    $cot = !empty($user['cotisations']) ? json_decode((string)$user['cotisations'], true) : null;
    if (!is_array($cot)) $cot = [];
    if (!empty($cot[(string)$year]['paid'])) return true;
    return (int)$now->format('n') <= COTISATION_GRACE_LAST_MONTH && !empty($cot[(string)($year - 1)]['paid']);
}

/**
 * L'essai concerne-t-il ce compte ? Essai accordé, simple membre, et
 * cotisation pas à jour. Essai 24h (validation d'adhésion) : aucune
 * cotisation payée. Essai d'un mois (trial_days, campagne d'accès) : dès que
 * la cotisation de l'année est réglée, l'essai cesse et l'accès est normal.
 */
function trial_applies(array $user): bool
{
    if (empty($user['trial_started_at'])) return false;
    if (in_array((string)($user['role'] ?? 'member'), ['admin', 'super-admin', 'representative'], true)) {
        return false;
    }
    if (function_exists('load_role_for_user')) {
        $role = load_role_for_user($user);
        if ($role && !empty($role['isAllAccess'])) return false;
    }
    if ((int)($user['trial_days'] ?? 0) > 0) return !cotisation_access_ok($user);
    $cot = !empty($user['cotisations']) ? json_decode((string)$user['cotisations'], true) : null;
    if (is_array($cot)) {
        foreach ($cot as $entry) {
            if (is_array($entry) && !empty($entry['paid'])) return false;
        }
    }
    return true;
}

function trial_expired(array $user, ?int $now = null): bool
{
    if (!trial_applies($user)) return false;
    $end = trial_ends_at($user);
    if ($end === null) return false;
    return ($now ?? time()) >= $end;
}

function trial_route_allowed(string $uid): bool
{
    $method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
    $path = (string)(parse_url((string)($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH) ?: '/');
    if (!preg_match('#/api/?(.*)$#', $path, $m)) return false;
    $p = trim($m[1], '/');
    if (in_array($p, ['auth/me', 'auth/logout', 'auth/login', 'auth/password', 'auth/refresh'], true)) return true;
    if ($method === 'GET' && $p === 'collections/users/' . $uid) return true;
    // Déclarer son paiement (et joindre un justificatif) depuis l'écran de blocage.
    if ($method === 'POST' && in_array($p, ['members/declarations', 'files'], true)) return true;
    if ($method === 'GET' && $p === 'members/declarations/mine') return true;
    // Payer sa cotisation par carte (ClicToPay) depuis l'écran de blocage.
    if ($method === 'GET' && $p === 'payments/options') return true;
    if ($method === 'POST' && $p === 'payments/cotisation') return true;
    return false;
}

function require_auth(): array
{
    $user = current_user();
    if (!$user) {
        json_error('unauthenticated', 'Connexion requise.', 401);
    }
    return $user;
}

function require_active(): array
{
    $user = require_auth();
    if (($user['status'] ?? 'pending') !== 'active') {
        json_error('inactive_account', 'Compte inactif.', 403);
    }
    return $user;
}

/**
 * Public profile for a user row — maps DB columns to the shape the
 * frontend already expects (same keys as Firestore users/{uid}).
 */
function user_profile_view(array $row): array
{
    $cotisations = null;
    if (!empty($row['cotisations'])) {
        $cotisations = json_decode((string)$row['cotisations'], true);
    }
    return [
        'id'                => $row['uid'],
        'uid'               => $row['uid'],
        'email'             => $row['email'],
        'displayName'       => $row['display_name'] ?? '',
        'firstName'         => $row['first_name'] ?? null,
        'lastName'          => $row['last_name'] ?? null,
        'role'              => $row['role'] ?? 'member',
        'status'            => $row['status'] ?? 'pending',
        'mustReset'         => (bool)($row['must_reset'] ?? 0),
        'category'          => $row['category'] ?? null,
        'memberType'        => $row['member_type'] ?? null,
        'memberTypeLetter'  => $row['member_type_letter'] ?? null,
        'birthDate'         => $row['birth_date'] ?? null,
        'licenseNumber'     => $row['license_number'] ?? null,
        'mobile'            => $row['mobile'] ?? null,
        'address'           => $row['address'] ?? null,
        'photoBase64'       => $row['photo_url'] ?? null, // kept as field name for compat; value may be a URL
        'cotisations'       => $cotisations,
        'trialStartedAt'    => iso_datetime($row['trial_started_at'] ?? null),
        'trialFirstUsedAt'  => iso_datetime($row['trial_first_used_at'] ?? null),
        'trialDays'         => isset($row['trial_days']) ? (int)$row['trial_days'] : null,
        'createdAt'         => iso_datetime($row['created_at'] ?? null),
        'archivedAt'        => iso_datetime($row['archived_at'] ?? null),
        'dashboardLayout'   => !empty($row['dashboard_layout'])
            ? (json_decode((string)$row['dashboard_layout'], true) ?: null)
            : null,
    ];
}
