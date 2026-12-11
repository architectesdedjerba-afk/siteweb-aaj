<?php
declare(strict_types=1);

/**
 * Cartes PAU — plans d'aménagement urbain interactifs (Bibliothèque).
 *
 * Inspiré du module « Cartes PAU » de la plateforme Cortoba : chaque carte
 * regroupe des couches GeoJSON (zones + périmètre, voirie projetée, textes
 * du plan), un règlement résumé par zone, un calage (décalage / rotation /
 * échelle) et la liste des documents de la Bibliothèque qui s'y rapportent.
 *
 * Routes (toutes sous /api/pau) :
 *   GET    /                       — liste des cartes (membres actifs)
 *   GET    /{id}/layers/{part}     — couche GeoJSON (membres actifs)
 *   POST   /                       — créer une carte (library_manage)
 *   PUT    /{id}                   — modifier nom, commune, règlement, documents, calage…
 *   DELETE /{id}                   — supprimer la carte et ses couches
 *   PUT    /{id}/layers/{part}     — remplacer une couche (corps = GeoJSON)
 *   DELETE /{id}/layers/{part}     — retirer une couche
 */

// « image » : calage du plan scanné (taille en px, points de calage) ; le
// fichier image lui-même est servi par /pau/{id}/image.
const PAU_LAYER_PARTS = ['zones', 'voirie', 'textes', 'image'];
const PAU_IMAGE_TYPES = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];

function handle_pau(string $method, array $rest): void
{
    $id = $rest[0] ?? '';
    $sub = $rest[1] ?? '';
    $part = $rest[2] ?? '';

    if ($id === '') {
        if ($method === 'GET') { pau_list(); return; }
        if ($method === 'POST') { pau_create(); return; }
        json_error('method_not_allowed', 'Méthode non supportée.', 405);
    }
    if (!preg_match('/^[a-z0-9-]{1,40}$/', $id)) {
        json_error('bad_id', 'Identifiant de carte invalide.', 400);
    }
    if ($sub === '') {
        if ($method === 'PUT') { pau_update($id); return; }
        if ($method === 'DELETE') { pau_delete($id); return; }
        json_error('method_not_allowed', 'Méthode non supportée.', 405);
    }
    if ($sub === 'image' && $part === '') {
        if ($method === 'GET') { pau_image_get($id); return; }
        if ($method === 'PUT') { pau_image_put($id); return; }
        json_error('method_not_allowed', 'Méthode non supportée.', 405);
    }
    if ($sub === 'layers' && in_array($part, PAU_LAYER_PARTS, true)) {
        if ($method === 'GET') { pau_layer_get($id, $part); return; }
        if ($method === 'PUT') { pau_layer_put($id, $part); return; }
        if ($method === 'DELETE') { pau_layer_delete($id, $part); return; }
        json_error('method_not_allowed', 'Méthode non supportée.', 405);
    }
    json_error('not_found', 'Endpoint PAU inconnu.', 404);
}

function pau_require_view(): array
{
    $user = require_auth();
    if (!(is_active_member($user) || user_has_permission($user, 'library_manage'))) {
        json_error('forbidden', 'Accès réservé aux membres actifs.', 403);
    }
    return $user;
}

function pau_require_manage(): array
{
    $user = require_auth();
    if (!(is_admin($user) || user_has_permission($user, 'library_manage'))) {
        json_error('forbidden', 'Droits de gestion de la bibliothèque requis.', 403);
    }
    return $user;
}

function pau_decode(?string $json, $default)
{
    if ($json === null || $json === '') return $default;
    $v = json_decode($json, true);
    return $v === null ? $default : $v;
}

