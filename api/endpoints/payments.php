<?php
declare(strict_types=1);

require_once __DIR__ . '/../lib/rate_limit.php';

/**
 * /api/payments — paiement de la cotisation par carte (ClicToPay).
 *
 *   GET  /api/payments/options              (adhérent) offre : années + montants + transactions récentes
 *   POST /api/payments/cotisation {year}    (adhérent) crée la commande → { formUrl }
 *   GET  /api/payments/return?o=…           (public, retour ClicToPay) vérifie puis redirige
 *   GET  /api/payments/admin                (members_manage) transactions
 *   POST /api/payments/admin/{id}/check     (members_manage) re-vérifier une transaction
 *   GET  /api/payments/settings             (super-admin) réglages (mot de passe jamais renvoyé)
 *   POST /api/payments/settings             (super-admin) { enabled?, mode?, username?, password?, clearPassword? }
 *   POST /api/payments/settings/test        (super-admin) test des identifiants
 */
function handle_payments(string $method, array $rest): void
{
    $action = $rest[0] ?? '';
    if ($action === 'return' && $method === 'GET') { payments_return(); return; }

    $u = require_auth();
    online_payments_ensure_table();

    if ($action === 'options' && $method === 'GET') { payments_options($u); return; }
    if ($action === 'cotisation' && $method === 'POST') { payments_create($u); return; }
    if ($action === 'don' && $method === 'POST') { payments_don($u); return; }

    if ($action === 'settings') {
        if (!is_super_admin($u)) json_error('forbidden', 'Réservé au super-administrateur.', 403);
        if (!isset($rest[1]) && $method === 'GET') { payments_settings_view(); return; }
        if (!isset($rest[1]) && $method === 'POST') { payments_settings_save($u); return; }
        if (($rest[1] ?? '') === 'test' && $method === 'POST') { payments_settings_test(); return; }
    }

    if ($action === 'admin') {
        if (!is_admin($u) && !user_has_permission($u, 'members_manage')) {
            json_error('forbidden', 'Permission requise : members_manage', 403);
        }
        if (!isset($rest[1]) && $method === 'GET') { payments_admin_list(); return; }
        if (isset($rest[1], $rest[2]) && $rest[2] === 'check' && $method === 'POST') {
            json_response(['item' => online_payment_view(online_payment_refresh((int)$rest[1]), true)]);
        }
    }
    json_error('not_found', 'Endpoint payments inconnu.', 404);
}

function payments_options(array $u): void
{
    // Les transactions récentes encore « en cours » sont re-vérifiées
    // (adhérent qui a fermé l'onglet avant le retour, par exemple).
    $stmt = db()->prepare(
        "SELECT * FROM online_payments WHERE uid = ? AND status IN ('created','pending')
            AND created_at > (UTC_TIMESTAMP() - INTERVAL 2 DAY) ORDER BY id DESC LIMIT 3"
    );
    $stmt->execute([$u['uid']]);
    $changed = false;
    if (clictopay_config()['ready']) {
        foreach ($stmt->fetchAll() as $p) {
            if ($p['checked_at'] && strtotime($p['checked_at'] . ' UTC') > time() - 60) continue;
            $fresh = online_payment_refresh((int)$p['id']);
            if ($fresh['status'] === 'paid') $changed = true;
        }
    }
    if ($changed) {
        $s = db()->prepare('SELECT * FROM users WHERE uid = ? LIMIT 1');
        $s->execute([$u['uid']]);
        $u = $s->fetch() ?: $u;
    }

    $stmt = db()->prepare('SELECT * FROM online_payments WHERE uid = ? ORDER BY id DESC LIMIT 10');
    $stmt->execute([$u['uid']]);
    $items = array_map('online_payment_view', $stmt->fetchAll());

    $tarif = cotisation_tarif_for($u);
    $years = [];
    foreach (online_payment_years($u) as $y) $years[] = ['year' => $y, 'amount' => $tarif];
    json_response([
        // En mode test, seuls les administrateurs voient le bouton (essais).
        'enabled'  => clictopay_available() && !is_partner_account($u)
            && (clictopay_config()['mode'] === 'prod' || is_admin($u)),
        'test'     => clictopay_config()['mode'] === 'test',
        'years'    => $tarif !== null ? $years : [],
        'noTarif'  => $tarif === null && online_payment_years($u) !== [],
        'items'    => $items,
        'profile'  => $changed ? user_profile_view($u) : null,
    ]);
}

