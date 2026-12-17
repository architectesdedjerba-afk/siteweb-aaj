<?php
declare(strict_types=1);

/**
 * Connexion par carte adhérent — helpers partagés.
 *
 * Parcours :
 *   1. le PC demande une connexion → QR à usage unique (90 s) + code à 2 chiffres ;
 *   2. le téléphone scanne le QR, choisit le code affiché sur le PC
 *      (anti-hameçonnage), puis filme la carte en suivant des gestes tirés
 *      au hasard ;
 *   3. le serveur envoie les images à Gemini, qui lit la carte et juge si
 *      c'est une vraie carte physique ;
 *   4. décision : validée automatiquement, refusée, ou envoyée à un admin
 *      quand l'IA a un doute (ou est indisponible) ;
 *   5. le PC reçoit une session (fermée après 30 min d'inactivité).
 *
 * Limite connue : une carte imprimée ne peut pas prouver sa présence de façon
 * cryptographique. L'analyse vidéo + gestes aléatoires rend la fraude
 * difficile, pas impossible.
 */

// ----------------------------------------------------------------------
// Encrypted settings stored in the database (super-admin screen)
// ----------------------------------------------------------------------

/** AES key derived from the JWT secret (already private to the server). */
function app_secret_key(): string
{
    global $CONFIG;
    return hash('sha256', 'aaj-app-secrets|' . (string)($CONFIG['jwt']['secret'] ?? ''), true);
}

function app_secret_encrypt(string $plain): string
{
    $iv = random_bytes(12);
    $tag = '';
    $ct = openssl_encrypt($plain, 'aes-256-gcm', app_secret_key(), OPENSSL_RAW_DATA, $iv, $tag);
    return base64_encode($iv . $tag . $ct);
}

/** Null when unreadable (e.g. the JWT secret changed since it was saved). */
function app_secret_decrypt(string $stored): ?string
{
    $raw = base64_decode($stored, true);
    if ($raw === false || strlen($raw) < 29) return null;
    $plain = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', app_secret_key(), OPENSSL_RAW_DATA,
        substr($raw, 0, 12), substr($raw, 12, 16));
    return $plain === false ? null : $plain;
}

/** Raw stored settings row for card login (never sent to the browser as is). */
function card_login_db_settings(bool $fresh = false): array
{
    static $cache = null;
    if ($cache !== null && !$fresh) return $cache;
    $cache = [];
    try {
        $stmt = db()->prepare("SELECT value FROM app_secrets WHERE id = 'card_login' LIMIT 1");
        $stmt->execute();
        $v = $stmt->fetchColumn();
        $decoded = is_string($v) ? json_decode($v, true) : null;
        if (is_array($decoded)) $cache = $decoded;
    } catch (Throwable $e) {
        // Table missing before the migration ran: fall back to config.php.
    }
    return $cache;
}

function card_login_save_db_settings(array $values, string $byUid): void
{
    db()->prepare(
        "INSERT INTO app_secrets (id, value, updated_by) VALUES ('card_login', ?, ?)
         ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)"
    )->execute([json_encode($values, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $byUid]);
    card_login_db_settings(true);
}

/**
 * Effective configuration: defaults, overridden by config.php → 'card_login',
 * overridden by what the super-admin saved in the settings screen.
 */
function card_login_config(): array
{
    global $CONFIG;
    $c = is_array($CONFIG['card_login'] ?? null) ? $CONFIG['card_login'] : [];
    $g = is_array($c['gemini'] ?? null) ? $c['gemini'] : [];
    $db = card_login_db_settings();

    $apiKey = (string)($g['api_key'] ?? '');
    $keySource = $apiKey !== '' ? 'config' : 'none';
    if (!empty($db['gemini_api_key_enc'])) {
        $k = app_secret_decrypt((string)$db['gemini_api_key_enc']);
        if ($k !== null && $k !== '') {
            $apiKey = $k;
            $keySource = 'admin';
        }
    }

    return [
        'enabled'                     => (bool)($db['enabled'] ?? $c['enabled'] ?? true),
        'require_for_members'         => (bool)($db['require_for_members'] ?? $c['require_for_members'] ?? false),
        'require_for_admins'          => (bool)($db['require_for_admins'] ?? $c['require_for_admins'] ?? false),
        'session_days'                => max(1, (int)($c['session_days'] ?? 7)),
        'scan_ttl_seconds'            => max(30, (int)($c['scan_ttl_seconds'] ?? 90)),
        'request_ttl_seconds'         => max(120, (int)($c['request_ttl_seconds'] ?? 900)),
        'auto_approve_min_confidence' => (float)($c['auto_approve_min_confidence'] ?? 0.85),
        'auto_reject_min_confidence'  => (float)($c['auto_reject_min_confidence'] ?? 0.9),
        'frames_retention_days'       => max(1, (int)($c['frames_retention_days'] ?? 30)),
        'max_starts_per_ip_per_hour'  => max(1, (int)($c['max_starts_per_ip_per_hour'] ?? 30)),
        // Provisional extension: cards whose validity ends in `grace_end_year`
        // stay accepted until `grace_until` (Y-m-d, included).
        'grace_end_year'              => (int)($db['grace_end_year'] ?? 0),
        'grace_until'                 => (string)($db['grace_until'] ?? ''),
        'gemini' => [
            'api_key'    => $apiKey,
            'key_source' => $keySource,
            'model'      => (string)(($db['gemini_model'] ?? '') !== '' ? $db['gemini_model'] : ($g['model'] ?? CARD_LOGIN_DEFAULT_MODEL)),
            'base_url'   => rtrim((string)($g['base_url'] ?? 'https://generativelanguage.googleapis.com/v1beta'), '/'),
            'timeout'    => max(5, (int)($g['timeout'] ?? 40)),
        ],
    ];
}

/**
 * Default model. Google retires models regularly (gemini-2.5-flash was closed
 * to new accounts in 2026); the super-admin can change it in the settings,
 * and « Tester la clé » lists the models available to the key.
 */
const CARD_LOGIN_DEFAULT_MODEL = 'gemini-3.5-flash-lite';

/** True when this user must use the card (password login refused). */
function card_login_required_for(array $user): bool
{
    $cfg = card_login_config();
    if (!$cfg['enabled']) return false;
    // The super-admin always keeps a password: emergency access, and the
    // person who can switch the card login off if Gemini or the host fails.
    if (is_super_admin($user)) return false;
    if (is_admin($user)) return $cfg['require_for_admins'];
    return $cfg['require_for_members'];
}

function card_login_hash(string $secret): string
{
    return hash('sha256', $secret);
}

