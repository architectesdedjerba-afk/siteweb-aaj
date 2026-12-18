<?php
declare(strict_types=1);

require_once __DIR__ . '/../lib/rate_limit.php';

/**
 * /api/elections
 *
 * Adhérent :
 *   GET    /elections                         élections visibles (+ archives)
 *   GET    /elections/{id}                    détail, candidats, ma situation, résultats publiés
 *   GET    /elections/{id}/voters             liste électorale (noms, catégories)
 *   POST   /elections/{id}/candidacies        {positionId, statement}
 *   DELETE /elections/{id}/candidacies/{cid}  retirer sa candidature
 *   POST   /elections/{id}/vote               {choices: {positionId: [candidateId]}}
 *   POST   /elections/{id}/receipt            {code}  vérifier que son bulletin est compté
 *   POST   /elections/{id}/claims             {message}  réclamation sur la liste
 *
 * Gestion (elections_manage ou admin) :
 *   POST   /elections                         créer
 *   PUT    /elections/{id}                    modifier
 *   DELETE /elections/{id}                    supprimer (brouillon sans vote)
 *   GET    /elections/{id}/admin              tout : candidatures, liste, émargement, résultats
 *   POST   /elections/{id}/candidacies/{cid}/review  {status, note}
 *   POST   /elections/{id}/sign               {uid, undo?}  émargement en salle
 *   PUT    /elections/{id}/voters             {add?: uid[], remove?: uid[]}
 *   PUT    /elections/{id}/paper              {tally}  votes papier
 *   POST   /elections/{id}/publish
 *   POST   /elections/{id}/second-round       {votingStart, votingEnd}
 *   POST   /elections/{id}/claims/{cid}/resolve  {response}
 */

function handle_elections(string $method, array $rest): void
{
    $u = require_auth();
    if (is_partner_account($u)) json_error('forbidden', 'Réservé aux adhérents.', 403);
    elections_ensure_tables();
    $id = (string)($rest[0] ?? '');
    $sub = (string)($rest[1] ?? '');
    $manage = election_can_manage($u);

    if ($id === '') {
        if ($method === 'GET') { elections_list($u, $manage); return; }
        if ($method === 'POST' && $manage) { elections_save($u, null); return; }
        json_error('forbidden', 'Accès refusé.', 403);
    }

    $e = election_load($id);
    if (!$e || ($e['status'] === 'draft' && !$manage)) json_error('not_found', 'Élection introuvable.', 404);
    election_freeze_if_needed($e);

    // ---- Adhérent
    if ($sub === '' && $method === 'GET') { election_detail($u, $e, $manage); return; }
    if ($sub === 'voters' && $method === 'GET' && !isset($rest[2])) { election_voters_public($e); return; }
    if ($sub === 'candidacies' && $method === 'POST' && !isset($rest[2])) { election_apply($u, $e); return; }
    if ($sub === 'candidacies' && $method === 'DELETE' && isset($rest[2])) { election_withdraw($u, $e, (int)$rest[2]); return; }
    if ($sub === 'vote' && $method === 'POST') { election_vote($u, $e); return; }
    if ($sub === 'receipt' && $method === 'POST') { election_check_receipt($e); return; }
    if ($sub === 'claims' && $method === 'POST' && !isset($rest[2])) { election_claim($u, $e); return; }

    // ---- Gestion
    if (!$manage) json_error('forbidden', 'Permission requise : elections_manage', 403);
    if ($sub === '' && $method === 'PUT') { elections_save($u, $e); return; }
    if ($sub === '' && $method === 'DELETE') { election_delete($e); return; }
    if ($sub === 'admin' && $method === 'GET') { election_admin_view($e); return; }
    if ($sub === 'candidacies' && isset($rest[2], $rest[3]) && $rest[3] === 'review' && $method === 'POST') {
        election_review($u, $e, (int)$rest[2]); return;
    }
    if ($sub === 'sign' && $method === 'POST') { election_sign($u, $e); return; }
    if ($sub === 'voters' && $method === 'PUT') { election_voters_edit($e); return; }
    if ($sub === 'paper' && $method === 'PUT') { election_paper($e); return; }
    if ($sub === 'publish' && $method === 'POST') { election_publish_now($e); return; }
    if ($sub === 'second-round' && $method === 'POST') { election_second_round($u, $e); return; }
    if ($sub === 'claims' && isset($rest[2], $rest[3]) && $rest[3] === 'resolve' && $method === 'POST') {
        election_resolve_claim($e, (int)$rest[2]); return;
    }
    json_error('not_found', 'Endpoint elections inconnu.', 404);
}