function pau_view(array $r, array $layers): array
{
    $cal = pau_decode($r['calage'] ?? null, []);
    return [
        'id' => $r['id'],
        'nom' => $r['nom'],
        'commune' => $r['commune'] ?? '',
        'actif' => (bool)$r['actif'],
        'ordre' => (int)$r['ordre'],
        'reglement' => pau_decode($r['reglement'] ?? null, null),
        'docIds' => array_values(array_filter((array)pau_decode($r['doc_ids'] ?? null, []), 'is_string')),
        'calage' => [
            'dx' => (float)($cal['dx'] ?? 0),
            'dy' => (float)($cal['dy'] ?? 0),
            'rot' => (float)($cal['rot'] ?? 0),
            'sc' => (float)(($cal['sc'] ?? 1) ?: 1),
        ],
        'affichage' => pau_affichage(pau_decode($r['affichage'] ?? null, [])),
        // part => { size, updatedAt } ; la version sert à invalider le cache navigateur
        'layers' => (object)$layers,
        'updatedAt' => iso_datetime($r['updated_at'] ?? null),
    ];
}

/** Réglages d'affichage par défaut d'une carte (bornés à [0, 1]). */
function pau_affichage($a): array
{
    $a = is_array($a) ? $a : [];
    $n = fn($k, $d) => max(0.0, min(1.0, isset($a[$k]) && is_numeric($a[$k]) ? (float)$a[$k] : $d));
    return [
        'zones' => $n('zones', 0.45),
        'image' => $n('image', 0.85),
        'fond' => $n('fond', 0),
    ];
}

function pau_layers_meta(?string $id = null): array
{
    $sql = 'SELECT pau_id, part, LENGTH(data) AS size, updated_at FROM pau_couches';
    $args = [];
    if ($id !== null) { $sql .= ' WHERE pau_id = ?'; $args[] = $id; }
    $st = db()->prepare($sql);
    $st->execute($args);
    $out = [];
    foreach ($st->fetchAll() as $row) {
        $out[$row['pau_id']][$row['part']] = [
            'size' => (int)$row['size'],
            'version' => (string)strtotime((string)$row['updated_at']),
        ];
    }
    return $out;
}

function pau_fetch(string $id): ?array
{
    $st = db()->prepare('SELECT * FROM pau_cartes WHERE id = ?');
    $st->execute([$id]);
    $r = $st->fetch();
    return $r ?: null;
}

function pau_list(): void
{
    $user = pau_require_view();
    $manage = is_admin($user) || user_has_permission($user, 'library_manage');
    $rows = db()->query('SELECT * FROM pau_cartes ORDER BY ordre, nom')->fetchAll();
    $meta = pau_layers_meta();
    $items = [];
    foreach ($rows as $r) {
        if (!$manage && !(int)$r['actif']) continue;
        $items[] = pau_view($r, $meta[$r['id']] ?? []);
    }
    json_response(['items' => $items]);
}

function pau_layer_get(string $id, string $part): void
{
    pau_require_view();
    $st = db()->prepare('SELECT data FROM pau_couches WHERE pau_id = ? AND part = ?');
    $st->execute([$id, $part]);
    $data = $st->fetchColumn();
    if ($data === false) json_error('not_found', 'Couche introuvable.', 404);
    http_response_code(200);
    header('Content-Type: application/json; charset=utf-8');
    // L'URL porte ?v=<version> : la réponse peut rester en cache côté navigateur.
    header('Cache-Control: private, max-age=86400');
    if (!headers_sent() && extension_loaded('zlib') && !ini_get('zlib.output_compression')) {
        ob_start('ob_gzhandler');
    }
    echo $data;
    exit;
}

/** Applique les champs modifiables d'une carte depuis le corps JSON. */
function pau_fields_from_body(array $b): array
{
    $f = [];
    if (array_key_exists('nom', $b)) {
        $nom = trim((string)$b['nom']);
        if ($nom === '') json_error('bad_request', 'Nom de la carte manquant.', 400);
        $f['nom'] = mb_substr($nom, 0, 150);
    }
    if (array_key_exists('commune', $b)) $f['commune'] = mb_substr(trim((string)$b['commune']), 0, 100);
    if (array_key_exists('actif', $b)) $f['actif'] = $b['actif'] ? 1 : 0;
    if (array_key_exists('ordre', $b)) $f['ordre'] = (int)$b['ordre'];
    if (array_key_exists('reglement', $b)) {
        $reg = $b['reglement'];
        if ($reg !== null && !is_array($reg)) json_error('bad_request', 'Règlement invalide.', 400);
        $f['reglement'] = $reg === null ? null : json_encode($reg, JSON_UNESCAPED_UNICODE);
    }
    if (array_key_exists('docIds', $b)) {
        $ids = array_values(array_unique(array_filter(array_map('strval', (array)$b['docIds']), fn($x) => $x !== '')));
        $f['doc_ids'] = json_encode($ids);
    }
    if (array_key_exists('calage', $b)) {
        $c = (array)$b['calage'];
        $sc = (float)($c['sc'] ?? 1);
        $f['calage'] = json_encode([
            'dx' => (float)($c['dx'] ?? 0),
            'dy' => (float)($c['dy'] ?? 0),
            'rot' => (float)($c['rot'] ?? 0),
            'sc' => $sc > 0 ? $sc : 1,
        ]);
    }
    if (array_key_exists('affichage', $b)) {
        $f['affichage'] = json_encode(pau_affichage($b['affichage']));
    }
    return $f;
}

