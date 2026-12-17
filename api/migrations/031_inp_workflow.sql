-- Migration 031 — circuit des demandes d'avis INP.
-- Appliquée automatiquement par api/lib/migrations.php
-- (migration_031_inp_workflow), qui est la référence. DDL équivalent :

ALTER TABLE unesco_permits
  ADD COLUMN origin                VARCHAR(32)  NULL,  -- 'commission_refusal' | 'direct'
  ADD COLUMN commission_ref        VARCHAR(120) NULL,  -- réf. du PV de la commission des permis de bâtir
  ADD COLUMN commission_date       DATE         NULL,
  ADD COLUMN resume_status         VARCHAR(64)  NULL,  -- étape reprise après correction par l'architecte
  ADD COLUMN local_opinion_verdict VARCHAR(32)  NULL,  -- avis de l'architecte INP Djerba
  ADD COLUMN local_opinion_text    TEXT         NULL,
  ADD COLUMN local_opinion_at      DATETIME     NULL,
  ADD COLUMN local_opinion_by      VARCHAR(64)  NULL,
  ADD COLUMN avis_number           VARCHAR(40)  NULL,  -- n° de l'avis définitif (INP-DJ-AAAA-0001)
  ADD COLUMN avis_code             VARCHAR(40)  NULL,  -- code de vérification (QR code)
  ADD COLUMN avis_issued_at        DATETIME     NULL,
  ADD COLUMN previous_permit_id    VARCHAR(64)  NULL;  -- nouvelle demande issue d'un dossier refusé
CREATE UNIQUE INDEX uq_unesco_permits_avis_code ON unesco_permits (avis_code);

ALTER TABLE users ADD COLUMN municipality VARCHAR(100) NULL; -- comptes « Municipalité »

-- Statuts : voir migration_031_inp_workflow() (draft, submitted, site_survey,
-- location_correction, info_requested, local_opinion, national_commission,
-- approved, approved_reserves, rejected, withdrawn). Les anciens statuts
-- under_review / decision_pending sont désactivés.
