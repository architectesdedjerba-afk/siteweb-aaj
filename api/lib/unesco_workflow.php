<?php
declare(strict_types=1);

/**
 * Circuit des demandes d'avis INP (Djerba UNESCO).
 *
 *   1. Origine : dossier refusé à la commission des permis de bâtir (la
 *      municipalité demande l'avis INP) ou déposé directement par l'architecte.
 *   2. Dépôt sur la plateforme par l'architecte                → submitted
 *   3. Réception simultanée par l'INP : DG Tunis, inspection régionale du
 *      Sud-Est (Sfax), architecte INP Djerba (tous notifiés).
 *   4. L'architecte INP Djerba traite le dossier :
 *        a. enquête sur terrain                                 → site_survey
 *           (rectification d'emplacement demandée              → location_correction)
 *        b. avis transmis à l'INP Tunis                         → local_opinion
 *      Il peut renvoyer le dossier pour révision (pièces ou
 *      informations manquantes)                                 → info_requested
 *   5. Commission nationale                                     → national_commission
 *      Avis définitif (QR code unique)                          → approved |
 *                                                                approved_reserves | rejected
 *
 * Acteurs (permissions) :
 *   - unesco_inp_local     : architecte INP Djerba
 *   - unesco_inp_regional  : inspection régionale (Sfax) — suivi et notes
 *   - unesco_inp_national  : INP Tunis / commission nationale
 *   - unesco_municipality  : municipalité (users.municipality = permit.city)
 *   - « full » (admin, unesco_manage, unesco_permits_review,
 *     unesco_requests_manage) : toutes les actions, comme avant.
 */

/** Statut cible (clé système) → acteurs autorisés à y faire passer le dossier. */
const UNESCO_TRANSITION_ACTORS = [
    'submitted'           => ['local', 'national'],
    'site_survey'         => ['local', 'national'],
    'location_correction' => ['local'],
    'info_requested'      => ['local', 'national'],
    'local_opinion'       => ['local'],
    'national_commission' => ['national'],
    'approved'            => ['national'],
    'approved_reserves'   => ['national'],
    'rejected'            => ['national'],
];

/** Sens de l'avis de l'architecte INP Djerba. */
const UNESCO_LOCAL_OPINION_VERDICTS = [
    'favorable'          => 'Favorable',
    'favorable_reserves' => 'Favorable avec réserves',
    'defavorable'        => 'Défavorable',
];

/** Origine du dossier. */
const UNESCO_PERMIT_ORIGINS = [
    'commission_refusal' => "Refus de la commission des permis de bâtir — avis INP demandé par la municipalité",
    'direct'             => "Dépôt direct par l'architecte",
];

/**
 * Capacités de l'utilisateur dans le circuit.
 *
 * @return array{full:bool,local:bool,regional:bool,national:bool,municipality:bool,municipalityName:?string,isInp:bool,canAct:bool}
 */
function unesco_viewer(array $user): array
{
    $full = is_admin($user)
        || user_has_permission($user, 'unesco_manage')
        || user_has_permission($user, 'unesco_permits_review')
        || user_has_permission($user, 'unesco_requests_manage');
    $local = $full || user_has_permission($user, 'unesco_inp_local');
    $regional = $full || user_has_permission($user, 'unesco_inp_regional');
    $national = $full || user_has_permission($user, 'unesco_inp_national');
    $municipality = user_has_permission($user, 'unesco_municipality');
    $mName = trim((string)($user['municipality'] ?? ''));
    return [
        'full' => $full,
        'local' => $local,
        'regional' => $regional,
        'national' => $national,
        'municipality' => $municipality,
        'municipalityName' => $mName !== '' ? $mName : null,
        // Membre de l'INP (ou gestionnaire) : voit tous les dossiers déposés
        // et les notes internes.
        'isInp' => $full || $local || $regional || $national,
        // Peut modifier le dossier (zone retenue, pièces) / changer d'étape.
        'canAct' => $full || $local || $national,
    ];
}

function unesco_same_municipality(?string $a, ?string $b): bool
{
    $a = mb_strtolower(trim((string)$a));
    $b = mb_strtolower(trim((string)$b));
    return $a !== '' && $a === $b;
}

/** Le dossier est-il visible par cet utilisateur ? */
function unesco_can_view_permit(array $user, array $viewer, array $row): bool
{
    if (($row['applicant_uid'] ?? null) === ($user['uid'] ?? '')) return true;
    $isDraft = ($row['status'] ?? 'draft') === 'draft';
    if ($viewer['full']) return true;
    if ($viewer['isInp']) return !$isDraft;
    if ($viewer['municipality']) {
        return !$isDraft && unesco_same_municipality($viewer['municipalityName'], $row['city'] ?? null);
    }
    return false;
}

/**
 * Statuts vers lesquels l'utilisateur peut faire passer le dossier
 * (côté INP). Le retrait et le renvoi du dossier corrigé par l'architecte
 * ont leurs propres routes.
 *
 * @param array $statuses liste issue de unesco_statuses_all()
 * @return string[]
 */
function unesco_allowed_transitions(array $viewer, array $row, array $statuses): array
{
    if (!$viewer['canAct']) return [];
    $byKey = [];
    foreach ($statuses as $s) $byKey[$s['key']] = $s;
    $current = $byKey[(string)($row['status'] ?? '')] ?? null;
    if (!$current || !empty($current['isTerminal']) || !empty($current['isInitial'])) return [];

    $out = [];
    foreach ($current['nextStatuses'] as $k) {
        $def = $byKey[$k] ?? null;
        if (!$def || empty($def['isActive']) || !empty($def['isInitial'])) continue;
        // Le retrait reste une décision de l'architecte déposeur.
        if (!empty($def['isApplicantWithdrawTarget'])) continue;
        if (unesco_actor_may_target($viewer, $k)) $out[] = $k;
    }
    return $out;
}

