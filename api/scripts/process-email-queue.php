<?php
declare(strict_types=1);

/**
 * Expédie les emails en attente (file `email_queue`).
 *
 * Optionnel : l'API vide déjà la file après chaque requête. Un cron rend
 * l'envoi plus régulier sur un site peu fréquenté, ex. toutes les 5 min :
 *   php /home/<compte>/public_html/api/scripts/process-email-queue.php
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}

require_once __DIR__ . '/../lib/bootstrap.php';

// Déclenche d'abord les rappels d'appels à candidatures dus (mis en file).
try {
    run_auto_migrations();
    run_call_deadline_reminders();
} catch (Throwable $e) {
    fwrite(STDERR, '[call_reminders] ' . $e->getMessage() . "\n");
}

$limit = (int)($argv[1] ?? 100);
$r = email_queue_process($limit > 0 ? $limit : 100);
echo "Envoyés : {$r['sent']} — échecs : {$r['failed']}\n";