function payments_create(array $u): void
{
    if (!clictopay_available()) json_error('unavailable', "Le paiement en ligne n'est pas activé.", 400);
    if (is_partner_account($u)) json_error('forbidden', 'Réservé aux adhérents.', 403);
    if (clictopay_config()['mode'] === 'test' && !is_admin($u)) {
        json_error('unavailable', "Le paiement en ligne est en phase de test.", 400);
    }
    rate_limit_check('payment_create', (string)$u['uid'], 10, 3600, 'Trop de tentatives de paiement : réessayez dans une heure.');

    $p = read_json_body();
    $year = (int)($p['year'] ?? 0);
    if (!in_array($year, online_payment_years($u), true)) {
        json_error('invalid_input', "Cette cotisation n'est pas payable en ligne (déjà payée ou année non ouverte).", 400);
    }
    $tarif = cotisation_tarif_for($u);
    if ($tarif === null) json_error('no_tarif', "Le montant de votre cotisation n'est pas défini : contactez le trésorier.", 400);
    $millimes = (int)round($tarif * 1000);

    $name = (string)($u['display_name'] ?? '') ?: trim(($u['first_name'] ?? '') . ' ' . ($u['last_name'] ?? ''));
    $r = online_payment_start([
        'uid' => (string)$u['uid'], 'kind' => 'cotisation', 'year' => $year, 'amount' => $tarif,
        'description' => "Cotisation AAJ $year - $name",
    ]);
    rate_limit_record('payment_create', (string)$u['uid']);
    json_response(['formUrl' => $r['formUrl'], 'orderNumber' => $r['orderNumber']]);
}

/** Don en ligne (adhérent connecté). */
function payments_don(array $u): void
{
    if (!clictopay_available()) json_error('unavailable', "Le paiement en ligne n'est pas activé.", 400);
    if (is_partner_account($u)) json_error('forbidden', 'Réservé aux adhérents.', 403);
    if (clictopay_config()['mode'] === 'test' && !is_admin($u)) {
        json_error('unavailable', 'Le paiement en ligne est en phase de test.', 400);
    }
    rate_limit_check('payment_create', (string)$u['uid'], 10, 3600, 'Trop de tentatives de paiement : réessayez dans une heure.');
    $p = read_json_body();
    $amount = round((float)str_replace(',', '.', (string)($p['amount'] ?? '0')), 3);
    if ($amount < ONLINE_DONATION_MIN || $amount > ONLINE_DONATION_MAX) {
        json_error('invalid_input', 'Montant du don : entre ' . ONLINE_DONATION_MIN . ' et ' . ONLINE_DONATION_MAX . ' DT.', 400);
    }
    $year = (int)(new DateTimeImmutable('now', new DateTimeZone('Africa/Tunis')))->format('Y');
    $name = (string)($u['display_name'] ?? '') ?: (string)$u['email'];
    $r = online_payment_start([
        'uid' => (string)$u['uid'], 'kind' => 'don', 'year' => $year, 'amount' => $amount,
        'description' => "Don AAJ $year - $name",
    ]);
    rate_limit_record('payment_create', (string)$u['uid']);
    json_response(['formUrl' => $r['formUrl'], 'orderNumber' => $r['orderNumber']]);
}

/** Retour de ClicToPay (succès comme échec) : on vérifie côté serveur puis on renvoie vers l'espace adhérent. */
function payments_return(): void
{
    global $CONFIG;
    $site = rtrim((string)($CONFIG['site']['url'] ?? ''), '/');
    $path = '/espace-adherents?tab=settings';
    // $path est passé en argument : une fonction fléchée capture les variables
    // à sa création, les changements faits plus bas seraient ignorés.
    $target = fn(string $path, string $state, string $order = '') => $site . $path . '&payment=' . $state
        . ($order !== '' ? '&order=' . rawurlencode($order) : '');
    $order = (string)($_GET['o'] ?? '');
    $state = 'unknown';
    if (preg_match('/^AAJ\d{4}[A-F0-9]{12}$/', $order)) {
        try {
            online_payments_ensure_table();
            $stmt = db()->prepare('SELECT id FROM online_payments WHERE order_number = ? LIMIT 1');
            $stmt->execute([$order]);
            $id = (int)$stmt->fetchColumn();
            if ($id) {
                $p = online_payment_refresh($id);
                if (($p['kind'] ?? '') === 'don') $path = '/espace-adherents?tab=settings&kind=don';
                if (($p['kind'] ?? '') === 'event') {
                    // ref = n° d'inscription ; l'URL de retour porte l'évènement.
                    $ev = db()->prepare('SELECT event_id FROM event_signups WHERE id = ? LIMIT 1');
                    $ev->execute([(int)$p['ref']]);
                    $p['ref'] = (string)$ev->fetchColumn();
                    $path = (string)$p['uid'] !== ''
                        ? '/espace-adherents?tab=events&event=' . rawurlencode((string)$p['ref'])
                        : '/inscription-evenement?event=' . rawurlencode((string)$p['ref']);
                }
                $state = match ($p['status']) {
                    'paid'              => $p['mode'] === 'test' ? 'test' : 'ok',
                    'failed', 'expired' => 'failed',
                    'mismatch'          => 'check',
                    default             => 'pending',
                };
            }
        } catch (Throwable $e) {
            error_log('[clictopay] return: ' . $e->getMessage());
            $state = 'pending';
        }
    }
    header('Cache-Control: no-store');
    header('Location: ' . $target($path, $state, $order), true, 302);
    exit;
}

