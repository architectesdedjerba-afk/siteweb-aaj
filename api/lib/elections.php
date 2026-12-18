<?php
declare(strict_types=1);

/**
 * Élections de l'association (bureau, comité…).
 *
 * Tables (créées à la demande) :
 *   elections            une élection : calendrier, postes, mode, quorum
 *   election_candidates  candidatures (en attente / recevable / refusée / retirée)
 *   election_voters      liste électorale figée à l'ouverture du vote + émargement
 *                        (a voté : oui/non, en ligne ou en salle) — jamais le choix
 *   election_ballots     bulletins anonymes : identifiant aléatoire, aucun lien
 *                        avec l'électeur, aucune date (l'ordre ne révèle rien)
 *   election_claims      réclamations sur la liste électorale
 *   election_notices     notifications automatiques déjà envoyées
 *
 * Calendrier (UTC en base) : candidatures → campagne → vote → dépouillement →
 * publication (manuelle, ou automatique à results_at).
 */

const ELECTION_NON_MEMBER_ROLES = ['super-admin', 'agent-administration', 'partner'];
const ELECTION_MODES = ['online', 'hall', 'mixed'];
const ELECTION_QUORUM_RULES = ['half', 'third', 'twoThirds', 'none'];

function elections_ensure_tables(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    if (table_exists('election_notices')) return;
    $pdo = db();
    $opts = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    $pdo->exec("CREATE TABLE IF NOT EXISTS elections (
        id               VARCHAR(32)  NOT NULL PRIMARY KEY,
        title            VARCHAR(200) NOT NULL,
        description      TEXT         NULL,
        status           VARCHAR(16)  NOT NULL DEFAULT 'draft',
        mode             VARCHAR(16)  NOT NULL DEFAULT 'online',
        quorum_rule      VARCHAR(16)  NOT NULL DEFAULT 'half',
        reference_date   DATE         NULL,
        candidacy_start  DATETIME     NULL,
        candidacy_end    DATETIME     NULL,
        voting_start     DATETIME     NOT NULL,
        voting_end       DATETIME     NOT NULL,
        results_at       DATETIME     NULL,
        positions        JSON         NOT NULL,
        voter_adds       JSON         NULL,
        voter_removes    JSON         NULL,
        paper_tally      JSON         NULL,
        voters_frozen_at DATETIME     NULL,
        published_at     DATETIME     NULL,
        parent_id        VARCHAR(32)  NULL,
        round            TINYINT      NOT NULL DEFAULT 1,
        created_by       VARCHAR(64)  NULL,
        created_at       DATETIME     NOT NULL,
        updated_at       DATETIME     NOT NULL,
        KEY idx_elections_status (status)
    ) $opts");
    $pdo->exec("CREATE TABLE IF NOT EXISTS election_candidates (
        id           INT AUTO_INCREMENT PRIMARY KEY,
        election_id  VARCHAR(32)  NOT NULL,
        uid          VARCHAR(64)  NOT NULL,
        position_id  VARCHAR(32)  NOT NULL,
        statement    TEXT         NULL,
        status       VARCHAR(16)  NOT NULL DEFAULT 'pending',
        review_note  VARCHAR(500) NULL,
        created_at   DATETIME     NOT NULL,
        reviewed_at  DATETIME     NULL,
        reviewed_by  VARCHAR(200) NULL,
        KEY idx_ec_election (election_id, position_id)
    ) $opts");
    $pdo->exec("CREATE TABLE IF NOT EXISTS election_voters (
        election_id VARCHAR(32)  NOT NULL,
        uid         VARCHAR(64)  NOT NULL,
        voted_at    DATETIME     NULL,
        channel     VARCHAR(8)   NULL,
        signed_by   VARCHAR(200) NULL,
        PRIMARY KEY (election_id, uid)
    ) $opts");
    $pdo->exec("CREATE TABLE IF NOT EXISTS election_ballots (
        id           CHAR(32)    NOT NULL PRIMARY KEY,
        election_id  VARCHAR(32) NOT NULL,
        choices      JSON        NOT NULL,
        receipt_hash CHAR(64)    NOT NULL,
        KEY idx_eb_election (election_id),
        KEY idx_eb_receipt (receipt_hash)
    ) $opts");
    $pdo->exec("CREATE TABLE IF NOT EXISTS election_claims (
        id          INT AUTO_INCREMENT PRIMARY KEY,
        election_id VARCHAR(32)  NOT NULL,
        uid         VARCHAR(64)  NOT NULL,
        message     TEXT         NOT NULL,
        status      VARCHAR(16)  NOT NULL DEFAULT 'open',
        response    VARCHAR(1000) NULL,
        created_at  DATETIME     NOT NULL,
        resolved_at DATETIME     NULL,
        KEY idx_ecl_election (election_id)
    ) $opts");
    $pdo->exec("CREATE TABLE IF NOT EXISTS election_notices (
        election_id VARCHAR(32) NOT NULL,
        kind        VARCHAR(32) NOT NULL,
        sent_at     DATETIME    NOT NULL,
        PRIMARY KEY (election_id, kind)
    ) $opts");
}

