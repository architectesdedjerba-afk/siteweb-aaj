<?php
declare(strict_types=1);

/**
 * Connexion au Portail Djerba UNESCO avec un compte AAJ.
 *
 *   GET /api/sso/unesco-portal?state=…[&retry=1]
 *
 * Le portail (autre site, géré par l'INP) envoie l'adhérent ici. Si
 * l'adhérent est connecté et actif, on le renvoie vers le portail avec un
 * jeton HS256 signé du secret partagé (config 'unesco_portal'), valable
 * 2 minutes et à usage unique (jti vérifié par le portail). S'il n'est pas
 * connecté, on affiche la connexion de l'espace adhérents, qui revient ici
 * une fois la session ouverte (retry=1 évite une boucle si le compte ne
 * peut pas se connecter : cotisation, essai expiré…).
 *
 * L'adresse de retour est fixée par la configuration (jamais lue dans la
 * requête) : le jeton ne peut partir que vers le portail déclaré.
 */

function handle_sso(string $method, array $rest): void
{
    if (($rest[0] ?? '') !== 'unesco-portal' || $method !== 'GET') {
        json_error('not_found', 'Endpoint inconnu.', 404);
    }
    global $CONFIG;
    $c = $CONFIG['unesco_portal'] ?? [];
    $portal = rtrim((string)($c['url'] ?? ''), '/');
    $secret = (string)($c['shared_secret'] ?? '');
    if (empty($c['enabled']) || $portal === '' || strlen($secret) < 32) {
        json_error('not_found', 'Connexion au portail UNESCO non configurée.', 404);
    }
    $callback = $portal . '/api/sso/aaj/callback';

    $state = (string)($_GET['state'] ?? '');
    if (!preg_match('/^[a-f0-9]{16,64}$/', $state)) {
        sso_redirect($callback . '?error=invalid_request');
    }

    $user = current_user();
    if (!$user) {
        if (!empty($_GET['retry'])) sso_redirect($callback . '?error=not_member');
        sso_redirect('/espace-adherents?sso=unesco-portal&state=' . rawurlencode($state));
    }
    if (($user['status'] ?? '') !== 'active' || is_partner_account($user)) {
        sso_redirect($callback . '?error=not_member');
    }

    $token = sso_hs256([
        'iss'           => 'aaj',
        'aud'           => 'unesco-portal',
        'sub'           => (string)$user['uid'],
        'email'         => (string)$user['email'],
        'firstName'     => (string)($user['first_name'] ?? ''),
        'lastName'      => (string)($user['last_name'] ?? ''),
        'mobile'        => (string)($user['mobile'] ?? ''),
        'licenseNumber' => (string)($user['license_number'] ?? ''),
        'state'         => $state,
        'jti'           => bin2hex(random_bytes(16)),
        'iat'           => time(),
        'exp'           => time() + 120,
    ], $secret);
    sso_redirect($callback . '?token=' . rawurlencode($token));
}

function sso_redirect(string $url): void
{
    header('Cache-Control: no-store');
    header('Referrer-Policy: no-referrer');
    header('Location: ' . $url, true, 302);
    exit;
}

function sso_hs256(array $payload, string $secret): string
{
    $h = jwt_b64url_encode((string)json_encode(['typ' => 'JWT', 'alg' => 'HS256']));
    $p = jwt_b64url_encode((string)json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    return $h . '.' . $p . '.' . jwt_b64url_encode(hash_hmac('sha256', $h . '.' . $p, $secret, true));
}