function card_login_client_ip(): string
{
    return substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 64);
}

function card_login_user_agent(): string
{
    return mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 400);
}

/** "Chrome sur Windows" — shown on the phone so the member recognises the PC. */
function card_login_describe_device(?string $ua): string
{
    $ua = (string)$ua;
    $browser = 'Navigateur inconnu';
    if (stripos($ua, 'Edg/') !== false) $browser = 'Edge';
    elseif (stripos($ua, 'OPR/') !== false || stripos($ua, 'Opera') !== false) $browser = 'Opera';
    elseif (stripos($ua, 'Firefox/') !== false) $browser = 'Firefox';
    elseif (stripos($ua, 'Chrome/') !== false) $browser = 'Chrome';
    elseif (stripos($ua, 'Safari/') !== false) $browser = 'Safari';

    $os = 'système inconnu';
    if (stripos($ua, 'Windows') !== false) $os = 'Windows';
    elseif (stripos($ua, 'Android') !== false) $os = 'Android';
    elseif (preg_match('/iPhone|iPad|iPod/i', $ua)) $os = 'iOS';
    elseif (stripos($ua, 'Mac OS X') !== false || stripos($ua, 'Macintosh') !== false) $os = 'macOS';
    elseif (stripos($ua, 'CrOS') !== false) $os = 'ChromeOS';
    elseif (stripos($ua, 'Linux') !== false) $os = 'Linux';

    return "$browser sur $os";
}

/**
 * Gestures the member must perform in front of the camera. One tilt is
 * always included: it makes the metallic print catch the light differently,
 * which a photo or a screen cannot reproduce on demand.
 */
function card_login_gesture_pool(): array
{
    return [
        'tilt_left'  => ['tilt', 'Inclinez la carte vers la gauche',
            'the card is rotated in 3D around its vertical axis towards the LEFT (perspective clearly changed vs. the flat frames; metallic print highlights should shift)'],
        'tilt_right' => ['tilt', 'Inclinez la carte vers la droite',
            'the card is rotated in 3D around its vertical axis towards the RIGHT (perspective clearly changed vs. the flat frames; metallic print highlights should shift)'],
        'tilt_back'  => ['tilt', 'Inclinez le haut de la carte vers l\'arrière',
            'the TOP edge of the card is tilted away from the camera (top edge appears shorter than the bottom edge; metallic print highlights should shift)'],
        'thumb_tr'   => ['touch', 'Posez le pouce sur le coin supérieur droit de la carte',
            'a thumb/finger is placed on the TOP-RIGHT corner of the card'],
        'thumb_bl'   => ['touch', 'Posez le pouce sur le coin inférieur gauche de la carte',
            'a thumb/finger is placed on the BOTTOM-LEFT corner of the card'],
        'cover_qr'   => ['touch', 'Cachez le QR code avec un doigt',
            'a finger covers the QR code at the bottom of the card'],
        'cover_name' => ['touch', 'Posez un doigt sur votre nom',
            'a finger covers (fully or mostly) the member name printed at the top of the card'],
        'cover_matricule' => ['touch', 'Posez un doigt sur le matricule',
            'a finger covers (fully or mostly) the matricule code (AAJ + digits) in the middle of the card'],
        'cover_validity' => ['touch', 'Posez un doigt sur les années de validité',
            'a finger covers (fully or mostly) the validity years (e.g. 2026-2027) below the matricule'],
        'thumb_qr'   => ['touch', 'Posez le pouce sur le QR code',
            'a thumb is placed on the QR code at the bottom of the card, covering it (fully or mostly); the rest of the card stays visible'],
    ];
}

/** Second-step gestures: easy to do with one hand, drawn by the phone page. */
const CARD_LOGIN_STEP2_POOL = ['thumb_qr', 'cover_name', 'cover_matricule', 'cover_validity', 'tilt_left', 'tilt_right'];

/**
 * Challenge: the card face (name, matricule, QR), then ONE gesture drawn at
 * random (finger on a zone of the card, or a tilt). Kept short on purpose
 * (members found the longer sequence hard); each step is captured when the
 * member presses the button, with an animated drawing of the gesture.
 */
function card_login_new_challenge(): array
{
    $pool = card_login_gesture_pool();
    $id = CARD_LOGIN_STEP2_POOL[random_int(0, count(CARD_LOGIN_STEP2_POOL) - 1)];
    return [
        ['id' => 'flat', 'instruction' => 'Montrez la face de la carte avec votre nom et le QR code, en entier dans le cadre'],
        ['id' => $id, 'instruction' => $pool[$id][1]],
    ];
}

/** Former random challenge (flat view + one tilt + two other gestures), unused. */
function card_login_random_challenge(): array
{
    $pool = card_login_gesture_pool();
    $tilts = array_keys(array_filter($pool, fn($g) => $g[0] === 'tilt'));
    $others = array_keys(array_filter($pool, fn($g) => $g[0] !== 'tilt'));

    $picked = [$tilts[random_int(0, count($tilts) - 1)]];
    // Two distinct non-tilt gestures, in random order.
    for ($i = count($others) - 1; $i > 0; $i--) {
        $j = random_int(0, $i);
        [$others[$i], $others[$j]] = [$others[$j], $others[$i]];
    }
    $picked[] = $others[0];
    $picked[] = $others[1];
    // Shuffle the three gestures.
    for ($i = 2; $i > 0; $i--) {
        $j = random_int(0, $i);
        [$picked[$i], $picked[$j]] = [$picked[$j], $picked[$i]];
    }

    $steps = [[
        'id' => 'flat',
        'instruction' => 'Montrez le recto de la carte, bien à plat et en entier dans le cadre',
    ]];
    foreach ($picked as $id) {
        $steps[] = ['id' => $id, 'instruction' => $pool[$id][1]];
    }
    return $steps;
}

function card_login_step_description(string $stepId): string
{
    if ($stepId === 'flat') {
        return 'the front of the card held roughly flat, facing the camera, fully visible';
    }
    $pool = card_login_gesture_pool();
    return $pool[$stepId][2] ?? 'unknown step';
}

// ----------------------------------------------------------------------
// Normalisation / comparison
// ----------------------------------------------------------------------

function card_login_normalize_matricule(?string $raw): string
{
    $m = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string)$raw) ?? '');
    // Format AAJ + 6 chiffres + 1 lettre. Fix common OCR confusions in the
    // numeric part only.
    if (preg_match('/^(AAJ|AA1|AAI)(.{6})([A-Z0-9])$/', $m, $mm)) {
        $digits = strtr($mm[2], ['O' => '0', 'Q' => '0', 'D' => '0', 'I' => '1', 'L' => '1', 'Z' => '2', 'S' => '5', 'B' => '8']);
        $letter = strtr($mm[3], ['0' => 'O', '1' => 'I', '5' => 'S', '8' => 'B']);
        $m = 'AAJ' . $digits . $letter;
    }
    return $m;
}

