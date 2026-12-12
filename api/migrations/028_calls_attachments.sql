-- Migration 028 — Plusieurs pièces jointes par appel à candidatures.
-- JSON [{ "fileId": "...", "fileName": "..." }, ...]. Appliquée aussi
-- automatiquement par api/lib/migrations.php.

ALTER TABLE calls
  ADD COLUMN attachments MEDIUMTEXT NULL AFTER attachment_file_name;
