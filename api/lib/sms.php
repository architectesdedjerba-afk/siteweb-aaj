<?php
declare(strict_types=1);

/**
 * SMS via une passerelle HTTP configurable (prestataires tunisiens :
 * Tunisie SMS, WinSMS, SMSPro…, ou international). Le super-admin décrit
 * l'appel dans Paramètres → SMS :
 *
 *   url       https://api.exemple.tn/send
 *   method    GET | POST
 *   format    form | json            (corps de la requête POST)
 *   params    {"to":"{to}","text":"{message}","from":"{sender}"}  (JSON)
 *   auth      en-tête facultatif (nom + jeton chiffré), ou jeton dans params via {token}
 *   success   texte attendu dans la réponse (facultatif ; sinon HTTP 2xx)
 *
 * Les SMS passent par une file (sms_queue) expédiée après la réponse HTTP,
 * par lots, comme les e-mails.
 */

function sms_db_settings(bool $fresh = false): array
{
    static $cache = null;
    if ($cache !== null && !$fresh) return $cache;
    $cache = [];
    try {
        $stmt = db()->prepare("SELECT value FROM app_secrets WHERE id = 'sms' LIMIT 1");
        $stmt->execute();
        $v = $stmt->fetchColumn();
        $d = is_string($v) ? json_decode($v, true) : null;
        if (is_array($d)) $cache = $d;
    } catch (Throwable $e) {
    }
    return $cache;
}

function sms_save_db_settings(array $v, string $by): void
{
    db()->prepare(
        "INSERT INTO app_secrets (id, value, updated_by) VALUES ('sms', ?, ?)
         ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)"
    )->execute([json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $by]);
    sms_db_settings(true);
}

function sms_config(): array
{
    $d = sms_db_settings();
    $token = !empty($d['token_enc']) ? (app_secret_decrypt((string)$d['token_enc']) ?? '') : '';
    return [
        'enabled'      => (bool)($d['enabled'] ?? false),
        'url'          => (string)($d['url'] ?? ''),
        'method'       => ($d['method'] ?? 'POST') === 'GET' ? 'GET' : 'POST',
        'format'       => ($d['format'] ?? 'form') === 'json' ? 'json' : 'form',
        'params'       => (string)($d['params'] ?? '{"to":"{to}","message":"{message}","sender":"{sender}"}'),
        'header_name'  => (string)($d['header_name'] ?? ''),
        'token'        => $token,
        'sender'       => (string)($d['sender'] ?? 'AAJ'),
        'success'      => (string)($d['success'] ?? ''),
        'events'       => is_array($d['events'] ?? null) ? $d['events'] : ['cotisation' => true, 'election' => true, 'event' => false],
    ];
}

/** Adresse de passerelle acceptée : https uniquement (http seulement si config.php
 *  contient 'sms' => ['allow_http' => true], pour les tests locaux). */
function sms_url_ok(string $url): bool
{
    global $CONFIG;
    if (preg_match('#^https://[^\s]+$#i', $url)) return true;
    return !empty($CONFIG['sms']['allow_http']) && preg_match('#^http://[^\s]+$#i', $url);
}

function sms_ready(): bool
{
    $c = sms_config();
    return $c['enabled'] && sms_url_ok($c['url']);
}

function sms_event_enabled(string $kind): bool
{
    return sms_ready() && !empty(sms_config()['events'][$kind]);
}

/** « 22 123 456 », « +216 22123456 », « 0021622123456 » → « 21622123456 » (null si invalide). */
function sms_normalize_phone(?string $raw): ?string
{
    $d = preg_replace('/\D+/', '', (string)$raw) ?? '';
    if (str_starts_with($d, '00')) $d = substr($d, 2);
    if (strlen($d) === 8) $d = '216' . $d;
    return preg_match('/^\d{10,15}$/', $d) ? $d : null;
}

