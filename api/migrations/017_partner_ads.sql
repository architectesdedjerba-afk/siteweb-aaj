-- Migration 017 — Espace publicitaire partenaires
-- Les partenaires (rôle « partner », accès limité) déposent des visuels
-- cliquables (offres, nouveaux produits) diffusés dans l'espace adhérents
-- après validation par un gestionnaire (permission ads_manage).
-- Idempotent : safe à relancer. Appliqué automatiquement par
-- api/lib/migrations.php (migration_017_partner_ads).

CREATE TABLE IF NOT EXISTS partner_ads (
  id             VARCHAR(64)  NOT NULL,
  partner_id     VARCHAR(64)  NULL,
  partner_name   VARCHAR(200) NULL,
  partner_logo   TEXT         NULL,
  partner_tier   VARCHAR(32)  NULL,
  owner_uid      VARCHAR(64)  NULL,
  kind           VARCHAR(16)  NOT NULL DEFAULT 'offer',
  title          VARCHAR(120) NOT NULL,
  description    VARCHAR(300) NULL,
  image_url      TEXT         NOT NULL,
  image_file_id  VARCHAR(64)  NULL,
  link_url       VARCHAR(500) NULL,
  cta_label      VARCHAR(40)  NULL,
  promo_code     VARCHAR(40)  NULL,
  starts_at      VARCHAR(10)  NULL,
  ends_at        VARCHAR(10)  NULL,
  status         VARCHAR(16)  NOT NULL DEFAULT 'pending',
  review_note    VARCHAR(500) NULL,
  reviewed_by    VARCHAR(64)  NULL,
  reviewed_at    DATETIME     NULL,
  clicks         INT          NOT NULL DEFAULT 0,
  updated_at     DATETIME     NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_partner_ads_status (status),
  KEY idx_partner_ads_owner (owner_uid),
  KEY idx_partner_ads_partner (partner_id),
  KEY idx_partner_ads_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Lien entre une fiche partenaire et le compte utilisateur autorisé à
-- publier pour elle.
-- ALTER TABLE partners ADD COLUMN account_uid VARCHAR(64) NULL AFTER website;