function election_ts(?string $dt): ?int
{
    if ($dt === null || $dt === '') return null;
    $t = strtotime($dt . ' UTC');
    return $t === false ? null : $t;
}

function election_iso(?string $dt): ?string
{
    $t = election_ts($dt);
    return $t === null ? null : gmdate('c', $t);
}

function election_json(?string $v, $default = [])
{
    if ($v === null || $v === '') return $default;
    $d = json_decode($v, true);
    return $d === null ? $default : $d;
}

function election_can_manage(array $u): bool
{
    return is_admin($u) || user_has_permission($u, 'elections_manage');
}

function election_managers(): array
{
    $out = [];
    foreach (db()->query("SELECT * FROM users WHERE status = 'active' AND role <> 'member'")->fetchAll() as $row) {
        if (election_can_manage($row)) $out[] = (string)$row['uid'];
    }
    return $out;
}

/** Charge une élection ; publie automatiquement les résultats à results_at. */
function election_load(string $id): ?array
{
    elections_ensure_tables();
    $stmt = db()->prepare('SELECT * FROM elections WHERE id = ? LIMIT 1');
    $stmt->execute([$id]);
    $e = $stmt->fetch();
    if (!$e) return null;
    if ($e['status'] === 'open' && empty($e['published_at']) && !empty($e['results_at'])
        && time() >= (int)election_ts($e['results_at']) && time() > (int)election_ts($e['voting_end'])) {
        election_publish($e);
        $stmt->execute([$id]);
        $e = $stmt->fetch();
    }
    return $e;
}

function election_phase(array $e, ?int $now = null): string
{
    $now = $now ?? time();
    if ($e['status'] === 'draft') return 'draft';
    if ($e['status'] === 'cancelled') return 'cancelled';
    if (!empty($e['published_at'])) return 'published';
    $cs = election_ts($e['candidacy_start']);
    $ce = election_ts($e['candidacy_end']);
    $vs = (int)election_ts($e['voting_start']);
    $ve = (int)election_ts($e['voting_end']);
    if ($cs !== null && $now < $cs) return 'upcoming';
    if ($cs !== null && $ce !== null && $now <= $ce) return 'candidacy';
    if ($now < $vs) return $cs === null ? 'upcoming' : 'campaign';
    if ($now <= $ve) return 'voting';
    return 'counting';
}

function election_quorum(string $rule, int $n): int
{
    switch ($rule) {
        case 'third':     return (int)ceil($n / 3);
        case 'twoThirds': return (int)ceil(2 * $n / 3);
        case 'none':      return 0;
        default:          return intdiv($n, 2) + 1;
    }
}

/** Année de cotisation qui ouvre le droit de vote. */
function election_reference_ts(array $e): int
{
    return election_ts($e['reference_date'] ? $e['reference_date'] . ' 00:00:00' : null)
        ?? (int)election_ts($e['voting_start']);
}

/** À jour de cotisation à la date de référence (délai de grâce jusqu'au 31 mars). */
function election_member_up_to_date(array $row, int $refTs): bool
{
    if (($row['status'] ?? '') !== 'active') return false;
    if (in_array((string)($row['role'] ?? ''), ELECTION_NON_MEMBER_ROLES, true)) return false;
    $y = (int)gmdate('Y', $refTs);
    $cot = member_cotisations_of($row);
    if (!empty($cot[(string)$y]['paid'])) return true;
    return (int)gmdate('n', $refTs) <= 3 && !empty($cot[(string)($y - 1)]['paid']);
}