/* ================================================================ vues */

function election_view(array $e): array
{
    return [
        'id'             => $e['id'],
        'title'          => $e['title'],
        'description'    => $e['description'],
        'status'         => $e['status'],
        'phase'          => election_phase($e),
        'mode'           => $e['mode'],
        'quorumRule'     => $e['quorum_rule'],
        'referenceDate'  => $e['reference_date'],
        'candidacyStart' => election_iso($e['candidacy_start']),
        'candidacyEnd'   => election_iso($e['candidacy_end']),
        'votingStart'    => election_iso($e['voting_start']),
        'votingEnd'      => election_iso($e['voting_end']),
        'resultsAt'      => election_iso($e['results_at']),
        'positions'      => election_json($e['positions']),
        'votersFrozen'   => !empty($e['voters_frozen_at']),
        'publishedAt'    => election_iso($e['published_at']),
        'parentId'       => $e['parent_id'],
        'round'          => (int)$e['round'],
        'createdAt'      => election_iso($e['created_at']),
    ];
}

/** Situation de l'adhérent : électeur ? a voté ? ses candidatures. */
function election_me(array $u, array $e): array
{
    $uid = (string)$u['uid'];
    if (!empty($e['voters_frozen_at'])) {
        $stmt = db()->prepare('SELECT voted_at, channel FROM election_voters WHERE election_id = ? AND uid = ?');
        $stmt->execute([$e['id'], $uid]);
        $v = $stmt->fetch();
        $onList = (bool)$v;
        $voted = $v && !empty($v['voted_at']);
        $channel = $v ? $v['channel'] : null;
    } else {
        $onList = isset(election_voter_rows($e)[$uid]);
        $voted = false;
        $channel = null;
    }
    $mine = array_values(array_filter(
        election_candidates((string)$e['id']),
        fn($c) => $c['uid'] === $uid
    ));
    return [
        'onList'      => $onList,
        'canApply'    => election_member_up_to_date($u, time()),
        'voted'       => $voted,
        'channel'     => $channel,
        'candidacies' => $mine,
    ];
}

function elections_list(array $u, bool $manage): void
{
    $sql = 'SELECT * FROM elections' . ($manage ? '' : " WHERE status <> 'draft'") . ' ORDER BY voting_start DESC';
    $items = [];
    foreach (db()->query($sql)->fetchAll() as $e) {
        if (!empty($e['results_at']) && empty($e['published_at'])) $e = election_load((string)$e['id']) ?? $e;
        $v = election_view($e);
        if ($e['status'] === 'open' && in_array($v['phase'], ['voting', 'counting', 'published'], true)) {
            election_freeze_if_needed($e);
        }
        $v['me'] = election_me($u, $e);
        $items[] = $v;
    }
    json_response(['items' => $items]);
}

function election_detail(array $u, array $e, bool $manage): void
{
    $v = election_view($e);
    $phase = $v['phase'];
    $v['me'] = election_me($u, $e);
    $v['candidates'] = in_array($phase, ['upcoming', 'draft'], true)
        ? []
        : array_map(function ($c) {
            unset($c['reviewNote'], $c['reviewedBy']);
            return $c;
        }, election_candidates((string)$e['id'], ['accepted']));
    if ($phase === 'published') $v['results'] = election_results($e);
    if (in_array($phase, ['voting', 'counting'], true)) {
        $r = election_results($e);
        $v['turnout'] = ['registered' => $r['registered'], 'voted' => $r['voted'], 'quorum' => $r['quorum']];
    }
    $stmt = db()->prepare('SELECT id, message, status, response, created_at FROM election_claims WHERE election_id = ? AND uid = ? ORDER BY id DESC');
    $stmt->execute([$e['id'], $u['uid']]);
    $v['myClaims'] = array_map(fn($c) => [
        'id' => (int)$c['id'], 'message' => $c['message'], 'status' => $c['status'],
        'response' => $c['response'], 'createdAt' => election_iso($c['created_at']),
    ], $stmt->fetchAll());
    json_response(['item' => $v]);
}