function card_login_normalize_name(?string $raw): string
{
    $s = (string)$raw;
    if (function_exists('iconv')) {
        $t = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $s);
        if ($t !== false) $s = $t;
    }
    $s = strtoupper(preg_replace('/[^A-Za-z ]+/', ' ', $s) ?? '');
    $parts = array_values(array_filter(explode(' ', $s), fn($p) => $p !== ''));
    sort($parts);
    return implode(' ', $parts);
}

/** Order-insensitive, typo-tolerant name match. */
function card_login_names_match(string $cardName, array $user): bool
{
    $card = card_login_normalize_name($cardName);
    if ($card === '') return false;
    $candidates = [
        trim(($user['first_name'] ?? '') . ' ' . ($user['last_name'] ?? '')),
        (string)($user['display_name'] ?? ''),
    ];
    foreach ($candidates as $c) {
        $n = card_login_normalize_name($c);
        if ($n === '') continue;
        if ($n === $card) return true;
        similar_text($n, $card, $pct);
        if ($pct >= 85.0) return true;
    }
    return false;
}

/** "2026-2027" → [2026, 2027] or null. */
function card_login_parse_validity(?string $raw): ?array
{
    if (!preg_match('/(20\d{2})\s*[-–\/]\s*(20\d{2})/', (string)$raw, $m)) return null;
    $a = (int)$m[1];
    $b = (int)$m[2];
    if ($b < $a || $b - $a > 3) return null;
    return [$a, $b];
}

// ----------------------------------------------------------------------
// Storage of the captured frames
// ----------------------------------------------------------------------

function card_login_frames_root(): string
{
    global $CONFIG;
    return rtrim((string)$CONFIG['uploads']['storage_dir'], '/\\') . DIRECTORY_SEPARATOR . 'card-login';
}

function card_login_frames_dir(string $requestId): string
{
    return card_login_frames_root() . DIRECTORY_SEPARATOR . preg_replace('/[^A-Za-z0-9]/', '', $requestId);
}

function card_login_delete_frames(string $requestId): void
{
    $dir = card_login_frames_dir($requestId);
    if (!is_dir($dir)) return;
    foreach (glob($dir . DIRECTORY_SEPARATOR . '*') ?: [] as $f) @unlink($f);
    @rmdir($dir);
}

/** Cheap housekeeping, run when a new login starts. */
function card_login_housekeeping(): void
{
    $cfg = card_login_config();
    $pdo = db();
    $pdo->prepare(
        "UPDATE card_login_requests SET status = 'expired'
          WHERE status IN ('pending','scanned','analyzing','review','approved','device_conflict','release_requested')
            AND expires_at < UTC_TIMESTAMP()"
    )->execute();

    // Delete old frames (privacy) — keep only `frames_retention_days`.
    $old = $pdo->prepare(
        'SELECT id FROM card_login_requests
          WHERE frames_dir IS NOT NULL AND created_at < (UTC_TIMESTAMP() - INTERVAL ? DAY)
          LIMIT 50'
    );
    $old->execute([$cfg['frames_retention_days']]);
    foreach ($old->fetchAll() as $r) {
        card_login_delete_frames((string)$r['id']);
        $pdo->prepare('UPDATE card_login_requests SET frames_dir = NULL WHERE id = ?')->execute([$r['id']]);
    }
}

// ----------------------------------------------------------------------
// Gemini
// ----------------------------------------------------------------------

function card_login_ai_prompt(array $frameSteps): string
{
    $year = (int)gmdate('Y');
    $lines = [];
    foreach ($frameSteps as $i => $stepId) {
        $lines[] = sprintf('- Frame %d: expected = %s', $i + 1, card_login_step_description((string)$stepId));
    }
    $framesList = implode("\n", $lines);

    return <<<PROMPT
You are the security checker of a login system. A member of the "Association des Architectes de Jerba" (AAJ) proves they physically hold their membership card by filming it with their phone camera while following instructions. You receive the captured frames in order.

The genuine AAJ membership card is a portrait-oriented plastic (PVC) card, dark navy blue, with text printed in a light metallic/silvery ink that reflects light:
- top: the member's FULL NAME in capital letters;
- middle: the word "MATRICULE" and below it a code shaped like AAJ + 6 digits + 1 letter (e.g. AAJ123456A);
- below: the word "VALIDITÉ" and below it a year range such as "2026-2027";
- bottom: a QR code printed with dots in the same metallic ink, whose three position markers are CIRCLES (rings with a dot), not squares.

Expected content of each frame:
{$framesList}

Decide whether these frames show a REAL physical card held live in front of the camera, versus a reproduction: a photo or video displayed on a screen (look for pixel grid, moiré, screen bezel, screen glare, uniform backlight, refresh banding, a phone/monitor frame), a printed photo or photocopy (flat paper texture, no card thickness, no plastic edge, ink that does not reflect, paper curling), or a manipulated/edited image. Strong evidence of a real card: rounded plastic corners and edge thickness when tilted, metallic text highlights that change between frames as the card moves, consistent hand/fingers interacting with the card, natural perspective change during tilts.

Also check that each instruction was actually performed in the corresponding frames, and that all frames show the same card. "steps_followed" has exactly one boolean per frame, in frame order (true = that frame shows its expected content).

Read the printed text exactly as printed (do not guess characters you cannot see; use an empty string if unreadable). The current year is {$year}.

Be strict: if the frames are too blurry or dark to judge, the verdict is "uncertain", not "genuine". Write "explanation" in French, 1 to 3 short sentences, for a human administrator.
PROMPT;
}

function card_login_ai_schema(): array
{
    return [
        'type' => 'OBJECT',
        'properties' => [
            'card_detected'          => ['type' => 'BOOLEAN'],
            'matches_aaj_template'   => ['type' => 'BOOLEAN'],
            'same_card_all_frames'   => ['type' => 'BOOLEAN'],
            'physical_card'          => ['type' => 'BOOLEAN'],
            'screen_detected'        => ['type' => 'BOOLEAN'],
            'paper_copy_detected'    => ['type' => 'BOOLEAN'],
            'reflections_change'     => ['type' => 'BOOLEAN'],
            'steps_followed'         => ['type' => 'ARRAY', 'items' => ['type' => 'BOOLEAN']],
            'full_name'              => ['type' => 'STRING'],
            'matricule'              => ['type' => 'STRING'],
            'validity'               => ['type' => 'STRING'],
            'fraud_signals'          => ['type' => 'ARRAY', 'items' => ['type' => 'STRING']],
            'verdict'                => ['type' => 'STRING', 'enum' => ['genuine', 'uncertain', 'fake']],
            'confidence'             => ['type' => 'NUMBER'],
            'explanation'            => ['type' => 'STRING'],
        ],
        'required' => [
            'card_detected', 'matches_aaj_template', 'same_card_all_frames', 'physical_card',
            'screen_detected', 'paper_copy_detected', 'reflections_change', 'steps_followed',
            'full_name', 'matricule', 'validity', 'fraud_signals', 'verdict', 'confidence', 'explanation',
        ],
    ];
}