function payments_admin_list(): void
{
    $rows = db()->query(
        'SELECT p.*, u.display_name AS member_name FROM online_payments p
           LEFT JOIN users u ON u.uid = p.uid ORDER BY p.id DESC LIMIT 300'
    )->fetchAll();
    json_response(['items' => array_map(fn($r) => online_payment_view($r, true), $rows)]);
}

function payments_settings_view(): void
{
    $c = clictopay_config();
    json_response([
        'enabled'      => $c['enabled'],
        'mode'         => $c['mode'],
        'username'     => $c['username'],
        'hasPassword'  => $c['password'] !== '',
        'source'       => $c['source'],
        'ready'        => $c['ready'],
        'returnUrl'    => rtrim((string)($GLOBALS['CONFIG']['site']['url'] ?? ''), '/') . '/api/payments/return',
    ]);
}

function payments_settings_save(array $actor): void
{
    $b = read_json_body();
    $db = clictopay_db_settings(true);
    if (!empty($b['clearPassword'])) unset($db['password_enc']);
    if (isset($b['password']) && trim((string)$b['password']) !== '') {
        $pw = (string)$b['password'];
        if (strlen($pw) > 200) json_error('invalid_input', 'Mot de passe invalide.', 400);
        $db['password_enc'] = app_secret_encrypt($pw);
    }
    if (array_key_exists('username', $b)) {
        $un = trim((string)$b['username']);
        if ($un !== '' && !preg_match('/^[A-Za-z0-9._@-]{2,100}$/', $un)) json_error('invalid_input', "Identifiant marchand invalide.", 400);
        $db['username'] = $un;
    }
    if (array_key_exists('mode', $b)) {
        $mode = (string)$b['mode'];
        if (!isset(CLICTOPAY_URLS[$mode])) json_error('invalid_input', 'Mode invalide.', 400);
        $db['mode'] = $mode;
    }
    if (array_key_exists('enabled', $b)) $db['enabled'] = (bool)$b['enabled'];
    clictopay_save_db_settings($db, (string)$actor['uid']);
    payments_settings_view();
}

/**
 * Test des identifiants : on demande le statut d'une commande inexistante.
 * Code 6 (commande inconnue) = identifiants acceptés ; code 5 = accès refusé.
 */
function payments_settings_test(): void
{
    $c = clictopay_config();
    if (!$c['ready']) json_response(['ok' => false, 'message' => "Renseignez l'identifiant et le mot de passe marchand."]);
    [$r, $err] = clictopay_call('getOrderStatusExtended.do', ['orderId' => '00000000-0000-0000-0000-000000000000', 'language' => 'fr']);
    if ($r === null) json_response(['ok' => false, 'message' => 'Connexion à ClicToPay impossible : ' . $err]);
    $code = (string)($r['errorCode'] ?? '');
    $msg = (string)($r['errorMessage'] ?? '');
    if ($code === '5') {
        json_response(['ok' => false, 'message' => 'Accès refusé par ClicToPay : identifiant ou mot de passe incorrect (' . ($c['mode'] === 'test' ? 'environnement de test' : 'production') . ').' . ($msg !== '' ? " ($msg)" : '')]);
    }
    if ($code === '6' || $code === '0') {
        json_response(['ok' => true, 'message' => 'Identifiants acceptés par ClicToPay (' . ($c['mode'] === 'test' ? 'environnement de test' : 'production') . ').']);
    }
    json_response(['ok' => false, 'message' => 'Réponse ClicToPay : ' . ($msg !== '' ? $msg : 'code ' . $code)]);
}