function election_voters_public(array $e): void
{
    $items = [];
    foreach (election_voter_rows($e) as $r) {
        $items[] = ['name' => trim((string)$r['display_name']), 'category' => (string)($r['category'] ?? '')];
    }
    usort($items, fn($a, $b) => strcoll($a['name'], $b['name']));
    json_response(['items' => $items]);
}

/* ========================================================== candidatures */

function election_apply(array $u, array $e): void
{
    if (election_phase($e) !== 'candidacy') json_error('closed', 'Les candidatures ne sont pas ouvertes.', 400);
    if (!election_member_up_to_date($u, time())) {
        json_error('not_eligible', 'Seuls les adhérents à jour de cotisation peuvent se porter candidats.', 403);
    }
    $p = read_json_body();
    $pid = (string)($p['positionId'] ?? '');
    $ids = array_map(fn($x) => (string)$x['id'], (array)election_json($e['positions']));
    if (!in_array($pid, $ids, true)) json_error('invalid_input', 'Poste inconnu.', 400);
    $statement = trim(mb_substr((string)($p['statement'] ?? ''), 0, 5000));
    if (mb_strlen($statement) < 20) json_error('invalid_input', 'Présentez-vous en quelques lignes (20 caractères au moins).', 400);
    $stmt = db()->prepare("SELECT id FROM election_candidates WHERE election_id = ? AND uid = ? AND position_id = ? AND status IN ('pending','accepted')");
    $stmt->execute([$e['id'], $u['uid'], $pid]);
    if ($stmt->fetch()) json_error('duplicate', 'Vous êtes déjà candidat(e) à ce poste.', 400);
    db()->prepare('INSERT INTO election_candidates (election_id, uid, position_id, statement, status, created_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())')
        ->execute([$e['id'], $u['uid'], $pid, $statement, 'pending']);
    $name = (string)($u['display_name'] ?? '');
    foreach (election_managers() as $m) {
        create_notification($m, [
            'type' => 'election', 'title' => 'Nouvelle candidature',
            'body' => "$name — « {$e['title']} »", 'link' => '/espace-adherents?tab=admin-elections&open=' . rawurlencode((string)$e['id']),
            'icon' => 'vote', 'data' => ['electionId' => $e['id']],
        ]);
    }
    json_response(['ok' => true], 201);
}

function election_withdraw(array $u, array $e, int $cid): void
{
    if (election_phase($e) !== 'candidacy') json_error('closed', 'Les candidatures sont closes.', 400);
    $stmt = db()->prepare("UPDATE election_candidates SET status = 'withdrawn' WHERE id = ? AND election_id = ? AND uid = ? AND status IN ('pending','accepted')");
    $stmt->execute([$cid, $e['id'], $u['uid']]);
    json_response(['ok' => $stmt->rowCount() > 0]);
}

function election_review(array $admin, array $e, int $cid): void
{
    $p = read_json_body();
    $status = (string)($p['status'] ?? '');
    if (!in_array($status, ['accepted', 'rejected', 'pending'], true)) json_error('invalid_input', 'Statut invalide.', 400);
    if (in_array(election_phase($e), ['voting', 'counting', 'published'], true)) {
        json_error('locked', 'Le vote a commencé : les candidatures ne peuvent plus être modifiées.', 400);
    }
    $note = trim(mb_substr((string)($p['note'] ?? ''), 0, 500));
    $stmt = db()->prepare('SELECT uid FROM election_candidates WHERE id = ? AND election_id = ?');
    $stmt->execute([$cid, $e['id']]);
    $uid = $stmt->fetchColumn();
    if (!$uid) json_error('not_found', 'Candidature introuvable.', 404);
    db()->prepare('UPDATE election_candidates SET status = ?, review_note = ?, reviewed_at = UTC_TIMESTAMP(), reviewed_by = ? WHERE id = ?')
        ->execute([$status, $note ?: null, (string)($admin['display_name'] ?? ''), $cid]);
    if ($status !== 'pending') {
        create_notification((string)$uid, [
            'type' => 'election',
            'title' => $status === 'accepted' ? 'Candidature déclarée recevable' : 'Candidature non retenue',
            'body' => "« {$e['title']} »" . ($note ? " — $note" : ''),
            'link' => '/espace-adherents?tab=elections&open=' . rawurlencode((string)$e['id']),
            'icon' => 'vote', 'priority' => 'high', 'data' => ['electionId' => $e['id']],
        ]);
    }
    json_response(['ok' => true]);
}

