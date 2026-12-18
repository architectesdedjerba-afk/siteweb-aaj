<?php
declare(strict_types=1);

/**
 * /api/polls — sondages et consultations des adhérents (hors élections).
 *
 * Anonymat : en mode anonyme, la participation (poll_voters) et les réponses
 * (poll_answers, sans uid ni date) sont stockées séparément.
 *
 *   GET    /api/polls                  (adhérent) sondages ouverts / clos
 *   POST   /api/polls/{id}/vote        { choices: [optionId…], comment? }
 *   --- gestion (polls_manage) ---
 *   GET    /api/polls/admin            tous les sondages + résultats + commentaires
 *   POST   /api/polls/admin            créer
 *   PUT    /api/polls/admin/{id}       modifier (options figées après le 1er vote)
 *   POST   /api/polls/admin/{id}/close clore
 *   DELETE /api/polls/admin/{id}       supprimer (sans réponse)
 */
const POLL_RESULTS_MODES = ['always', 'after_vote', 'after_close'];

function handle_polls(string $method, array $rest): void
{
    polls_ensure_tables();
    $u = require_auth();
    if (is_partner_account($u)) json_error('forbidden', 'Réservé aux adhérents.', 403);
    $a = $rest[0] ?? '';
    if ($a === 'admin') {
        if (!is_admin($u) && !user_has_permission($u, 'polls_manage')) json_error('forbidden', 'Permission requise : polls_manage', 403);
        $id = $rest[1] ?? '';
        if ($id === '' && $method === 'GET') { polls_admin_list(); return; }
        if ($id === '' && $method === 'POST') { polls_save($u, null); return; }
        if ($id !== '' && !isset($rest[2]) && $method === 'PUT') { polls_save($u, $id); return; }
        if ($id !== '' && !isset($rest[2]) && $method === 'DELETE') { polls_delete($id); return; }
        if ($id !== '' && ($rest[2] ?? '') === 'close' && $method === 'POST') {
            db()->prepare("UPDATE polls SET status = 'closed', closes_at = LEAST(COALESCE(closes_at, UTC_TIMESTAMP()), UTC_TIMESTAMP()) WHERE id = ?")->execute([$id]);
            polls_admin_list();
            return;
        }
    }
    if ($a === '' && $method === 'GET') { polls_member_list($u); return; }
    if ($a !== '' && ($rest[1] ?? '') === 'vote' && $method === 'POST') { polls_vote($u, $a); return; }
    json_error('not_found', 'Endpoint polls inconnu.', 404);
}