/**
 * POST a generateContent request.
 * Shared hosts often resolve Google to IPv6 without IPv6 connectivity: when
 * the first attempt cannot connect at all, retry once forcing IPv4.
 * @return array{0:int,1:string|false,2:string} [HTTP status, raw body, transport error]
 */
function card_login_gemini_post(array $cfg, string $body): array
{
    $url = $cfg['base_url'] . '/models/' . rawurlencode($cfg['model']) . ':generateContent';
    $headers = ['Content-Type: application/json', 'x-goog-api-key: ' . $cfg['api_key']];

    if (!function_exists('curl_init')) {
        $ctx = stream_context_create(['http' => [
            'method'        => 'POST',
            'header'        => implode("\r\n", $headers),
            'content'       => $body,
            'timeout'       => $cfg['timeout'],
            'ignore_errors' => true,
        ]]);
        $raw = @file_get_contents($url, false, $ctx);
        $status = 0;
        foreach ($http_response_header ?? [] as $h) {
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', $h, $m)) $status = (int)$m[1];
        }
        $err = $raw === false ? (string)(error_get_last()['message'] ?? 'connexion impossible (extension curl absente)') : '';
        return [$status, $raw, $err];
    }

    $err = '';
    foreach ([CURL_IPRESOLVE_WHATEVER, CURL_IPRESOLVE_V4] as $i => $ipMode) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_POSTFIELDS     => $body,
            CURLOPT_HTTPHEADER     => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => $cfg['timeout'],
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_IPRESOLVE      => $ipMode,
        ]);
        $raw = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        if ($raw === false) {
            $err = 'curl ' . curl_errno($ch) . ' : ' . curl_error($ch) . ($i === 1 ? ' (IPv4)' : '');
            error_log('[card-login] gemini ' . $err);
        }
        curl_close($ch);
        if ($raw !== false) return [$status, $raw, ''];
    }
    return [0, false, $err];
}

/** Human explanation of a connection failure, for the super-admin. */
function card_login_explain_transport_error(string $err): string
{
    $hint = 'L\'hébergement n\'arrive pas à joindre generativelanguage.googleapis.com.';
    $l = strtolower($err);
    if (str_contains($l, 'ssl') || str_contains($l, 'certificate')) {
        $hint .= ' Problème de certificat SSL sur le serveur : demandez à l\'hébergeur de mettre à jour les certificats racine (CA) de PHP/curl.';
    } elseif (str_contains($l, 'resolve') || str_contains($l, 'resolving')) {
        $hint .= ' Le nom de domaine ne se résout pas (DNS) : à signaler à l\'hébergeur.';
    } elseif (str_contains($l, 'timed out') || str_contains($l, 'timeout') || str_contains($l, 'refused')
        || str_contains($l, 'connect') || str_contains($l, 'network')) {
        $hint .= ' Les connexions sortantes semblent bloquées par le pare-feu de l\'hébergement : demandez à l\'hébergeur d\'autoriser les connexions HTTPS sortantes (port 443) vers generativelanguage.googleapis.com.';
    }
    return 'Échec : ' . $hint . ($err !== '' ? ' Détail technique : ' . mb_substr($err, 0, 200) . '.' : '');
}

/**
 * Models usable with this key for image analysis (Flash family first: fast,
 * cheap, free tier). Empty list on any error.
 * @return string[]
 */
function card_login_gemini_list_models(array $cfg): array
{
    $url = $cfg['base_url'] . '/models?pageSize=200';
    $raw = false;
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_HTTPHEADER     => ['x-goog-api-key: ' . $cfg['api_key']],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 15,
            CURLOPT_IPRESOLVE      => CURL_IPRESOLVE_V4,
        ]);
        $raw = curl_exec($ch);
        curl_close($ch);
    }
    $data = is_string($raw) ? json_decode($raw, true) : null;
    $names = [];
    foreach (($data['models'] ?? []) as $m) {
        $name = preg_replace('#^models/#', '', (string)($m['name'] ?? ''));
        $methods = $m['supportedGenerationMethods'] ?? [];
        if (!in_array('generateContent', $methods, true)) continue;
        if (!str_starts_with($name, 'gemini')) continue;
        if (preg_match('/tts|image|audio|live|embedding|thinking-exp|robotics|computer-use/i', $name)) continue;
        $names[] = $name;
    }
    // Flash first, then the rest; newest versions first.
    usort($names, function ($a, $b) {
        $fa = str_contains($a, 'flash') ? 0 : 1;
        $fb = str_contains($b, 'flash') ? 0 : 1;
        return $fa <=> $fb ?: strnatcmp($b, $a);
    });
    return array_slice(array_values(array_unique($names)), 0, 12);
}

/**
 * Quick key check from the settings screen: tiny text-only request.
 * @return array{ok: bool, message: string}
 */
function card_login_gemini_test(): array
{
    $cfg = card_login_config()['gemini'];
    if ($cfg['api_key'] === '') return ['ok' => false, 'message' => 'Aucune clé enregistrée.'];
    $body = json_encode([
        'contents' => [['role' => 'user', 'parts' => [['text' => 'Réponds uniquement par OK.']]]],
        'generationConfig' => ['temperature' => 0, 'maxOutputTokens' => 20],
    ]);
    [$status, $raw, $transportError] = card_login_gemini_post($cfg, (string)$body);
    if ($status === 200) return ['ok' => true, 'message' => 'Clé valide : Gemini (' . $cfg['model'] . ') répond.'];
    if ($status === 0) {
        return ['ok' => false, 'message' => card_login_explain_transport_error($transportError)];
    }
    $msg = (string)(json_decode((string)$raw, true)['error']['message'] ?? '');
    $hint = match (true) {
        $status === 400 || $status === 403 => 'clé refusée',
        $status === 404                 => 'modèle « ' . $cfg['model'] . ' » introuvable',
        $status === 429                 => 'quota atteint',
        default                         => 'erreur HTTP ' . $status,
    };
    $out = [
        'ok' => false,
        'message' => 'Échec : ' . $hint . ($msg !== '' ? ' (' . mb_substr($msg, 0, 600) . ')' : '') . '.',
    ];
    if ($status === 404) {
        $models = card_login_gemini_list_models($cfg);
        if ($models) {
            $out['models'] = $models;
            $out['message'] .= ' Choisissez un des modèles disponibles ci-dessous.';
        }
    }
    return $out;
}