function unesco_actor_may_target(array $viewer, string $toStatus): bool
{
    if ($viewer['full']) return true;
    $actors = UNESCO_TRANSITION_ACTORS[$toStatus] ?? null;
    // Statut personnalisé ajouté depuis « Paramètres » : tout acteur INP
    // habilité à agir.
    if ($actors === null) return $viewer['canAct'];
    foreach ($actors as $a) {
        if (!empty($viewer[$a])) return true;
    }
    return false;
}

/**
 * Utilisateurs actifs dont le rôle porte la permission $perm (rôles
 * « accès total » exclus pour ne pas inonder le super-admin).
 *
 * @return array<int, array{uid:string,email:string,display_name:string,municipality:?string}>
 */
function unesco_users_with_permission(string $perm, ?string $municipality = null): array
{
    try {
        $roleIds = [];
        foreach (db()->query('SELECT id, permissions, is_all_access FROM roles')->fetchAll() as $r) {
            if ((int)($r['is_all_access'] ?? 0) === 1) continue;
            $perms = json_decode((string)($r['permissions'] ?? '{}'), true);
            if (is_array($perms) && ($perms[$perm] ?? false) === true) $roleIds[] = (string)$r['id'];
        }
        // Rôles par défaut pas encore enregistrés en base.
        foreach (default_roles() as $def) {
            if (!empty($def['isAllAccess'])) continue;
            if (!empty($def['permissions'][$perm])) $roleIds[] = (string)$def['id'];
        }
        $roleIds = array_values(array_unique($roleIds));
        if (!$roleIds) return [];
        $ph = implode(',', array_fill(0, count($roleIds), '?'));
        $hasMunicipality = column_exists('users', 'municipality');
        $cols = 'uid, email, display_name' . ($hasMunicipality ? ', municipality' : '');
        $stmt = db()->prepare(
            "SELECT $cols FROM users
              WHERE role IN ($ph) AND status = 'active' AND archived_at IS NULL"
        );
        $stmt->execute($roleIds);
        $out = [];
        foreach ($stmt->fetchAll() as $u) {
            if ($municipality !== null && !unesco_same_municipality($u['municipality'] ?? null, $municipality)) continue;
            $out[] = [
                'uid' => (string)$u['uid'],
                'email' => (string)($u['email'] ?? ''),
                'display_name' => (string)($u['display_name'] ?? ''),
                'municipality' => $u['municipality'] ?? null,
            ];
        }
        return $out;
    } catch (Throwable $e) {
        error_log('[unesco] users_with_permission: ' . $e->getMessage());
        return [];
    }
}

/**
 * Accès à une pièce du dossier (dossier `unesco_permits` des fichiers) :
 * toute personne qui peut consulter la demande à laquelle elle est jointe.
 */
function unesco_file_access_allowed(array $user, string $fileId): bool
{
    try {
        $stmt = db()->prepare(
            'SELECT p.* FROM unesco_permit_files pf
               JOIN unesco_permits p ON p.id = pf.permit_id
              WHERE pf.file_id = ?'
        );
        $stmt->execute([$fileId]);
        $rows = $stmt->fetchAll();
        if (!$rows) return false;
        $viewer = unesco_viewer($user);
        foreach ($rows as $row) {
            if (unesco_can_view_permit($user, $viewer, $row)) return true;
        }
    } catch (Throwable $e) {
        error_log('[unesco] file access: ' . $e->getMessage());
    }
    return false;
}

/**
 * Numéro (INP-DJ-AAAA-0001) et code de vérification uniques de l'avis
 * définitif. Le code est imprimé dans le QR code de l'avis et de chaque
 * page des plans ; il ouvre la page publique de vérification.
 *
 * @return array{number:string,code:string}
 */
function unesco_generate_avis_identifiers(): array
{
    $year = gmdate('Y');
    $prefix = 'INP-DJ-' . $year . '-';
    $stmt = db()->prepare('SELECT avis_number FROM unesco_permits WHERE avis_number LIKE ?');
    $stmt->execute([$prefix . '%']);
    $max = 0;
    foreach ($stmt->fetchAll() as $r) {
        $n = (int)substr((string)$r['avis_number'], strlen($prefix));
        if ($n > $max) $max = $n;
    }
    $number = $prefix . str_pad((string)($max + 1), 4, '0', STR_PAD_LEFT);

    // 12 caractères sans ambiguïté (pas de 0/O, 1/I/L), groupés par 4.
    $alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
    $check = db()->prepare('SELECT 1 FROM unesco_permits WHERE avis_code = ? LIMIT 1');
    do {
        $raw = '';
        for ($i = 0; $i < 12; $i++) $raw .= $alphabet[random_int(0, strlen($alphabet) - 1)];
        $code = implode('-', str_split($raw, 4));
        $check->execute([$code]);
    } while ($check->fetchColumn());

    return ['number' => $number, 'code' => $code];
}

/** URL publique de vérification d'un avis. */
function unesco_avis_verify_url(string $code): string
{
    global $CONFIG;
    $base = rtrim((string)($CONFIG['site']['url'] ?? ''), '/');
    return $base . '/verification-avis/' . rawurlencode($code);
}