/* ================================================================== vote */

function election_vote(array $u, array $e): void
{
    if (election_phase($e) !== 'voting') json_error('closed', "Le vote n'est pas ouvert.", 400);
    if ($e['mode'] === 'hall') json_error('hall_only', 'Ce scrutin se tient uniquement en salle.', 400);
    $p = read_json_body();
    $choices = is_array($p['choices'] ?? null) ? $p['choices'] : [];

    $accepted = [];
    foreach (election_candidates((string)$e['id'], ['accepted']) as $c) $accepted[$c['positionId']][] = (string)$c['id'];
    $clean = [];
    foreach ((array)election_json($e['positions']) as $pos) {
        $pid = (string)$pos['id'];
        $sel = array_values(array_unique(array_map('strval', (array)($choices[$pid] ?? []))));
        if (count($sel) > max(1, (int)($pos['seats'] ?? 1))) json_error('invalid_input', "Trop de choix pour « {$pos['label']} ».", 400);
        foreach ($sel as $cid) {
            if (!in_array($cid, $accepted[$pid] ?? [], true)) json_error('invalid_input', 'Candidat invalide.', 400);
        }
        $clean[$pid] = array_map('intval', $sel);
    }

    $pdo = db();
    $code = strtoupper(substr(bin2hex(random_bytes(5)), 0, 5) . '-' . substr(bin2hex(random_bytes(5)), 0, 5));
    $pdo->beginTransaction();
    try {
        $stmt = $pdo->prepare('SELECT voted_at FROM election_voters WHERE election_id = ? AND uid = ? FOR UPDATE');
        $stmt->execute([$e['id'], $u['uid']]);
        $row = $stmt->fetch();
        if (!$row) { $pdo->rollBack(); json_error('not_on_list', "Vous n'êtes pas inscrit(e) sur la liste électorale.", 403); }
        if (!empty($row['voted_at'])) { $pdo->rollBack(); json_error('already_voted', 'Vous avez déjà voté.', 400); }
        $pdo->prepare('INSERT INTO election_ballots (id, election_id, choices, receipt_hash) VALUES (?, ?, ?, ?)')
            ->execute([bin2hex(random_bytes(16)), $e['id'], json_encode((object)$clean), hash('sha256', $e['id'] . '|' . $code)]);
        $pdo->prepare("UPDATE election_voters SET voted_at = UTC_TIMESTAMP(), channel = 'online' WHERE election_id = ? AND uid = ?")
            ->execute([$e['id'], $u['uid']]);
        $pdo->commit();
    } catch (Throwable $ex) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $ex;
    }
    json_response(['ok' => true, 'receipt' => $code]);
}

function election_check_receipt(array $e): void
{
    $p = read_json_body();
    $code = strtoupper(trim((string)($p['code'] ?? '')));
    rate_limit_check('election_receipt', rate_limit_client_ip(), 30, 600, 'Trop de vérifications : réessayez plus tard.');
    rate_limit_record('election_receipt', rate_limit_client_ip());
    $stmt = db()->prepare('SELECT 1 FROM election_ballots WHERE election_id = ? AND receipt_hash = ? LIMIT 1');
    $stmt->execute([$e['id'], hash('sha256', $e['id'] . '|' . $code)]);
    json_response(['counted' => (bool)$stmt->fetchColumn()]);
}

function election_claim(array $u, array $e): void
{
    if (in_array(election_phase($e), ['counting', 'published', 'cancelled'], true)) json_error('closed', 'Le scrutin est clos.', 400);
    $msg = trim(mb_substr((string)(read_json_body()['message'] ?? ''), 0, 2000));
    if (mb_strlen($msg) < 5) json_error('invalid_input', 'Décrivez votre réclamation.', 400);
    db()->prepare('INSERT INTO election_claims (election_id, uid, message, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP())')
        ->execute([$e['id'], $u['uid'], $msg]);
    $name = (string)($u['display_name'] ?? '');
    foreach (election_managers() as $m) {
        create_notification($m, [
            'type' => 'election', 'title' => 'Réclamation sur la liste électorale',
            'body' => "$name — « {$e['title']} »", 'link' => '/espace-adherents?tab=admin-elections&open=' . rawurlencode((string)$e['id']),
            'icon' => 'vote', 'priority' => 'high', 'data' => ['electionId' => $e['id']],
        ]);
    }
    json_response(['ok' => true], 201);
}

