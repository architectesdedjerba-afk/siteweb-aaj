<?php
declare(strict_types=1);

/**
 * Lightweight auto-migrations — invoked on every API cold start alongside
 * seed_default_roles_if_missing(). Each helper must be idempotent and cheap
 * enough to run on every request on a shared-hosting setup.
 *
 * We probe `information_schema.COLUMNS` instead of relying on MariaDB's
 * `ADD COLUMN IF NOT EXISTS` so the code works on any MySQL 5.7+ / MariaDB
 * 10.0+ install. Same story for indexes / tables: check first, then alter.
 */

function column_exists(string $table, string $column): bool
{
    $stmt = db()->prepare(
        'SELECT 1
           FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE()
            AND TABLE_NAME   = :t
            AND COLUMN_NAME  = :c
          LIMIT 1'
    );
    $stmt->execute([':t' => $table, ':c' => $column]);
    return (bool)$stmt->fetchColumn();
}

function table_exists(string $table): bool
{
    $stmt = db()->prepare(
        'SELECT 1
           FROM information_schema.TABLES
          WHERE TABLE_SCHEMA = DATABASE()
            AND TABLE_NAME   = :t
          LIMIT 1'
    );
    $stmt->execute([':t' => $table]);
    return (bool)$stmt->fetchColumn();
}

/**
 * Migration 001 — expand membership_applications so the public
 * /demander-adhesion form collects the same data as the admin
 * "Ajouter un membre" modal (firstName, lastName, birthDate,
 * memberTypeLetter). matricule becomes nullable because the AAJ
 * matricule is attributed later, at admin approval time.
 */
function migration_001_membership_application_fields(): void
{
    $table = 'membership_applications';
    $pdo = db();

    if (!column_exists($table, 'first_name')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `first_name` VARCHAR(100) NULL AFTER `full_name`");
    }
    if (!column_exists($table, 'last_name')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `last_name` VARCHAR(100) NULL AFTER `first_name`");
    }
    if (!column_exists($table, 'birth_date')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `birth_date` VARCHAR(10) NULL AFTER `city`");
    }
    if (!column_exists($table, 'member_type_letter')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `member_type_letter` CHAR(1) NULL AFTER `birth_date`");
    }

    // Drop the NOT NULL on matricule so new public submissions can defer
    // the AAJ matricule to the approval step. Only touch it if still NOT NULL.
    $null = $pdo->prepare(
        'SELECT IS_NULLABLE
           FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE()
            AND TABLE_NAME   = :t
            AND COLUMN_NAME  = :c
          LIMIT 1'
    );
    $null->execute([':t' => $table, ':c' => 'matricule']);
    $isNullable = $null->fetchColumn();
    if ($isNullable === 'NO') {
        $pdo->exec("ALTER TABLE `$table` MODIFY COLUMN `matricule` VARCHAR(100) NULL");
    }

    // Backfill first_name / last_name from legacy full_name rows (best-effort
    // split on the first whitespace). Touches only rows where first_name is
    // still NULL, so it's a no-op once applied.
    $pdo->exec(
        "UPDATE `$table`
            SET first_name = TRIM(SUBSTRING_INDEX(full_name, ' ', 1)),
                last_name  = TRIM(SUBSTRING(full_name, LOCATE(' ', full_name) + 1))
          WHERE first_name IS NULL
            AND full_name IS NOT NULL
            AND full_name <> ''"
    );
}

/**
 * Migration 002 — UNESCO Djerba tables. Idempotent: CREATE TABLE IF NOT EXISTS.
 * See api/migrations/002_unesco.sql for the raw DDL applied manually.
 */
