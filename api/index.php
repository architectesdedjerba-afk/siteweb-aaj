<?php
declare(strict_types=1);

/**
 * AAJ API router — all requests arriving at /api/* are routed here
 * by the bundled .htaccess.
 *
 * Path conventions (same-origin; JWT in httpOnly cookie):
 *   POST   /api/auth/login
 *   POST   /api/auth/logout
 *   GET    /api/auth/me
 *   POST   /api/auth/password-reset/request
 *   POST   /api/auth/password-reset/verify
 *   POST   /api/auth/password-reset/confirm
 *   POST   /api/auth/accounts (super-admin / accounts.create)
 *
 *   GET    /api/collections/{name}                list
 *   POST   /api/collections/{name}                create
 *   GET    /api/collections/{name}/{id}           get
 *   PUT    /api/collections/{name}/{id}           update
 *   DELETE /api/collections/{name}/{id}           delete
 *
 *   POST   /api/files                             upload (multipart)
 *   GET    /api/files/{id}                        stream/download
 *   DELETE /api/files/{id}                        delete
 *
 *   POST   /api/calls-ai/extract                  pré-remplissage IA d'un appel
 *   GET    /api/calls-mail/recipients             adhérents destinataires
 *   POST   /api/calls-mail/send                   envoi groupé d'appels par email
 *
 *   GET    /api/health
 */

require_once __DIR__ . '/lib/bootstrap.php';

set_exception_handler(function (Throwable $e) {
    error_log('[api] ' . $e->getMessage() . "\n" . $e->getTraceAsString());
    json_error('server_error', 'Erreur interne du serveur.', 500);
});

// Strip the leading script path so we can route on the logical path.
$rawUri = (string)($_SERVER['REQUEST_URI'] ?? '/');
$path = parse_url($rawUri, PHP_URL_PATH) ?: '/';
// Normalise: keep only the part after /api/
if (preg_match('#/api/?(.*)$#', $path, $m)) {
    $path = '/' . $m[1];
} else {
    $path = '/' . ltrim($path, '/');
}
$path = rtrim($path, '/');
if ($path === '') $path = '/';

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$segments = $path === '/' ? [''] : explode('/', ltrim($path, '/'));

try {
    // Seed default roles + apply schema migrations on every cold start;
    // both are idempotent and cheap.
    seed_default_roles_if_missing();
    run_auto_migrations();
    // Expédie un lot d'emails en attente une fois la réponse envoyée.
    email_queue_schedule_flush();
    try {
        if (sms_ready() && table_exists('sms_queue')) sms_queue_schedule_flush();
    } catch (Throwable $e) {
        error_log('[sms] ' . $e->getMessage());
    }
    // Rappels de cotisation (fenêtre 24–31 décembre uniquement, idempotent).
    try {
        run_cotisation_reminders();
        run_cotisation_grace_reminders();
        run_election_notices();
    } catch (Throwable $e) {
        error_log('[cotisation_reminders] ' . $e->getMessage());
    }
    // Fin des essais d'un mois (campagne d'accès) : rappels J-7, J-1, fermeture.
    try {
        run_trial_reminders();
    } catch (Throwable $e) {
        error_log('[trial_reminders] ' . $e->getMessage());
    }
    // Rappels avant la date limite des appels à candidatures (idempotent).
    try {
        run_call_deadline_reminders();
    } catch (Throwable $e) {
        error_log('[call_reminders] ' . $e->getMessage());
    }

    $root = $segments[0] ?? '';

    if ($root === 'health') {
        json_response(['ok' => true, 'time' => gmdate('c')]);
    }

    if ($root === 'auth') {
        require __DIR__ . '/endpoints/auth.php';
        handle_auth($method, array_slice($segments, 1));
    }

    if ($root === 'collections') {
        require __DIR__ . '/endpoints/collections.php';
        handle_collections($method, array_slice($segments, 1));
    }

    if ($root === 'files') {
        require __DIR__ . '/endpoints/files.php';
        handle_files($method, array_slice($segments, 1));
    }

    if ($root === 'unesco') {
        require_module('unesco', 'Djerba UNESCO');
        require __DIR__ . '/endpoints/unesco.php';
        handle_unesco($method, array_slice($segments, 1));
    }

    if ($root === 'map-key') {
        handle_map_key($method);
    }

    if ($root === 'pau') {
        require __DIR__ . '/endpoints/pau.php';
        handle_pau($method, array_slice($segments, 1));
    }

    if ($root === 'members') {
        require __DIR__ . '/endpoints/members.php';
        handle_members($method, array_slice($segments, 1));
    }

    if ($root === 'elections') {
        require __DIR__ . '/endpoints/elections.php';
        handle_elections($method, array_slice($segments, 1));
    }

    if ($root === 'events') {
        require __DIR__ . '/endpoints/events.php';
        handle_events($method, array_slice($segments, 1));
    }

    if ($root === 'directory') {
        require __DIR__ . '/endpoints/directory.php';
        handle_directory($method, array_slice($segments, 1));
    }

    if ($root === 'polls') {
        require __DIR__ . '/endpoints/polls.php';
        handle_polls($method, array_slice($segments, 1));
    }

    if ($root === 'sms') {
        require __DIR__ . '/endpoints/sms.php';
        handle_sms($method, array_slice($segments, 1));
    }

    if ($root === 'payments') {
        require __DIR__ . '/endpoints/payments.php';
        handle_payments($method, array_slice($segments, 1));
    }

    if ($root === 'verify') {
        require __DIR__ . '/endpoints/members.php';
        handle_member_verify($method, array_slice($segments, 1));
    }

    if ($root === 'calls-ai') {
        require __DIR__ . '/endpoints/calls_ai.php';
        handle_calls_ai($method, array_slice($segments, 1));
    }

    if ($root === 'calls-mail') {
        require __DIR__ . '/endpoints/calls_mail.php';
        handle_calls_mail($method, array_slice($segments, 1));
    }

    if ($root === 'notifications') {
        require __DIR__ . '/endpoints/notifications.php';
        handle_notifications($method, array_slice($segments, 1));
    }

    json_error('not_found', 'Endpoint inconnu.', 404);
} catch (PDOException $e) {
    error_log('[api-db] ' . $e->getMessage());
    json_error('db_error', 'Erreur base de données.', 500);
}