/* =============================================================== gestion */

function elections_parse_dt($v, bool $required, string $label): ?string
{
    $s = trim((string)($v ?? ''));
    if ($s === '') {
        if ($required) json_error('invalid_input', "$label requis.", 400);
        return null;
    }
    $t = strtotime($s);
    if ($t === false) json_error('invalid_input', "$label invalide.", 400);
    return gmdate('Y-m-d H:i:s', $t);
}

function elections_save(array $u, ?array $e): void
{
    $p = read_json_body();
    $title = trim(mb_substr((string)($p['title'] ?? ($e['title'] ?? '')), 0, 200));
    if ($title === '') json_error('invalid_input', 'Intitulé requis.', 400);
    $mode = (string)($p['mode'] ?? ($e['mode'] ?? 'online'));
    if (!in_array($mode, ELECTION_MODES, true)) json_error('invalid_input', 'Mode invalide.', 400);
    $quorum = (string)($p['quorumRule'] ?? ($e['quorum_rule'] ?? 'half'));
    if (!in_array($quorum, ELECTION_QUORUM_RULES, true)) json_error('invalid_input', 'Quorum invalide.', 400);
    $status = (string)($p['status'] ?? ($e['status'] ?? 'draft'));
    if (!in_array($status, ['draft', 'open', 'cancelled'], true)) json_error('invalid_input', 'Statut invalide.', 400);

    $cs = elections_parse_dt($p['candidacyStart'] ?? null, false, 'Début des candidatures');
    $ce = elections_parse_dt($p['candidacyEnd'] ?? null, false, 'Fin des candidatures');
    $vs = elections_parse_dt($p['votingStart'] ?? null, true, 'Ouverture du vote');
    $ve = elections_parse_dt($p['votingEnd'] ?? null, true, 'Clôture du vote');
    $ra = elections_parse_dt($p['resultsAt'] ?? null, false, 'Publication des résultats');
    if (($cs === null) !== ($ce === null)) json_error('invalid_input', 'Renseignez le début et la fin des candidatures.', 400);
    if ($cs !== null && !($cs < $ce && $ce <= $vs)) json_error('invalid_input', 'Les candidatures doivent se terminer avant l\'ouverture du vote.', 400);
    if (!($vs < $ve)) json_error('invalid_input', 'La clôture doit suivre l\'ouverture du vote.', 400);
    if ($ra !== null && $ra < $ve) json_error('invalid_input', 'La publication doit suivre la clôture du vote.', 400);
    $ref = trim((string)($p['referenceDate'] ?? ''));
    if ($ref !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $ref)) json_error('invalid_input', 'Date de référence invalide.', 400);

    $positions = [];
    foreach ((array)($p['positions'] ?? []) as $i => $pos) {
        $label = trim(mb_substr((string)($pos['label'] ?? ''), 0, 120));
        if ($label === '') continue;
        $pid = preg_replace('/[^a-z0-9_-]/i', '', (string)($pos['id'] ?? '')) ?: 'p' . substr(bin2hex(random_bytes(4)), 0, 6);
        $positions[] = ['id' => $pid, 'label' => $label, 'seats' => max(1, min(50, (int)($pos['seats'] ?? 1)))];
    }
    if (!$positions) json_error('invalid_input', 'Ajoutez au moins un poste à pourvoir.', 400);

    $pdo = db();
    if ($e) {
        $locked = in_array(election_phase($e), ['voting', 'counting', 'published'], true);
        if ($locked) {
            $old = array_map(fn($x) => $x['id'] . ':' . $x['seats'], (array)election_json($e['positions']));
            $new = array_map(fn($x) => $x['id'] . ':' . $x['seats'], $positions);
            if ($old !== $new) json_error('locked', 'Le vote a commencé : les postes ne peuvent plus être modifiés.', 400);
        }
        $pdo->prepare('UPDATE elections SET title=?, description=?, status=?, mode=?, quorum_rule=?, reference_date=?,
                candidacy_start=?, candidacy_end=?, voting_start=?, voting_end=?, results_at=?, positions=?, updated_at=UTC_TIMESTAMP()
                WHERE id=?')
            ->execute([$title, (string)($p['description'] ?? ''), $status, $mode, $quorum, $ref ?: null,
                $cs, $ce, $vs, $ve, $ra, json_encode($positions), $e['id']]);
        $id = (string)$e['id'];
    } else {
        $id = new_id(16);
        $pdo->prepare('INSERT INTO elections (id, title, description, status, mode, quorum_rule, reference_date,
                candidacy_start, candidacy_end, voting_start, voting_end, results_at, positions, created_by, created_at, updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())')
            ->execute([$id, $title, (string)($p['description'] ?? ''), $status, $mode, $quorum, $ref ?: null,
                $cs, $ce, $vs, $ve, $ra, json_encode($positions), (string)$u['uid']]);
    }
    json_response(['item' => election_view(election_load($id))], $e ? 200 : 201);
}

