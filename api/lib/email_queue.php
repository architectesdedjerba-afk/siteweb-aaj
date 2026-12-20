<?php
declare(strict_types=1);

/**
 * File d'attente des emails.
 *
 * Sur un hébergement mutualisé, envoyer des dizaines d'emails SMTP pendant
 * une requête la ferait expirer. On insère donc les messages dans
 * `email_queue`, puis on les expédie par petits lots :
 *   - après chaque réponse HTTP (fonction d'arrêt, la connexion avec le
 *     navigateur étant fermée d'abord quand PHP-FPM / LiteSpeed le permet) ;
 *   - ou par cron : php api/scripts/process-email-queue.php
 */

const EMAIL_QUEUE_MAX_ATTEMPTS = 3;
/**
 * Plafond d'envoi par heure (glissante) de la file. L'hébergeur (Imunify
 * Email) met en quarantaine les e-mails au-delà de sa limite de débit :
 * on reste en dessous, le reste attend l'heure suivante. Réglable par
 * smtp.max_per_hour dans api/config.php.
 */
const EMAIL_QUEUE_DEFAULT_MAX_PER_HOUR = 40;

function email_queue_hourly_budget(): int
{
    global $CONFIG;
    $max = (int)($CONFIG['smtp']['max_per_hour'] ?? EMAIL_QUEUE_DEFAULT_MAX_PER_HOUR);
    if ($max <= 0) return PHP_INT_MAX;
    $sent = (int)db()->query(
        "SELECT COUNT(*) FROM email_queue WHERE status = 'sent' AND sent_at >= (UTC_TIMESTAMP() - INTERVAL 1 HOUR)"
    )->fetchColumn();
    return max(0, $max - $sent);
}

function email_queue_add(string $toEmail, string $toName, string $subject, string $html, ?string $event = null): bool
{
    $toEmail = strtolower(trim($toEmail));
    if ($toEmail === '' || !filter_var($toEmail, FILTER_VALIDATE_EMAIL)) return false;
    // Les modèles échappent le HTML ; l'objet d'un email est du texte brut
    // (sinon « d'idées » s'afficherait « d&#039;idées »).
    $subject = trim(preg_replace('/\s+/', ' ', html_entity_decode($subject, ENT_QUOTES | ENT_HTML5, 'UTF-8')));
    try {
        db()->prepare(
            'INSERT INTO email_queue (to_email, to_name, subject, html, event, created_at)
             VALUES (?, ?, ?, ?, ?, ?)'
        )->execute([
            $toEmail,
            mb_substr($toName, 0, 200),
            mb_substr($subject, 0, 500),
            $html,
            $event,
            gmdate('Y-m-d H:i:s'),
        ]);
        email_queue_schedule_flush();
        return true;
    } catch (Throwable $e) {
        error_log('email_queue_add: ' . $e->getMessage());
        return false;
    }
}

/**
 * Demande l'expédition d'un lot à la fin de la requête courante.
 * Appelé à chaque requête API (cheap) et à chaque mise en file.
 */
function email_queue_schedule_flush(): void
{
    static $scheduled = false;
    if ($scheduled || PHP_SAPI === 'cli') return;
    $scheduled = true;
    register_shutdown_function('email_queue_on_shutdown');
}

function email_queue_on_shutdown(): void
{
    try {
        $pending = db()->query("SELECT 1 FROM email_queue WHERE status = 'pending' LIMIT 1")->fetchColumn();
        if (!$pending) return;
    } catch (Throwable $e) {
        return; // table absente (migration pas encore passée)
    }
    // Ferme la connexion avec le client pour ne pas le faire attendre.
    $detached = false;
    if (function_exists('fastcgi_finish_request')) {
        $detached = @fastcgi_finish_request();
    } elseif (function_exists('litespeed_finish_request')) {
        $detached = @litespeed_finish_request();
    }
    @ignore_user_abort(true);
    @set_time_limit($detached ? 120 : 30);
    // Sans détachement, le client attend : on limite fortement le lot.
    email_queue_process($detached ? 25 : 3);
}

/**
 * Expédie au plus $limit emails en attente. Verrou MySQL pour éviter que
 * deux requêtes concurrentes n'envoient le même message.
 *
 * @return array{sent:int, failed:int}
 */
function email_queue_process(int $limit = 25): array
{
    $pdo = db();
    $result = ['sent' => 0, 'failed' => 0];
    $lock = $pdo->query("SELECT GET_LOCK('aaj_email_queue', 0)")->fetchColumn();
    if ((int)$lock !== 1) return $result;
    try {
        $limit = min($limit, email_queue_hourly_budget());
        if ($limit <= 0) return $result;
        $stmt = $pdo->prepare(
            "SELECT * FROM email_queue WHERE status = 'pending' ORDER BY id ASC LIMIT " . max(1, $limit)
        );
        $stmt->execute();
        $rows = $stmt->fetchAll();
        $ok = $pdo->prepare("UPDATE email_queue SET status = 'sent', attempts = attempts + 1, sent_at = ?, last_error = NULL WHERE id = ?");
        $ko = $pdo->prepare(
            "UPDATE email_queue
                SET attempts = attempts + 1,
                    status = CASE WHEN attempts + 1 >= ? THEN 'failed' ELSE 'pending' END,
                    last_error = ?
              WHERE id = ?"
        );
        foreach ($rows as $r) {
            $sent = false;
            $err = null;
            try {
                $sent = (bool)send_mail((string)$r['to_email'], (string)($r['to_name'] ?? ''), (string)$r['subject'], (string)$r['html']);
            } catch (Throwable $e) {
                $err = $e->getMessage();
            }
            if ($sent) {
                $ok->execute([gmdate('Y-m-d H:i:s'), $r['id']]);
                $result['sent']++;
            } else {
                $ko->execute([EMAIL_QUEUE_MAX_ATTEMPTS, mb_substr($err ?? 'send_mail a échoué', 0, 255), $r['id']]);
                $result['failed']++;
                // SMTP indisponible : inutile d'insister sur le reste du lot.
                if ($err === null && $result['sent'] === 0 && $result['failed'] >= 2) break;
            }
        }
        // Purge des envois réussis de plus de 30 jours.
        $pdo->exec("DELETE FROM email_queue WHERE status = 'sent' AND sent_at < (UTC_TIMESTAMP() - INTERVAL 30 DAY)");
    } finally {
        $pdo->query("SELECT RELEASE_LOCK('aaj_email_queue')");
    }
    return $result;
}
