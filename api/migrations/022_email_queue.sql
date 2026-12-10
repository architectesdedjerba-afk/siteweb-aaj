-- Migration 022 — File d'attente des emails
-- Les envois en nombre (ex. publication d'un appel à candidatures) sont mis
-- en file puis expédiés par petits lots après la réponse HTTP (ou par cron
-- via api/scripts/process-email-queue.php). Idempotent.

CREATE TABLE IF NOT EXISTS email_queue (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  to_email    VARCHAR(255) NOT NULL,
  to_name     VARCHAR(200) NULL,
  subject     VARCHAR(500) NOT NULL,
  html        MEDIUMTEXT   NOT NULL,
  event       VARCHAR(64)  NULL,
  status      VARCHAR(16)  NOT NULL DEFAULT 'pending',
  attempts    TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_error  VARCHAR(255) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at     DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_email_queue_status (status, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