/** uid => ligne utilisateur des électeurs (liste figée, sinon calculée). */
function election_voter_rows(array $e): array
{
    $pdo = db();
    if (!empty($e['voters_frozen_at'])) {
        $stmt = $pdo->prepare(
            'SELECT u.uid, u.display_name, u.first_name, u.last_name, u.email, u.category, u.license_number,
                    v.voted_at, v.channel, v.signed_by
               FROM election_voters v JOIN users u ON u.uid = v.uid
              WHERE v.election_id = ?'
        );
        $stmt->execute([$e['id']]);
        $out = [];
        foreach ($stmt->fetchAll() as $r) $out[(string)$r['uid']] = $r;
        return $out;
    }
    $ref = election_reference_ts($e);
    $adds = array_map('strval', (array)election_json($e['voter_adds']));
    $removes = array_map('strval', (array)election_json($e['voter_removes']));
    $out = [];
    foreach ($pdo->query("SELECT * FROM users WHERE status = 'active'")->fetchAll() as $r) {
        $uid = (string)$r['uid'];
        if (in_array($uid, $removes, true)) continue;
        if (!election_member_up_to_date($r, $ref) && !in_array($uid, $adds, true)) continue;
        if (in_array((string)$r['role'], ELECTION_NON_MEMBER_ROLES, true)) continue;
        $r['voted_at'] = null;
        $r['channel'] = null;
        $r['signed_by'] = null;
        $out[$uid] = $r;
    }
    return $out;
}

/** Fige la liste électorale dès l'ouverture du vote. */
function election_freeze_if_needed(array &$e): void
{
    if (!empty($e['voters_frozen_at']) || $e['status'] !== 'open') return;
    if (time() < (int)election_ts($e['voting_start'])) return;
    $pdo = db();
    $lock = $pdo->query("SELECT GET_LOCK('aaj_election_freeze', 5)")->fetchColumn();
    if ((int)$lock !== 1) return;
    try {
        $stmt = $pdo->prepare('SELECT voters_frozen_at FROM elections WHERE id = ?');
        $stmt->execute([$e['id']]);
        $frozen = $stmt->fetchColumn();
        if (!$frozen) {
            $ins = $pdo->prepare('INSERT IGNORE INTO election_voters (election_id, uid) VALUES (?, ?)');
            foreach (array_keys(election_voter_rows($e)) as $uid) $ins->execute([$e['id'], $uid]);
            $frozen = gmdate('Y-m-d H:i:s');
            $pdo->prepare('UPDATE elections SET voters_frozen_at = ? WHERE id = ?')->execute([$frozen, $e['id']]);
        }
        $e['voters_frozen_at'] = $frozen;
    } finally {
        $pdo->query("SELECT RELEASE_LOCK('aaj_election_freeze')");
    }
}

function election_candidates(string $electionId, ?array $statuses = null): array
{
    $sql = 'SELECT c.*, u.display_name, u.category, u.license_number, u.photo_url
              FROM election_candidates c JOIN users u ON u.uid = c.uid
             WHERE c.election_id = ?';
    $params = [$electionId];
    if ($statuses) {
        $sql .= ' AND c.status IN (' . implode(',', array_fill(0, count($statuses), '?')) . ')';
        $params = array_merge($params, $statuses);
    }
    $sql .= ' ORDER BY c.position_id, u.display_name';
    $stmt = db()->prepare($sql);
    $stmt->execute($params);
    $out = [];
    foreach ($stmt->fetchAll() as $r) {
        $out[] = [
            'id'            => (int)$r['id'],
            'uid'           => $r['uid'],
            'positionId'    => $r['position_id'],
            'name'          => $r['display_name'],
            'category'      => $r['category'],
            'licenseNumber' => $r['license_number'],
            'photoUrl'      => $r['photo_url'] ?: null,
            'statement'     => $r['statement'],
            'status'        => $r['status'],
            'reviewNote'    => $r['review_note'],
            'createdAt'     => election_iso($r['created_at']),
            'reviewedBy'    => $r['reviewed_by'],
        ];
    }
    return $out;
}