function election_delete(array $e): void
{
    $stmt = db()->prepare('SELECT COUNT(*) FROM election_ballots WHERE election_id = ?');
    $stmt->execute([$e['id']]);
    if ((int)$stmt->fetchColumn() > 0 || $e['status'] !== 'draft') {
        json_error('locked', 'Seul un brouillon sans vote peut être supprimé (sinon : annuler).', 400);
    }
    foreach (['election_candidates', 'election_voters', 'election_claims', 'election_notices'] as $t) {
        db()->prepare("DELETE FROM $t WHERE election_id = ?")->execute([$e['id']]);
    }
    db()->prepare('DELETE FROM elections WHERE id = ?')->execute([$e['id']]);
    json_response(['ok' => true]);
}

function election_admin_view(array $e): void
{
    $v = election_view($e);
    $v['voterAdds'] = election_json($e['voter_adds']);
    $v['voterRemoves'] = election_json($e['voter_removes']);
    $v['paperTally'] = election_json($e['paper_tally'], new stdClass());
    $v['candidates'] = election_candidates((string)$e['id']);
    $voters = [];
    foreach (election_voter_rows($e) as $uid => $r) {
        $voters[] = [
            'uid' => $uid, 'name' => trim((string)$r['display_name']), 'category' => (string)($r['category'] ?? ''),
            'licenseNumber' => (string)($r['license_number'] ?? ''), 'votedAt' => election_iso($r['voted_at']),
            'channel' => $r['channel'], 'signedBy' => $r['signed_by'],
        ];
    }
    usort($voters, fn($a, $b) => strcoll($a['name'], $b['name']));
    $v['voters'] = $voters;
    $stmt = db()->prepare('SELECT c.*, u.display_name FROM election_claims c LEFT JOIN users u ON u.uid = c.uid WHERE c.election_id = ? ORDER BY c.id DESC');
    $stmt->execute([$e['id']]);
    $v['claims'] = array_map(fn($c) => [
        'id' => (int)$c['id'], 'uid' => $c['uid'], 'name' => $c['display_name'], 'message' => $c['message'],
        'status' => $c['status'], 'response' => $c['response'], 'createdAt' => election_iso($c['created_at']),
    ], $stmt->fetchAll());
    $r = election_results($e);
    // Résultats détaillés seulement après la clôture du vote.
    if (!in_array($v['phase'], ['counting', 'published'], true)) {
        $r = ['registered' => $r['registered'], 'voted' => $r['voted'], 'votedOnline' => $r['votedOnline'],
              'votedHall' => $r['votedHall'], 'quorum' => $r['quorum'], 'quorumReached' => $r['quorumReached']];
    }
    $v['results'] = $r;
    json_response(['item' => $v]);
}

