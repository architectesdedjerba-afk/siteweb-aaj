<?php
declare(strict_types=1);

/**
 * Évènements & formations avec inscription (gratuite ou payante).
 *
 *   events         : l'évènement (tarif adhérent, tarif public ou NULL =
 *                    réservé aux adhérents, places, date limite…)
 *   event_signups  : une inscription (adhérent connecté ou visiteur), statut
 *                    pending (à régler) | paid | free | cancelled.
 *
 * Paiement : carte (ClicToPay, kind = 'event', ref = id de l'inscription)
 * ou sur place / virement (le gestionnaire marque « payé »).
 */

const EVENT_STATUSES = ['draft', 'open', 'closed', 'cancelled'];

function events_ensure_tables(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    if (!table_exists('events')) {
        db()->exec(
            'CREATE TABLE IF NOT EXISTS events (
                `id`            VARCHAR(32)    NOT NULL PRIMARY KEY,
                `title`         VARCHAR(300)   NOT NULL,
                `description`   TEXT           NULL,
                `location`      VARCHAR(300)   NULL,
                `starts_at`     DATETIME       NOT NULL,
                `ends_at`       DATETIME       NULL,
                `deadline`      DATETIME       NULL,
                `capacity`      INT            NULL,
                `price_member`  DECIMAL(10,3)  NOT NULL DEFAULT 0,
                `price_public`  DECIMAL(10,3)  NULL,
                `allow_onsite`  TINYINT(1)     NOT NULL DEFAULT 1,
                `status`        VARCHAR(16)    NOT NULL DEFAULT \'draft\',
                `image_url`     TEXT           NULL,
                `created_by`    VARCHAR(64)    NULL,
                `created_at`    DATETIME       NOT NULL,
                `updated_at`    DATETIME       NOT NULL,
                KEY `idx_events_start` (`starts_at`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
        );
    }
    if (!table_exists('event_signups')) {
        db()->exec(
            'CREATE TABLE IF NOT EXISTS event_signups (
                `id`             INT UNSIGNED   NOT NULL AUTO_INCREMENT PRIMARY KEY,
                `event_id`       VARCHAR(32)    NOT NULL,
                `uid`            VARCHAR(64)    NOT NULL DEFAULT \'\',
                `full_name`      VARCHAR(200)   NOT NULL,
                `email`          VARCHAR(255)   NOT NULL,
                `phone`          VARCHAR(40)    NULL,
                `price`          DECIMAL(10,3)  NOT NULL DEFAULT 0,
                `status`         VARCHAR(16)    NOT NULL DEFAULT \'pending\',
                `pay_method`     VARCHAR(16)    NULL,
                `payment_ref`    VARCHAR(120)   NULL,
                `receipt_no`     VARCHAR(20)    NULL,
                `note`           VARCHAR(500)   NULL,
                `checked_in_at`  DATETIME       NULL,
                `created_at`     DATETIME       NOT NULL,
                `paid_at`        DATETIME       NULL,
                UNIQUE KEY `uniq_event_email` (`event_id`, `email`),
                KEY `idx_signup_uid` (`uid`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
        );
    }
}

/** Compteur annuel générique (« E2026-0001 »…). */
function app_counter_next(string $name, int $year, string $prefix): string
{
    db()->exec(
        'CREATE TABLE IF NOT EXISTS app_counters (
            `name` VARCHAR(32) NOT NULL,
            `year` SMALLINT    NOT NULL,
            `last` INT         NOT NULL DEFAULT 0,
            PRIMARY KEY (`name`, `year`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    db()->prepare(
        'INSERT INTO app_counters (`name`, `year`, `last`) VALUES (?, ?, LAST_INSERT_ID(1))
         ON DUPLICATE KEY UPDATE `last` = LAST_INSERT_ID(`last` + 1)'
    )->execute([$name, $year]);
    $n = (int)db()->query('SELECT LAST_INSERT_ID()')->fetchColumn();
    return sprintf('%s%d-%04d', $prefix, $year, $n);
}

function event_can_manage(?array $u): bool
{
    return $u && (is_admin($u) || user_has_permission($u, 'events_manage'));
}

function event_iso(?string $dt): ?string
{
    return $dt ? gmdate('c', (int)strtotime($dt . ' UTC')) : null;
}

function event_load(string $id): ?array
{
    events_ensure_tables();
    $stmt = db()->prepare('SELECT * FROM events WHERE id = ? LIMIT 1');
    $stmt->execute([$id]);
    return $stmt->fetch() ?: null;
}

/** Places occupées (inscriptions non annulées). */
function event_taken(string $id): int
{
    $stmt = db()->prepare("SELECT COUNT(*) FROM event_signups WHERE event_id = ? AND status <> 'cancelled'");
    $stmt->execute([$id]);
    return (int)$stmt->fetchColumn();
}

/** Inscriptions ouvertes ? (statut, date limite, début). */
function event_registration_open(array $e): bool
{
    if ($e['status'] !== 'open') return false;
    $now = time();
    if ($e['deadline'] && strtotime($e['deadline'] . ' UTC') < $now) return false;
    return strtotime($e['starts_at'] . ' UTC') > $now;
}

function event_view(array $e, bool $admin = false): array
{
    $taken = event_taken((string)$e['id']);
    $v = [
        'id'           => $e['id'],
        'title'        => $e['title'],
        'description'  => $e['description'],
        'location'     => $e['location'],
        'startsAt'     => event_iso($e['starts_at']),
        'endsAt'       => event_iso($e['ends_at']),
        'deadline'     => event_iso($e['deadline']),
        'capacity'     => $e['capacity'] !== null ? (int)$e['capacity'] : null,
        'remaining'    => $e['capacity'] !== null ? max(0, (int)$e['capacity'] - $taken) : null,
        'priceMember'  => (float)$e['price_member'],
        'pricePublic'  => $e['price_public'] !== null ? (float)$e['price_public'] : null,
        'allowOnsite'  => (bool)$e['allow_onsite'],
        'status'       => $e['status'],
        'imageUrl'     => $e['image_url'],
        'registrationOpen' => event_registration_open($e),
        'cardPayment'  => clictopay_available(),
    ];
    if ($admin) {
        $stmt = db()->prepare(
            "SELECT status, COUNT(*) n, COALESCE(SUM(price),0) s FROM event_signups WHERE event_id = ? GROUP BY status"
        );
        $stmt->execute([$e['id']]);
        $by = [];
        foreach ($stmt->fetchAll() as $r) $by[$r['status']] = ['n' => (int)$r['n'], 'sum' => (float)$r['s']];
        $v['counts'] = [
            'total'     => $taken,
            'paid'      => $by['paid']['n'] ?? 0,
            'pending'   => $by['pending']['n'] ?? 0,
            'free'      => $by['free']['n'] ?? 0,
            'cancelled' => $by['cancelled']['n'] ?? 0,
            'collected' => $by['paid']['sum'] ?? 0,
            'expected'  => ($by['paid']['sum'] ?? 0) + ($by['pending']['sum'] ?? 0),
        ];
    }
    return $v;
}

function event_signup_view(array $s): array
{
    return [
        'id'          => (int)$s['id'],
        'eventId'     => $s['event_id'],
        'uid'         => $s['uid'] ?: null,
        'fullName'    => $s['full_name'],
        'email'       => $s['email'],
        'phone'       => $s['phone'],
        'price'       => (float)$s['price'],
        'status'      => $s['status'],
        'payMethod'   => $s['pay_method'],
        'paymentRef'  => $s['payment_ref'],
        'receiptNo'   => $s['receipt_no'],
        'note'        => $s['note'],
        'checkedInAt' => event_iso($s['checked_in_at']),
        'createdAt'   => event_iso($s['created_at']),
        'paidAt'      => event_iso($s['paid_at']),
    ];
}

/** Marque une inscription payée (carte ou manuel) ; retourne le n° de reçu. */
function event_signup_set_paid(int $signupId, string $method, string $ref): ?string
{
    events_ensure_tables();
    $stmt = db()->prepare('SELECT * FROM event_signups WHERE id = ? LIMIT 1');
    $stmt->execute([$signupId]);
    $s = $stmt->fetch();
    if (!$s) return null;
    if ($s['status'] === 'paid') return $s['receipt_no'];
    $no = app_counter_next('event', (int)gmdate('Y'), 'E');
    db()->prepare(
        "UPDATE event_signups SET status = 'paid', pay_method = ?, payment_ref = ?, receipt_no = ?, paid_at = UTC_TIMESTAMP() WHERE id = ?"
    )->execute([$method, mb_substr($ref, 0, 120), $no, $signupId]);
    return $no;
}

/** Hook ClicToPay (payments.php). */
function event_signup_mark_paid(array $p, string $approval): ?string
{
    return event_signup_set_paid((int)$p['ref'], 'carte',
        'ClicToPay ' . $p['order_number'] . ($approval !== '' ? ' / autor. ' . $approval : ''));
}

function event_signup_after_paid(array $p): void
{
    try {
        events_ensure_tables();
        $stmt = db()->prepare('SELECT * FROM event_signups WHERE id = ? LIMIT 1');
        $stmt->execute([(int)$p['ref']]);
        $s = $stmt->fetch();
        if ($s) event_send_confirmation($s);
    } catch (Throwable $e) {
        error_log('[events] after paid: ' . $e->getMessage());
    }
}

/** E-mail de confirmation (inscription gratuite, à régler, ou payée). */
function event_send_confirmation(array $s): void
{
    global $CONFIG;
    $e = event_load((string)$s['event_id']);
    if (!$e) return;
    $h = fn($x) => htmlspecialchars((string)$x, ENT_QUOTES, 'UTF-8');
    $tz = new DateTimeZone('Africa/Tunis');
    $when = (new DateTimeImmutable($e['starts_at'] . ' UTC'))->setTimezone($tz)->format('d/m/Y \à H\hi');
    $price = number_format((float)$s['price'], 3, ',', ' ') . ' DT';
    $state = match ($s['status']) {
        'paid' => "<p><strong>Paiement reçu ($price)</strong> — reçu n° " . $h($s['receipt_no']) . '.</p>',
        'free' => '<p>Inscription gratuite confirmée.</p>',
        default => "<p>Montant à régler : <strong>$price</strong> (sur place ou auprès du trésorier).</p>",
    };
    $site = rtrim((string)($CONFIG['site']['url'] ?? ''), '/');
    send_mail((string)$s['email'], (string)$s['full_name'], 'AAJ — Inscription : ' . $e['title'],
        '<p>Bonjour ' . $h($s['full_name']) . ',</p>'
        . '<p>Votre inscription à <strong>' . $h($e['title']) . '</strong> est enregistrée.</p>'
        . '<p>Date : <strong>' . $h($when) . '</strong>'
        . ($e['location'] ? '<br>Lieu : <strong>' . $h($e['location']) . '</strong>' : '') . '</p>'
        . $state
        . ($site !== '' && $s['uid'] !== '' ? '<p><a href="' . $h($site . '/espace-adherents?tab=events') . '">Mes inscriptions</a></p>' : '')
        . "<p>L'équipe AAJ</p>");
    if ($s['uid'] !== '' && function_exists('sms_notify_user')) {
        sms_notify_user((string)$s['uid'], 'AAJ : inscription confirmee - ' . mb_substr((string)$e['title'], 0, 80) . ' le ' . $when . '.', 'event_signup');
    }
}