/** Envoi immédiat. Retourne [ok, détail]. */
function sms_send_now(string $to, string $message): array
{
    $c = sms_config();
    if (!sms_url_ok($c['url'])) return [false, 'Adresse de la passerelle invalide (https requis).'];
    $tpl = json_decode($c['params'], true);
    if (!is_array($tpl)) return [false, 'Paramètres de la passerelle : JSON invalide.'];
    $vars = ['{to}' => $to, '{message}' => $message, '{sender}' => $c['sender'], '{token}' => $c['token']];
    $params = [];
    foreach ($tpl as $k => $v) $params[$k] = is_string($v) ? strtr($v, $vars) : $v;
    $headers = [];
    if ($c['header_name'] !== '' && $c['token'] !== '') $headers[] = $c['header_name'] . ': ' . $c['token'];
    $url = $c['url'];
    $body = null;
    if ($c['method'] === 'GET') {
        $url .= (str_contains($url, '?') ? '&' : '?') . http_build_query($params);
    } elseif ($c['format'] === 'json') {
        $body = json_encode($params, JSON_UNESCAPED_UNICODE);
        $headers[] = 'Content-Type: application/json';
    } else {
        $body = http_build_query($params);
        $headers[] = 'Content-Type: application/x-www-form-urlencoded';
    }
    if (!function_exists('curl_init')) return [false, 'Extension curl absente.'];
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 20,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_HTTPHEADER     => $headers,
    ]);
    if ($body !== null) {
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    }
    $raw = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = $raw === false ? curl_error($ch) : '';
    curl_close($ch);
    if ($raw === false) return [false, 'Connexion impossible : ' . $err];
    $snippet = mb_substr(trim((string)$raw), 0, 200);
    $ok = $status >= 200 && $status < 300 && ($c['success'] === '' || str_contains((string)$raw, $c['success']));
    return [$ok, "HTTP $status — $snippet"];
}

function sms_queue_ensure(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    if (table_exists('sms_queue')) return;
    db()->exec(
        'CREATE TABLE IF NOT EXISTS sms_queue (
            `id`         INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            `uid`        VARCHAR(64)  NULL,
            `phone`      VARCHAR(20)  NOT NULL,
            `message`    VARCHAR(480) NOT NULL,
            `kind`       VARCHAR(32)  NOT NULL,
            `status`     VARCHAR(12)  NOT NULL DEFAULT \'pending\',
            `attempts`   TINYINT      NOT NULL DEFAULT 0,
            `result`     VARCHAR(255) NULL,
            `created_at` DATETIME     NOT NULL,
            `sent_at`    DATETIME     NULL,
            KEY `idx_sms_status` (`status`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
}

/** Met un SMS en file pour un adhérent (si le type d'envoi est activé et le numéro valide). */
function sms_notify_user(string $uid, string $message, string $kind): bool
{
    try {
        if (!sms_event_enabled(explode('_', $kind)[0])) return false;
        $s = db()->prepare('SELECT mobile FROM users WHERE uid = ? LIMIT 1');
        $s->execute([$uid]);
        $phone = sms_normalize_phone((string)$s->fetchColumn());
        if (!$phone) return false;
        sms_queue_ensure();
        db()->prepare('INSERT INTO sms_queue (uid, phone, message, kind, created_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())')
            ->execute([$uid, $phone, mb_substr($message, 0, 480), $kind]);
        sms_queue_schedule_flush();
        return true;
    } catch (Throwable $e) {
        error_log('[sms] queue: ' . $e->getMessage());
        return false;
    }
}

function sms_queue_schedule_flush(): void
{
    static $scheduled = false;
    if ($scheduled || PHP_SAPI === 'cli') return;
    $scheduled = true;
    register_shutdown_function('sms_queue_flush', 15);
}

function sms_queue_flush(int $batch = 15): int
{
    try {
        if (!sms_ready() || !table_exists('sms_queue')) return 0;
        if (!db()->query("SELECT 1 FROM sms_queue WHERE status = 'pending' AND attempts < 3 LIMIT 1")->fetchColumn()) return 0;
        if ((int)db()->query("SELECT GET_LOCK('aaj_sms_queue', 0)")->fetchColumn() !== 1) return 0;
    } catch (Throwable $e) {
        return 0;
    }
    if (function_exists('fastcgi_finish_request')) @fastcgi_finish_request();
    @ignore_user_abort(true);
    $n = 0;
    try {
        $rows = db()->query("SELECT * FROM sms_queue WHERE status = 'pending' AND attempts < 3 ORDER BY id LIMIT " . max(1, $batch))->fetchAll();
        $upd = db()->prepare('UPDATE sms_queue SET status = ?, attempts = attempts + 1, result = ?, sent_at = IF(? = \'sent\', UTC_TIMESTAMP(), sent_at) WHERE id = ?');
        foreach ($rows as $r) {
            [$ok, $info] = sms_send_now((string)$r['phone'], (string)$r['message']);
            $st = $ok ? 'sent' : ((int)$r['attempts'] >= 2 ? 'failed' : 'pending');
            $upd->execute([$st, mb_substr($info, 0, 255), $st, $r['id']]);
            $n++;
        }
    } catch (Throwable $e) {
        error_log('[sms] flush: ' . $e->getMessage());
    } finally {
        db()->query("SELECT RELEASE_LOCK('aaj_sms_queue')");
    }
    return $n;
}