function election_sign(array $admin, array $e): void
{
    if ($e['mode'] === 'online') json_error('online_only', 'Ce scrutin se tient uniquement en ligne.', 400);
    if (election_phase($e) !== 'voting') json_error('closed', "L'émargement n'est possible que pendant le vote.", 400);
    $p = read_json_body();
    $uid = (string)($p['uid'] ?? '');
    $stmt = db()->prepare('SELECT voted_at, channel FROM election_voters WHERE election_id = ? AND uid = ?');
    $stmt->execute([$e['id'], $uid]);
    $row = $stmt->fetch();
    if (!$row) json_error('not_on_list', "Cet adhérent n'est pas sur la liste électorale.", 400);
    if (!empty($p['undo'])) {
        // Idempotent : un émargement déjà annulé (synchro hors ligne rejouée) n'est pas une erreur.
        if (empty($row['voted_at'])) { $r = election_results($e); json_response(['ok' => true, 'voted' => $r['voted'], 'registered' => $r['registered'], 'quorum' => $r['quorum']]); }
        if ($row['channel'] !== 'hall') json_error('invalid', "Pas d'émargement en salle à annuler.", 400);
        db()->prepare('UPDATE election_voters SET voted_at = NULL, channel = NULL, signed_by = NULL WHERE election_id = ? AND uid = ?')
            ->execute([$e['id'], $uid]);
    } else {
        if (!empty($row['voted_at']) && $row['channel'] === 'hall' && !empty($p['offline'])) {
            // Rejeu d'un émargement fait hors ligne : déjà enregistré, on confirme.
            $r = election_results($e);
            json_response(['ok' => true, 'already' => true, 'voted' => $r['voted'], 'registered' => $r['registered'], 'quorum' => $r['quorum']]);
        }
        if (!empty($row['voted_at'])) {
            json_error('already_voted', $row['channel'] === 'online' ? 'A déjà voté en ligne.' : 'Déjà émargé.', 400);
        }
        db()->prepare("UPDATE election_voters SET voted_at = UTC_TIMESTAMP(), channel = 'hall', signed_by = ? WHERE election_id = ? AND uid = ? AND voted_at IS NULL")
            ->execute([(string)($admin['display_name'] ?? ''), $e['id'], $uid]);
    }
    $r = election_results($e);
    json_response(['ok' => true, 'voted' => $r['voted'], 'registered' => $r['registered'], 'quorum' => $r['quorum']]);
}

function election_voters_edit(array $e): void
{
    $p = read_json_body();
    $add = array_values(array_filter(array_map('strval', (array)($p['add'] ?? []))));
    $remove = array_values(array_filter(array_map('strval', (array)($p['remove'] ?? []))));
    if (in_array(election_phase($e), ['counting', 'published'], true)) json_error('closed', 'Le scrutin est clos.', 400);
    $pdo = db();
    if (!empty($e['voters_frozen_at'])) {
        $ins = $pdo->prepare('INSERT IGNORE INTO election_voters (election_id, uid) VALUES (?, ?)');
        foreach ($add as $uid) $ins->execute([$e['id'], $uid]);
        $del = $pdo->prepare('DELETE FROM election_voters WHERE election_id = ? AND uid = ? AND voted_at IS NULL');
        foreach ($remove as $uid) $del->execute([$e['id'], $uid]);
    } else {
        $adds = array_map('strval', (array)election_json($e['voter_adds']));
        $removes = array_map('strval', (array)election_json($e['voter_removes']));
        foreach ($add as $uid) { $removes = array_values(array_diff($removes, [$uid])); if (!in_array($uid, $adds, true)) $adds[] = $uid; }
        foreach ($remove as $uid) { $adds = array_values(array_diff($adds, [$uid])); if (!in_array($uid, $removes, true)) $removes[] = $uid; }
        $pdo->prepare('UPDATE elections SET voter_adds = ?, voter_removes = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?')
            ->execute([json_encode(array_values($adds)), json_encode(array_values($removes)), $e['id']]);
    }
    json_response(['ok' => true]);
}

function election_paper($e): void
{
    if ($e['mode'] === 'online') json_error('online_only', 'Pas de vote papier pour ce scrutin.', 400);
    if (!in_array(election_phase($e), ['voting', 'counting'], true)) json_error('closed', 'Saisie possible pendant le vote ou le dépouillement.', 400);
    $tally = (array)(read_json_body()['tally'] ?? []);
    $clean = [];
    foreach ((array)election_json($e['positions']) as $pos) {
        $pid = (string)$pos['id'];
        $t = (array)($tally[$pid] ?? []);
        $cands = [];
        foreach ((array)($t['candidates'] ?? []) as $cid => $n) $cands[(string)(int)$cid] = max(0, (int)$n);
        $clean[$pid] = ['candidates' => (object)$cands, 'blank' => max(0, (int)($t['blank'] ?? 0)), 'null' => max(0, (int)($t['null'] ?? 0))];
    }
    db()->prepare('UPDATE elections SET paper_tally = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?')
        ->execute([json_encode($clean), $e['id']]);
    json_response(['ok' => true]);
}