function migration_002_unesco_tables(): void
{
    $pdo = db();

    $ddl = [
        'unesco_kmz_sources' => <<<'SQL'
CREATE TABLE IF NOT EXISTS unesco_kmz_sources (
  id            VARCHAR(64)  NOT NULL,
  title         VARCHAR(200) NOT NULL,
  description   TEXT NULL,
  kmz_file_id   VARCHAR(64)  NULL,
  geojson_path  VARCHAR(500) NULL,
  bbox          JSON NULL,
  feature_count INT NOT NULL DEFAULT 0,
  is_active     TINYINT(1) NOT NULL DEFAULT 1,
  sort_order    INT NOT NULL DEFAULT 0,
  created_by    VARCHAR(64) NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_unesco_kmz_active (is_active, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        'unesco_zones' => <<<'SQL'
CREATE TABLE IF NOT EXISTS unesco_zones (
  id                VARCHAR(64)  NOT NULL,
  kmz_source_id     VARCHAR(64)  NOT NULL,
  feature_key       VARCHAR(191) NOT NULL,
  name              VARCHAR(200) NOT NULL,
  zone_type         VARCHAR(32)  NOT NULL DEFAULT 'buffer',
  color             VARCHAR(16)  NOT NULL DEFAULT '#2563EB',
  regulation_short  TEXT NULL,
  regulation_doc_id VARCHAR(64)  NULL,
  external_url      TEXT NULL,
  bbox              JSON NULL,
  sort_order        INT NOT NULL DEFAULT 0,
  is_visible        TINYINT(1) NOT NULL DEFAULT 1,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_unesco_zones_feature (kmz_source_id, feature_key),
  KEY idx_unesco_zones_type (zone_type),
  CONSTRAINT fk_unesco_zones_kmz
    FOREIGN KEY (kmz_source_id) REFERENCES unesco_kmz_sources(id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        'unesco_documents' => <<<'SQL'
CREATE TABLE IF NOT EXISTS unesco_documents (
  id          VARCHAR(64)  NOT NULL,
  title       VARCHAR(300) NOT NULL,
  description TEXT NULL,
  category    VARCHAR(100) NOT NULL DEFAULT 'classement',
  file_id     VARCHAR(64)  NULL,
  external_url TEXT NULL,
  year        VARCHAR(16)  NULL,
  language    VARCHAR(8)   NULL,
  sort_order  INT NOT NULL DEFAULT 0,
  is_visible  TINYINT(1) NOT NULL DEFAULT 1,
  created_by  VARCHAR(64)  NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_unesco_docs_category (category, sort_order),
  KEY idx_unesco_docs_visible (is_visible)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        'unesco_permits' => <<<'SQL'
CREATE TABLE IF NOT EXISTS unesco_permits (
  id              VARCHAR(64)  NOT NULL,
  applicant_uid   VARCHAR(64)  NOT NULL,
  project_ref     VARCHAR(100) NULL,
  title           VARCHAR(300) NOT NULL,
  description     TEXT NULL,
  address         VARCHAR(300) NULL,
  city            VARCHAR(100) NULL,
  parcel_number   VARCHAR(100) NULL,
  latitude        DECIMAL(10,7) NULL,
  longitude       DECIMAL(10,7) NULL,
  auto_zone_id    VARCHAR(64)  NULL,
  final_zone_id   VARCHAR(64)  NULL,
  project_type    VARCHAR(100) NULL,
  surface_sqm     DECIMAL(10,2) NULL,
  floors_count    INT NULL,
  status          VARCHAR(32)  NOT NULL DEFAULT 'draft',
  submitted_at    DATETIME NULL,
  decision_at     DATETIME NULL,
  decision_note   TEXT NULL,
  reviewer_uid    VARCHAR(64)  NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_unesco_permits_applicant (applicant_uid),
  KEY idx_unesco_permits_status (status, updated_at),
  KEY idx_unesco_permits_zone (auto_zone_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        'unesco_permit_events' => <<<'SQL'
CREATE TABLE IF NOT EXISTS unesco_permit_events (
  id           VARCHAR(64)  NOT NULL,
  permit_id    VARCHAR(64)  NOT NULL,
  author_uid   VARCHAR(64)  NULL,
  author_name  VARCHAR(200) NOT NULL DEFAULT '',
  kind         VARCHAR(32)  NOT NULL DEFAULT 'note',
  from_status  VARCHAR(32)  NULL,
  to_status    VARCHAR(32)  NULL,
  message      TEXT NULL,
  is_internal  TINYINT(1) NOT NULL DEFAULT 0,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_unesco_pevents_permit (permit_id, created_at),
  CONSTRAINT fk_unesco_pevents_permit
    FOREIGN KEY (permit_id) REFERENCES unesco_permits(id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        'unesco_permit_files' => <<<'SQL'
CREATE TABLE IF NOT EXISTS unesco_permit_files (
  id          VARCHAR(64)  NOT NULL,
  permit_id   VARCHAR(64)  NOT NULL,
  file_id     VARCHAR(64)  NOT NULL,
  kind        VARCHAR(32)  NOT NULL DEFAULT 'attachment',
  title       VARCHAR(200) NULL,
  uploaded_by VARCHAR(64)  NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_unesco_pfiles_permit (permit_id),
  CONSTRAINT fk_unesco_pfiles_permit
    FOREIGN KEY (permit_id) REFERENCES unesco_permits(id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
    ];

    foreach ($ddl as $table => $sql) {
        if (!table_exists($table)) {
            $pdo->exec($sql);
        }
    }
}

/**
 * Migration 003 — backfill UNESCO permissions on existing system roles.
 *
 * `seed_default_roles_if_missing()` uses INSERT IGNORE, which means
 * previously-seeded roles keep their original permissions JSON when a
 * new permission key (here: `unesco_view`, `unesco_permits_submit`) is
 * added to the code. For the UNESCO feature to be ON by default for
 * everyone, we need to push the new keys into the persisted permissions
 * of the `admin`, `representative`, and `member` rows — but ONLY if the
 * key is missing (so that a super-admin who has explicitly disabled the
 * permission afterwards keeps their override).
 *
 * Idempotent: reading the existing JSON, merging, and writing only when
 * the merge actually changes something.
 */
function migration_003_unesco_default_perms(): void
{
    $pdo = db();
    $keys = ['unesco_view', 'unesco_permits_submit'];
    $systemRoles = ['admin', 'representative', 'member'];

    $stmt = $pdo->prepare('SELECT id, permissions FROM roles WHERE id = ? LIMIT 1');
    $update = $pdo->prepare('UPDATE roles SET permissions = :perms WHERE id = :id');

    foreach ($systemRoles as $roleId) {
        $stmt->execute([$roleId]);
        $row = $stmt->fetch();
        if (!$row) continue; // role hasn't been seeded yet; seeder will handle it

        $perms = is_string($row['permissions'])
            ? (json_decode((string)$row['permissions'], true) ?: [])
            : (array)$row['permissions'];
        $changed = false;
        foreach ($keys as $k) {
            if (!array_key_exists($k, $perms)) {
                $perms[$k] = true;
                $changed = true;
            }
        }
        if ($changed) {
            $update->execute([
                ':perms' => json_encode($perms, JSON_UNESCAPED_UNICODE),
                ':id'    => $roleId,
            ]);
        }
    }
}

/**
 * Migration 004 — tables du système de notifications in-app.
 * Idempotent : CREATE TABLE IF NOT EXISTS.
 */
function migration_004_notifications_tables(): void
{
    $pdo = db();

    $ddl = [
        'notifications' => <<<'SQL'
CREATE TABLE IF NOT EXISTS notifications (
  id            VARCHAR(64)  NOT NULL,
  recipient_uid VARCHAR(64)  NOT NULL,
  type          VARCHAR(50)  NOT NULL DEFAULT 'system',
  title         VARCHAR(300) NOT NULL,
  body          TEXT NULL,
  link          VARCHAR(500) NULL,
  icon          VARCHAR(50)  NULL,
  priority      VARCHAR(16)  NOT NULL DEFAULT 'normal',
  data          JSON NULL,
  sender_uid    VARCHAR(64)  NULL,
  sender_name   VARCHAR(200) NULL,
  read_at       DATETIME NULL,
  archived_at   DATETIME NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notifs_recipient_created (recipient_uid, created_at),
  KEY idx_notifs_recipient_unread (recipient_uid, read_at),
  KEY idx_notifs_recipient_archived (recipient_uid, archived_at),
  KEY idx_notifs_type (type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
        'notification_preferences' => <<<'SQL'
CREATE TABLE IF NOT EXISTS notification_preferences (
  id          VARCHAR(160) NOT NULL,
  uid         VARCHAR(64)  NOT NULL,
  type        VARCHAR(50)  NOT NULL,
  in_app      TINYINT(1)   NOT NULL DEFAULT 1,
  email       TINYINT(1)   NOT NULL DEFAULT 0,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_notif_prefs_uid_type (uid, type),
  KEY idx_notif_prefs_uid (uid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL,
    ];

    foreach ($ddl as $table => $sql) {
        if (!table_exists($table)) {
            $pdo->exec($sql);
        }
    }
}

/**
 * Migration 005 — backfill `notifications_send` sur le rôle admin pour
 * que la diffusion soit immédiatement disponible sans repasser par le
 * super-admin. Pareil que migration_003 pour UNESCO : on n'écrase rien
 * si le super-admin a explicitement désactivé la perm.
 */
function migration_005_notifications_default_perms(): void
{
    $pdo = db();
    $keys = ['notifications_send'];
    $systemRoles = ['admin'];

    $stmt = $pdo->prepare('SELECT id, permissions FROM roles WHERE id = ? LIMIT 1');
    $update = $pdo->prepare('UPDATE roles SET permissions = :perms WHERE id = :id');

    foreach ($systemRoles as $roleId) {
        $stmt->execute([$roleId]);
        $row = $stmt->fetch();
        if (!$row) continue;
        $perms = is_string($row['permissions'])
            ? (json_decode((string)$row['permissions'], true) ?: [])
            : (array)$row['permissions'];
        $changed = false;
        foreach ($keys as $k) {
            if (!array_key_exists($k, $perms)) {
                $perms[$k] = true;
                $changed = true;
            }
        }
        if ($changed) {
            $update->execute([
                ':perms' => json_encode($perms, JSON_UNESCAPED_UNICODE),
                ':id'    => $roleId,
            ]);
        }
    }
}

/**
 * Migration 006 — extend contact_messages so admins can reply by email
 * directly from the inbox UI. Adds a status flag, replied tracking
 * fields, the stored reply body, and an optional user_name (some legacy
 * rows only had user_email). All idempotent.
 */
function migration_006_contact_messages_reply_fields(): void
{
    $table = 'contact_messages';
    if (!table_exists($table)) return;
    $pdo = db();

    if (!column_exists($table, 'user_name')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `user_name` VARCHAR(200) NULL AFTER `user_email`");
    }
    if (!column_exists($table, 'status')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `status` VARCHAR(16) NOT NULL DEFAULT 'unread' AFTER `message`");
    }
    if (!column_exists($table, 'replied')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `replied` TINYINT(1) NOT NULL DEFAULT 0 AFTER `status`");
    }
    if (!column_exists($table, 'replied_at')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `replied_at` DATETIME NULL AFTER `replied`");
    }
    if (!column_exists($table, 'replied_by')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `replied_by` VARCHAR(64) NULL AFTER `replied_at`");
    }
    if (!column_exists($table, 'reply_message')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `reply_message` TEXT NULL AFTER `replied_by`");
    }
}

/**
 * Migration 007 — `jobs` table (offres & demandes d'emploi/stage).
 * Idempotent: CREATE TABLE IF NOT EXISTS. See api/migrations/007_jobs.sql for
 * the raw DDL.
 */
function migration_007_jobs_table(): void
{
    if (table_exists('jobs')) return;
    db()->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS jobs (
  id            VARCHAR(64) NOT NULL,
  kind          VARCHAR(16) NOT NULL DEFAULT 'offer',
  contract_type VARCHAR(32) NULL,
  title         VARCHAR(300) NOT NULL,
  description   TEXT NOT NULL,
  city          VARCHAR(100) NULL,
  company       VARCHAR(200) NULL,
  author_uid    VARCHAR(64) NULL,
  author_name   VARCHAR(200) NULL,
  author_role   VARCHAR(100) NULL,
  author_email  VARCHAR(255) NULL,
  author_phone  VARCHAR(50)  NULL,
  source        VARCHAR(16)  NOT NULL DEFAULT 'member',
  status        VARCHAR(16)  NOT NULL DEFAULT 'pending',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_jobs_status (status),
  KEY idx_jobs_kind (kind),
  KEY idx_jobs_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL);
}

/**
 * Migration 008 — backfill jobs permissions on existing system roles.
 *
 * Mirrors migration_003 (UNESCO): jobs_view + jobs_create are added to
 * admin/representative/member; jobs_manage is added to admin only. We only
 * insert keys that are missing so super-admin overrides survive.
 */
function migration_008_jobs_default_perms(): void
{
    $pdo = db();
    $matrix = [
        'admin'          => ['jobs_view' => true, 'jobs_create' => true, 'jobs_manage' => true],
        'representative' => ['jobs_view' => true, 'jobs_create' => true],
        'member'         => ['jobs_view' => true, 'jobs_create' => true],
    ];

    $stmt   = $pdo->prepare('SELECT id, permissions FROM roles WHERE id = ? LIMIT 1');
    $update = $pdo->prepare('UPDATE roles SET permissions = :perms WHERE id = :id');

    foreach ($matrix as $roleId => $defaults) {
        $stmt->execute([$roleId]);
        $row = $stmt->fetch();
        if (!$row) continue;
        $perms = is_string($row['permissions'])
            ? (json_decode((string)$row['permissions'], true) ?: [])
            : (array)$row['permissions'];
        $changed = false;
        foreach ($defaults as $k => $v) {
            if (!array_key_exists($k, $perms)) {
                $perms[$k] = $v;
                $changed = true;
            }
        }
        if ($changed) {
            $update->execute([
                ':perms' => json_encode($perms, JSON_UNESCAPED_UNICODE),
                ':id'    => $roleId,
            ]);
        }
    }
}

/**
 * Migration 009 — add `approval_date` to the documents (library) table so
 * Plans d'Aménagement can carry the date the PAU was officially approved.
 * Stored as VARCHAR(10) to match the YYYY-MM-DD value emitted by the
 * <input type="date"> element on the frontend (no timezone shenanigans).
 */
function migration_009_documents_approval_date(): void
{
    $table = 'documents';
    if (!table_exists($table)) return;
    if (!column_exists($table, 'approval_date')) {
        db()->exec("ALTER TABLE `$table` ADD COLUMN `approval_date` VARCHAR(10) NULL AFTER `sub_category`");
    }
}

/**
 * Migration 010 — extend the `news` table so an annonce can carry the
 * uploaded file's mime type (needed to decide inline image preview vs.
 * download tile) and the author identity (avatar + display name shown
 * in the Facebook-style card). All idempotent.
 */
function migration_010_news_attachment_and_author_fields(): void
{
    $table = 'news';
    if (!table_exists($table)) return;
    $pdo = db();

    if (!column_exists($table, 'file_mime_type')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `file_mime_type` VARCHAR(100) NULL AFTER `file_name`");
    }
    if (!column_exists($table, 'author_email')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `author_email` VARCHAR(200) NULL AFTER `file_mime_type`");
    }
    if (!column_exists($table, 'author_display_name')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `author_display_name` VARCHAR(200) NULL AFTER `author_email`");
    }
    if (!column_exists($table, 'author_photo_base64')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `author_photo_base64` LONGTEXT NULL AFTER `author_display_name`");
    }
}

/**
 * Migration 011 — Jobs CV / portfolio attachment fields.
 *
 * Public visitors submitting a job/internship request now attach an optional
 * CV/portfolio file (PDF or image) uploaded to /api/files (folder=jobs_cv).
 * Two columns store the file id (download lookup) and the original filename
 * (display in the moderation panel + detail modal). Idempotent.
 */
function migration_011_jobs_cv_fields(): void
{
    if (!table_exists('jobs')) return;
    $pdo = db();
    if (!column_exists('jobs', 'cv_file_id')) {
        $pdo->exec("ALTER TABLE `jobs` ADD COLUMN `cv_file_id` VARCHAR(64) NULL AFTER `status`");
    }
    if (!column_exists('jobs', 'cv_file_name')) {
        $pdo->exec("ALTER TABLE `jobs` ADD COLUMN `cv_file_name` VARCHAR(255) NULL AFTER `cv_file_id`");
    }
}

/**
 * Migration 012 — add `archived` flag + `archived_at` timestamp to the
 * library `documents` table. An archived document stays in the database
 * (so admins can restore or audit it) but is hidden from the member-facing
 * Bibliothèque listing. Idempotent: probes information_schema first.
 */
function migration_012_documents_archived_flag(): void
{
    $table = 'documents';
    if (!table_exists($table)) return;
    $pdo = db();

    if (!column_exists($table, 'archived')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `archived` TINYINT(1) NOT NULL DEFAULT 0 AFTER `file_type`");
    }
    if (!column_exists($table, 'archived_at')) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN `archived_at` DATETIME NULL AFTER `archived`");
    }
}

/**
 * Migration 013 — widen `users.photo_url` from TEXT (≤64 KB) to MEDIUMTEXT
 * (≤16 MB) so profile photos uploaded as base64 data URLs no longer error
 * out with `Data too long for column`. Phone-camera JPGs land around 2-5 MB,
 * which becomes ~3-7 MB once base64-encoded — well over the TEXT ceiling.
 * Idempotent: read information_schema and only ALTER if still TEXT.
 */
function migration_013_user_photo_url_mediumtext(): void
{
    $pdo = db();
    $stmt = $pdo->prepare(
        'SELECT DATA_TYPE
           FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE()
            AND TABLE_NAME   = :t
            AND COLUMN_NAME  = :c
          LIMIT 1'
    );
    $stmt->execute([':t' => 'users', ':c' => 'photo_url']);
    $type = strtolower((string)$stmt->fetchColumn());
    if ($type === 'text') {
        $pdo->exec('ALTER TABLE `users` MODIFY COLUMN `photo_url` MEDIUMTEXT NULL');
    }
}

/**
 * Migration 014 — UNESCO permit statuses are managed from the
 * "Paramètres UNESCO → Statuts" admin tab. The historical 8 keys are
 * seeded as system rows (is_system=1, immutable key + flags); admins
 * can rename their label, recolor the badge, reorder, change allowed
 * transitions, and add intermediate custom statuses.
 *
 * Idempotent: probe + CREATE TABLE IF NOT EXISTS + INSERT IGNORE on
 * the seed rows so an admin who has already renamed "draft" → "Ébauche"
 * keeps their override on the next cold start.
 */
function migration_014_unesco_permit_statuses(): void
{
    $pdo = db();
    if (!table_exists('unesco_permit_statuses')) {
        $pdo->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS unesco_permit_statuses (
  status_key                       VARCHAR(64)  NOT NULL,
  label                            VARCHAR(120) NOT NULL,
  color_class                      VARCHAR(255) NOT NULL DEFAULT 'bg-slate-100 text-slate-700 border-slate-200',
  sort_order                       INT          NOT NULL DEFAULT 0,
  is_system                        TINYINT(1)   NOT NULL DEFAULT 0,
  is_initial                       TINYINT(1)   NOT NULL DEFAULT 0,
  is_terminal                      TINYINT(1)   NOT NULL DEFAULT 0,
  allows_applicant_edit            TINYINT(1)   NOT NULL DEFAULT 0,
  is_applicant_withdraw_target     TINYINT(1)   NOT NULL DEFAULT 0,
  next_statuses                    JSON         NULL,
  is_active                        TINYINT(1)   NOT NULL DEFAULT 1,
  created_at                       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (status_key),
  KEY idx_unesco_permit_statuses_active (is_active, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL);
    }

    // Seed default statuses. INSERT IGNORE keeps any admin override that
    // already exists on the row (label/color/transitions/sort/active).
    $seeds = [
        // [key, label, color_class, sort, is_initial, is_terminal, applicant_edit, withdraw_target, next_statuses]
        ['draft',            'Brouillon',           'bg-slate-100 text-slate-700 border-slate-200',     10, 1, 0, 1, 0, ['submitted','withdrawn']],
        ['submitted',        'Déposée',             'bg-blue-50 text-blue-700 border-blue-200',         20, 0, 0, 0, 0, ['under_review','info_requested','rejected','withdrawn']],
        ['under_review',     'En instruction',      'bg-indigo-50 text-indigo-700 border-indigo-200',   30, 0, 0, 0, 0, ['info_requested','decision_pending','approved','rejected','withdrawn']],
        ['info_requested',   'Complément demandé',  'bg-amber-50 text-amber-700 border-amber-200',      40, 0, 0, 1, 0, ['under_review','decision_pending','rejected','withdrawn']],
        ['decision_pending', 'Décision en attente', 'bg-purple-50 text-purple-700 border-purple-200',   50, 0, 0, 0, 0, ['approved','rejected','info_requested']],
        ['approved',         'Avis favorable',      'bg-emerald-50 text-emerald-700 border-emerald-200',60, 0, 1, 0, 0, []],
        ['rejected',         'Avis défavorable',    'bg-red-50 text-red-700 border-red-200',            70, 0, 1, 0, 0, []],
        ['withdrawn',        'Retirée',             'bg-slate-100 text-slate-500 border-slate-200',     80, 0, 1, 0, 1, []],
    ];

    $ins = $pdo->prepare(
        'INSERT IGNORE INTO unesco_permit_statuses
            (status_key, label, color_class, sort_order, is_system,
             is_initial, is_terminal, allows_applicant_edit, is_applicant_withdraw_target,
             next_statuses)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)'
    );
    foreach ($seeds as $s) {
        [$k, $l, $c, $sort, $isInit, $isTerm, $appEdit, $withdrawTgt, $nexts] = $s;
        $ins->execute([
            $k, $l, $c, $sort,
            $isInit, $isTerm, $appEdit, $withdrawTgt,
            json_encode($nexts, JSON_UNESCAPED_UNICODE),
        ]);
    }
}

/**
 * Migration 015 — connexion par carte adhérent (QR à usage unique + vérification
 * vidéo de la carte par IA, validation admin en secours).
 *
 *  - table card_login_requests : une ligne par tentative de connexion ;
 *  - users.session_epoch       : incrémenté pour invalider toutes les sessions
 *                                d'un membre (carte perdue / révoquée) ;
 *  - users.card_revoked_at     : carte déclarée perdue ou désactivée ;
 *  - users.card_validity       : années imprimées sur la carte en cours
 *                                (ex. "2026-2027"), optionnel.
 */
function migration_015_card_login(): void
{
    $pdo = db();
    if (!table_exists('card_login_requests')) {
        $pdo->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS card_login_requests (
  id                VARCHAR(32)  NOT NULL,
  pc_secret_hash    CHAR(64)     NOT NULL,
  scan_token_hash   CHAR(64)     NOT NULL,
  phone_secret_hash CHAR(64)     NULL,
  pair_code         CHAR(2)      NOT NULL,
  challenge         JSON         NULL,
  status            VARCHAR(16)  NOT NULL DEFAULT 'pending',
  uid               VARCHAR(64)  NULL,
  matricule_read    VARCHAR(100) NULL,
  pc_ip             VARCHAR(64)  NULL,
  pc_user_agent     VARCHAR(400) NULL,
  phone_ip          VARCHAR(64)  NULL,
  phone_user_agent  VARCHAR(400) NULL,
  ai_verdict        VARCHAR(16)  NULL,
  ai_result         JSON         NULL,
  decision_reason   TEXT         NULL,
  frames_dir        VARCHAR(255) NULL,
  frame_count       INT          NOT NULL DEFAULT 0,
  reviewed_by       VARCHAR(64)  NULL,
  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  scan_expires_at   DATETIME     NOT NULL,
  expires_at        DATETIME     NOT NULL,
  scanned_at        DATETIME     NULL,
  submitted_at      DATETIME     NULL,
  decided_at        DATETIME     NULL,
  consumed_at       DATETIME     NULL,
  PRIMARY KEY (id),
  KEY idx_card_login_status (status),
  KEY idx_card_login_created (created_at),
  KEY idx_card_login_pc_ip (pc_ip, created_at),
  KEY idx_card_login_uid (uid, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL);
    }
    if (!column_exists('users', 'session_epoch')) {
        $pdo->exec('ALTER TABLE `users` ADD COLUMN `session_epoch` INT NOT NULL DEFAULT 0');
    }
    if (!column_exists('users', 'card_revoked_at')) {
        $pdo->exec('ALTER TABLE `users` ADD COLUMN `card_revoked_at` DATETIME NULL');
    }
    if (!column_exists('users', 'card_validity')) {
        $pdo->exec('ALTER TABLE `users` ADD COLUMN `card_validity` VARCHAR(9) NULL');
    }
}

/**
 * Migration 016 — réglages sensibles (clé API Gemini…) modifiables par le
 * super-admin. Table séparée de `config`, qui est lisible par tout membre
 * connecté via l'API des collections : `app_secrets` n'est exposée par aucun
 * endpoint générique.
 */
function migration_016_app_secrets(): void
{
    if (table_exists('app_secrets')) return;
    db()->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS app_secrets (
  id         VARCHAR(64) NOT NULL,
  value      JSON NOT NULL,
  updated_by VARCHAR(64) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL);
}

/** Nombre d'essais de capture par demande (bouton « Refaire un essai »). */
function migration_017_card_login_attempts(): void
{
    if (!table_exists('card_login_requests') || column_exists('card_login_requests', 'attempts')) return;
    db()->exec('ALTER TABLE card_login_requests ADD COLUMN attempts TINYINT UNSIGNED NOT NULL DEFAULT 0');
}

/**
 * Migration 018 — Espace publicitaire partenaires.
 *
 * Table `partner_ads` (visuels cliquables déposés par les partenaires) +
 * colonne `partners.account_uid` qui relie une fiche partenaire au compte
 * (rôle « partner ») autorisé à publier pour elle. Idempotent.
 */
function migration_018_partner_ads(): void
{
    $pdo = db();
    if (!table_exists('partner_ads')) {
        $pdo->exec(<<<'SQL'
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL);
    }
    if (table_exists('partners') && !column_exists('partners', 'account_uid')) {
        $pdo->exec("ALTER TABLE `partners` ADD COLUMN `account_uid` VARCHAR(64) NULL AFTER `website`");
    }
}

/**
 * Migration 023 — Cartes PAU interactives (Bibliothèque).
 * Tables des cartes et de leurs couches GeoJSON. À la création, reprise des
 * PAU Djerba Midoun et Houmt Souk fournis dans api/data/pau (données issues
 * de la plateforme Cortoba).
 */
function migration_023_pau_tables(): void
{
    $pdo = db();
    $fresh = !table_exists('pau_cartes');
    $pdo->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS pau_cartes (
  id          VARCHAR(40)  NOT NULL,
  nom         VARCHAR(150) NOT NULL,
  commune     VARCHAR(100) NULL,
  actif       TINYINT(1)   NOT NULL DEFAULT 1,
  ordre       INT          NOT NULL DEFAULT 0,
  reglement   MEDIUMTEXT   NULL,
  doc_ids     TEXT         NULL,
  calage      VARCHAR(255) NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL);
    $pdo->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS pau_couches (
  pau_id      VARCHAR(40) NOT NULL,
  part        VARCHAR(20) NOT NULL,
  data        LONGTEXT    NOT NULL,
  updated_at  DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (pau_id, part)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL);
    if (!$fresh) return;

    $dir = __DIR__ . '/../data/pau';
    $seeds = [
        ['midoun', 'PAU Djerba Midoun', 'Midoun', 0, 'pau-midoun'],
        ['houmt-souk', 'PAU Djerba Houmt Souk', 'Houmt Souk', 1, 'pau-houmt-souk'],
    ];
    $insCarte = $pdo->prepare('INSERT IGNORE INTO pau_cartes (id, nom, commune, actif, ordre, reglement, doc_ids) VALUES (?, ?, ?, 1, ?, ?, ?)');
    $insCouche = $pdo->prepare('INSERT IGNORE INTO pau_couches (pau_id, part, data) VALUES (?, ?, ?)');
    foreach ($seeds as [$id, $nom, $commune, $ordre, $base]) {
        if (!is_file("$dir/$base.json")) continue;
        $reg = @file_get_contents("$dir/$base-reglement.json");
        $insCarte->execute([$id, $nom, $commune, $ordre, $reg !== false ? $reg : null, '[]']);
        foreach (['zones' => "$base.json", 'voirie' => "$base-voirie.json", 'textes' => "$base-textes.json"] as $part => $file) {
            $data = @file_get_contents("$dir/$file");
            if ($data !== false && $data !== '') $insCouche->execute([$id, $part, $data]);
        }
    }
}

/**
 * Migration 019 — backfill `ads_manage` sur le rôle admin existant (le rôle
 * « partner » est créé par seed_default_roles_if_missing). On n'ajoute que
 * les clés absentes pour préserver les réglages du super-admin.
 */
function migration_019_ads_default_perms(): void
{
    $pdo = db();
    $matrix = [
        'admin' => ['ads_manage' => true],
    ];
    $stmt   = $pdo->prepare('SELECT id, permissions FROM roles WHERE id = ? LIMIT 1');
    $update = $pdo->prepare('UPDATE roles SET permissions = :perms WHERE id = :id');
    foreach ($matrix as $roleId => $defaults) {
        $stmt->execute([$roleId]);
        $row = $stmt->fetch();
        if (!$row) continue;
        $perms = is_string($row['permissions'])
            ? (json_decode((string)$row['permissions'], true) ?: [])
            : (array)$row['permissions'];
        $changed = false;
        foreach ($defaults as $k => $v) {
            if (!array_key_exists($k, $perms)) {
                $perms[$k] = $v;
                $changed = true;
            }
        }
        if ($changed) {
            $update->execute([
                ':perms' => json_encode($perms, JSON_UNESCAPED_UNICODE),
                ':id'    => $roleId,
            ]);
        }
    }
}

/**
 * Migration 020 — Appels à candidatures : tables `calls` et
 * `call_applications`. Voir api/migrations/020_calls.sql.
 */
function migration_020_calls_tables(): void
{
    $pdo = db();
    if (!table_exists('calls')) {
        $pdo->exec(<<<SQL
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL);
    }
    if (!table_exists('call_applications')) {
        $pdo->exec(<<<SQL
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL);
    }
}

/**
 * Migration 021 — permissions des appels à candidatures sur les rôles
 * système existants. calls_view + calls_apply pour admin/representative/
 * member ; calls_manage pour admin. Seules les clés absentes sont ajoutées
 * pour préserver les réglages du super-admin.
 */
function migration_021_calls_default_perms(): void
{
    $pdo = db();
    $matrix = [
        'admin'          => ['calls_view' => true, 'calls_apply' => true, 'calls_manage' => true],
        'representative' => ['calls_view' => true, 'calls_apply' => true],
        'member'         => ['calls_view' => true, 'calls_apply' => true],
    ];
    $stmt   = $pdo->prepare('SELECT id, permissions FROM roles WHERE id = ? LIMIT 1');
    $update = $pdo->prepare('UPDATE roles SET permissions = :perms WHERE id = :id');
    foreach ($matrix as $roleId => $defaults) {
        $stmt->execute([$roleId]);
        $row = $stmt->fetch();
        if (!$row) continue;
        $perms = is_string($row['permissions'])
            ? (json_decode((string)$row['permissions'], true) ?: [])
            : (array)$row['permissions'];
        $changed = false;
        foreach ($defaults as $k => $v) {
            if (!array_key_exists($k, $perms)) {
                $perms[$k] = $v;
                $changed = true;
            }
        }
        if ($changed) {
            $update->execute([
                ':perms' => json_encode($perms, JSON_UNESCAPED_UNICODE),
                ':id'    => $roleId,
            ]);
        }
    }
}

/**
 * Migration 022 — file d'attente des emails (voir api/lib/email_queue.php).
 */
function migration_022_email_queue(): void
{
    if (table_exists('email_queue')) return;
    db()->exec(<<<SQL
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL);
}

/**
 * Migration 023 — colonnes des rappels J-7 / J-1 sur `calls`
 * (voir api/lib/calls.php → run_call_deadline_reminders).
 */
function migration_024_call_reminders(): void
{
    if (!table_exists('calls')) return;
    if (!column_exists('calls', 'reminder_7_sent_at')) {
        db()->exec('ALTER TABLE `calls` ADD COLUMN `reminder_7_sent_at` DATETIME NULL AFTER `status`');
    }
    if (!column_exists('calls', 'reminder_1_sent_at')) {
        db()->exec('ALTER TABLE `calls` ADD COLUMN `reminder_1_sent_at` DATETIME NULL AFTER `reminder_7_sent_at`');
    }
}

/**
 * Migration 025 — réglages d'affichage par carte PAU (opacité des zones,
 * du plan scanné, fond blanc), valeurs par défaut pour les visiteurs.
 */
function migration_025_pau_affichage(): void
{
    if (!table_exists('pau_cartes')) return;
    if (!column_exists('pau_cartes', 'affichage')) {
        db()->exec('ALTER TABLE `pau_cartes` ADD COLUMN `affichage` VARCHAR(255) NULL AFTER `calage`');
    }
}

/**
 * Migration 027 — emplacements et formats par publicité (bannière, vitrine,
 * menu latéral) : JSON { banner: {enabled, format, fit, bg, imageUrl?,
 * imageFileId?}, ... }. NULL = tous les emplacements au format par défaut.
 */
function migration_027_partner_ads_placements(): void
{
    if (!table_exists('partner_ads')) return;
    if (!column_exists('partner_ads', 'placements')) {
        db()->exec('ALTER TABLE `partner_ads` ADD COLUMN `placements` JSON NULL AFTER `ends_at`');
    }
}

function run_auto_migrations(): void
{
    try {
        migration_001_membership_application_fields();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_002_unesco_tables();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_003_unesco_default_perms();
    } catch (Throwable $e) {
        // Never break the request if a migration fails; surface in error_log so
        // ops can grep production logs instead of seeing a 500.
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_004_notifications_tables();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_005_notifications_default_perms();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_006_contact_messages_reply_fields();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_007_jobs_table();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_008_jobs_default_perms();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_009_documents_approval_date();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_010_news_attachment_and_author_fields();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_011_jobs_cv_fields();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_012_documents_archived_flag();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_013_user_photo_url_mediumtext();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_014_unesco_permit_statuses();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_015_card_login();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_016_app_secrets();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_017_card_login_attempts();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_018_partner_ads();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_019_ads_default_perms();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_020_calls_tables();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_021_calls_default_perms();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_022_email_queue();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_023_pau_tables();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_024_call_reminders();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_025_pau_affichage();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_027_partner_ads_placements();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_028_calls_attachments();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_029_app_session_id();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_030_app_card_verification();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
    try {
        migration_031_inp_workflow();
    } catch (Throwable $e) {
        error_log('[migrations] ' . $e->getMessage());
    }
}

/**
 * Migration 028 — plusieurs pièces jointes par appel à candidatures :
 * JSON [{ fileId, fileName }, ...]. Les colonnes attachment_file_id/_name
 * gardent la première pièce (compatibilité).
 */
function migration_028_calls_attachments(): void
{
    if (!table_exists('calls')) return;
    if (!column_exists('calls', 'attachments')) {
        db()->exec('ALTER TABLE `calls` ADD COLUMN `attachments` MEDIUMTEXT NULL AFTER `attachment_file_name`');
    }
}

/**
 * Migration 030 — téléphone vérifié par la carte : l'application peut
 * autoriser la connexion d'un ordinateur sans la carte, si la carte a été
 * vérifiée sur CE téléphone (app_card_asid = session d'application) depuis
 * moins de 6 mois.
 */
function migration_030_app_card_verification(): void
{
    if (!column_exists('users', 'app_card_asid')) {
        db()->exec('ALTER TABLE `users` ADD COLUMN `app_card_asid` VARCHAR(64) NULL');
    }
    if (!column_exists('users', 'app_card_verified_at')) {
        db()->exec('ALTER TABLE `users` ADD COLUMN `app_card_verified_at` DATETIME NULL');
    }
}

/**
 * Migration 029 — application mobile : un seul téléphone connecté à la fois.
 * users.app_session_id identifie le téléphone connecté (le premier garde la
 * session) ; app_session_expires_at libère la place si la session expire.
 */
function migration_029_app_session_id(): void
{
    if (!column_exists('users', 'app_session_id')) {
        db()->exec('ALTER TABLE `users` ADD COLUMN `app_session_id` VARCHAR(64) NULL');
    }
    if (!column_exists('users', 'app_session_expires_at')) {
        db()->exec('ALTER TABLE `users` ADD COLUMN `app_session_expires_at` DATETIME NULL');
    }
}

/**
 * Migration 031 — circuit des demandes d'avis INP.
 *
 *  1. dépôt (suite au refus de la commission des permis de bâtir, ou dépôt
 *     direct par l'architecte) ;
 *  2. réception simultanée par l'INP : DG Tunis, inspection régionale du
 *     Sud-Est (Sfax) et architecte INP de Djerba ;
 *  3. traitement par l'architecte INP Djerba : enquête sur terrain,
 *     rectification d'emplacement, renvoi pour révision, puis avis transmis
 *     à l'INP Tunis ;
 *  4. commission nationale : avis définitif (n° + code de vérification
 *     unique, imprimé en QR code sur l'avis et sur chaque page des plans).
 *
 * Idempotent : colonnes ajoutées si absentes ; la réécriture des statuts
 * n'a lieu qu'une fois (tant que « site_survey » n'existe pas), pour ne pas
 * écraser les réglages faits ensuite depuis « Paramètres UNESCO ».
 */
function migration_031_inp_workflow(): void
{
    $pdo = db();
    if (table_exists('unesco_permits')) {
        $cols = [
            'origin'                => "VARCHAR(32) NULL",
            'commission_ref'        => "VARCHAR(120) NULL",
            'commission_date'       => "DATE NULL",
            'resume_status'         => "VARCHAR(64) NULL",
            'local_opinion_verdict' => "VARCHAR(32) NULL",
            'local_opinion_text'    => "TEXT NULL",
            'local_opinion_at'      => "DATETIME NULL",
            'local_opinion_by'      => "VARCHAR(64) NULL",
            'avis_number'           => "VARCHAR(40) NULL",
            'avis_code'             => "VARCHAR(40) NULL",
            'avis_issued_at'        => "DATETIME NULL",
            // Nouvelle demande déposée à partir d'un dossier refusé.
            'previous_permit_id'    => "VARCHAR(64) NULL",
        ];
        foreach ($cols as $col => $ddl) {
            if (!column_exists('unesco_permits', $col)) {
                $pdo->exec("ALTER TABLE `unesco_permits` ADD COLUMN `$col` $ddl");
            }
        }
        try {
            $pdo->exec('CREATE UNIQUE INDEX uq_unesco_permits_avis_code ON unesco_permits (avis_code)');
        } catch (Throwable $e) {
            // index déjà présent
        }
    }
    if (!column_exists('users', 'municipality')) {
        $pdo->exec('ALTER TABLE `users` ADD COLUMN `municipality` VARCHAR(100) NULL');
    }

    if (!table_exists('unesco_permit_statuses')) return;
    $exists = $pdo->query("SELECT 1 FROM unesco_permit_statuses WHERE status_key = 'site_survey' LIMIT 1")->fetchColumn();
    if ($exists) return;

    // [key, label, color, sort, initial, terminal, applicantEdit, withdrawTarget, next]
    $statuses = [
        ['draft',               'Brouillon',                                'bg-slate-100 text-slate-700 border-slate-200',       10, 1, 0, 1, 0, ['submitted', 'withdrawn']],
        ['submitted',           "Reçu par l'INP",                           'bg-blue-50 text-blue-700 border-blue-200',           20, 0, 0, 0, 0, ['site_survey', 'info_requested', 'withdrawn']],
        ['site_survey',         'Enquête sur terrain (INP Djerba)',         'bg-indigo-50 text-indigo-700 border-indigo-200',     30, 0, 0, 0, 0, ['location_correction', 'info_requested', 'local_opinion', 'withdrawn']],
        ['location_correction', "Rectification d'emplacement demandée",     'bg-orange-50 text-orange-700 border-orange-200',     35, 0, 0, 1, 0, ['site_survey', 'withdrawn']],
        ['info_requested',      'Renvoyé pour révision',                    'bg-amber-50 text-amber-700 border-amber-200',        40, 0, 0, 1, 0, ['submitted', 'site_survey', 'local_opinion', 'national_commission', 'withdrawn']],
        ['local_opinion',       "Avis INP Djerba transmis à l'INP Tunis",   'bg-cyan-50 text-cyan-700 border-cyan-200',           50, 0, 0, 0, 0, ['national_commission', 'site_survey', 'info_requested']],
        ['national_commission', 'En commission nationale',                  'bg-purple-50 text-purple-700 border-purple-200',     55, 0, 0, 0, 0, ['approved', 'approved_reserves', 'rejected', 'info_requested']],
        ['approved',            'Avis favorable',                           'bg-emerald-50 text-emerald-700 border-emerald-200',  60, 0, 1, 0, 0, []],
        ['approved_reserves',   'Avis favorable avec réserves',             'bg-lime-50 text-lime-800 border-lime-200',           65, 0, 1, 0, 0, []],
        ['rejected',            'Avis défavorable',                         'bg-red-50 text-red-700 border-red-200',              70, 0, 1, 0, 0, []],
        ['withdrawn',           'Retirée',                                  'bg-slate-100 text-slate-500 border-slate-200',       80, 0, 1, 0, 1, []],
    ];
    $upsert = $pdo->prepare(
        'INSERT INTO unesco_permit_statuses
            (status_key, label, color_class, sort_order, is_system,
             is_initial, is_terminal, allows_applicant_edit, is_applicant_withdraw_target,
             next_statuses, is_active)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE
            label = VALUES(label), color_class = VALUES(color_class), sort_order = VALUES(sort_order),
            is_system = 1, is_initial = VALUES(is_initial), is_terminal = VALUES(is_terminal),
            allows_applicant_edit = VALUES(allows_applicant_edit),
            is_applicant_withdraw_target = VALUES(is_applicant_withdraw_target),
            next_statuses = VALUES(next_statuses), is_active = 1'
    );
    foreach ($statuses as $st) {
        [$k, $l, $c, $sort, $init, $term, $edit, $wd, $next] = $st;
        $upsert->execute([$k, $l, $c, $sort, $init, $term, $edit, $wd, json_encode($next, JSON_UNESCAPED_UNICODE)]);
    }

    // Anciens statuts intermédiaires : les dossiers en cours basculent dans
    // l'étape équivalente du nouveau circuit, puis les statuts sont masqués.
    if (table_exists('unesco_permits')) {
        $pdo->exec("UPDATE unesco_permits SET status = 'site_survey' WHERE status = 'under_review'");
        $pdo->exec("UPDATE unesco_permits SET status = 'national_commission' WHERE status = 'decision_pending'");
    }
    $pdo->exec("UPDATE unesco_permit_statuses SET is_active = 0, next_statuses = '[]' WHERE status_key IN ('under_review', 'decision_pending')");

    // Les statuts personnalisés qui pointaient vers les anciens statuts.
    foreach ($pdo->query('SELECT status_key, next_statuses FROM unesco_permit_statuses')->fetchAll() as $r) {
        $list = json_decode((string)($r['next_statuses'] ?? '[]'), true);
        if (!is_array($list)) continue;
        $clean = array_values(array_filter($list, fn($k) => !in_array($k, ['under_review', 'decision_pending'], true)));
        if (count($clean) !== count($list)) {
            $pdo->prepare('UPDATE unesco_permit_statuses SET next_statuses = ? WHERE status_key = ?')
                ->execute([json_encode($clean, JSON_UNESCAPED_UNICODE), $r['status_key']]);
        }
    }
}