/**
 * Sends the frames to Gemini. Returns the parsed analysis, or
 * ['error' => '...'] when the AI could not be used (no key, quota, network…)
 * — in that case the request goes to an admin.
 *
 * @param string[] $framePaths absolute JPEG paths, in capture order
 * @param string[] $frameSteps step id of each frame
 */
function card_login_ai_analyze(array $framePaths, array $frameSteps): array
{
    $cfg = card_login_config()['gemini'];
    if ($cfg['api_key'] === '') {
        return ['error' => 'gemini_not_configured'];
    }

    $parts = [['text' => card_login_ai_prompt($frameSteps)]];
    foreach ($framePaths as $i => $path) {
        $data = @file_get_contents($path);
        if ($data === false) return ['error' => 'frame_unreadable'];
        $parts[] = ['text' => 'Frame ' . ($i + 1) . ':'];
        $parts[] = ['inline_data' => ['mime_type' => 'image/jpeg', 'data' => base64_encode($data)]];
    }

    $res = card_login_gemini_json($cfg, $parts, card_login_ai_schema());
    if (isset($res['error'])) return $res;
    $result = $res['data'];
    if (!isset($result['verdict'])) {
        error_log('[card-login] gemini: verdict manquant');
        return ['error' => 'gemini_bad_response'];
    }
    $result['model'] = $res['model'];
    return $result;
}

/**
 * Appel Gemini à réponse JSON structurée (schéma), avec bascule automatique
 * si le modèle a été retiré par Google.
 *
 * @return array{data: array, model: string}|array{error: string, detail?: string}
 */
