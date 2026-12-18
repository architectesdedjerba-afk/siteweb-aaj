<?php
declare(strict_types=1);

/**
 * /api/sms — réglages de la passerelle SMS (super-admin).
 *
 *   GET  /api/sms/settings          réglages (jeton jamais renvoyé) + statistiques
 *   POST /api/sms/settings          { enabled, url, method, format, params, headerName, token?, clearToken?, sender, success, events }
 *   POST /api/sms/test  { phone }   envoi immédiat d'un SMS de test
 */
function handle_sms(string $method, array $rest): void
{
    $u = require_auth();
    if (!is_super_admin($u)) json_error('forbidden', 'Réservé au super-administrateur.', 403);
    $a = $rest[0] ?? '';
    if ($a === 'settings' && $method === 'GET') { sms_settings_view(); return; }
    if ($a === 'settings' && $method === 'POST') { sms_settings_save($u); return; }
    if ($a === 'test' && $method === 'POST') {
        $p = read_json_body();
        $phone = sms_normalize_phone((string)($p['phone'] ?? ''));
        if (!$phone) json_error('invalid_input', 'Numéro invalide (8 chiffres ou format international).', 400);
        [$ok, $info] = sms_send_now($phone, 'AAJ : SMS de test depuis aaj-web.com. Si vous le recevez, la passerelle fonctionne.');
        json_response(['ok' => $ok, 'message' => ($ok ? 'Envoyé : ' : 'Échec : ') . $info]);
    }
    json_error('not_found', 'Endpoint sms inconnu.', 404);
}

function sms_settings_view(): void
{
    $c = sms_config();
    $stats = ['sent' => 0, 'failed' => 0, 'pending' => 0];
    try {
        if (table_exists('sms_queue')) {
            foreach (db()->query("SELECT status, COUNT(*) n FROM sms_queue WHERE created_at > (UTC_TIMESTAMP() - INTERVAL 30 DAY) GROUP BY status") as $r) {
                $stats[$r['status']] = (int)$r['n'];
            }
        }
    } catch (Throwable $e) {
    }
    json_response([
        'enabled' => $c['enabled'], 'url' => $c['url'], 'method' => $c['method'], 'format' => $c['format'],
        'params' => $c['params'], 'headerName' => $c['header_name'], 'hasToken' => $c['token'] !== '',
        'sender' => $c['sender'], 'success' => $c['success'], 'events' => $c['events'], 'stats' => $stats,
    ]);
}

function sms_settings_save(array $u): void
{
    $p = read_json_body();
    $d = sms_db_settings(true);
    if (array_key_exists('url', $p)) {
        $url = trim((string)$p['url']);
        if ($url !== '' && !sms_url_ok($url)) json_error('invalid_input', 'URL https requise.', 400);
        $d['url'] = $url;
    }
    if (array_key_exists('params', $p)) {
        $params = trim((string)$p['params']);
        if ($params !== '' && !is_array(json_decode($params, true))) json_error('invalid_input', 'Paramètres : JSON invalide.', 400);
        $d['params'] = $params;
    }
    foreach (['method' => ['GET', 'POST'], 'format' => ['form', 'json']] as $k => $allowed) {
        if (isset($p[$k]) && in_array($p[$k], $allowed, true)) $d[$k] = $p[$k];
    }
    if (array_key_exists('headerName', $p)) {
        $h = trim((string)$p['headerName']);
        if ($h !== '' && !preg_match('/^[A-Za-z0-9-]{1,60}$/', $h)) json_error('invalid_input', "Nom d'en-tête invalide.", 400);
        $d['header_name'] = $h;
    }
    if (!empty($p['clearToken'])) unset($d['token_enc']);
    if (isset($p['token']) && trim((string)$p['token']) !== '') $d['token_enc'] = app_secret_encrypt(trim((string)$p['token']));
    if (array_key_exists('sender', $p)) $d['sender'] = mb_substr(trim((string)$p['sender']), 0, 11);
    if (array_key_exists('success', $p)) $d['success'] = mb_substr((string)$p['success'], 0, 100);
    if (isset($p['events']) && is_array($p['events'])) {
        $d['events'] = [
            'cotisation' => !empty($p['events']['cotisation']),
            'election'   => !empty($p['events']['election']),
            'event'      => !empty($p['events']['event']),
        ];
    }
    if (array_key_exists('enabled', $p)) $d['enabled'] = (bool)$p['enabled'];
    sms_save_db_settings($d, (string)$u['uid']);
    sms_settings_view();
}