/** Résultats : bulletins en ligne + saisie des votes papier. */
function election_results(array $e): array
{
    $positions = (array)election_json($e['positions']);
    $cands = election_candidates((string)$e['id'], ['accepted']);
    $paper = (array)election_json($e['paper_tally']);

    $stmt = db()->prepare('SELECT choices FROM election_ballots WHERE election_id = ?');
    $stmt->execute([$e['id']]);
    $online = [];
    $blankOnline = [];
    $ballots = 0;
    foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $raw) {
        $ballots++;
        $choices = (array)json_decode((string)$raw, true);
        foreach ($positions as $p) {
            $pid = (string)$p['id'];
            $sel = (array)($choices[$pid] ?? []);
            if (!$sel) { $blankOnline[$pid] = ($blankOnline[$pid] ?? 0) + 1; continue; }
            foreach ($sel as $cid) $online[$pid][(string)$cid] = ($online[$pid][(string)$cid] ?? 0) + 1;
        }
    }

    $stmt = db()->prepare(
        "SELECT COUNT(*) AS n, SUM(voted_at IS NOT NULL) AS voted,
                SUM(channel = 'online') AS online, SUM(channel = 'hall') AS hall
           FROM election_voters WHERE election_id = ?"
    );
    $stmt->execute([$e['id']]);
    $t = $stmt->fetch() ?: [];
    $registered = !empty($e['voters_frozen_at']) ? (int)$t['n'] : count(election_voter_rows($e));
    $voted = (int)($t['voted'] ?? 0);
    $quorum = election_quorum((string)$e['quorum_rule'], $registered);

    $out = [];
    foreach ($positions as $p) {
        $pid = (string)$p['id'];
        $seats = max(1, (int)($p['seats'] ?? 1));
        $pp = is_array($paper[$pid] ?? null) ? $paper[$pid] : [];
        $rows = [];
        foreach ($cands as $c) {
            if ($c['positionId'] !== $pid) continue;
            $o = (int)($online[$pid][(string)$c['id']] ?? 0);
            $h = (int)($pp['candidates'][(string)$c['id']] ?? 0);
            $rows[] = ['candidateId' => $c['id'], 'uid' => $c['uid'], 'name' => $c['name'],
                       'online' => $o, 'paper' => $h, 'votes' => $o + $h, 'elected' => false, 'tie' => false];
        }
        usort($rows, fn($a, $b) => $b['votes'] <=> $a['votes'] ?: strcmp((string)$a['name'], (string)$b['name']));
        $tie = false;
        if (count($rows) <= $seats) {
            foreach ($rows as &$r) $r['elected'] = $r['votes'] > 0 || $e['mode'] === 'hall';
            unset($r);
        } else {
            $boundary = $rows[$seats - 1]['votes'];
            $next = $rows[$seats]['votes'];
            foreach ($rows as $i => &$r) {
                if ($boundary === $next && $r['votes'] === $boundary) { $r['tie'] = true; $tie = true; }
                elseif ($i < $seats && $r['votes'] > 0) $r['elected'] = true;
            }
            unset($r);
        }
        $out[] = [
            'positionId' => $pid,
            'label'      => (string)($p['label'] ?? ''),
            'seats'      => $seats,
            'candidates' => $rows,
            'blank'      => (int)($blankOnline[$pid] ?? 0) + (int)($pp['blank'] ?? 0),
            'null'       => (int)($pp['null'] ?? 0),
            'tie'        => $tie,
        ];
    }
    return [
        'registered'  => $registered,
        'voted'       => $voted,
        'votedOnline' => (int)($t['online'] ?? 0),
        'votedHall'   => (int)($t['hall'] ?? 0),
        'ballots'     => $ballots,
        'quorum'      => $quorum,
        'quorumReached' => $voted >= $quorum,
        'positions'   => $out,
    ];
}

function election_publish(array $e): void
{
    db()->prepare('UPDATE elections SET published_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP() WHERE id = ? AND published_at IS NULL')
        ->execute([$e['id']]);
}

/* ------------------------------------------------------------------------
 * Notifications automatiques (appelées à chaque requête API, très légères
 * hors des moments clés) : ouverture des candidatures, ouverture du vote,
 * dernier jour de vote, publication des résultats.
 * --------------------------------------------------------------------- */

