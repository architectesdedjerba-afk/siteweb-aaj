<?php
declare(strict_types=1);

/**
 * Paiement en ligne de la cotisation par carte bancaire — ClicToPay (SMT).
 *
 * Passerelle de type « redirection » : on enregistre la commande
 * (register.do), l'adhérent saisit sa carte sur la page sécurisée ClicToPay,
 * puis revient sur /api/payments/return. Le paiement n'est JAMAIS considéré
 * comme acquis sur la seule foi de ce retour : on interroge ClicToPay
 * (getOrderStatusExtended.do) avec les identifiants marchands, et on vérifie
 * le statut (2 = payé) et le montant avant de marquer la cotisation payée.
 *
 * Réglages (super-admin → Paramètres → Paiement en ligne), stockés chiffrés
 * dans app_secrets['clictopay'] ; à défaut, config.php → 'clictopay' :
 *   ['enabled' => bool, 'mode' => 'test'|'prod', 'username' => '…', 'password' => '…']
 */

const CLICTOPAY_URLS = [
    'test' => 'https://test.clictopay.com/payment/rest/',
    'prod' => 'https://ipay.clictopay.com/payment/rest/',
];
const CLICTOPAY_CURRENCY_TND = '788';

/** Statuts de commande ClicToPay (orderStatus). */
const CLICTOPAY_ORDER_STATUS = [
    0 => 'Commande enregistrée, non payée',
    1 => 'Pré-autorisée',
    2 => 'Payée',
    3 => 'Autorisation annulée',
    4 => 'Remboursée',
    5 => 'Authentification 3-D Secure en cours',
    6 => 'Refusée',
];

function clictopay_db_settings(bool $fresh = false): array
{
    static $cache = null;
    if ($cache !== null && !$fresh) return $cache;
    $cache = [];
    try {
        $stmt = db()->prepare("SELECT value FROM app_secrets WHERE id = 'clictopay' LIMIT 1");
        $stmt->execute();
        $v = $stmt->fetchColumn();
        $d = is_string($v) ? json_decode($v, true) : null;
        if (is_array($d)) $cache = $d;
    } catch (Throwable $e) {
        // app_secrets absente : config.php seul.
    }
    return $cache;
}

function clictopay_save_db_settings(array $values, string $byUid): void
{
    db()->prepare(
        "INSERT INTO app_secrets (id, value, updated_by) VALUES ('clictopay', ?, ?)
         ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)"
    )->execute([json_encode($values, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $byUid]);
    clictopay_db_settings(true);
}

/** Configuration effective (le mot de passe n'en sort jamais vers le navigateur). */
function clictopay_config(): array
{
    global $CONFIG;
    $c = is_array($CONFIG['clictopay'] ?? null) ? $CONFIG['clictopay'] : [];
    $db = clictopay_db_settings();
    $password = (string)($c['password'] ?? '');
    $source = $password !== '' ? 'config' : 'none';
    if (!empty($db['password_enc'])) {
        $p = app_secret_decrypt((string)$db['password_enc']);
        if ($p !== null && $p !== '') { $password = $p; $source = 'admin'; }
    }
    $mode = (string)($db['mode'] ?? $c['mode'] ?? 'test');
    if (!isset(CLICTOPAY_URLS[$mode])) $mode = 'test';
    $username = (string)(($db['username'] ?? '') !== '' ? $db['username'] : ($c['username'] ?? ''));
    return [
        'enabled'  => (bool)($db['enabled'] ?? $c['enabled'] ?? false),
        'mode'     => $mode,
        'username' => $username,
        'password' => $password,
        'source'   => $source,
        'ready'    => $username !== '' && $password !== '',
        // base_url : surcharge possible dans config.php (tests locaux uniquement).
        'base_url' => (string)($c['base_url'] ?? CLICTOPAY_URLS[$mode]),
    ];
}

/** Paiement en ligne proposé aux adhérents ? */
function clictopay_available(): bool
{
    $c = clictopay_config();
    return $c['enabled'] && $c['ready'];
}