function pau_slug(string $nom): string
{
    $s = function_exists('iconv') ? (string)@iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $nom) : $nom;
    $s = trim(strtolower((string)preg_replace('/[^a-z0-9]+/i', '-', $s)), '-');
    $s = substr($s !== '' ? $s : 'pau', 0, 30);
    $id = $s;
    $i = 2;
    while (pau_fetch($id)) $id = $s . '-' . $i++;
    return $id;
}

function pau_create(): void
{
    pau_require_manage();
    $b = read_json_body();
    if (trim((string)($b['nom'] ?? '')) === '') json_error('bad_request', 'Nom de la carte manquant.', 400);
    $f = pau_fields_from_body($b);
    // Identifiant imposé (import Cortoba) s'il est valide et libre, sinon dérivé du nom
    $want = strtolower(trim((string)($b['id'] ?? '')));
    $id = ($want !== '' && preg_match('/^[a-z0-9-]{1,40}$/', $want) && !pau_fetch($want))
        ? $want : pau_slug($f['nom']);
    $f['id'] = $id;
    $cols = array_keys($f);
    $sql = 'INSERT INTO pau_cartes (' . implode(',', array_map(fn($c) => "`$c`", $cols)) . ') VALUES ('
        . implode(',', array_fill(0, count($cols), '?')) . ')';
    db()->prepare($sql)->execute(array_values($f));
    json_response(['item' => pau_view(pau_fetch($id), [])], 201);
}

function pau_update(string $id): void
{
    pau_require_manage();
    if (!pau_fetch($id)) json_error('not_found', 'Carte introuvable.', 404);
    $f = pau_fields_from_body(read_json_body());
    if ($f) {
        $set = implode(',', array_map(fn($c) => "`$c` = ?", array_keys($f)));
        db()->prepare("UPDATE pau_cartes SET $set, updated_at = NOW() WHERE id = ?")
            ->execute([...array_values($f), $id]);
    }
    $meta = pau_layers_meta($id);
    json_response(['item' => pau_view(pau_fetch($id), $meta[$id] ?? [])]);
}

function pau_delete(string $id): void
{
    pau_require_manage();
    pau_image_delete_files($id);
    db()->prepare('DELETE FROM pau_couches WHERE pau_id = ?')->execute([$id]);
    db()->prepare('DELETE FROM pau_cartes WHERE id = ?')->execute([$id]);
    json_response(['ok' => true]);
}

