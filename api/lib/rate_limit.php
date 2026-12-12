<?php
/**
 * Limitation des tentatives (connexion par mot de passe, « mot de passe
 * oublié ») contre les attaques par force brute et l'envoi d'emails en masse.
 *
 * Chaque tentative est notée dans `auth_attempts` (créée au premier usage,
 * sans migration numérotée). On compte les tentatives d'une clé (email ou
 * adresse IP) sur une fenêtre glissante ; au-delà du maximum, l'API répond
 * 429 avec un en-tête Retry-After.
 */

declare(strict_types=1);

function rate_limit_ensure_table(): void
{
    static $done = false;
    if ($done) return;
    db()->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS auth_attempts (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  kind       VARCHAR(24)  NOT NULL,
  k          VARCHAR(190) NOT NULL,
  created_at DATETIME     NOT NULL,
  PRIMARY KEY (id),
  KEY idx_kind_key_time (kind, k, created_at),
  KEY idx_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL);
    $done = true;
    // Ménage occasionnel : on ne garde qu'un jour d'historique.
    if (random_int(1, 50) === 1) {
        db()->exec('DELETE FROM auth_attempts WHERE created_at < (UTC_TIMESTAMP() - INTERVAL 1 DAY)');
    }
}

function rate_limit_client_ip(): string
{
    return substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 64);
}

/**
 * Refuse la requête (429) si la clé a déjà atteint `$max` tentatives dans
 * les `$windowSec` dernières secondes.
 */
function rate_limit_check(string $kind, string $key, int $max, int $windowSec, string $message): void
{
    if ($key === '') return;
    rate_limit_ensure_table();
    $stmt = db()->prepare(
        'SELECT COUNT(*) AS n, MIN(created_at) AS oldest FROM auth_attempts
          WHERE kind = ? AND k = ? AND created_at > (UTC_TIMESTAMP() - INTERVAL ? SECOND)'
    );
    $stmt->execute([$kind, $key, $windowSec]);
    $row = $stmt->fetch();
    if ((int)($row['n'] ?? 0) < $max) return;

    $oldest = strtotime((string)$row['oldest'] . ' UTC') ?: time();
    $retry = max(60, $oldest + $windowSec - time());
    header('Retry-After: ' . $retry);
    json_error('rate_limited', $message, 429, ['retryAfter' => $retry]);
}

function rate_limit_record(string $kind, string $key): void
{
    if ($key === '') return;
    rate_limit_ensure_table();
    db()->prepare('INSERT INTO auth_attempts (kind, k, created_at) VALUES (?, ?, UTC_TIMESTAMP())')
        ->execute([$kind, $key]);
}

function rate_limit_clear(string $kind, string $key): void
{
    if ($key === '') return;
    rate_limit_ensure_table();
    db()->prepare('DELETE FROM auth_attempts WHERE kind = ? AND k = ?')->execute([$kind, $key]);
}
