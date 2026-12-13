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

    $now = $now ?? new DateTimeImmutable('now', new DateTimeZone('Africa/Tunis'));
    $year = (int)$now->format('Y');
    $cot = !empty($user['cotisations']) ? json_decode((string)$user['cotisations'], true) : null;
    if (!is_array($cot)) $cot = [];
    if (!empty($cot[(string)$year]['paid'])) return false;
    if ((int)$now->format('n') <= COTISATION_GRACE_LAST_MONTH && !empty($cot[(string)($year - 1)]['paid'])) {
        return false;
    }
    return true;
}

/** L'essai 24h concerne-t-il ce compte (essai accordé, aucune cotisation payée, simple membre) ? */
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
    if (empty($user['trial_first_used_at'])) return false;
    $start = strtotime((string)$user['trial_first_used_at'] . ' UTC');
    if (!$start) return false;
    return ($now ?? time()) >= $start + TRIAL_DURATION_SECONDS;
}

function trial_route_allowed(string $uid): bool
{
    $method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
    $path = (string)(parse_url((string)($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH) ?: '/');
    if (!preg_match('#/api/?(.*)$#', $path, $m)) return false;
    $p = trim($m[1], '/');
    if (in_array($p, ['auth/me', 'auth/logout', 'auth/login', 'auth/password'], true)) return true;
    if ($method === 'GET' && $p === 'collections/users/' . $uid) return true;
    // Déclarer son paiement (et joindre un justificatif) depuis l'écran de blocage.
    if ($method === 'POST' && in_array($p, ['members/declarations', 'files'], true)) return true;
    if ($method === 'GET' && $p === 'members/declarations/mine') return true;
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
        'createdAt'         => iso_datetime($row['created_at'] ?? null),
        'archivedAt'        => iso_datetime($row['archived_at'] ?? null),
        'dashboardLayout'   => !empty($row['dashboard_layout'])
            ? (json_decode((string)$row['dashboard_layout'], true) ?: null)
            : null,
    ];
}