function polls_ensure_tables(): void
{
    if (table_exists('polls')) return;
    db()->exec(
        'CREATE TABLE IF NOT EXISTS polls (
            `id`            VARCHAR(32)  NOT NULL PRIMARY KEY,
            `title`         VARCHAR(300) NOT NULL,
            `description`   TEXT         NULL,
            `options`       JSON         NOT NULL,
            `max_choices`   INT          NOT NULL DEFAULT 1,
            `anonymous`     TINYINT(1)   NOT NULL DEFAULT 1,
            `allow_comment` TINYINT(1)   NOT NULL DEFAULT 0,
            `results`       VARCHAR(16)  NOT NULL DEFAULT \'after_vote\',
            `audience`      VARCHAR(16)  NOT NULL DEFAULT \'all\',
            `closes_at`     DATETIME     NULL,
            `status`        VARCHAR(16)  NOT NULL DEFAULT \'draft\',
            `notified_at`   DATETIME     NULL,
            `created_by`    VARCHAR(64)  NULL,
            `created_at`    DATETIME     NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    db()->exec(
        'CREATE TABLE IF NOT EXISTS poll_voters (
            `poll_id`  VARCHAR(32) NOT NULL,
            `uid`      VARCHAR(64) NOT NULL,
            `voted_at` DATETIME    NOT NULL,
            PRIMARY KEY (`poll_id`, `uid`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    db()->exec(
        'CREATE TABLE IF NOT EXISTS poll_answers (
            `id`      CHAR(32)    NOT NULL PRIMARY KEY,
            `poll_id` VARCHAR(32) NOT NULL,
            `uid`     VARCHAR(64) NULL,
            `choices` JSON        NOT NULL,
            `comment` TEXT        NULL,
            KEY `idx_poll_answers` (`poll_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
}

function poll_is_open(array $p): bool
{
    return $p['status'] === 'open' && (!$p['closes_at'] || strtotime($p['closes_at'] . ' UTC') > time());
}

/** L'adhérent peut-il répondre (public visé) ? */
function poll_eligible(array $p, array $u): bool
{
    if (in_array((string)($u['role'] ?? ''), ELECTION_NON_MEMBER_ROLES, true) && !is_admin($u)) return false;
    if ($p['audience'] === 'upToDate') {
        if (!function_exists('directory_up_to_date')) require_once __DIR__ . '/directory.php';
        return directory_up_to_date($u) || !cotisation_required($u);
    }
    return true;
}

function poll_results(array $p): array
{
    $opts = json_decode((string)$p['options'], true) ?: [];
    $counts = array_fill_keys(array_map(fn($o) => (string)$o['id'], $opts), 0);
    $stmt = db()->prepare('SELECT choices FROM poll_answers WHERE poll_id = ?');
    $stmt->execute([$p['id']]);
    $n = 0;
    foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $c) {
        $n++;
        foreach ((json_decode((string)$c, true) ?: []) as $id) if (isset($counts[(string)$id])) $counts[(string)$id]++;
    }
    return ['answers' => $n, 'counts' => $counts];
}

function poll_view(array $p, ?array $u, bool $admin = false): array
{
    $voted = false;
    if ($u) {
        $s = db()->prepare('SELECT 1 FROM poll_voters WHERE poll_id = ? AND uid = ?');
        $s->execute([$p['id'], $u['uid']]);
        $voted = (bool)$s->fetchColumn();
    }
    $open = poll_is_open($p);
    $showResults = $admin || $p['results'] === 'always' || ($p['results'] === 'after_vote' && ($voted || !$open)) || !$open;
    $v = [
        'id'           => $p['id'],
        'title'        => $p['title'],
        'description'  => $p['description'],
        'options'      => json_decode((string)$p['options'], true) ?: [],
        'maxChoices'   => (int)$p['max_choices'],
        'anonymous'    => (bool)$p['anonymous'],
        'allowComment' => (bool)$p['allow_comment'],
        'results'      => $p['results'],
        'audience'     => $p['audience'],
        'closesAt'     => $p['closes_at'] ? gmdate('c', (int)strtotime($p['closes_at'] . ' UTC')) : null,
        'status'       => $p['status'],
        'open'         => $open,
        'voted'        => $voted,
        'eligible'     => $u ? poll_eligible($p, $u) : false,
        'createdAt'    => gmdate('c', (int)strtotime($p['created_at'] . ' UTC')),
        'tally'        => $showResults ? poll_results($p) : null,
    ];
    if ($admin) {
        $c = db()->prepare('SELECT comment' . ($p['anonymous'] ? '' : ', uid') . ' FROM poll_answers WHERE poll_id = ? AND comment IS NOT NULL AND comment <> \'\'');
        $c->execute([$p['id']]);
        $v['comments'] = array_map(fn($r) => ['comment' => $r['comment'], 'uid' => $r['uid'] ?? null], $c->fetchAll());
        if (!$p['anonymous']) {
            $d = db()->prepare('SELECT a.uid, u.display_name, a.choices FROM poll_answers a LEFT JOIN users u ON u.uid = a.uid WHERE a.poll_id = ?');
            $d->execute([$p['id']]);
            $v['ballots'] = array_map(fn($r) => ['uid' => $r['uid'], 'name' => $r['display_name'], 'choices' => json_decode((string)$r['choices'], true)], $d->fetchAll());
        }
    }
    return $v;
}

function polls_member_list(array $u): void
{
    $rows = db()->query(
        "SELECT * FROM polls WHERE status IN ('open','closed') ORDER BY (status = 'open') DESC, created_at DESC LIMIT 60"
    )->fetchAll();
    json_response(['items' => array_map(fn($p) => poll_view($p, $u), $rows)]);
}

function polls_vote(array $u, string $id): void
{
    $stmt = db()->prepare('SELECT * FROM polls WHERE id = ? LIMIT 1');
    $stmt->execute([$id]);
    $p = $stmt->fetch();
    if (!$p) json_error('not_found', 'Sondage introuvable.', 404);
    if (!poll_is_open($p)) json_error('closed', 'Ce sondage est clos.', 400);
    if (!poll_eligible($p, $u)) json_error('not_eligible', 'Ce sondage est réservé aux adhérents à jour de cotisation.', 403);
    $b = read_json_body();
    $valid = array_map(fn($o) => (string)$o['id'], json_decode((string)$p['options'], true) ?: []);
    $choices = array_values(array_unique(array_filter(array_map('strval', (array)($b['choices'] ?? [])), fn($c) => in_array($c, $valid, true))));
    if (count($choices) === 0) json_error('invalid_input', 'Choisissez au moins une réponse.', 400);
    if (count($choices) > (int)$p['max_choices']) json_error('invalid_input', 'Trop de réponses choisies.', 400);
    $comment = $p['allow_comment'] ? mb_substr(trim((string)($b['comment'] ?? '')), 0, 2000) : '';

    $pdo = db();
    $pdo->beginTransaction();
    try {
        $ins = $pdo->prepare('INSERT IGNORE INTO poll_voters (poll_id, uid, voted_at) VALUES (?, ?, UTC_TIMESTAMP())');
        $ins->execute([$id, $u['uid']]);
        if ($ins->rowCount() !== 1) {
            $pdo->rollBack();
            json_error('already_voted', 'Vous avez déjà répondu à ce sondage.', 409);
        }
        $pdo->prepare('INSERT INTO poll_answers (id, poll_id, uid, choices, comment) VALUES (?, ?, ?, ?, ?)')
            ->execute([bin2hex(random_bytes(16)), $id, $p['anonymous'] ? null : $u['uid'], json_encode($choices), $comment !== '' ? $comment : null]);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
    $stmt->execute([$id]);
    json_response(['item' => poll_view($stmt->fetch(), $u)]);
}

function polls_admin_list(): void
{
    $u = current_user();
    $rows = db()->query('SELECT * FROM polls ORDER BY created_at DESC LIMIT 200')->fetchAll();
    $members = (int)db()->query("SELECT COUNT(*) FROM users WHERE status = 'active' AND role NOT IN ('super-admin','agent-administration','partner')")->fetchColumn();
    json_response(['items' => array_map(fn($p) => poll_view($p, $u, true), $rows), 'members' => $members]);
}

function polls_save(array $u, ?string $id): void
{
    $b = read_json_body();
    $title = mb_substr(trim((string)($b['title'] ?? '')), 0, 300);
    if (mb_strlen($title) < 3) json_error('invalid_input', 'Question requise.', 400);
    $opts = [];
    foreach ((array)($b['options'] ?? []) as $o) {
        $label = mb_substr(trim((string)(is_array($o) ? ($o['label'] ?? '') : $o)), 0, 200);
        if ($label === '') continue;
        $oid = is_array($o) && !empty($o['id']) && preg_match('/^[a-z0-9]{1,16}$/', (string)$o['id']) ? (string)$o['id'] : bin2hex(random_bytes(4));
        $opts[] = ['id' => $oid, 'label' => $label];
    }
    if (count($opts) < 2) json_error('invalid_input', 'Au moins deux réponses possibles.', 400);
    if (count($opts) > 30) json_error('invalid_input', '30 réponses au maximum.', 400);
    $status = in_array($b['status'] ?? '', ['draft', 'open', 'closed'], true) ? $b['status'] : 'draft';
    $results = in_array($b['results'] ?? '', POLL_RESULTS_MODES, true) ? $b['results'] : 'after_vote';
    $audience = ($b['audience'] ?? '') === 'upToDate' ? 'upToDate' : 'all';
    $max = max(1, min(count($opts), (int)($b['maxChoices'] ?? 1)));
    $closes = !empty($b['closesAt']) && ($ts = strtotime((string)$b['closesAt'])) ? gmdate('Y-m-d H:i:s', $ts) : null;
    $desc = mb_substr(trim((string)($b['description'] ?? '')), 0, 5000) ?: null;

    if ($id === null) {
        $id = bin2hex(random_bytes(8));
        db()->prepare(
            'INSERT INTO polls (id, title, description, options, max_choices, anonymous, allow_comment, results, audience, closes_at, status, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())'
        )->execute([$id, $title, $desc, json_encode($opts, JSON_UNESCAPED_UNICODE), $max, !empty($b['anonymous']) ? 1 : 0,
            !empty($b['allowComment']) ? 1 : 0, $results, $audience, $closes, $status, $u['uid']]);
    } else {
        $s = db()->prepare('SELECT * FROM polls WHERE id = ?');
        $s->execute([$id]);
        $old = $s->fetch();
        if (!$old) json_error('not_found', 'Sondage introuvable.', 404);
        $hasVotes = (int)db()->query('SELECT COUNT(*) FROM poll_voters WHERE poll_id = ' . db()->quote($id))->fetchColumn() > 0;
        if ($hasVotes) {
            // Réponses déjà données : question, options et anonymat figés.
            db()->prepare('UPDATE polls SET description = ?, results = ?, closes_at = ?, status = ? WHERE id = ?')
                ->execute([$desc, $results, $closes, $status, $id]);
        } else {
            db()->prepare(
                'UPDATE polls SET title = ?, description = ?, options = ?, max_choices = ?, anonymous = ?, allow_comment = ?, results = ?,
                    audience = ?, closes_at = ?, status = ? WHERE id = ?'
            )->execute([$title, $desc, json_encode($opts, JSON_UNESCAPED_UNICODE), $max, !empty($b['anonymous']) ? 1 : 0,
                !empty($b['allowComment']) ? 1 : 0, $results, $audience, $closes, $status, $id]);
        }
    }
    if ($status === 'open') polls_notify_open($id);
    polls_admin_list();
}

/** Notifie les adhérents à l'ouverture (une seule fois). */
function polls_notify_open(string $id): void
{
    $upd = db()->prepare('UPDATE polls SET notified_at = UTC_TIMESTAMP() WHERE id = ? AND notified_at IS NULL');
    $upd->execute([$id]);
    if ($upd->rowCount() !== 1) return;
    $s = db()->prepare('SELECT title FROM polls WHERE id = ?');
    $s->execute([$id]);
    $title = (string)$s->fetchColumn();
    try {
        $uids = db()->query("SELECT uid FROM users WHERE status = 'active' AND role NOT IN ('agent-administration','partner')")->fetchAll(PDO::FETCH_COLUMN);
        push_notifications_to_users(array_map('strval', $uids), [
            'type' => 'poll', 'title' => 'Nouveau sondage', 'body' => $title,
            'link' => '/espace-adherents?tab=polls&open=' . $id, 'icon' => 'bell', 'priority' => 'normal',
            'data' => ['pollId' => $id],
        ]);
    } catch (Throwable $e) {
        error_log('[polls] notify: ' . $e->getMessage());
    }
}

function polls_delete(string $id): void
{
    $n = (int)db()->query('SELECT COUNT(*) FROM poll_voters WHERE poll_id = ' . db()->quote($id))->fetchColumn();
    if ($n > 0) json_error('has_votes', 'Des réponses existent : clôturez le sondage plutôt que de le supprimer.', 409);
    db()->prepare('DELETE FROM polls WHERE id = ?')->execute([$id]);
    polls_admin_list();
}
