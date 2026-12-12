-- Migration 026 — Écran d'accueil personnalisable de l'espace adhérent
-- `dashboard_layout` : disposition des widgets choisie par l'adhérent
-- (JSON : ordre, visibilité, taille, raccourcis). NULL = disposition par
-- défaut (config/dashboardDefaults, sinon celle du code).
-- Idempotent côté application : ensure_column() crée la colonne au premier
-- enregistrement (voir api/lib/db.php).

ALTER TABLE users
  ADD COLUMN dashboard_layout TEXT NULL AFTER cotisations;