function pau_layer_put(string $id, string $part): void
{
    pau_require_manage();
    if (!pau_fetch($id)) json_error('not_found', 'Carte introuvable.', 404);
    $raw = (string)file_get_contents('php://input');
    if (strlen($raw) > 40 * 1024 * 1024) json_error('too_large', 'Couche trop volumineuse (max 40 Mo).', 413);
    $gj = json_decode($raw, true);
    if ($part === 'image') {
        // Calage du plan scanné : { w, h, points: [{ px: [x, y], ll: [lat, lng] }], mode }
        if (!is_array($gj) || (int)($gj['w'] ?? 0) <= 0 || (int)($gj['h'] ?? 0) <= 0 || !is_array($gj['points'] ?? null)) {
            json_error('bad_image_cfg', 'Calage du plan invalide.', 400);
        }
    } elseif (!is_array($gj) || !in_array($gj['type'] ?? '', ['FeatureCollection', 'Feature'], true)) {
        json_error('bad_geojson', 'GeoJSON invalide (FeatureCollection ou Feature attendu).', 400);
    }
    db()->prepare(
        'INSERT INTO pau_couches (pau_id, part, data) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = NOW()'
    )->execute([$id, $part, $raw]); // validé ci-dessus ; stocké tel quel (préserve les objets vides)
    db()->prepare('UPDATE pau_cartes SET updated_at = NOW() WHERE id = ?')->execute([$id]);
    $meta = pau_layers_meta($id);
    json_response(['item' => pau_view(pau_fetch($id), $meta[$id] ?? [])]);
}

function pau_layer_delete(string $id, string $part): void
{
    pau_require_manage();
    if ($part === 'image') pau_image_delete_files($id);
    db()->prepare('DELETE FROM pau_couches WHERE pau_id = ? AND part = ?')->execute([$id, $part]);
    $meta = pau_layers_meta($id);
    $r = pau_fetch($id);
    if (!$r) json_error('not_found', 'Carte introuvable.', 404);
    json_response(['item' => pau_view($r, $meta[$id] ?? [])]);
}

// ----------------------------------------------------------------------
// Plan scanné (fichier image)
// ----------------------------------------------------------------------

function pau_image_dir(): string
{
    global $CONFIG;
    $dir = rtrim((string)$CONFIG['uploads']['storage_dir'], '/\\') . DIRECTORY_SEPARATOR . 'pau';
    if (!is_dir($dir) && !@mkdir($dir, 0750, true) && !is_dir($dir)) {
        json_error('storage_error', 'Impossible de créer le dossier des plans.', 500);
    }
    return $dir;
}

function pau_image_find(string $id): ?string
{
    foreach (PAU_IMAGE_TYPES as $ext) {
        $f = pau_image_dir() . DIRECTORY_SEPARATOR . $id . '.' . $ext;
        if (is_file($f)) return $f;
    }
    return null;
}

function pau_image_delete_files(string $id): void
{
    foreach (PAU_IMAGE_TYPES as $ext) {
        $f = pau_image_dir() . DIRECTORY_SEPARATOR . $id . '.' . $ext;
        if (is_file($f)) @unlink($f);
    }
}

function pau_image_get(string $id): void
{
    pau_require_view();
    $f = pau_image_find($id);
    if (!$f) json_error('not_found', 'Plan introuvable.', 404);
    $mime = array_search(pathinfo($f, PATHINFO_EXTENSION), PAU_IMAGE_TYPES, true) ?: 'application/octet-stream';
    http_response_code(200);
    header('Content-Type: ' . $mime);
    header('Content-Length: ' . filesize($f));
    header('Cache-Control: private, max-age=86400');
    readfile($f);
    exit;
}

/** Corps brut = image JPEG, PNG ou WebP (max 30 Mo). */
function pau_image_put(string $id): void
{
    pau_require_manage();
    if (!pau_fetch($id)) json_error('not_found', 'Carte introuvable.', 404);
    $raw = (string)file_get_contents('php://input');
    if ($raw === '') json_error('bad_request', 'Image manquante.', 400);
    if (strlen($raw) > 30 * 1024 * 1024) json_error('too_large', 'Image trop volumineuse (max 30 Mo).', 413);
    $info = @getimagesizefromstring($raw);
    $mime = $info['mime'] ?? '';
    if (!isset(PAU_IMAGE_TYPES[$mime])) json_error('bad_image', 'Format non pris en charge : JPG, PNG ou WebP.', 400);
    pau_image_delete_files($id);
    $f = pau_image_dir() . DIRECTORY_SEPARATOR . $id . '.' . PAU_IMAGE_TYPES[$mime];
    if (file_put_contents($f, $raw) === false) json_error('storage_error', 'Enregistrement du plan impossible.', 500);
    json_response(['ok' => true, 'w' => (int)$info[0], 'h' => (int)$info[1], 'size' => strlen($raw)]);
}
