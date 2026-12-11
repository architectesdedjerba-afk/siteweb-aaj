-- Migration 023 — Rappels avant la date limite des appels à candidatures.
-- Mémorise, par appel, l'envoi des rappels J-7 et J-1. Idempotent.

ALTER TABLE calls
  ADD COLUMN reminder_7_sent_at DATETIME NULL AFTER status,
  ADD COLUMN reminder_1_sent_at DATETIME NULL AFTER reminder_7_sent_at;
