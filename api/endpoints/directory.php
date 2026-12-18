<?php
declare(strict_types=1);

require_once __DIR__ . '/../lib/rate_limit.php';

/**
 * /api/directory — annuaire public des architectes à jour de cotisation.
 *
 * Inscription volontaire (opt-in) : seuls les adhérents qui l'ont demandé
 * dans Mon profil ET à jour de leur cotisation (ou en période de grâce)
 * apparaissent. Jamais d'e-mail ; le téléphone seulement si l'adhérent l'a
 * choisi.
 *
 *   GET /api/directory?q=&city=&specialty=   (public)
 *   GET /api/directory/me                    (adhérent) sa fiche
 *   PUT /api/directory/me                    (adhérent) { visible, city, specialty, website, showPhone, bio }
 */
function handle_directory(string $method, array $rest): void
{
    directory_ensure_table();
    $a = $rest[0] ?? '';
    if ($a === '' && $method === 'GET') { directory_public(); return; }
    if ($a === 'me') {
        $u = require_auth();
        if (is_partner_account($u)) json_error('forbidden', 'Réservé aux adhérents.', 403);
        if ($method === 'GET') { directory_me($u); return; }
        if ($method === 'PUT') { directory_save($u); return; }
    }
    json_error('not_found', 'Endpoint directory inconnu.', 404);
}

function directory_ensure_table(): void
{
    if (table_exists('public_directory')) return;
    db()->exec(
        'CREATE TABLE IF NOT EXISTS public_directory (
            `uid`        VARCHAR(64)   NOT NULL PRIMARY KEY,
            `visible`    TINYINT(1)    NOT NULL DEFAULT 0,
            `city`       VARCHAR(100)  NULL,
            `specialty`  VARCHAR(200)  NULL,
            `website`    VARCHAR(300)  NULL,
            `show_phone` TINYINT(1)    NOT NULL DEFAULT 0,
            `bio`        VARCHAR(600)  NULL,
            `updated_at` DATETIME      NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
}

/** À jour : cotisation de l'année payée, ou de l'année précédente jusqu'au 31 mars. */
function directory_up_to_date(array $row): bool
{
    if (($row['status'] ?? '') !== 'active') return false;
    $now = new DateTimeImmutable('now', new DateTimeZone('Africa/Tunis'));
    $y = (int)$now->format('Y');
    $cot = member_cotisations_of($row);
    if (!empty($cot[(string)$y]['paid'])) return true;
    return (int)$now->format('n') <= 3 && !empty($cot[(string)($y - 1)]['paid']);
}

function directory_public(): void
{
    rate_limit_check('directory', rate_limit_client_ip(), 120, 600, 'Trop de requêtes : réessayez plus tard.');
    rate_limit_record('directory', rate_limit_client_ip());
    $rows = db()->query(
        'SELECT u.uid, u.display_name, u.first_name, u.last_name, u.category, u.license_number, u.mobile, u.photo_url,
                u.status, u.role, u.cotisations, d.city, d.specialty, d.website, d.show_phone, d.bio
           FROM public_directory d JOIN users u ON u.uid = d.uid
          WHERE d.visible = 1 AND u.status = \'active\''
    )->fetchAll();
    $q = mb_strtolower(trim((string)($_GET['q'] ?? '')));
    $city = trim((string)($_GET['city'] ?? ''));
    $items = [];
    $cities = [];
    foreach ($rows as $r) {
        if (in_array((string)$r['role'], ELECTION_NON_MEMBER_ROLES, true) || !directory_up_to_date($r)) continue;
        $name = trim((string)$r['display_name']) ?: trim(($r['first_name'] ?? '') . ' ' . ($r['last_name'] ?? ''));
        if ($r['city']) $cities[$r['city']] = true;
        if ($city !== '' && strcasecmp((string)$r['city'], $city) !== 0) continue;
        if ($q !== '' && !str_contains(mb_strtolower($name . ' ' . $r['specialty'] . ' ' . $r['city'] . ' ' . $r['license_number']), $q)) continue;
        $photo = (string)($r['photo_url'] ?? '');
        $items[] = [
            'name'          => $name,
            'category'      => $r['category'],
            'licenseNumber' => $r['license_number'],
            'city'          => $r['city'],
            'specialty'     => $r['specialty'],
            'website'       => $r['website'],
            'phone'         => !empty($r['show_phone']) ? $r['mobile'] : null,
            'bio'           => $r['bio'],
            // Photo : URL seulement (les photos en base64 alourdiraient la liste).
            'photoUrl'      => preg_match('#^(https?://|/)#', $photo) ? $photo : null,
        ];
    }
    usort($items, fn($a, $b) => strcasecmp((string)$a['name'], (string)$b['name']));
    $cityList = array_keys($cities);
    sort($cityList);
    header('Cache-Control: public, max-age=300');
    json_response(['items' => $items, 'cities' => $cityList]);
}

function directory_me(array $u): void
{
    $stmt = db()->prepare('SELECT * FROM public_directory WHERE uid = ? LIMIT 1');
    $stmt->execute([$u['uid']]);
    $r = $stmt->fetch() ?: [];
    json_response([
        'visible'   => !empty($r['visible']),
        'city'      => $r['city'] ?? '',
        'specialty' => $r['specialty'] ?? '',
        'website'   => $r['website'] ?? '',
        'showPhone' => !empty($r['show_phone']),
        'bio'       => $r['bio'] ?? '',
        'upToDate'  => directory_up_to_date($u),
    ]);
}

function directory_save(array $u): void
{
    $p = read_json_body();
    $web = trim((string)($p['website'] ?? ''));
    if ($web !== '' && !preg_match('#^https?://#i', $web)) $web = 'https://' . $web;
    if ($web !== '' && !filter_var($web, FILTER_VALIDATE_URL)) json_error('invalid_input', 'Adresse du site invalide.', 400);
    db()->prepare(
        'INSERT INTO public_directory (uid, visible, city, specialty, website, show_phone, bio, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
         ON DUPLICATE KEY UPDATE visible = VALUES(visible), city = VALUES(city), specialty = VALUES(specialty),
            website = VALUES(website), show_phone = VALUES(show_phone), bio = VALUES(bio), updated_at = VALUES(updated_at)'
    )->execute([
        $u['uid'], !empty($p['visible']) ? 1 : 0,
        mb_substr(trim((string)($p['city'] ?? '')), 0, 100) ?: null,
        mb_substr(trim((string)($p['specialty'] ?? '')), 0, 200) ?: null,
        mb_substr($web, 0, 300) ?: null,
        !empty($p['showPhone']) ? 1 : 0,
        mb_substr(trim((string)($p['bio'] ?? '')), 0, 600) ?: null,
    ]);
    directory_me($u);
}
