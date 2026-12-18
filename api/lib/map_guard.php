<?php
declare(strict_types=1);

/**
 * Protection des cartes (PAU, Djerba UNESCO).
 *
 * Objectif : qu'aucune donnée cartographique (GeoJSON, calage, plan scanné)
 * ne soit lisible ou téléchargeable tel quel depuis le navigateur — ni en
 * ouvrant l'URL de l'API dans un onglet, ni en copiant une réponse depuis
 * l'onglet Réseau des outils de développement (F12).
 *
 *  1. Requêtes « cartes » acceptées uniquement depuis l'application :
 *     en-tête X-AAJ-Map obligatoire, navigation directe (barre d'adresse,
 *     « ouvrir dans un nouvel onglet », lien de téléchargement) et appels
 *     inter-sites refusés.
 *  2. Réponses chiffrées (AES-128-CTR, après compression gzip). La clé est
 *     propre à chaque utilisateur et change chaque jour : une réponse copiée
 *     depuis F12 est illisible seule, et la clé ne déchiffre que les
 *     réponses de ce compte pour cette journée.
 *  3. Aucune mise en cache disque (Cache-Control: no-store).
 *  4. Limitation du nombre de requêtes par utilisateur (anti-aspiration).
 *
 * Format binaire d'une réponse :
 *   "AAJM" (4) | kid (8, date AAAAMMJJ) | iv (16) | AES-128-CTR(gzip(données))
 */

const MAP_GUARD_MAGIC = 'AAJM';
const MAP_GUARD_RATE_PER_HOUR = 600;

/** Vérifie que l'appel vient bien de l'application (pas d'un onglet / lien). */
function map_guard_check_request(array $user): void
{
    $hdr = (string)($_SERVER['HTTP_X_AAJ_MAP'] ?? '');
    $mode = strtolower((string)($_SERVER['HTTP_SEC_FETCH_MODE'] ?? ''));
    $dest = strtolower((string)($_SERVER['HTTP_SEC_FETCH_DEST'] ?? ''));
    $site = strtolower((string)($_SERVER['HTTP_SEC_FETCH_SITE'] ?? ''));
    if ($hdr !== '1'
        || $mode === 'navigate'
        || in_array($dest, ['document', 'iframe', 'frame', 'embed', 'object', 'image'], true)
        || ($site !== '' && $site !== 'same-origin')) {
        json_error('forbidden', 'Accès direct aux cartes non autorisé.', 403);
    }
    map_guard_rate_limit((string)($user['uid'] ?? ''));
}

/** Compteur horaire par utilisateur (fichier temporaire, sans table SQL). */
function map_guard_rate_limit(string $uid): void
{
    if ($uid === '') return;
    $dir = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'aaj-map-guard';
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) return;
    $f = $dir . DIRECTORY_SEPARATOR . hash('sha256', $uid) . '-' . gmdate('YmdH');
    $fh = @fopen($f, 'c+');
    if (!$fh) return;
    try {
        if (!flock($fh, LOCK_EX)) return;
        $n = (int)stream_get_contents($fh) + 1;
        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, (string)$n);
        fflush($fh);
        flock($fh, LOCK_UN);
    } finally {
        fclose($fh);
    }
    if ($n > MAP_GUARD_RATE_PER_HOUR) {
        error_log('[map_guard] limite atteinte pour ' . $uid);
        json_error('rate_limited', 'Trop de requêtes sur les cartes, réessayez plus tard.', 429);
    }
}

function map_guard_available(): bool
{
    return function_exists('openssl_encrypt') && function_exists('gzencode');
}

/** Clé AES-128 propre à l'utilisateur et au jour (kid = AAAAMMJJ, UTC). */
function map_guard_key(string $uid, string $kid): string
{
    global $CONFIG;
    $secret = (string)($CONFIG['jwt']['secret'] ?? '');
    return substr(hash_hmac('sha256', "aaj-map|$uid|$kid", $secret, true), 0, 16);
}

function map_guard_no_cache_headers(): void
{
    header('Cache-Control: no-store, no-cache, must-revalidate, private');
    header('Pragma: no-cache');
    header('X-Content-Type-Options: nosniff');
    header('Content-Disposition: inline');
}

/** GET /api/map-key — clé du jour (à importer côté client, non exportable). */
function handle_map_key(string $method): void
{
    if ($method !== 'GET') json_error('method_not_allowed', 'Méthode non supportée.', 405);
    $user = require_auth();
    map_guard_check_request($user);
    if (!map_guard_available()) json_error('unavailable', 'Chiffrement indisponible sur le serveur.', 500);
    $kid = gmdate('Ymd');
    map_guard_no_cache_headers();
    json_response([
        'kid' => $kid,
        'k' => base64_encode(map_guard_key((string)$user['uid'], $kid)),
    ]);
}

/** Envoie des données cartographiques chiffrées puis termine la requête. */
function map_guard_send(array $user, string $data): void
{
    if (!map_guard_available()) json_error('unavailable', 'Chiffrement indisponible sur le serveur.', 500);
    $kid = gmdate('Ymd');
    $iv = random_bytes(16);
    $plain = gzencode($data, 5);
    $ct = openssl_encrypt($plain, 'aes-128-ctr', map_guard_key((string)$user['uid'], $kid), OPENSSL_RAW_DATA, $iv);
    if ($ct === false) json_error('server_error', 'Chiffrement impossible.', 500);
    // Données déjà compressées puis chiffrées : aucune recompression (zlib PHP,
    // mod_deflate), qui fausserait la longueur ou corromprait le binaire.
    @ini_set('zlib.output_compression', 'Off');
    if (function_exists('apache_setenv')) @apache_setenv('no-gzip', '1');
    while (ob_get_level() > 0) @ob_end_clean();
    http_response_code(200);
    header('Content-Type: application/octet-stream');
    map_guard_no_cache_headers();
    echo MAP_GUARD_MAGIC . $kid . $iv . $ct;
    exit;
}
