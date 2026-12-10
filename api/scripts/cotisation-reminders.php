<?php
declare(strict_types=1);

/**
 * Envoie les rappels de cotisation en attente (optionnel : l'API les envoie
 * déjà d'elle-même du 24 au 31 décembre). Utile en cron cPanel, ex. :
 *   0 9 24-31 12 * php ~/public_html/api/scripts/cotisation-reminders.php
 */

if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    exit("CLI only.\n");
}

require_once __DIR__ . '/../lib/bootstrap.php';

$total = 0;
do {
    $n = run_cotisation_reminders(50);
    $total += $n;
} while ($n > 0);

echo "Rappels traités : $total\n";