function card_login_gemini_json(array $cfg, array $parts, array $schema, float $temperature = 0.0): array
{
    $body = json_encode([
        'contents' => [['role' => 'user', 'parts' => $parts]],
        'generationConfig' => [
            'temperature'      => $temperature,
            'responseMimeType' => 'application/json',
            'responseSchema'   => $schema,
        ],
    ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

    [$status, $raw, $transport] = card_login_gemini_post($cfg, $body);

    // Model retired by Google (it happens): switch to an available one and retry.
    if ($status === 404) {
        $models = card_login_gemini_list_models($cfg);
        $next = $models[0] ?? '';
        if ($next !== '' && $next !== $cfg['model']) {
            error_log('[card-login] model ' . $cfg['model'] . ' not found, switching to ' . $next);
            try {
                $db = card_login_db_settings();
                $db['gemini_model'] = $next;
                card_login_save_db_settings($db, 'system');
            } catch (Throwable $e) {
                error_log('[card-login] cannot save model: ' . $e->getMessage());
            }
            $cfg['model'] = $next;
            [$status, $raw, $transport] = card_login_gemini_post($cfg, $body);
        }
    }

    if ($raw === false || $status !== 200) {
        error_log('[card-login] gemini HTTP ' . $status . ': ' . substr((string)$raw, 0, 500));
        $err = json_decode((string)$raw, true);
        $detail = is_array($err) ? trim((string)($err['error']['message'] ?? '')) : '';
        if ($detail === '') {
            $detail = $raw === false || $status === 0
                ? card_login_explain_transport_error((string)$transport)
                : 'HTTP ' . $status;
        }
        return [
            'error'  => $status === 429 ? 'gemini_quota' : 'gemini_unavailable',
            'detail' => 'modèle ' . $cfg['model'] . ' — ' . mb_substr($detail, 0, 400),
        ];
    }

    $resp = json_decode((string)$raw, true);
    // Les modèles « thinking » peuvent renvoyer d'abord une partie de réflexion.
    $text = null;
    foreach (($resp['candidates'][0]['content']['parts'] ?? []) as $part) {
        if (is_array($part) && empty($part['thought']) && isset($part['text']) && is_string($part['text'])) {
            $text = $part['text'];
            break;
        }
    }
    $result = is_string($text) ? json_decode($text, true) : null;
    if (!is_array($result)) {
        error_log('[card-login] gemini unparsable: ' . substr((string)$raw, 0, 500));
        return ['error' => 'gemini_bad_response'];
    }
    return ['data' => $result, 'model' => $cfg['model']];
}

/**
 * Turn the AI analysis + database checks into a decision.
 *
 * @return array{decision: string, uid: ?string, reason: string, matricule: string}
 *         decision ∈ approved | review | rejected
 */
function card_login_decide(array $ai, int $stepCount): array
{
    $cfg = card_login_config();
    $out = ['decision' => 'review', 'uid' => null, 'reason' => '', 'matricule' => ''];

    if (isset($ai['error'])) {
        $out['reason'] = 'Analyse automatique indisponible (' . $ai['error']
            . (!empty($ai['detail']) ? ' : ' . $ai['detail'] : '') . ') : validation par un administrateur.';
        return $out;
    }

    $matricule = card_login_normalize_matricule((string)($ai['matricule'] ?? ''));
    $out['matricule'] = $matricule;

    // Who is it? Look up the member by matricule (stored in users.license_number).
    $user = null;
    if (preg_match('/^AAJ\d{6}[A-Z]$/', $matricule)) {
        $stmt = db()->prepare(
            "SELECT * FROM users
              WHERE UPPER(REPLACE(REPLACE(license_number, ' ', ''), '-', '')) = ?
              LIMIT 2"
        );
        $stmt->execute([$matricule]);
        $rows = $stmt->fetchAll();
        if (count($rows) === 1) $user = $rows[0];
    }
    if ($user) $out['uid'] = (string)$user['uid'];

    $verdict = (string)($ai['verdict'] ?? 'uncertain');
    $confidence = (float)($ai['confidence'] ?? 0);
    $explanation = trim((string)($ai['explanation'] ?? ''));

    // Clear fraud → refused outright.
    if ($verdict === 'fake' && $confidence >= $cfg['auto_reject_min_confidence']) {
        $out['decision'] = 'rejected';
        $out['reason'] = 'Carte non authentique selon l\'analyse : ' . $explanation;
        return $out;
    }

    // Hard database checks: these refuse even with a perfect video.
    if ($user) {
        if (($user['status'] ?? '') !== 'active' || !empty($user['archived_at'])) {
            $out['decision'] = 'rejected';
            $out['reason'] = 'Compte adhérent inactif.';
            return $out;
        }
        if (!empty($user['card_revoked_at'])) {
            $out['decision'] = 'rejected';
            $out['reason'] = 'Cette carte a été désactivée (perte ou remplacement). Contactez l\'administration.';
            return $out;
        }
    }

    $problems = [];
    if (!$user) $problems[] = 'matricule « ' . ($matricule !== '' ? $matricule : 'illisible') . ' » non reconnu';

    $validity = card_login_parse_validity((string)($ai['validity'] ?? ''));
    $year = (int)gmdate('Y');
    if (!$validity) {
        $problems[] = 'validité illisible';
    } elseif (card_login_grace_covers($validity[1])) {
        // Provisional extension (cards being renewed): accepted even if
        // expired or replaced by a newer card in the member's record.
    } elseif ($year < $validity[0] || $year > $validity[1]) {
        $out['decision'] = 'rejected';
        $out['reason'] = sprintf('Carte expirée ou pas encore valide (validité %d-%d).', $validity[0], $validity[1]);
        return $out;
    } elseif ($user && !empty($user['card_validity'])
        && card_login_parse_validity((string)$user['card_validity']) !== $validity) {
        $out['decision'] = 'rejected';
        $out['reason'] = 'Ancienne carte : une carte plus récente a été émise pour ce membre.';
        return $out;
    }

    if ($user && !card_login_names_match((string)($ai['full_name'] ?? ''), $user)) {
        $problems[] = 'nom lu « ' . (string)($ai['full_name'] ?? '') . ' » différent du compte';
    }

    $steps = is_array($ai['steps_followed'] ?? null) ? $ai['steps_followed'] : [];
    $allSteps = count($steps) >= $stepCount && !in_array(false, $steps, true);

    $aiOk = $verdict === 'genuine'
        && $confidence >= $cfg['auto_approve_min_confidence']
        && !empty($ai['card_detected'])
        && !empty($ai['matches_aaj_template'])
        && !empty($ai['same_card_all_frames'])
        && !empty($ai['physical_card'])
        && empty($ai['screen_detected'])
        && empty($ai['paper_copy_detected'])
        && $allSteps;

    if ($aiOk && !$problems) {
        $out['decision'] = 'approved';
        $out['reason'] = 'Carte vérifiée automatiquement. ' . $explanation;
        return $out;
    }

    if (!$aiOk) {
        $problems[] = sprintf('analyse : %s (confiance %.0f %%)%s', $verdict, $confidence * 100,
            $allSteps ? '' : ', gestes non conformes');
    }
    $out['reason'] = 'À vérifier : ' . implode(' ; ', $problems) . '. ' . $explanation;
    return $out;
}

/**
 * Plain-language list, for the member, of the checks that did not pass —
 * so they know what to do better next time. Built from the stored AI
 * result; never contains anything the member could not see themselves.
 * @return string[]
 */
function card_login_member_hint_items(array $row): array
{
    $ai = json_decode((string)($row['ai_result'] ?? ''), true);
    if (!is_array($ai)) return [];
    if (isset($ai['error'])) {
        return [['ai_error', 'L\'analyse automatique n\'a pas fonctionné (problème technique du site, pas de votre fait). Un administrateur va vérifier les images.']];
    }
    $hints = [];
    $reason = (string)($row['decision_reason'] ?? '');
    if (str_starts_with($reason, 'Plusieurs refus récents')) {
        $hints[] = ['many_refusals', 'Plusieurs tentatives refusées ces dernières 24 h : une validation par un administrateur est obligatoire.'];
    }
    if (empty($ai['card_detected'])) {
        $hints[] = ['card_not_seen', 'La carte n\'a pas été bien vue : placez-la en entier dans le cadre, à 15-20 cm du téléphone.'];
    } elseif (empty($ai['matches_aaj_template'])) {
        $hints[] = ['template', 'Le modèle de carte AAJ n\'a pas été reconnu : montrez bien le recto (nom, matricule, validité, QR code).'];
    }
    if (!empty($ai['screen_detected']) || !empty($ai['paper_copy_detected']) || empty($ai['physical_card'])) {
        $hints[] = ['not_physical', 'La carte n\'a pas été reconnue comme une carte plastique réelle : filmez la carte elle-même (pas une photo ou une copie), dans une pièce bien éclairée.'];
    }
    if (empty($ai['same_card_all_frames'])) {
        $hints[] = ['card_changed', 'La carte doit rester visible du début à la fin de la capture.'];
    }

    $matricule = card_login_normalize_matricule((string)($ai['matricule'] ?? ''));
    if ($matricule === '' || !preg_match('/^AAJ\d{6}[A-Z]$/', $matricule)) {
        $hints[] = ['matricule_unreadable', 'Le matricule n\'a pas pu être lu : évitez les reflets et le flou, tenez la carte immobile.'];
    } elseif (empty($row['uid'])) {
        $hints[] = ['matricule_unknown', 'Le matricule lu (' . $matricule . ') ne correspond à aucun compte : vérifiez qu\'il est bien lisible ; sinon contactez l\'administration.'];
    }
    if (!card_login_parse_validity((string)($ai['validity'] ?? ''))) {
        $hints[] = ['validity_unreadable', 'Les années de validité n\'ont pas pu être lues.'];
    }
    if (str_contains($reason, 'nom lu')) {
        $hints[] = ['name_mismatch', 'Le nom lu sur la carte ne correspond pas exactement à votre compte.'];
    }

    // Gestures: steps_followed has one entry per frame (or per step).
    $challenge = json_decode((string)($row['challenge'] ?? ''), true) ?: [];
    $followed = is_array($ai['steps_followed'] ?? null) ? array_values($ai['steps_followed']) : [];
    $c = count($challenge);
    $n = count($followed);
    if ($c > 0) {
        $missed = [];
        if ($n === 0) {
            $missed = array_keys($challenge);
        } else {
            foreach ($followed as $i => $ok) {
                if ($ok === false) $missed[(int)floor($i * $c / $n)] = true;
            }
            $missed = array_keys($missed);
            if ($n < $c) $missed = array_merge($missed, range($n, $c - 1));
        }
        sort($missed);
        foreach (array_unique($missed) as $k) {
            if (isset($challenge[$k]['instruction'])) {
                $hints[] = ['gesture:' . (string)($challenge[$k]['id'] ?? ''), 'Consigne non reconnue : « ' . $challenge[$k]['instruction'] . ' ». Faites le geste franchement et gardez-le jusqu\'au signal.'];
            }
        }
    }

    $confidence = (float)($ai['confidence'] ?? 0);
    if (!$hints && ($ai['verdict'] ?? '') !== 'genuine') {
        $hints[] = ['unclear', 'Images jugées pas assez nettes pour conclure : meilleure lumière, sans contre-jour, carte immobile.'];
    } elseif (!$hints && $confidence < card_login_config()['auto_approve_min_confidence']) {
        $hints[] = ['low_confidence', sprintf('L\'analyse n\'était pas assez sûre (%.0f %%) : meilleure lumière, sans contre-jour, carte immobile.', $confidence * 100)];
    }
    return $hints;
}

/** @return string[] texts of card_login_member_hint_items() */
function card_login_member_hints(array $row): array
{
    return array_map(fn($h) => $h[1], card_login_member_hint_items($row));
}

/**
 * Session for a card login: same rules as a password login (PC: 30 min of
 * inactivity; mobile app: long session, one phone at a time).
 */
function card_login_open_session(array $user, ?string $sameAppAsid = null, ?array $request = null): void
{
    if ($sameAppAsid !== null) {
        // The phone already holds this member's app session: keep it.
        auth_open_session($user, ['amr' => 'card', 'asid' => $sameAppAsid], false);
    } elseif (!is_app_request()) {
        // A computer: registered, so the member can see and disconnect it.
        $sid = card_login_session_create($user, $request);
        auth_open_session($user, $sid !== null ? ['amr' => 'card', 'sid' => $sid] : ['amr' => 'card']);
    } else {
        auth_open_session($user, ['amr' => 'card']);
    }
    // In the app, the card was checked on this phone: it may now approve
    // computer logins for `app_card_days` days.
    if (is_app_request()) card_login_mark_app_verified((string)$user['uid']);
}

/** Days a card check done in the app lets the phone approve computers. */
const CARD_LOGIN_APP_CARD_DAYS = 180;

/** The app session of this phone (current request) is the member's, card-checked now. */
function card_login_mark_app_verified(string $uid): void
{
    try {
        db()->prepare(
            'UPDATE users SET app_card_asid = app_session_id, app_card_verified_at = UTC_TIMESTAMP()
              WHERE uid = ? AND app_session_id IS NOT NULL AND app_session_id <> \'\''
        )->execute([$uid]);
    } catch (PDOException $e) {
        error_log('[card-login] app card mark: ' . $e->getMessage());
    }
}

/**
 * App session of the current request, when it belongs to the logged-in
 * member: [user, asid]. Null when the request does not come from the app
 * or the app is not logged in.
 */
function card_login_current_app_session(): ?array
{
    if (!is_app_request()) return null;
    $user = current_user();
    $payload = $GLOBALS['auth_token_payload'] ?? [];
    if (!$user || ($payload['kind'] ?? '') !== 'app') return null;
    $asid = (string)($payload['asid'] ?? '');
    if ($asid === '' || !hash_equals((string)($user['app_session_id'] ?? ''), $asid)) return null;
    return [$user, $asid];
}

/**
 * Can this phone approve a computer login without the card?
 * @return array{ok: bool, code: string, verifiedAt: ?string, expiresAt: ?string, name: string}
 *   code ∈ ok | not_app | not_logged_in | card_required | card_expired | card_revoked
 */
function card_login_app_approval_state(): array
{
    $out = ['ok' => false, 'code' => 'not_app', 'verifiedAt' => null, 'expiresAt' => null, 'name' => ''];
    if (!is_app_request()) return $out;
    $s = card_login_current_app_session();
    if (!$s) { $out['code'] = 'not_logged_in'; return $out; }
    [$user, $asid] = $s;
    $out['name'] = trim((string)($user['first_name'] ?? '') . ' ' . (string)($user['last_name'] ?? ''))
        ?: (string)($user['display_name'] ?? '');
    if (($user['status'] ?? '') !== 'active' || !empty($user['card_revoked_at'])) {
        $out['code'] = 'card_revoked';
        return $out;
    }
    $at = (string)($user['app_card_verified_at'] ?? '');
    if ($at === '' || !hash_equals((string)($user['app_card_asid'] ?? ''), $asid)) {
        $out['code'] = 'card_required';
        return $out;
    }
    $t = strtotime($at . ' UTC');
    $exp = $t + CARD_LOGIN_APP_CARD_DAYS * 86400;
    $out['verifiedAt'] = gmdate('c', $t);
    $out['expiresAt'] = gmdate('c', $exp);
    if ($exp <= time()) {
        $out['code'] = 'card_expired';
        return $out;
    }
    $out['ok'] = true;
    $out['code'] = 'ok';
    return $out;
}

// ----------------------------------------------------------------------
// Computers logged in with the card / from the app ("Mes ordinateurs")
// ----------------------------------------------------------------------

function card_login_session_create(array $user, ?array $request): ?string
{
    try {
        $sid = bin2hex(random_bytes(16));
        $now = time();
        db()->prepare(
            'INSERT INTO card_login_sessions
                (sid, uid, request_id, via, device, ip, created_at, last_seen_at, expires_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $sid,
            (string)$user['uid'],
            $request['id'] ?? null,
            (($request['ai_verdict'] ?? '') === 'app') ? 'app' : 'card',
            mb_substr(card_login_describe_device($request['pc_user_agent'] ?? card_login_user_agent()), 0, 200),
            $request['pc_ip'] ?? card_login_client_ip(),
            gmdate('Y-m-d H:i:s', $now),
            gmdate('Y-m-d H:i:s', $now),
            gmdate('Y-m-d H:i:s', $now + session_web_idle_seconds()),
        ]);
        return $sid;
    } catch (Throwable $e) {
        // Table not created yet: the login still works, without the list.
        error_log('[card-login] session create: ' . $e->getMessage());
        return null;
    }
}

/** Activity on the computer (auth/refresh): the session lasts 30 more minutes. */
function card_login_session_touch(string $sid): void
{
    try {
        db()->prepare(
            'UPDATE card_login_sessions SET last_seen_at = UTC_TIMESTAMP(), expires_at = ?
              WHERE sid = ? AND revoked_at IS NULL'
        )->execute([gmdate('Y-m-d H:i:s', time() + session_web_idle_seconds()), $sid]);
    } catch (Throwable $e) {
        error_log('[card-login] session touch: ' . $e->getMessage());
    }
}

/** Disconnected by the member (or unknown sid): the token is refused. */
function card_login_session_revoked(string $sid, string $uid): bool
{
    static $cache = [];
    if (isset($cache[$sid])) return $cache[$sid];
    try {
        $st = db()->prepare('SELECT uid, revoked_at FROM card_login_sessions WHERE sid = ? LIMIT 1');
        $st->execute([$sid]);
        $r = $st->fetch();
        return $cache[$sid] = (!$r || (string)$r['uid'] !== $uid || !empty($r['revoked_at']));
    } catch (Throwable $e) {
        return $cache[$sid] = false; // table missing: don't lock members out
    }
}

/** @param string|null $sid null = every computer of the member */
function card_login_session_revoke(string $uid, ?string $sid): int
{
    try {
        $sql = 'UPDATE card_login_sessions SET revoked_at = UTC_TIMESTAMP() WHERE uid = ? AND revoked_at IS NULL';
        $args = [$uid];
        if ($sid !== null) { $sql .= ' AND sid = ?'; $args[] = $sid; }
        $st = db()->prepare($sql);
        $st->execute($args);
        return $st->rowCount();
    } catch (Throwable $e) {
        error_log('[card-login] session revoke: ' . $e->getMessage());
        return 0;
    }
}

/** Computers currently logged in for this member. */
function card_login_sessions_active(string $uid): array
{
    try {
        $st = db()->prepare(
            'SELECT sid, via, device, ip, created_at, last_seen_at, expires_at FROM card_login_sessions
              WHERE uid = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP()
              ORDER BY last_seen_at DESC LIMIT 20'
        );
        $st->execute([$uid]);
        return $st->fetchAll();
    } catch (Throwable $e) {
        return [];
    }
}

// ----------------------------------------------------------------------
// Alert the super-admins when the automatic analysis keeps failing
// ----------------------------------------------------------------------

const CARD_LOGIN_ALERT_AFTER_FAILURES = 3;
const CARD_LOGIN_ALERT_EVERY_SECONDS = 6 * 3600;

function card_login_alert_state(): array
{
    try {
        $st = db()->prepare("SELECT value FROM app_secrets WHERE id = 'card_login_alert' LIMIT 1");
        $st->execute();
        $v = $st->fetchColumn();
        $a = is_string($v) ? json_decode($v, true) : null;
        return is_array($a) ? $a : [];
    } catch (Throwable $e) {
        return [];
    }
}

function card_login_alert_save(array $state): void
{
    try {
        db()->prepare(
            "INSERT INTO app_secrets (id, value, updated_by) VALUES ('card_login_alert', ?, 'system')
             ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)"
        )->execute([json_encode($state, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)]);
    } catch (Throwable $e) {
        error_log('[card-login] alert state: ' . $e->getMessage());
    }
}

/** @return array<int, array{uid: string, email: string}> */
function card_login_super_admins(): array
{
    try {
        $rows = db()->query("SELECT * FROM users WHERE status = 'active'")->fetchAll();
    } catch (Throwable $e) {
        return [];
    }
    $out = [];
    foreach ($rows as $u) {
        if (is_super_admin($u)) $out[] = ['uid' => (string)$u['uid'], 'email' => (string)($u['email'] ?? '')];
    }
    return $out;
}

/** Called after each analysis: alert on repeated failures, then on recovery. */
function card_login_ai_health_after(array $ai): void
{
    $state = card_login_alert_state();
    if (!isset($ai['error'])) {
        if (!empty($state['down'])) {
            $state['down'] = false;
            card_login_alert_save($state);
            card_login_alert_send(
                'Connexion par carte : analyse automatique rétablie',
                'Gemini répond à nouveau : les cartes sont de nouveau vérifiées automatiquement.'
            );
        }
        return;
    }
    try {
        $rows = db()->query(
            "SELECT ai_verdict FROM card_login_requests
              WHERE submitted_at IS NOT NULL AND ai_verdict IS NOT NULL AND ai_verdict <> 'app'
              ORDER BY submitted_at DESC LIMIT " . CARD_LOGIN_ALERT_AFTER_FAILURES
        )->fetchAll(PDO::FETCH_COLUMN);
    } catch (Throwable $e) {
        return;
    }
    if (count($rows) < CARD_LOGIN_ALERT_AFTER_FAILURES) return;
    foreach ($rows as $v) if ($v !== 'error') return;
    $last = (int)($state['alerted_at'] ?? 0);
    if (!empty($state['down']) && time() - $last < CARD_LOGIN_ALERT_EVERY_SECONDS) return;

    $detail = trim((string)($ai['error'] ?? '') . (!empty($ai['detail']) ? ' : ' . $ai['detail'] : ''));
    card_login_alert_save(['down' => true, 'alerted_at' => time(), 'error' => $detail]);
    card_login_alert_send(
        'Connexion par carte : analyse automatique en panne',
        'Les ' . CARD_LOGIN_ALERT_AFTER_FAILURES . ' dernières vérifications de carte ont échoué ('
            . $detail . '). Les connexions attendent une validation manuelle. '
            . 'Vérifiez la clé et le modèle Gemini : Paramètres → Connexion par carte adhérent → « Tester la clé ».'
    );
}

function card_login_alert_send(string $title, string $body): void
{
    global $CONFIG;
    $link = '/espace-adherents?tab=admin-config';
    $admins = card_login_super_admins();
    try {
        push_notifications_to_users(array_column($admins, 'uid'), [
            'type'     => 'system',
            'title'    => $title,
            'body'     => $body,
            'link'     => $link,
            'icon'     => 'shield',
            'priority' => 'high',
        ]);
    } catch (Throwable $e) {
        error_log('[card-login] alert notify: ' . $e->getMessage());
    }
    $url = rtrim((string)($CONFIG['site']['url'] ?? ''), '/') . $link;
    foreach ($admins as $a) {
        if ($a['email'] === '') continue;
        try {
            send_mail(
                $a['email'],
                '',
                'AAJ — ' . $title,
                '<p>' . htmlspecialchars($body) . '</p><p><a href="' . htmlspecialchars($url) . '">Ouvrir les paramètres</a></p>'
            );
        } catch (Throwable $e) {
            error_log('[card-login] alert mail: ' . $e->getMessage());
        }
    }
}

// ----------------------------------------------------------------------
// Provisional extension of expiring cards
// ----------------------------------------------------------------------

/** Is a card ending in $endYear accepted today by the provisional extension? */
function card_login_grace_covers(int $endYear): bool
{
    $cfg = card_login_config();
    if ($cfg['grace_end_year'] <= 0 || $cfg['grace_until'] === '') return false;
    if ($endYear !== $cfg['grace_end_year']) return false;
    $today = (new DateTimeImmutable('now', new DateTimeZone('Africa/Tunis')))->format('Y-m-d');
    return $today <= $cfg['grace_until'];
}