/** Appel REST ClicToPay. Retourne [réponse JSON décodée|null, erreur transport]. */
function clictopay_call(string $endpoint, array $params, ?string $mode = null): array
{
    $cfg = clictopay_config();
    $params = array_merge(['userName' => $cfg['username'], 'password' => $cfg['password']], $params);
    // Une transaction est toujours vérifiée dans l'environnement où elle a été créée.
    $base = ($mode !== null && $mode !== $cfg['mode'] && isset(CLICTOPAY_URLS[$mode])) ? CLICTOPAY_URLS[$mode] : $cfg['base_url'];
    $url = $base . $endpoint;
    $body = http_build_query($params);
    $raw = false;
    $err = '';
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_POSTFIELDS     => $body,
            CURLOPT_HTTPHEADER     => ['Content-Type: application/x-www-form-urlencoded'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 30,
            CURLOPT_CONNECTTIMEOUT => 10,
        ]);
        $raw = curl_exec($ch);
        if ($raw === false) $err = 'curl ' . curl_errno($ch) . ' : ' . curl_error($ch);
        curl_close($ch);
    } else {
        $ctx = stream_context_create(['http' => [
            'method'        => 'POST',
            'header'        => 'Content-Type: application/x-www-form-urlencoded',
            'content'       => $body,
            'timeout'       => 30,
            'ignore_errors' => true,
        ]]);
        $raw = @file_get_contents($url, false, $ctx);
        if ($raw === false) $err = (string)(error_get_last()['message'] ?? 'connexion impossible');
    }
    if ($raw === false) {
        error_log('[clictopay] ' . $endpoint . ' ' . $err);
        return [null, $err];
    }
    $data = json_decode((string)$raw, true);
    if (!is_array($data)) {
        error_log('[clictopay] réponse illisible ' . $endpoint . ' : ' . mb_substr((string)$raw, 0, 300));
        return [null, 'Réponse illisible de ClicToPay.'];
    }
    return [$data, ''];
}