function run_election_notices(): void
{
    try {
        if (!table_exists('election_notices')) return;
        $rows = db()->query(
            "SELECT * FROM elections WHERE status = 'open'
              AND (published_at IS NULL OR published_at > (UTC_TIMESTAMP() - INTERVAL 3 DAY))"
        )->fetchAll();
    } catch (Throwable $e) {
        return;
    }
    $now = time();
    foreach ($rows as $e) {
        if (!empty($e['results_at']) && empty($e['published_at'])) $e = election_load((string)$e['id']) ?? $e;
        $phase = election_phase($e, $now);
        $ve = (int)election_ts($e['voting_end']);
        $vs = (int)election_ts($e['voting_start']);
        $kinds = [];
        if ($phase === 'candidacy') $kinds[] = 'candidacy_open';
        if ($phase === 'voting' && $e['mode'] !== 'hall') {
            $kinds[] = 'voting_open';
            if ($ve - $vs > 36 * 3600 && $ve - $now <= 24 * 3600) $kinds[] = 'voting_last_day';
        }
        if ($phase === 'published') $kinds[] = 'results';
        foreach ($kinds as $kind) election_send_notice($e, $kind);
    }
}

function election_send_notice(array $e, string $kind): void
{
    $pdo = db();
    $ins = $pdo->prepare('INSERT IGNORE INTO election_notices (election_id, kind, sent_at) VALUES (?, ?, UTC_TIMESTAMP())');
    $ins->execute([$e['id'], $kind]);
    if ($ins->rowCount() === 0) return;

    global $CONFIG;
    $site = rtrim((string)($CONFIG['site']['url'] ?? ''), '/');
    $link = '/espace-adherents?tab=elections&open=' . rawurlencode((string)$e['id']);
    $title = (string)$e['title'];
    $fmt = fn(?string $dt) => $dt ? (new DateTimeImmutable('@' . election_ts($dt)))
        ->setTimezone(new DateTimeZone('Africa/Tunis'))->format('d/m/Y à H\hi') : '';

    if ($kind === 'voting_open' || $kind === 'voting_last_day') {
        election_freeze_if_needed($e);
        $sql = 'SELECT u.uid, u.email, u.display_name, u.first_name FROM election_voters v JOIN users u ON u.uid = v.uid WHERE v.election_id = ?'
            . ($kind === 'voting_last_day' ? ' AND v.voted_at IS NULL' : '');
        $stmt = $pdo->prepare($sql);
        $stmt->execute([$e['id']]);
        $recipients = $stmt->fetchAll();
    } else {
        $recipients = [];
        foreach ($pdo->query("SELECT uid, email, display_name, first_name, role FROM users WHERE status = 'active'")->fetchAll() as $r) {
            if (!in_array((string)$r['role'], ELECTION_NON_MEMBER_ROLES, true)) $recipients[] = $r;
        }
    }

    switch ($kind) {
        case 'candidacy_open':
            $nt = "Élections : candidatures ouvertes";
            $body = "« $title » : déposez votre candidature avant le " . $fmt($e['candidacy_end']) . '.';
            break;
        case 'voting_open':
            $nt = 'Élections : le vote est ouvert';
            $body = "« $title » : votez en ligne jusqu'au " . $fmt($e['voting_end']) . '.';
            break;
        case 'voting_last_day':
            $nt = 'Élections : dernier jour pour voter';
            $body = "« $title » : le vote se termine le " . $fmt($e['voting_end']) . '.';
            break;
        default:
            $nt = 'Élections : résultats publiés';
            $body = "Les résultats de « $title » sont disponibles.";
    }
    $h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
    foreach ($recipients as $r) {
        create_notification((string)$r['uid'], [
            'type' => 'election', 'title' => $nt, 'body' => $body, 'link' => $link,
            'icon' => 'vote', 'priority' => $kind === 'results' ? 'normal' : 'high',
            'data' => ['electionId' => $e['id'], 'kind' => $kind],
        ]);
        $first = trim((string)($r['first_name'] ?? '')) ?: trim((string)($r['display_name'] ?? ''));
        $html = '<p>Bonjour ' . $h($first) . ',</p><p>' . $h($body) . '</p>'
            . ($site !== '' ? '<p><a href="' . $h($site . $link) . '">Accéder à l\'espace Élections</a></p>' : '')
            . "<p>L'équipe AAJ</p>";
        email_queue_add((string)($r['email'] ?? ''), $first, "AAJ — $nt", $html, 'election_' . $kind);
        if (($kind === 'voting_open' || $kind === 'voting_last_day') && function_exists('sms_notify_user')) {
            sms_notify_user((string)$r['uid'], 'AAJ - ' . $nt . ' : ' . $body . ($site !== '' ? ' ' . $site . '/espace-adherents?tab=elections' : ''), 'election_' . $kind);
        }
    }
    email_queue_schedule_flush();
}