function election_publish_now(array $e): void
{
    if (election_phase($e) !== 'counting') json_error('invalid', 'Publication possible après la clôture du vote.', 400);
    election_publish($e);
    $e = election_load((string)$e['id']);
    election_send_notice($e, 'results');
    json_response(['ok' => true]);
}

function election_second_round(array $u, array $e): void
{
    if (!in_array(election_phase($e), ['counting', 'published'], true)) json_error('invalid', 'Le premier tour doit être clos.', 400);
    $p = read_json_body();
    $vs = elections_parse_dt($p['votingStart'] ?? null, true, 'Ouverture du vote');
    $ve = elections_parse_dt($p['votingEnd'] ?? null, true, 'Clôture du vote');
    if (!($vs < $ve) || $ve <= gmdate('Y-m-d H:i:s')) json_error('invalid_input', 'Dates du second tour invalides.', 400);

    $res = election_results($e);
    $positions = [];
    $tied = [];
    foreach ($res['positions'] as $pos) {
        if (!$pos['tie']) continue;
        $electedCount = count(array_filter($pos['candidates'], fn($c) => $c['elected']));
        $positions[] = ['id' => $pos['positionId'], 'label' => $pos['label'], 'seats' => max(1, $pos['seats'] - $electedCount)];
        foreach ($pos['candidates'] as $c) if ($c['tie']) $tied[] = [$pos['positionId'], (int)$c['candidateId']];
    }
    if (!$positions) json_error('no_tie', 'Aucune égalité : pas de second tour nécessaire.', 400);

    $pdo = db();
    $id = new_id(16);
    $pdo->beginTransaction();
    try {
        $pdo->prepare("INSERT INTO elections (id, title, description, status, mode, quorum_rule, reference_date, voting_start, voting_end,
                positions, voters_frozen_at, parent_id, round, created_by, created_at, updated_at)
                VALUES (?,?,?,'open',?,?,?,?,?,?,UTC_TIMESTAMP(),?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())")
            ->execute([$id, $e['title'] . ' — second tour', $e['description'], $e['mode'], $e['quorum_rule'], $e['reference_date'],
                $vs, $ve, json_encode($positions), $e['id'], (int)$e['round'] + 1, (string)$u['uid']]);
        $pdo->prepare('INSERT INTO election_voters (election_id, uid) SELECT ?, uid FROM election_voters WHERE election_id = ?')
            ->execute([$id, $e['id']]);
        $copy = $pdo->prepare("INSERT INTO election_candidates (election_id, uid, position_id, statement, status, created_at, reviewed_at, reviewed_by)
                SELECT ?, uid, position_id, statement, 'accepted', UTC_TIMESTAMP(), UTC_TIMESTAMP(), 'Second tour' FROM election_candidates WHERE id = ?");
        foreach ($tied as [, $cid]) $copy->execute([$id, $cid]);
        $pdo->commit();
    } catch (Throwable $ex) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $ex;
    }
    json_response(['item' => election_view(election_load($id))], 201);
}

function election_resolve_claim(array $e, int $cid): void
{
    $resp = trim(mb_substr((string)(read_json_body()['response'] ?? ''), 0, 1000));
    $stmt = db()->prepare('SELECT uid FROM election_claims WHERE id = ? AND election_id = ?');
    $stmt->execute([$cid, $e['id']]);
    $uid = $stmt->fetchColumn();
    if (!$uid) json_error('not_found', 'Réclamation introuvable.', 404);
    db()->prepare("UPDATE election_claims SET status = 'resolved', response = ?, resolved_at = UTC_TIMESTAMP() WHERE id = ?")
        ->execute([$resp ?: null, $cid]);
    create_notification((string)$uid, [
        'type' => 'election', 'title' => 'Réponse à votre réclamation',
        'body' => $resp ?: "Votre réclamation sur « {$e['title']} » a été traitée.",
        'link' => '/espace-adherents?tab=elections&open=' . rawurlencode((string)$e['id']), 'icon' => 'vote',
        'data' => ['electionId' => $e['id']],
    ]);
    json_response(['ok' => true]);
}