function online_payments_ensure_table(): void
{
    if (table_exists('online_payments')) {
        static $checked = false;
        if (!$checked) {
            $checked = true;
            if (!column_exists('online_payments', 'kind')) {
                db()->exec("ALTER TABLE online_payments
                    ADD COLUMN `kind` VARCHAR(16) NOT NULL DEFAULT 'cotisation' AFTER `uid`,
                    ADD COLUMN `ref` VARCHAR(64) NULL AFTER `kind`,
                    ADD COLUMN `payer_name` VARCHAR(200) NULL AFTER `ref`,
                    ADD COLUMN `payer_email` VARCHAR(255) NULL AFTER `payer_name`");
            }
        }
        return;
    }
    db()->exec(
        'CREATE TABLE IF NOT EXISTS online_payments (
            `id`               INT UNSIGNED  NOT NULL AUTO_INCREMENT PRIMARY KEY,
            `order_number`     VARCHAR(32)   NOT NULL,
            `uid`              VARCHAR(64)   NOT NULL,
            `kind`             VARCHAR(16)   NOT NULL DEFAULT \'cotisation\',
            `ref`              VARCHAR(64)   NULL,
            `payer_name`       VARCHAR(200)  NULL,
            `payer_email`      VARCHAR(255)  NULL,
            `year`             SMALLINT      NOT NULL,
            `amount_millimes`  INT UNSIGNED  NOT NULL,
            `provider`         VARCHAR(20)   NOT NULL DEFAULT \'clictopay\',
            `mode`             VARCHAR(8)    NOT NULL DEFAULT \'test\',
            `gateway_order_id` VARCHAR(64)   NULL,
            `status`           VARCHAR(16)   NOT NULL DEFAULT \'created\',
            `gateway_status`   TINYINT       NULL,
            `pan`              VARCHAR(32)   NULL,
            `approval_code`    VARCHAR(32)   NULL,
            `message`          VARCHAR(255)  NULL,
            `receipt_no`       VARCHAR(20)   NULL,
            `created_at`       DATETIME      NOT NULL,
            `checked_at`       DATETIME      NULL,
            `paid_at`          DATETIME      NULL,
            UNIQUE KEY `uniq_order` (`order_number`),
            KEY `idx_uid` (`uid`),
            KEY `idx_gateway` (`gateway_order_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
}

/** Tarif de cotisation (DT) applicable à un adhérent, d'après config/cotisationTarifs. */
function cotisation_tarif_for(array $user): ?float
{
    try {
        $stmt = db()->prepare("SELECT value FROM config WHERE id = 'cotisationTarifs' LIMIT 1");
        $stmt->execute();
        $v = json_decode((string)$stmt->fetchColumn(), true);
    } catch (Throwable $e) {
        return null;
    }
    $by = is_array($v['byCategory'] ?? null) ? $v['byCategory'] : [];
    $cat = (string)($user['category'] ?? '');
    foreach ([$cat, '*'] as $k) {
        if ($k !== '' && isset($by[$k]) && is_numeric($by[$k]) && (float)$by[$k] > 0) return round((float)$by[$k], 3);
    }
    return null;
}

/** Années que l'adhérent peut régler en ligne (comme les déclarations). */
function online_payment_years(array $user): array
{
    $now = new DateTimeImmutable('now', new DateTimeZone('Africa/Tunis'));
    $y = (int)$now->format('Y');
    $years = [$y];
    if ((int)$now->format('n') === 12) $years[] = $y + 1;
    $cot = member_cotisations_of($user);
    return array_values(array_filter($years, fn($yy) => empty($cot[(string)$yy]['paid'])));
}

function online_payment_view(array $r, bool $admin = false): array
{
    $v = [
        'id'          => (int)$r['id'],
        'orderNumber' => $r['order_number'],
        'kind'        => $r['kind'] ?? 'cotisation',
        'ref'         => $r['ref'] ?? null,
        'year'        => (int)$r['year'],
        'amount'      => ((int)$r['amount_millimes']) / 1000,
        'status'      => $r['status'],
        'message'     => $r['message'],
        'pan'         => $r['pan'],
        'receiptNo'   => $r['receipt_no'],
        'createdAt'   => gmdate('c', (int)strtotime($r['created_at'] . ' UTC')),
        'paidAt'      => $r['paid_at'] ? gmdate('c', (int)strtotime($r['paid_at'] . ' UTC')) : null,
    ];
    if ($admin) {
        $v['uid'] = $r['uid'];
        $v['mode'] = $r['mode'];
        $v['approvalCode'] = $r['approval_code'];
        $v['gatewayOrderId'] = $r['gateway_order_id'];
        $v['memberName'] = ($r['member_name'] ?? null) ?: ($r['payer_name'] ?? null);
        $v['payerEmail'] = $r['payer_email'] ?? null;
    }
    return $v;
}

/**
 * Interroge ClicToPay et met à jour la transaction ; marque la cotisation
 * payée si le paiement est confirmé. Idempotent : seul l'appel qui fait
 * passer la ligne à « paid » (UPDATE conditionnel) enregistre la cotisation.
 * Retourne la ligne à jour.
 */
function online_payment_refresh(int $id): array
{
    $pdo = db();
    $stmt = $pdo->prepare('SELECT * FROM online_payments WHERE id = ? LIMIT 1');
    $stmt->execute([$id]);
    $p = $stmt->fetch();
    if (!$p) json_error('not_found', 'Transaction introuvable.', 404);
    if (in_array($p['status'], ['paid', 'refunded'], true) || !$p['gateway_order_id']) return $p;

    [$r, $err] = clictopay_call('getOrderStatusExtended.do', ['orderId' => $p['gateway_order_id'], 'language' => 'fr'], (string)$p['mode']);
    $now = gmdate('Y-m-d H:i:s');
    if ($r === null) {
        $pdo->prepare("UPDATE online_payments SET checked_at = ?, message = ? WHERE id = ? AND status NOT IN ('paid','refunded')")
            ->execute([$now, mb_substr('Vérification impossible : ' . $err, 0, 255), $id]);
        $stmt->execute([$id]);
        return $stmt->fetch() ?: $p;
    }

    $gs = isset($r['orderStatus']) && is_numeric($r['orderStatus']) ? (int)$r['orderStatus'] : null;
    $amountOk = isset($r['amount']) && (int)$r['amount'] === (int)$p['amount_millimes'];
    $pan = null;
    if (isset($r['cardAuthInfo']['pan'])) $pan = mb_substr((string)$r['cardAuthInfo']['pan'], 0, 32);
    elseif (isset($r['Pan'])) $pan = mb_substr((string)$r['Pan'], 0, 32);
    $approval = mb_substr((string)($r['cardAuthInfo']['approvalCode'] ?? $r['approvalCode'] ?? ''), 0, 32);
    $desc = (string)($r['actionCodeDescription'] ?? $r['errorMessage'] ?? '');

    $status = $p['status'];
    $message = $desc !== '' ? $desc : ($gs !== null ? (CLICTOPAY_ORDER_STATUS[$gs] ?? null) : null);
    if ($gs === 2 && $amountOk) {
        $status = 'paid';
        $message = 'Paiement accepté';
    } elseif ($gs === 2) {
        $status = 'mismatch';
        $message = 'Montant payé différent du montant attendu.';
    } elseif ($gs === 4) {
        $status = 'refunded';
    } elseif ($gs === 3 || $gs === 6) {
        $status = 'failed';
    } elseif (strtotime($p['created_at'] . ' UTC') < time() - 3600) {
        $status = 'expired';
    }

    $upd = $pdo->prepare(
        "UPDATE online_payments SET status = ?, gateway_status = ?, pan = COALESCE(?, pan), approval_code = ?,
            message = ?, checked_at = ?, paid_at = IF(? = 'paid', ?, paid_at)
         WHERE id = ? AND status NOT IN ('paid','refunded')"
    );
    $upd->execute([$status, $gs, $pan, $approval ?: null, $message ? mb_substr($message, 0, 255) : null, $now, $status, $now, $id]);
    $won = $upd->rowCount() === 1;

    $kind = (string)($p['kind'] ?? 'cotisation');
    if ($won && $status === 'paid' && $p['mode'] === 'test') {
        // Environnement de test : aucune donnée réelle n'est modifiée.
        $pdo->prepare("UPDATE online_payments SET message = 'Paiement TEST accepté (aucune donnée modifiée)' WHERE id = ?")->execute([$id]);
    } elseif ($won && $status === 'paid') {
        $receiptNo = match ($kind) {
            'don'   => online_payment_mark_don($p, $approval),
            'event' => function_exists('event_signup_mark_paid') ? event_signup_mark_paid($p, $approval) : null,
            default => online_payment_mark_cotisation($p, $approval, $pan),
        };
        if ($receiptNo) $pdo->prepare('UPDATE online_payments SET receipt_no = ? WHERE id = ?')->execute([$receiptNo, $id]);
    }
    $stmt->execute([$id]);
    $fresh = $stmt->fetch() ?: $p;
    if ($won && $status === 'paid' && $p['mode'] !== 'test') {
        if ($kind === 'cotisation' && $fresh['receipt_no']) online_payment_after_paid($fresh);
        if ($kind === 'don') online_payment_after_don($fresh);
        if ($kind === 'event' && function_exists('event_signup_after_paid')) event_signup_after_paid($fresh);
    }
    if ($won && $status === 'mismatch' && $p['status'] !== 'mismatch') {
        online_payment_alert_managers($fresh, 'Montant ClicToPay différent du tarif attendu.');
    }
    return $fresh;
}

const ONLINE_PAYMENT_ACTOR = ['uid' => 'clictopay', 'display_name' => 'Paiement en ligne (ClicToPay)'];

/** Marque la cotisation payée ; retourne le numéro de reçu (ou null). */
function online_payment_mark_cotisation(array $p, string $approval, ?string $pan): ?string
{
    $stmt = db()->prepare('SELECT * FROM users WHERE uid = ? LIMIT 1');
    $stmt->execute([$p['uid']]);
    $old = $stmt->fetch();
    if (!$old) return null;
    $year = (string)$p['year'];
    $cot = member_cotisations_of($old);
    if (!empty($cot[$year]['paid'])) {
        // Déjà réglée par ailleurs : on ne touche à rien, le trésorier remboursera.
        db()->prepare("UPDATE online_payments SET message = 'Cotisation déjà payée : doublon à rembourser.' WHERE id = ?")
            ->execute([$p['id']]);
        online_payment_alert_managers($p, 'Paiement en ligne reçu pour une cotisation déjà payée : à rembourser.');
        return null;
    }
    $entry = is_array($cot[$year] ?? null) ? $cot[$year] : [];
    $cot[$year] = array_merge($entry, [
        'paid'       => true,
        'paidAt'     => gmdate('c'),
        'amount'     => ((int)$p['amount_millimes']) / 1000,
        'method'     => 'carte',
        'reference'  => 'ClicToPay ' . $p['order_number'] . ($approval !== '' ? ' / autor. ' . $approval : '')
            . ($pan ? ' / ' . $pan : ''),
        'receivedBy' => 'Paiement en ligne',
    ]);
    $patch = receipts_assign_numbers($old, ['cotisations' => $cot]);
    db()->prepare('UPDATE users SET cotisations = ? WHERE uid = ?')
        ->execute([json_encode($patch['cotisations'], JSON_UNESCAPED_UNICODE), $p['uid']]);
    try {
        db()->prepare("UPDATE payment_declarations SET status = 'replaced' WHERE uid = ? AND `year` = ? AND status = 'pending'")
            ->execute([$p['uid'], (int)$p['year']]);
    } catch (Throwable $e) {
        // table des déclarations pas encore créée
    }
    $stmt->execute([$p['uid']]);
    $fresh = $stmt->fetch();
    member_audit_on_update(ONLINE_PAYMENT_ACTOR, $old, $fresh);
    return (string)($patch['cotisations'][$year]['receiptNo'] ?? '') ?: null;
}

/** Après commit : reçu par e-mail, notifications. Jamais bloquant. */
function online_payment_after_paid(array $p): void
{
    try {
        $stmt = db()->prepare('SELECT * FROM users WHERE uid = ? LIMIT 1');
        $stmt->execute([$p['uid']]);
        $u = $stmt->fetch();
        if (!$u) return;
        if ($p['receipt_no']) send_cotisation_receipt($u, (int)$p['year']);
        create_notification((string)$p['uid'], [
            'type'     => 'payment_declaration',
            'title'    => 'Cotisation ' . $p['year'] . ' payée',
            'body'     => 'Merci ! Votre paiement par carte est confirmé. Votre reçu est disponible dans Mon profil.',
            'link'     => '/espace-adherents?tab=settings',
            'icon'     => 'bell',
            'priority' => 'normal',
            'data'     => ['year' => (int)$p['year']],
        ]);
        $name = (string)($u['display_name'] ?? '') ?: (string)$u['email'];
        push_notifications_to_users(declarations_managers_list(), [
            'type'     => 'payment_declaration',
            'title'    => "Paiement en ligne : $name",
            'body'     => 'Cotisation ' . $p['year'] . ' — ' . number_format(((int)$p['amount_millimes']) / 1000, 3, ',', ' ')
                . ' DT par carte (ClicToPay). Déjà enregistrée.',
            'link'     => '/espace-adherents?tab=admin-members',
            'icon'     => 'bell',
            'priority' => 'normal',
            'data'     => ['uid' => $p['uid'], 'year' => (int)$p['year']],
        ]);
    } catch (Throwable $e) {
        error_log('[clictopay] after paid: ' . $e->getMessage());
    }
}

function online_payment_alert_managers(array $p, string $text): void
{
    try {
        push_notifications_to_users(declarations_managers_list(), [
            'type'     => 'payment_declaration',
            'title'    => 'Paiement en ligne à vérifier',
            'body'     => $text . ' Commande ' . $p['order_number'] . '.',
            'link'     => '/espace-adherents?tab=admin-members',
            'icon'     => 'bell',
            'priority' => 'high',
            'data'     => ['uid' => $p['uid'], 'year' => (int)$p['year']],
        ]);
    } catch (Throwable $e) {
        error_log('[clictopay] alert: ' . $e->getMessage());
    }
}

/** Gestionnaires des adhésions (admins + members_manage). */
function declarations_managers_list(): array
{
    $out = [];
    foreach (db()->query("SELECT * FROM users WHERE status = 'active'")->fetchAll() as $row) {
        if (is_admin($row) || user_has_permission($row, 'members_manage')) $out[] = (string)$row['uid'];
    }
    return $out;
}

/** Bloc HTML « Payer ma cotisation par carte » pour les e-mails (vide si indisponible). */
function online_payment_email_block(int $year): string
{
    global $CONFIG;
    if (!clictopay_available() || clictopay_config()['mode'] !== 'prod') return '';
    $site = rtrim((string)($CONFIG['site']['url'] ?? ''), '/');
    if ($site === '') return '';
    $url = htmlspecialchars($site . '/espace-adherents?tab=settings&pay=' . $year, ENT_QUOTES, 'UTF-8');
    return '<p style="margin:20px 0"><a href="' . $url . '" style="background:#0b3d91;color:#fff;padding:12px 20px;'
        . 'border-radius:4px;text-decoration:none;font-weight:bold">Payer ma cotisation ' . $year
        . ' par carte bancaire</a></p><p style="color:#64748b;font-size:12px">Paiement sécurisé ClicToPay '
        . '(CIB, e-Dinar, Visa, Mastercard). Reçu envoyé automatiquement.</p>';
}

/* ------------------------------------------------------------ commandes */

/**
 * Crée une commande ClicToPay et renvoie l'URL de la page de paiement.
 * $row : uid, kind, ref, year, amount (DT), payer_name, payer_email, description.
 */
function online_payment_start(array $row): array
{
    global $CONFIG;
    $site = rtrim((string)($CONFIG['site']['url'] ?? ''), '/');
    if ($site === '') json_error('config', 'Adresse du site non configurée.', 500);
    online_payments_ensure_table();
    $cfg = clictopay_config();
    $millimes = (int)round(((float)$row['amount']) * 1000);
    if ($millimes <= 0) json_error('invalid_input', 'Montant invalide.', 400);
    $year = (int)($row['year'] ?? (int)gmdate('Y'));
    $order = 'AAJ' . $year . strtoupper(bin2hex(random_bytes(6)));
    db()->prepare(
        'INSERT INTO online_payments (order_number, uid, kind, ref, payer_name, payer_email, `year`, amount_millimes, mode, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, \'created\', UTC_TIMESTAMP())'
    )->execute([$order, (string)($row['uid'] ?? ''), (string)$row['kind'], $row['ref'] ?? null,
        $row['payer_name'] ?? null, $row['payer_email'] ?? null, $year, $millimes, $cfg['mode']]);
    $id = (int)db()->lastInsertId();

    $return = $site . '/api/payments/return?o=' . rawurlencode($order);
    [$r, $err] = clictopay_call('register.do', [
        'orderNumber' => $order,
        'amount'      => $millimes,
        'currency'    => CLICTOPAY_CURRENCY_TND,
        'returnUrl'   => $return,
        'failUrl'     => $return,
        'description' => mb_substr((string)($row['description'] ?? 'AAJ'), 0, 99),
        'language'    => 'fr',
    ]);
    $errCode = (string)($r['errorCode'] ?? '0');
    if ($r === null || ($errCode !== '0' && $errCode !== '') || empty($r['orderId']) || empty($r['formUrl'])) {
        $msg = $r === null ? $err : (string)($r['errorMessage'] ?? 'Erreur ClicToPay ' . $errCode);
        db()->prepare("UPDATE online_payments SET status = 'error', message = ? WHERE id = ?")
            ->execute([mb_substr($msg, 0, 255), $id]);
        error_log('[clictopay] register ' . $order . ' : ' . $msg);
        json_error('gateway_error', 'ClicToPay ne répond pas correctement pour le moment. Réessayez plus tard ou utilisez un autre mode de paiement.', 502);
    }
    $formUrl = (string)$r['formUrl'];
    if (!preg_match('#^https://[a-z0-9.-]*clictopay\.com/#i', $formUrl)) {
        db()->prepare("UPDATE online_payments SET status = 'error', message = 'URL de paiement inattendue' WHERE id = ?")->execute([$id]);
        json_error('gateway_error', 'Réponse inattendue de ClicToPay.', 502);
    }
    db()->prepare("UPDATE online_payments SET gateway_order_id = ?, status = 'pending' WHERE id = ?")
        ->execute([mb_substr((string)$r['orderId'], 0, 64), $id]);
    return ['formUrl' => $formUrl, 'orderNumber' => $order, 'id' => $id];
}

/* ------------------------------------------------------------------ dons */

const ONLINE_DONATION_MIN = 5;
const ONLINE_DONATION_MAX = 20000;

function donation_next_number(int $year): string
{
    db()->exec(
        'CREATE TABLE IF NOT EXISTS donation_counters (
            `year` SMALLINT NOT NULL,
            `last` INT      NOT NULL DEFAULT 0,
            PRIMARY KEY (`year`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    db()->prepare(
        'INSERT INTO donation_counters (`year`, `last`) VALUES (?, LAST_INSERT_ID(1))
         ON DUPLICATE KEY UPDATE `last` = LAST_INSERT_ID(`last` + 1)'
    )->execute([$year]);
    $n = (int)db()->query('SELECT LAST_INSERT_ID()')->fetchColumn();
    return sprintf('D%d-%04d', $year, $n);
}

/** Ajoute le don à cotisations[année].don ; retourne le numéro de reçu de don. */
function online_payment_mark_don(array $p, string $approval): ?string
{
    $stmt = db()->prepare('SELECT * FROM users WHERE uid = ? LIMIT 1');
    $stmt->execute([$p['uid']]);
    $old = $stmt->fetch();
    $no = donation_next_number((int)$p['year']);
    if (!$old) return $no;
    $year = (string)$p['year'];
    $cot = member_cotisations_of($old);
    $entry = is_array($cot[$year] ?? null) ? $cot[$year] : [];
    $amount = ((int)$p['amount_millimes']) / 1000;
    $entry['don'] = round((float)($entry['don'] ?? 0) + $amount, 3);
    $cot[$year] = $entry;
    db()->prepare('UPDATE users SET cotisations = ? WHERE uid = ?')
        ->execute([json_encode($cot, JSON_UNESCAPED_UNICODE), $p['uid']]);
    member_audit_log(ONLINE_PAYMENT_ACTOR, (string)$p['uid'], 'donation', [
        'memberName' => (string)($old['display_name'] ?? ''), 'year' => $year, 'amount' => $amount,
        'reference'  => 'ClicToPay ' . $p['order_number'] . ($approval !== '' ? ' / autor. ' . $approval : ''),
        'receiptNo'  => $no,
    ]);
    return $no;
}

function online_payment_after_don(array $p): void
{
    try {
        $stmt = db()->prepare('SELECT * FROM users WHERE uid = ? LIMIT 1');
        $stmt->execute([$p['uid']]);
        $u = $stmt->fetch();
        $amount = number_format(((int)$p['amount_millimes']) / 1000, 3, ',', ' ') . ' DT';
        if ($u) {
            $h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
            $name = (string)($u['display_name'] ?? '') ?: (string)$u['email'];
            send_mail((string)$u['email'], $name, 'AAJ — Reçu de don n° ' . $p['receipt_no'],
                '<p>Bonjour ' . $h($name) . ',</p>'
                . "<p>Toute l'équipe de l'Association des Architectes de Jerba vous remercie chaleureusement pour votre don.</p>"
                . '<table style="border-collapse:collapse;border:1px solid #e2e8f0">'
                . '<tr><td style="padding:6px 12px;color:#64748b">Reçu de don n°</td><td style="padding:6px 12px;font-weight:bold">' . $h($p['receipt_no']) . '</td></tr>'
                . '<tr><td style="padding:6px 12px;color:#64748b">Donateur</td><td style="padding:6px 12px;font-weight:bold">' . $h($name) . '</td></tr>'
                . '<tr><td style="padding:6px 12px;color:#64748b">Montant</td><td style="padding:6px 12px;font-weight:bold">' . $h($amount) . '</td></tr>'
                . '<tr><td style="padding:6px 12px;color:#64748b">Date</td><td style="padding:6px 12px;font-weight:bold">' . gmdate('d/m/Y') . '</td></tr>'
                . '<tr><td style="padding:6px 12px;color:#64748b">Mode</td><td style="padding:6px 12px;font-weight:bold">Carte bancaire (ClicToPay) — ' . $h($p['order_number']) . '</td></tr>'
                . '</table><p>Vous pouvez télécharger ce reçu depuis votre espace adhérent (Mon profil → Cotisations &amp; dons).</p>'
                . "<p>L'équipe AAJ</p>");
            create_notification((string)$p['uid'], [
                'type' => 'payment_declaration', 'title' => 'Merci pour votre don !',
                'body' => "Votre don de $amount est bien reçu. Reçu n° " . $p['receipt_no'] . '.',
                'link' => '/espace-adherents?tab=settings', 'icon' => 'bell', 'priority' => 'normal',
                'data' => ['year' => (int)$p['year']],
            ]);
        }
        $who = $u ? ((string)($u['display_name'] ?? '') ?: (string)$u['email']) : (string)($p['payer_name'] ?? '');
        push_notifications_to_users(declarations_managers_list(), [
            'type' => 'payment_declaration', 'title' => "Don en ligne : $who",
            'body' => "$amount par carte (ClicToPay), reçu " . $p['receipt_no'] . '.',
            'link' => '/espace-adherents?tab=admin-members', 'icon' => 'bell', 'priority' => 'normal',
            'data' => ['uid' => $p['uid']],
        ]);
    } catch (Throwable $e) {
        error_log('[clictopay] after don: ' . $e->getMessage());
    }
}
