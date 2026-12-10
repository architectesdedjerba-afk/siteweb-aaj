-- Migration 020 — Appels à candidatures
-- Ajoute les tables `calls` (appels publiés par l'administration) et
-- `call_applications` (candidatures déposées par les adhérents).
-- Voir schema.sql pour la définition canonique. Idempotent : safe à relancer.

CREATE TABLE IF NOT EXISTS calls (
  id                 VARCHAR(64)  NOT NULL,
  title              VARCHAR(300) NOT NULL,
  category           VARCHAR(50)  NULL,
  organizer          VARCHAR(200) NULL,
  location           VARCHAR(200) NULL,
  description        TEXT         NOT NULL,
  eligibility        TEXT         NULL,
  required_documents TEXT         NULL,
  deadline           DATE         NULL,
  external_link      VARCHAR(500) NULL,
  attachment_file_id   VARCHAR(64)  NULL,
  attachment_file_name VARCHAR(255) NULL,
  status             VARCHAR(16)  NOT NULL DEFAULT 'open',
  created_by         VARCHAR(64)  NULL,
  created_by_name    VARCHAR(200) NULL,
  created_at         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_calls_status (status),
  KEY idx_calls_deadline (deadline),
  KEY idx_calls_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS call_applications (
  id              VARCHAR(64)  NOT NULL,
  call_id         VARCHAR(64)  NOT NULL,
  call_title      VARCHAR(300) NULL,
  applicant_uid   VARCHAR(64)  NOT NULL,
  applicant_name  VARCHAR(200) NULL,
  applicant_email VARCHAR(255) NULL,
  applicant_phone VARCHAR(50)  NULL,
  motivation      TEXT         NOT NULL,
  file_id         VARCHAR(64)  NULL,
  file_name       VARCHAR(255) NULL,
  status          VARCHAR(16)  NOT NULL DEFAULT 'submitted',
  admin_note      TEXT         NULL,
  reviewed_by     VARCHAR(64)  NULL,
  reviewed_at     DATETIME     NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_call_applicant (call_id, applicant_uid),
  KEY idx_callapps_status (status),
  KEY idx_callapps_applicant (applicant_uid),
  KEY idx_callapps_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
