<?php
declare(strict_types=1);

/**
 * Generic collection endpoints — one entry per Firestore collection, with
 * permission checks and field mappings. Mirrors firestore.rules.
 */

function handle_collections(string $method, array $rest): void
{
    $name = $rest[0] ?? '';
    $id = $rest[1] ?? null;
    $action = $rest[2] ?? null;
    if ($name === '') json_error('bad_path', 'Collection manquante.', 400);

    $spec = collection_spec($name);
    if (!$spec) json_error('unknown_collection', "Collection inconnue : $name", 404);

    // Sub-actions on a specific document (e.g. POST /collections/contact_messages/<id>/reply)
    if ($id !== null && $action !== null) {
        if ($name === 'contact_messages' && $action === 'reply' && $method === 'POST') {
            require_once __DIR__ . '/../lib/mail.php';
            contact_messages_reply($id);
            return;
        }
        if ($name === 'partner_ads' && $action === 'click' && $method === 'POST') {
            partner_ads_track_click($id);
            return;
        }
        json_error('not_found', 'Action inconnue.', 404);
    }

    if ($method === 'GET' && $id === null) { list_collection($spec); return; }
    if ($method === 'GET' && $id !== null) { get_one($spec, $id); return; }
    if ($method === 'POST' && $id === null) { create_one($spec); return; }
    if ($method === 'PUT' && $id !== null) { update_one($spec, $id); return; }
    if ($method === 'DELETE' && $id !== null) { delete_one($spec, $id); return; }
    json_error('method_not_allowed', 'Méthode non autorisée.', 405);
}

/** -----------------------------------------------------------------
 * Collection registry
 * Each entry declares:
 *   table      — MySQL table
 *   toRow      — map an incoming JSON payload to DB columns
 *   toView     — map a DB row back to the JSON shape the frontend expects
 *   orderBy    — default ORDER BY column + direction
 *   canList    — closure(user?) bool
 *   canGet     — closure(user?, row) bool
 *   canCreate  — closure(user?, payload) bool / throws
 *   canUpdate  — closure(user, row, patch) bool
 *   canDelete  — closure(user, row) bool
 *   beforeInsert — (optional) closure to augment payload before insert
 * ----------------------------------------------------------------- */

function collection_spec(string $name): ?array
{
    static $cache = null;
    if ($cache === null) $cache = build_specs();
    return $cache[$name] ?? null;
}

function build_specs(): array
{
    $specs = [];

    // ---------------- users ----------------
    $specs['users'] = [
        'table' => 'users',
        'idColumn' => 'uid',
        'orderBy' => ['display_name', 'ASC'],
        'toView' => fn(array $r) => user_profile_view($r),
        'toRow'  => function (array $p) {
            $row = [];
            if (array_key_exists('email', $p))         $row['email'] = strtolower(trim((string)$p['email']));
            if (array_key_exists('displayName', $p))   $row['display_name'] = (string)$p['displayName'];
            if (array_key_exists('firstName', $p))     $row['first_name'] = $p['firstName'];
            if (array_key_exists('lastName', $p))      $row['last_name'] = $p['lastName'];
            if (array_key_exists('role', $p))          $row['role'] = (string)$p['role'];
            if (array_key_exists('status', $p))        $row['status'] = (string)$p['status'];
            if (array_key_exists('category', $p))          $row['category'] = $p['category'];
            if (array_key_exists('memberType', $p))        $row['member_type'] = $p['memberType'];
            if (array_key_exists('memberTypeLetter', $p))  $row['member_type_letter'] = $p['memberTypeLetter'] === null ? null : strtoupper(substr((string)$p['memberTypeLetter'], 0, 1));
            if (array_key_exists('birthDate', $p))         $row['birth_date'] = $p['birthDate'];
            if (array_key_exists('licenseNumber', $p))     $row['license_number'] = $p['licenseNumber'];
            if (array_key_exists('mobile', $p))            $row['mobile'] = $p['mobile'];
            if (array_key_exists('address', $p))           $row['address'] = $p['address'];
            if (array_key_exists('photoBase64', $p))       $row['photo_url'] = $p['photoBase64'];
            if (array_key_exists('cotisations', $p))       $row['cotisations'] = $p['cotisations'] === null ? null : json_encode($p['cotisations'], JSON_UNESCAPED_UNICODE);
            if (array_key_exists('dashboardLayout', $p)) {
                // Disposition personnalisée de l'écran d'accueil (widgets).
                // Colonne créée à la volée au premier enregistrement.
                ensure_column('users', 'dashboard_layout', 'TEXT NULL');
                $layout = $p['dashboardLayout'];
                $json = $layout === null ? null : json_encode($layout, JSON_UNESCAPED_UNICODE);
                $row['dashboard_layout'] = ($json !== null && strlen($json) > 20000) ? null : $json;
            }
            foreach (['trialStartedAt' => 'trial_started_at', 'trialFirstUsedAt' => 'trial_first_used_at'] as $jsonKey => $col) {
                if (!array_key_exists($jsonKey, $p)) continue;
                ensure_column('users', $col, 'DATETIME NULL');
                if ($p[$jsonKey] === null || $p[$jsonKey] === '') {
                    $row[$col] = null;
                } else {
                    $ts = strtotime((string)$p[$jsonKey]);
                    $row[$col] = $ts ? gmdate('Y-m-d H:i:s', $ts) : null;
                }
            }
            if (array_key_exists('archivedAt', $p)) {
                // Self-healing : crée la colonne `users.archived_at` si elle
                // manque encore (migration automatique au premier archivage).
                ensure_column('users', 'archived_at', 'DATETIME NULL');
                if ($p['archivedAt'] === null || $p['archivedAt'] === '') {
                    $row['archived_at'] = null;
                } else {
                    $ts = strtotime((string)$p['archivedAt']);
                    $row['archived_at'] = $ts ? gmdate('Y-m-d H:i:s', $ts) : null;
                }
            }
            return $row;
        },
        'canList' => fn(?array $u) => $u && (is_admin($u) || user_has_permission($u, 'members_manage') || user_has_permission($u, 'roles_manage') || user_has_permission($u, 'users_editRole') || user_has_permission($u, 'users_editStatus')),
        'canGet'  => fn(?array $u, array $r) => $u && ($u['uid'] === $r['uid'] || is_admin($u) || user_has_permission($u, 'members_manage') || user_has_permission($u, 'roles_manage')),
        'canCreate' => function (?array $u, array $p): bool {
            // Self-create (signup) is forced to role=member/status=pending
            if ($u && isset($p['uid']) && $u['uid'] === $p['uid']) {
                return (($p['role'] ?? 'member') === 'member') && (($p['status'] ?? 'pending') === 'pending');
            }
            return $u && (is_admin($u) || user_has_permission($u, 'members_manage') || user_has_permission($u, 'accounts_create'));
        },
        'canUpdate' => function (array $u, array $r, array $patch): bool {
            if (is_admin($u)) return true;
            if (user_has_permission($u, 'members_manage')) return true;
            if (user_has_permission($u, 'users_editRole') || user_has_permission($u, 'users_editStatus')) return true;
            // Owner update — may not change role/status
            if ($u['uid'] === $r['uid']) {
                if (isset($patch['role']) && $patch['role'] !== $r['role']) return false;
                if (isset($patch['status']) && $patch['status'] !== $r['status']) return false;
                // Un membre ne peut ni se marquer "cotisation payée", ni
                // relancer / prolonger son essai 24h (le compteur est démarré
                // par le serveur, cf. current_user()), ni changer son matricule.
                foreach (['cotisations', 'trialStartedAt', 'trialFirstUsedAt', 'archivedAt', 'licenseNumber', 'memberTypeLetter', 'email'] as $locked) {
                    if (array_key_exists($locked, $patch)) return false;
                }
                return true;
            }
            return false;
        },
        'canDelete' => fn(array $u, array $r) => is_admin($u) || user_has_permission($u, 'members_manage'),
        // Numéro de reçu attribué par le serveur à chaque année payée.
        'beforeUpdate' => fn(array $u, array $r, array $patch): array => receipts_assign_numbers($r, $patch),
        // Journal « qui a fait quoi » (Gérer adhésions → Journal).
        'afterUpdate' => function (array $u, array $old, array $new): void {
            member_audit_on_update($u, $old, $new);
        },
        'beforeDelete' => function (array $u, array $r): void {
            member_audit_log($u, (string)$r['uid'], 'deleted', [
                'memberName' => (string)($r['display_name'] ?? '') ?: (string)($r['email'] ?? ''),
                'email' => $r['email'] ?? null,
            ]);
        },
    ];

    // ---------------- roles ----------------
    $specs['roles'] = [
        'table' => 'roles',
        'idColumn' => 'id',
        'orderBy' => ['name', 'ASC'],
        'toView' => fn(array $r) => role_view($r),
        'toRow'  => function (array $p) {
            $row = [];
            if (array_key_exists('name', $p))        $row['name'] = (string)$p['name'];
            if (array_key_exists('description', $p)) $row['description'] = $p['description'];
            if (array_key_exists('permissions', $p)) $row['permissions'] = json_encode($p['permissions'] ?: new stdClass(), JSON_UNESCAPED_UNICODE);
            if (array_key_exists('isSystem', $p))    $row['is_system'] = $p['isSystem'] ? 1 : 0;
            if (array_key_exists('isAllAccess', $p)) $row['is_all_access'] = $p['isAllAccess'] ? 1 : 0;
            return $row;
        },
        'canList' => fn(?array $u) => (bool)$u,
        'canGet'  => fn(?array $u, array $r) => (bool)$u,
        'canCreate' => fn(?array $u, array $p) => $u && is_super_admin($u),
        'canUpdate' => fn(array $u, array $r, array $patch) => is_super_admin($u),
        'canDelete' => fn(array $u, array $r) => is_super_admin($u) && !(int)($r['is_system'] ?? 0),
    ];

    // ---------------- news ----------------
    $specs['news'] = [
        'table' => 'news',
        'idColumn' => 'id',
        'orderBy' => ['created_at', 'DESC'],
        'toView' => fn(array $r) => [
            'id' => $r['id'],
            'title' => $r['title'], 'content' => $r['content'],
            'date' => $r['date'], 'type' => $r['type'], 'category' => $r['category'],
            'imageUrl' => $r['image_url'],
            // `file_url` historically held a base64 data URL; since the PR
            // streaming uploads to /api/files it stores the public URL.
            // Both render fine in <img src> / <a href>, so we expose them
            // under the new `fileUrl` key and keep `fileBase64` for any
            // legacy reader still around.
            'fileUrl' => $r['file_url'],
            'fileBase64' => $r['file_url'],
            'fileName' => $r['file_name'],
            'fileMimeType' => $r['file_mime_type'] ?? null,
            'authorEmail' => $r['author_email'] ?? null,
            'authorDisplayName' => $r['author_display_name'] ?? null,
            'authorPhotoBase64' => $r['author_photo_base64'] ?? null,
            'createdAt' => iso_datetime($r['created_at']),
        ],
        'toRow' => function (array $p) {
            $row = [];
            foreach (['title','content','date','type','category'] as $k) {
                if (array_key_exists($k, $p)) $row[$k] = $p[$k];
            }
            if (array_key_exists('imageUrl', $p))   $row['image_url'] = $p['imageUrl'];
            // Accept the new `fileUrl` payload key (post /api/files migration)
            // and keep the legacy `fileBase64` mapping for older callers.
            if (array_key_exists('fileUrl', $p))    $row['file_url'] = $p['fileUrl'];
            elseif (array_key_exists('fileBase64', $p)) $row['file_url'] = $p['fileBase64'];
            if (array_key_exists('fileName', $p))   $row['file_name'] = $p['fileName'];
            if (array_key_exists('fileMimeType', $p)) $row['file_mime_type'] = $p['fileMimeType'];
            if (array_key_exists('authorEmail', $p)) $row['author_email'] = $p['authorEmail'];
            if (array_key_exists('authorDisplayName', $p)) $row['author_display_name'] = $p['authorDisplayName'];
            if (array_key_exists('authorPhotoBase64', $p)) $row['author_photo_base64'] = $p['authorPhotoBase64'];
            return $row;
        },
        'afterInsert' => function (array $row, array $view, array $payload): void {
            push_notifications_to_users(resolve_notification_scope('active'), [
                'type'     => 'news',
                'title'    => 'Actualité publiée : ' . (string)($view['title'] ?? ''),
                'body'     => isset($view['type']) ? (string)$view['type'] : null,
                'link'     => '/evennements',
                'icon'     => 'newspaper',
                'priority' => 'normal',
                'data'     => ['newsId' => $view['id'] ?? null],
            ]);
        },
        'canList' => fn(?array $u) => true,
        'canGet'  => fn(?array $u, array $r) => true,
        'canCreate' => fn(?array $u, array $p) => $u && (is_admin($u) || user_has_permission($u, 'news_manage')),
        'canUpdate' => fn(array $u, array $r, array $patch) => is_admin($u) || user_has_permission($u, 'news_manage'),
        'canDelete' => fn(array $u, array $r) => is_admin($u) || user_has_permission($u, 'news_manage'),
    ];

    // ---------------- partners ----------------
    $specs['partners'] = [
        'table' => 'partners',
        'idColumn' => 'id',
        'orderBy' => ['name', 'ASC'],
        'toView' => fn(array $r) => [
            'id' => $r['id'],
            'name' => $r['name'],
            'logoUrl' => $r['logo_url'],
            'category' => $r['category'],
            'level' => $r['level'],
            'joined' => $r['joined'],
            'isVisible' => (bool)$r['is_visible'],
            'website' => $r['website'],
            // Compte autorisé à publier pour ce partenaire — exposé
            // uniquement aux gestionnaires et au partenaire lui-même.
            'accountUid' => partner_account_uid_visible($r) ? ($r['account_uid'] ?? null) : null,
            'createdAt' => iso_datetime($r['created_at']),
        ],
        'toRow' => function (array $p) {
            $row = [];
            if (array_key_exists('accountUid', $p)) {
                $row['account_uid'] = ($p['accountUid'] === null || $p['accountUid'] === '') ? null : (string)$p['accountUid'];
            }
            if (array_key_exists('name', $p))      $row['name'] = $p['name'];
            if (array_key_exists('logoUrl', $p))   $row['logo_url'] = $p['logoUrl'];
            if (array_key_exists('category', $p))  $row['category'] = $p['category'];
            if (array_key_exists('level', $p))     $row['level'] = $p['level'];
            if (array_key_exists('joined', $p))    $row['joined'] = $p['joined'];
            if (array_key_exists('isVisible', $p)) $row['is_visible'] = $p['isVisible'] ? 1 : 0;
            if (array_key_exists('website', $p))   $row['website'] = $p['website'];
            return $row;
        },
        'canList' => fn(?array $u) => true,
        'canGet'  => fn(?array $u, array $r) => true,
        'canCreate' => fn(?array $u, array $p) => $u && (is_admin($u) || user_has_permission($u, 'partners_manage')),
        'canUpdate' => function (array $u, array $r, array $patch): bool {
            if (is_admin($u) || user_has_permission($u, 'partners_manage')) return true;
            // Un gestionnaire des publicités peut (dé)lier un compte partenaire.
            if (user_has_permission($u, 'ads_manage')) {
                return array_keys($patch) === ['accountUid'];
            }
            return false;
        },
        'canDelete' => fn(array $u, array $r) => is_admin($u) || user_has_permission($u, 'partners_manage'),
        // Nom / logo / niveau recopiés sur ses publicités existantes.
        'afterUpdate' => function (array $u, array $old, array $new): void {
            if (!table_exists('partner_ads')) return;
            if ($old['name'] === $new['name'] && $old['logo_url'] === $new['logo_url'] && $old['level'] === $new['level']) return;
            db()->prepare('UPDATE partner_ads SET partner_name = ?, partner_logo = ?, partner_tier = ? WHERE partner_id = ?')
                ->execute([$new['name'], $new['logo_url'], $new['level'], $new['id']]);
        },
        // Retrait d'un partenaire : ses publicités sont supprimées et son
        // compte d'accès (rôle « partner ») est suspendu.
        'beforeDelete' => function (array $u, array $r): void {
            if (table_exists('partner_ads')) {
                db()->prepare('DELETE FROM partner_ads WHERE partner_id = ?')->execute([$r['id']]);
            }
            if (!empty($r['account_uid'])) {
                db()->prepare("UPDATE users SET status = 'suspended' WHERE uid = ? AND role = 'partner'")
                    ->execute([$r['account_uid']]);
            }
        },
    ];

    // ---------------- partner_ads ----------------
    // Espace publicitaire : les partenaires (rôle « partner ») déposent des
    // visuels cliquables (offres / nouveaux produits). Chaque dépôt ou
    // modification repasse en « pending » jusqu'à validation par un
    // gestionnaire (ads_manage). Les adhérents actifs ne voient que les
    // publicités approuvées dont la période de diffusion est en cours.
    $specs['partner_ads'] = [
        'table' => 'partner_ads',
        'idColumn' => 'id',
        'orderBy' => ['created_at', 'DESC'],
        'toView' => function (array $r): array {
            $u = current_user();
            $privileged = $u && (partner_ads_is_manager($u) || ($r['owner_uid'] ?? null) === $u['uid']);
            return [
                'id' => $r['id'],
                'partnerId' => $r['partner_id'],
                'partnerName' => $r['partner_name'],
                'partnerLogo' => $r['partner_logo'],
                'partnerTier' => $r['partner_tier'],
                'kind' => $r['kind'],
                'title' => $r['title'],
                'description' => $r['description'],
                'imageUrl' => $r['image_url'],
                'imageFileId' => $r['image_file_id'],
                'linkUrl' => $r['link_url'],
                'ctaLabel' => $r['cta_label'],
                'promoCode' => $r['promo_code'],
                'startsAt' => $r['starts_at'],
                'endsAt' => $r['ends_at'],
                'placements' => partner_ads_decode_placements($r['placements'] ?? null),
                'status' => $r['status'],
                // Données internes : réservées au partenaire et aux gestionnaires.
                'ownerUid' => $privileged ? $r['owner_uid'] : null,
                'reviewNote' => $privileged ? $r['review_note'] : null,
                'reviewedAt' => $privileged ? iso_datetime($r['reviewed_at']) : null,
                'clicks' => $privileged ? (int)$r['clicks'] : null,
                'updatedAt' => iso_datetime($r['updated_at']),
                'createdAt' => iso_datetime($r['created_at']),
            ];
        },
        'toRow' => function (array $p): array {
            $row = [];
            $map = [
                'partnerId' => 'partner_id', 'partnerName' => 'partner_name',
                'partnerLogo' => 'partner_logo', 'partnerTier' => 'partner_tier',
                'ownerUid' => 'owner_uid', 'kind' => 'kind', 'title' => 'title',
                'description' => 'description', 'imageUrl' => 'image_url',
                'imageFileId' => 'image_file_id', 'linkUrl' => 'link_url',
                'ctaLabel' => 'cta_label', 'promoCode' => 'promo_code',
                'startsAt' => 'starts_at', 'endsAt' => 'ends_at', 'status' => 'status',
                'reviewNote' => 'review_note', 'reviewedBy' => 'reviewed_by',
                'reviewedAt' => 'reviewed_at', 'updatedAt' => 'updated_at',
            ];
            foreach ($map as $k => $col) {
                if (array_key_exists($k, $p)) $row[$col] = $p[$k] === '' ? null : $p[$k];
            }
            if (array_key_exists('placements', $p)) {
                $row['placements'] = $p['placements'] === null ? null : json_encode($p['placements'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
            }
            return $row;
        },
        'validateCreate' => function (array $p): void {
            partner_ads_validate($p, true);
        },
        'beforeInsert' => function (array $p): array {
            $u = current_user();
            $p = partner_ads_whitelist($p, partner_ads_is_manager($u) ? ['partnerId'] : []);
            if (array_key_exists('placements', $p)) $p['placements'] = partner_ads_normalize_placements($p['placements']);
            // Quota par niveau (Platine / Or / Argent) — les gestionnaires n'y sont pas soumis.
            if ($u && !partner_ads_is_manager($u)) partner_ads_enforce_quota($u['uid']);
            $p['ownerUid'] = $u['uid'] ?? null;
            $p['status'] = 'pending';
            // Le dépôt d'un gestionnaire est publié directement.
            if ($u && partner_ads_is_manager($u)) {
                $p['status'] = 'approved';
                $p['reviewedBy'] = $u['uid'];
                $p['reviewedAt'] = gmdate('Y-m-d H:i:s');
            }
            // Identité du partenaire : déduite du compte (jamais du client).
            $partner = null;
            if (!empty($p['partnerId']) && $u && partner_ads_is_manager($u)) {
                $partner = partner_ads_load_partner_by_id((string)$p['partnerId']);
            } elseif ($u) {
                $partner = partner_ads_load_partner_for_account($u['uid']);
            }
            $p['partnerId'] = $partner['id'] ?? null;
            $p['partnerName'] = $partner['name'] ?? ($u['display_name'] ?? null);
            $p['partnerLogo'] = $partner['logo_url'] ?? null;
            $p['partnerTier'] = $partner['level'] ?? ($partner['category'] ?? null);
            $p['updatedAt'] = gmdate('Y-m-d H:i:s');
            return $p;
        },
        'afterInsert' => function (array $row, array $view, array $payload): void {
            if (($row['status'] ?? '') !== 'pending') return;
            push_notifications_to_users(partner_ads_manager_uids(), [
                'type'     => 'partner_ad_submitted',
                'title'    => 'Nouvelle publicité à valider',
                'body'     => trim((string)($row['partner_name'] ?? '') . ' — ' . (string)($row['title'] ?? ''), ' —'),
                'link'     => '/espace-adherents?tab=admin-ads',
                'icon'     => 'megaphone',
                'priority' => 'normal',
                'data'     => ['adId' => $row['id']],
            ]);
        },
        'beforeUpdate' => function (array $u, array $r, array $patch): array {
            if (partner_ads_is_manager($u)) {
                $patch = partner_ads_whitelist($patch, ['status', 'reviewNote', 'partnerId']);
                if (isset($patch['status'])) {
                    if (!in_array($patch['status'], ['pending', 'approved', 'rejected', 'paused'], true)) {
                        json_error('invalid_input', 'Statut invalide.', 400);
                    }
                    if ($patch['status'] !== $r['status'] && in_array($patch['status'], ['approved', 'rejected'], true)) {
                        $patch['reviewedBy'] = $u['uid'];
                        $patch['reviewedAt'] = gmdate('Y-m-d H:i:s');
                    }
                }
                if (array_key_exists('partnerId', $patch)) {
                    $partner = $patch['partnerId'] ? partner_ads_load_partner_by_id((string)$patch['partnerId']) : null;
                    $patch['partnerId'] = $partner['id'] ?? null;
                    if ($partner) {
                        $patch['partnerName'] = $partner['name'];
                        $patch['partnerLogo'] = $partner['logo_url'];
                        $patch['partnerTier'] = $partner['level'] ?? $partner['category'];
                    }
                }
            } else {
                // Partenaire propriétaire : contenu + pause / remise en ligne.
                $patch = partner_ads_whitelist($patch, ['status']);
                $statusReq = $patch['status'] ?? null;
                unset($patch['status']);
                $contentChanged = count($patch) > 0;
                // Repasser en validation une pub qui ne comptait pas (pause,
                // refus) consomme une place du quota.
                $becomesActive = ($contentChanged || $statusReq === 'pending')
                    && !in_array($r['status'], ['pending', 'approved'], true);
                if ($becomesActive) partner_ads_enforce_quota($u['uid'], (string)$r['id']);
                if ($contentChanged) {
                    partner_ads_validate(array_merge(partner_ads_row_to_payload($r), $patch), false);
                    // Toute modification repasse en validation.
                    $patch['status'] = 'pending';
                    $patch['reviewNote'] = null;
                } elseif ($statusReq === 'paused') {
                    $patch['status'] = 'paused';
                } elseif ($statusReq === 'pending') {
                    // Reprise après pause / nouvelle soumission après refus.
                    $patch['status'] = 'pending';
                } elseif ($statusReq !== null && $statusReq !== $r['status']) {
                    json_error('forbidden', 'Changement de statut non autorisé.', 403);
                }
            }
            if (partner_ads_is_manager($u)
                && array_intersect_key($patch, array_flip(['kind', 'title', 'description', 'imageUrl', 'linkUrl', 'ctaLabel', 'promoCode', 'startsAt', 'endsAt', 'placements']))) {
                partner_ads_validate(array_merge(partner_ads_row_to_payload($r), $patch), false);
            }
            if (array_key_exists('placements', $patch)) {
                $patch['placements'] = partner_ads_normalize_placements($patch['placements']);
            }
            $patch['updatedAt'] = gmdate('Y-m-d H:i:s');
            return $patch;
        },
        'afterUpdate' => function (array $u, array $before, array $after): void {
            // Re-soumission par le partenaire (modification ou relance) :
            // on prévient les gestionnaires.
            if ($after['status'] === 'pending' && ($after['owner_uid'] ?? null) === $u['uid']
                && ($before['status'] !== 'pending' || $before['updated_at'] !== $after['updated_at'])) {
                push_notifications_to_users(partner_ads_manager_uids(), [
                    'type'     => 'partner_ad_submitted',
                    'title'    => 'Publicité modifiée à valider',
                    'body'     => trim((string)($after['partner_name'] ?? '') . ' — ' . (string)($after['title'] ?? ''), ' —'),
                    'link'     => '/espace-adherents?tab=admin-ads',
                    'icon'     => 'megaphone',
                    'priority' => 'normal',
                    'data'     => ['adId' => $after['id']],
                ]);
                return;
            }
            // Informe le partenaire de la décision de modération.
            if ($before['status'] === $after['status']) return;
            if (!in_array($after['status'], ['approved', 'rejected'], true)) return;
            if (empty($after['owner_uid']) || $after['owner_uid'] === $u['uid']) return;
            $ok = $after['status'] === 'approved';
            push_notifications_to_users([(string)$after['owner_uid']], [
                'type'     => 'partner_ad_reviewed',
                'title'    => $ok ? 'Votre publicité est en ligne' : 'Votre publicité a été refusée',
                'body'     => (string)$after['title'] . (!$ok && !empty($after['review_note']) ? ' — ' . (string)$after['review_note'] : ''),
                'link'     => '/espace-adherents?tab=partner-ads',
                'icon'     => 'megaphone',
                'priority' => 'normal',
                'data'     => ['adId' => $after['id']],
            ]);
        },
        // Gestionnaires : tout. Partenaires : leurs propres dépôts.
        // Adhérents : publicités approuvées (période filtrée par canGet).
        'listFilter' => function (array $u, array $qs): array {
            if (partner_ads_is_manager($u)) return [];
            if (is_partner_account($u) || user_has_permission($u, 'ads_submit')) {
                return [['owner_uid', '=', $u['uid']]];
            }
            return [['status', '=', 'approved']];
        },
        'canList' => fn(?array $u) => $u !== null && ($u['status'] === 'active' || is_admin($u)),
        'canGet' => function (?array $u, array $r): bool {
            if (!$u) return false;
            if (partner_ads_is_manager($u)) return true;
            if (($r['owner_uid'] ?? null) === $u['uid']) return true;
            return is_active_member($u) && partner_ads_is_live($r);
        },
        'canCreate' => fn(?array $u, array $p) => $u
            && ($u['status'] === 'active' || is_admin($u))
            && (partner_ads_is_manager($u) || user_has_permission($u, 'ads_submit')),
        'canUpdate' => fn(array $u, array $r, array $patch) => partner_ads_is_manager($u)
            || (($r['owner_uid'] ?? null) === $u['uid'] && $u['status'] === 'active' && user_has_permission($u, 'ads_submit')),
        'canDelete' => fn(array $u, array $r) => partner_ads_is_manager($u)
            || (($r['owner_uid'] ?? null) === $u['uid'] && user_has_permission($u, 'ads_submit')),
    ];

    // ---------------- commission_pvs ----------------
    ensure_column('commission_pvs', 'files', 'JSON NULL');
    ensure_column('commission_pvs', 'type', 'VARCHAR(100) NULL');
    ensure_column('commission_pvs', 'archived_at', 'DATETIME NULL');
    $specs['commission_pvs'] = [
        'table' => 'commission_pvs',
        'idColumn' => 'id',
        'orderBy' => ['created_at', 'DESC'],
        'toView' => function (array $r) {
            $files = [];
            if (!empty($r['files'])) {
                $decoded = json_decode((string)$r['files'], true);
                if (is_array($decoded)) $files = array_values(array_filter($decoded, 'is_array'));
            }
            return [
                'id' => $r['id'],
                'town' => $r['town'],
                'date' => $r['date'],
                'count' => (int)$r['count'],
                'type' => $r['type'] ?? '',
                'files' => $files,
                // Backward-compat for rows created before the multi-file migration.
                'fileBase64' => $r['file_url'] ?? '',
                'fileName' => $r['file_name'] ?? '',
                'archivedAt' => isset($r['archived_at']) ? iso_datetime($r['archived_at']) : null,
                'createdAt' => iso_datetime($r['created_at']),
            ];
        },
        'toRow' => function (array $p) {
            $row = [];
            foreach (['town','date'] as $k) if (array_key_exists($k, $p)) $row[$k] = $p[$k];
            if (array_key_exists('count', $p))      $row['count'] = (int)$p['count'];
            if (array_key_exists('type', $p))       $row['type'] = $p['type'] === null ? null : (string)$p['type'];
            if (array_key_exists('fileBase64', $p)) $row['file_url'] = (string)$p['fileBase64'];
            if (array_key_exists('fileName', $p))   $row['file_name'] = (string)$p['fileName'];
            if (array_key_exists('files', $p)) {
                $row['files'] = is_array($p['files'])
                    ? json_encode(array_values($p['files']), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
                    : null;
            }
            // Archive flag: client sends `archivedAt` as either a serverTimestamp
            // marker (truthy → archive now), an ISO string, or null (unarchive).
            if (array_key_exists('archivedAt', $p)) {
                $val = $p['archivedAt'];
                if ($val === null || $val === '' || $val === false) {
                    $row['archived_at'] = null;
                } else if (is_string($val) && preg_match('/^\d{4}-\d{2}-\d{2}/', $val)) {
                    // Accept ISO datetime as-is (MySQL DATETIME tolerant).
                    $row['archived_at'] = $val;
                } else {
                    // Truthy non-ISO marker (e.g. serverTimestamp shim) → stamp now.
                    $row['archived_at'] = gmdate('Y-m-d H:i:s');
                }
            }
            return $row;
        },
        'afterInsert' => function (array $row, array $view, array $payload): void {
            $town = (string)($view['town'] ?? '');
            $type = (string)($view['type'] ?? '');
            $body = trim($town . ($type !== '' ? ' — ' . $type : ''));
            push_notifications_to_users(resolve_notification_scope('active'), [
                'type'     => 'commission_pv',
                'title'    => 'Nouvel avis de commission',
                'body'     => $body !== '' ? $body : null,
                'link'     => '/espace-adherents?tab=commissions',
                'icon'     => 'clipboard-list',
                'priority' => 'normal',
                'data'     => ['pvId' => $view['id'] ?? null],
            ]);
        },
        'canList' => fn(?array $u) => is_active_member($u),
        'canGet'  => fn(?array $u, array $r) => is_active_member($u),
        'canCreate' => fn(?array $u, array $p) => $u && (is_admin($u) || user_has_permission($u, 'commissions_create') || (is_representative($u) && $u['status'] === 'active')),
        'canUpdate' => fn(array $u, array $r, array $patch) => is_admin($u) || user_has_permission($u, 'commissions_create'),
        'canDelete' => fn(array $u, array $r) => is_admin($u) || user_has_permission($u, 'commissions_create'),
    ];

    // ---------------- jobs ----------------
    // Offres & demandes d'emploi/stage. Les offres sont publiées par les
    // adhérents (source=member, status=approved). Les demandes sont déposées
    // via le formulaire public (source=public, status=pending) puis validées
    // par un modérateur (perm jobs_manage).
    $specs['jobs'] = [
        'table' => 'jobs',
        'idColumn' => 'id',
        'orderBy' => ['created_at', 'DESC'],
        'toView' => fn(array $r) => [
            'id' => $r['id'],
            'kind' => $r['kind'],
            'contractType' => $r['contract_type'],
            'title' => $r['title'],
            'description' => $r['description'],
            'city' => $r['city'],
            'company' => $r['company'],
            'authorUid' => $r['author_uid'],
            'authorName' => $r['author_name'],
            'authorRole' => $r['author_role'],
            'authorEmail' => $r['author_email'],
            'authorPhone' => $r['author_phone'],
            'source' => $r['source'],
            'status' => $r['status'],
            'cvFileId' => $r['cv_file_id'] ?? null,
            'cvFileName' => $r['cv_file_name'] ?? null,
            'createdAt' => iso_datetime($r['created_at']),
        ],
        'toRow' => function (array $p) {
            $row = [];
            if (array_key_exists('kind', $p))         $row['kind'] = (string)$p['kind'];
            if (array_key_exists('contractType', $p)) $row['contract_type'] = $p['contractType'];
            if (array_key_exists('title', $p))        $row['title'] = (string)$p['title'];
            if (array_key_exists('description', $p)) $row['description'] = (string)$p['description'];
            if (array_key_exists('city', $p))         $row['city'] = $p['city'];
            if (array_key_exists('company', $p))      $row['company'] = $p['company'];
            if (array_key_exists('authorUid', $p))    $row['author_uid'] = $p['authorUid'];
            if (array_key_exists('authorName', $p))   $row['author_name'] = $p['authorName'];
            if (array_key_exists('authorRole', $p))   $row['author_role'] = $p['authorRole'];
            if (array_key_exists('authorEmail', $p))  $row['author_email'] = $p['authorEmail'];
            if (array_key_exists('authorPhone', $p))  $row['author_phone'] = $p['authorPhone'];
            if (array_key_exists('source', $p))       $row['source'] = (string)$p['source'];
            if (array_key_exists('status', $p))       $row['status'] = (string)$p['status'];
            if (array_key_exists('cvFileId', $p))     $row['cv_file_id'] = $p['cvFileId'];
            if (array_key_exists('cvFileName', $p))   $row['cv_file_name'] = $p['cvFileName'];
            return $row;
        },
        'validateCreate' => function (array $p): void {
            foreach (['kind', 'title', 'description'] as $k) {
                if (empty($p[$k]) || !is_string($p[$k])) json_error('invalid_input', "Champ requis : $k", 400);
            }
            if (!in_array($p['kind'], ['offer', 'request'], true)) json_error('invalid_input', 'kind invalide.', 400);
            if (!empty($p['authorEmail']) && !filter_var($p['authorEmail'], FILTER_VALIDATE_EMAIL)) {
                json_error('invalid_email', 'Email invalide.', 400);
            }
        },
        'beforeInsert' => function (array $p): array {
            // Lock down server-trusted fields based on the caller context.
            $user = current_user();
            if ($p['kind'] === 'request') {
                // Public requests cannot self-approve.
                $p['source'] = 'public';
                $p['status'] = 'pending';
                $p['authorUid'] = $user['uid'] ?? null;
            } else {
                // Offer — must be authored by a member; auto-approved.
                $p['source'] = 'member';
                $p['status'] = $p['status'] ?? 'approved';
                if ($user) $p['authorUid'] = $user['uid'];
            }
            return $p;
        },
        // Non-moderators see only approved entries (pending/rejected contain
        // submitter contact info from the public form). Anonymous users hit
        // the per-row canGet check below instead — listFilter only fires for
        // authenticated callers in list_collection().
        'listFilter' => function (array $u, array $qs): array {
            if (is_admin($u) || user_has_permission($u, 'jobs_manage')) return [];
            return [['status', '=', 'approved']];
        },
        'canList' => fn(?array $u) => true, // public viewer needs the approved feed
        'canGet'  => function (?array $u, array $r): bool {
            if ($r['status'] === 'approved') return true;
            return $u && (is_admin($u) || user_has_permission($u, 'jobs_manage'));
        },
        'canCreate' => function (?array $u, array $p): bool {
            $kind = $p['kind'] ?? null;
            if ($kind === 'request') return true; // public form
            if ($kind === 'offer') {
                return $u && (is_admin($u) || user_has_permission($u, 'jobs_create') || user_has_permission($u, 'jobs_manage'));
            }
            return false;
        },
        'canUpdate' => fn(array $u, array $r, array $patch) => is_admin($u) || user_has_permission($u, 'jobs_manage'),
        'canDelete' => fn(array $u, array $r) => is_admin($u) || user_has_permission($u, 'jobs_manage'),
    ];

    // ---------------- calls (appels à candidatures) ----------------
    // Publiés par l'administration (perm calls_manage). Les adhérents
    // (calls_view) voient les appels ouverts/clos ; les brouillons restent
    // réservés aux gestionnaires.
    $specs['calls'] = [
        'table' => 'calls',
        'idColumn' => 'id',
        'orderBy' => ['created_at', 'DESC'],
        'toView' => fn(array $r) => [
            'id' => $r['id'],
            'title' => $r['title'],
            'category' => $r['category'],
            'organizer' => $r['organizer'],
            'location' => $r['location'],
            'description' => $r['description'],
            'eligibility' => $r['eligibility'],
            'requiredDocuments' => $r['required_documents'],
            'deadline' => $r['deadline'],
            'externalLink' => $r['external_link'],
            'attachmentFileId' => $r['attachment_file_id'],
            'attachmentFileName' => $r['attachment_file_name'],
            'attachments' => calls_decode_attachments($r),
            'status' => $r['status'],
            'createdBy' => $r['created_by'],
            'createdByName' => $r['created_by_name'],
            'createdAt' => iso_datetime($r['created_at']),
        ],
        'toRow' => function (array $p) {
            $row = [];
            $map = [
                'title' => 'title', 'category' => 'category', 'organizer' => 'organizer',
                'location' => 'location', 'description' => 'description',
                'eligibility' => 'eligibility', 'requiredDocuments' => 'required_documents',
                'externalLink' => 'external_link', 'attachmentFileId' => 'attachment_file_id',
                'attachmentFileName' => 'attachment_file_name', 'status' => 'status',
                'createdBy' => 'created_by', 'createdByName' => 'created_by_name',
            ];
            foreach ($map as $k => $col) {
                if (!array_key_exists($k, $p)) continue;
                $v = $p[$k];
                $row[$col] = ($v === '' || $v === null) && !in_array($k, ['title', 'description', 'status'], true) ? null : $v;
            }
            if (array_key_exists('attachments', $p)) {
                $list = calls_normalize_attachments($p['attachments']);
                $row['attachments'] = $list ? json_encode($list, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) : null;
                $row['attachment_file_id'] = $list[0]['fileId'] ?? null;
                $row['attachment_file_name'] = $list[0]['fileName'] ?? null;
            }
            if (array_key_exists('deadline', $p)) {
                $d = (string)($p['deadline'] ?? '');
                $row['deadline'] = preg_match('/^\d{4}-\d{2}-\d{2}$/', $d) ? $d : null;
            }
            if (isset($row['status']) && !in_array($row['status'], ['draft', 'open', 'closed'], true)) {
                json_error('invalid_input', 'Statut invalide.', 400);
            }
            if (!empty($row['external_link']) && !preg_match('#^https?://#i', (string)$row['external_link'])) {
                json_error('invalid_input', 'Le lien externe doit commencer par http:// ou https://', 400);
            }
            return $row;
        },
        'validateCreate' => function (array $p): void {
            foreach (['title', 'description'] as $k) {
                if (empty($p[$k]) || !is_string($p[$k]) || trim($p[$k]) === '') {
                    json_error('invalid_input', "Champ requis : $k", 400);
                }
            }
        },
        'beforeInsert' => function (array $p): array {
            $user = current_user();
            $p['status'] = $p['status'] ?? 'open';
            if ($user) {
                $p['createdBy'] = $user['uid'];
                $p['createdByName'] = $p['createdByName'] ?? ($user['display_name'] ?? null);
            }
            return $p;
        },
        'afterInsert' => function (array $row, array $view, array $payload): void {
            if (($view['status'] ?? '') !== 'open') return;
            calls_notify_published($view);
        },
        'afterUpdate' => function (array $user, array $old, array $new): void {
            // Brouillon → ouvert : on prévient les adhérents à ce moment-là.
            if (($old['status'] ?? '') === 'draft' && ($new['status'] ?? '') === 'open') {
                $spec = collection_spec('calls');
                calls_notify_published(($spec['toView'])($new));
            }
            // Date limite repoussée ou appel rouvert : les rappels repartent.
            if (($old['deadline'] ?? null) !== ($new['deadline'] ?? null)
                || (($old['status'] ?? '') !== 'open' && ($new['status'] ?? '') === 'open')) {
                db()->prepare('UPDATE calls SET reminder_7_sent_at = NULL, reminder_1_sent_at = NULL WHERE id = ?')
                    ->execute([$new['id']]);
            }
        },
        'listFilter' => function (array $u, array $qs): array {
            if (calls_can_manage($u)) return [];
            return [['status', '!=', 'draft']];
        },
        'canList' => fn(?array $u) => $u && (calls_can_manage($u) || (user_has_permission($u, 'calls_view') && $u['status'] === 'active')),
        'canGet'  => function (?array $u, array $r): bool {
            if (!$u) return false;
            if (calls_can_manage($u)) return true;
            return $r['status'] !== 'draft' && user_has_permission($u, 'calls_view') && $u['status'] === 'active';
        },
        'canCreate' => fn(?array $u, array $p) => $u && calls_can_manage($u),
        'canUpdate' => fn(array $u, array $r, array $patch) => calls_can_manage($u),
        'canDelete' => fn(array $u, array $r) => calls_can_manage($u),
    ];

    // ---------------- call_applications ----------------
    // Candidatures des adhérents. Un adhérent ne voit que les siennes et ne
    // peut que les retirer ; les gestionnaires (calls_manage) voient tout et
    // changent le statut (présélection, retenue, non retenue).
    $specs['call_applications'] = [
        'table' => 'call_applications',
        'idColumn' => 'id',
        'orderBy' => ['created_at', 'DESC'],
        'toView' => fn(array $r) => [
            'id' => $r['id'],
            'callId' => $r['call_id'],
            'callTitle' => $r['call_title'],
            'applicantUid' => $r['applicant_uid'],
            'applicantName' => $r['applicant_name'],
            'applicantEmail' => $r['applicant_email'],
            'applicantPhone' => $r['applicant_phone'],
            'motivation' => $r['motivation'],
            'fileId' => $r['file_id'],
            'fileName' => $r['file_name'],
            'status' => $r['status'],
            'adminNote' => $r['admin_note'],
            'reviewedBy' => $r['reviewed_by'],
            'reviewedAt' => iso_datetime($r['reviewed_at']),
            'createdAt' => iso_datetime($r['created_at']),
        ],
        'toRow' => function (array $p) {
            $row = [];
            $map = [
                'callId' => 'call_id', 'callTitle' => 'call_title',
                'applicantUid' => 'applicant_uid', 'applicantName' => 'applicant_name',
                'applicantEmail' => 'applicant_email', 'applicantPhone' => 'applicant_phone',
                'motivation' => 'motivation', 'fileId' => 'file_id', 'fileName' => 'file_name',
                'status' => 'status', 'adminNote' => 'admin_note', 'reviewedBy' => 'reviewed_by',
            ];
            foreach ($map as $k => $col) {
                if (array_key_exists($k, $p)) $row[$col] = $p[$k];
            }
            if (array_key_exists('reviewedAt', $p)) {
                $ts = $p['reviewedAt'] ? strtotime((string)$p['reviewedAt']) : false;
                $row['reviewed_at'] = $ts ? gmdate('Y-m-d H:i:s', $ts) : null;
            }
            if (isset($row['status']) && !in_array($row['status'], CALL_APPLICATION_STATUSES, true)) {
                json_error('invalid_input', 'Statut invalide.', 400);
            }
            return $row;
        },
        'validateCreate' => function (array $p): void {
            if (empty($p['callId']) || !is_string($p['callId'])) json_error('invalid_input', 'Appel manquant.', 400);
            if (empty($p['motivation']) || !is_string($p['motivation']) || trim($p['motivation']) === '') {
                json_error('invalid_input', 'La lettre de motivation est requise.', 400);
            }
            if (mb_strlen((string)$p['motivation']) > 10000) {
                json_error('invalid_input', 'Texte trop long (10 000 caractères max).', 400);
            }
            if (!empty($p['applicantEmail']) && !filter_var($p['applicantEmail'], FILTER_VALIDATE_EMAIL)) {
                json_error('invalid_email', 'Email invalide.', 400);
            }
        },
        'canCreate' => function (?array $u, array $p): bool {
            if (!$u) return false;
            if (!(is_admin($u) || user_has_permission($u, 'calls_apply'))) return false;
            if ($u['status'] !== 'active' && !is_admin($u)) {
                json_error('forbidden', 'Votre compte doit être actif pour candidater.', 403);
            }
            $stmt = db()->prepare('SELECT * FROM calls WHERE id = ? LIMIT 1');
            $stmt->execute([(string)$p['callId']]);
            $call = $stmt->fetch();
            if (!$call || $call['status'] === 'draft') json_error('not_found', 'Appel introuvable.', 404);
            if ($call['status'] !== 'open') json_error('call_closed', 'Cet appel est clos.', 409);
            if (!empty($call['deadline']) && $call['deadline'] < date('Y-m-d')) {
                json_error('call_closed', 'La date limite de candidature est dépassée.', 409);
            }
            $dup = db()->prepare('SELECT id, status FROM call_applications WHERE call_id = ? AND applicant_uid = ? LIMIT 1');
            $dup->execute([(string)$p['callId'], $u['uid']]);
            $existing = $dup->fetch();
            if ($existing) {
                if ($existing['status'] !== 'withdrawn') {
                    json_error('already_applied', 'Vous avez déjà candidaté à cet appel.', 409);
                }
                // Candidature retirée : on la remplace par la nouvelle.
                db()->prepare('DELETE FROM call_applications WHERE id = ?')->execute([$existing['id']]);
            }
            return true;
        },
        'beforeInsert' => function (array $p): array {
            // Champs de confiance imposés côté serveur.
            $user = current_user();
            $p['applicantUid'] = $user['uid'];
            $p['status'] = 'submitted';
            unset($p['adminNote'], $p['reviewedBy'], $p['reviewedAt'], $p['id']);
            $stmt = db()->prepare('SELECT title FROM calls WHERE id = ? LIMIT 1');
            $stmt->execute([(string)$p['callId']]);
            $p['callTitle'] = (string)($stmt->fetchColumn() ?: '');
            if (empty($p['applicantName'])) $p['applicantName'] = $user['display_name'] ?? null;
            // Email du compte : les emails de suivi ne partent que vers lui.
            $p['applicantEmail'] = $user['email'] ?? null;
            return $p;
        },
        'afterInsert' => function (array $row, array $view, array $payload): void {
            push_notifications_to_users(calls_manager_uids(), [
                'type'     => 'call_application',
                'title'    => 'Nouvelle candidature : ' . (string)($view['callTitle'] ?? ''),
                'body'     => (string)($view['applicantName'] ?? ''),
                'link'     => '/espace-adherents?tab=admin-calls',
                'icon'     => 'file-check',
                'priority' => 'normal',
                'data'     => ['applicationId' => $view['id'] ?? null],
            ]);
            calls_email_application_received($view);
        },
        'afterUpdate' => function (array $user, array $old, array $new): void {
            if (($old['status'] ?? '') === ($new['status'] ?? '')) return;
            if (!in_array($new['status'], ['shortlisted', 'accepted', 'rejected'], true)) return;
            $labels = [
                'shortlisted' => 'présélectionnée',
                'accepted'    => 'retenue',
                'rejected'    => 'non retenue',
            ];
            push_notifications_to_users([(string)$new['applicant_uid']], [
                'type'     => 'call_application_status',
                'title'    => 'Votre candidature a été ' . $labels[$new['status']],
                'body'     => (string)($new['call_title'] ?? ''),
                'link'     => '/espace-adherents?tab=calls',
                'icon'     => $new['status'] === 'rejected' ? 'x-circle' : 'check-circle',
                'priority' => $new['status'] === 'accepted' ? 'high' : 'normal',
                'data'     => ['callId' => $new['call_id']],
            ]);
            calls_email_application_status($new, $labels[$new['status']]);
        },
        'listFilter' => function (array $u, array $qs): array {
            if (calls_can_manage($u)) return [];
            return [['applicant_uid', '=', $u['uid']]];
        },
        'canList' => fn(?array $u) => (bool)$u,
        'canGet'  => fn(?array $u, array $r) => $u && (calls_can_manage($u) || $r['applicant_uid'] === $u['uid']),
        'canUpdate' => function (array $u, array $r, array $patch): bool {
            if (calls_can_manage($u)) {
                // Les gestionnaires ne réécrivent pas le contenu du candidat.
                foreach (array_keys($patch) as $k) {
                    if (!in_array($k, ['status', 'adminNote', 'reviewedBy', 'reviewedAt'], true)) return false;
                }
                return true;
            }
            // Le candidat peut seulement retirer sa candidature tant qu'elle
            // n'a pas été traitée.
            return $r['applicant_uid'] === $u['uid']
                && $r['status'] === 'submitted'
                && array_keys($patch) === ['status']
                && $patch['status'] === 'withdrawn';
        },
        'canDelete' => fn(array $u, array $r) => calls_can_manage($u),
    ];

    // ---------------- contact_messages ----------------
    $specs['contact_messages'] = [
        'table' => 'contact_messages',
        'idColumn' => 'id',
        'orderBy' => ['created_at', 'DESC'],
        'toView' => fn(array $r) => [
            'id' => $r['id'],
            'userId' => $r['user_id'], 'userEmail' => $r['user_email'],
            'userName' => $r['user_name'] ?? null,
            'subject' => $r['subject'], 'message' => $r['message'],
            'fileBase64' => $r['file_url'], 'fileName' => $r['file_name'],
            'status' => $r['status'] ?? 'unread',
            'replied' => isset($r['replied']) ? (bool)$r['replied'] : false,
            'repliedAt' => isset($r['replied_at']) ? iso_datetime($r['replied_at']) : null,
            'repliedBy' => $r['replied_by'] ?? null,
            'replyMessage' => $r['reply_message'] ?? null,
            'createdAt' => iso_datetime($r['created_at']),
        ],
        'toRow' => function (array $p) {
            $row = [];
            if (array_key_exists('userId', $p))     $row['user_id'] = $p['userId'];
            if (array_key_exists('userEmail', $p))  $row['user_email'] = $p['userEmail'];
            if (array_key_exists('userName', $p))   $row['user_name'] = $p['userName'];
            if (array_key_exists('subject', $p))    $row['subject'] = $p['subject'];
            if (array_key_exists('message', $p))    $row['message'] = $p['message'];
            if (array_key_exists('fileBase64', $p)) $row['file_url'] = $p['fileBase64'];
            if (array_key_exists('fileName', $p))   $row['file_name'] = $p['fileName'];
            if (array_key_exists('status', $p)) {
                $s = is_string($p['status']) ? $p['status'] : 'unread';
                $row['status'] = in_array($s, ['unread', 'read', 'archived'], true) ? $s : 'unread';
            }
            if (array_key_exists('replied', $p))     $row['replied'] = $p['replied'] ? 1 : 0;
            if (array_key_exists('repliedAt', $p))   $row['replied_at'] = $p['repliedAt'];
            if (array_key_exists('repliedBy', $p))   $row['replied_by'] = $p['repliedBy'];
            if (array_key_exists('replyMessage', $p)) $row['reply_message'] = $p['replyMessage'];
            return $row;
        },
        'listFilter' => function (array $u, array $qs): array {
            // Non-admins see only their own messages.
            if (is_admin($u) || user_has_permission($u, 'messages_inbox')) return [];
            return [['user_id', '=', $u['uid']]];
        },
        'afterInsert' => function (array $row, array $view, array $payload): void {
            $subject = (string)($view['subject'] ?? '');
            $email   = (string)($view['userEmail'] ?? '');
            push_notifications_to_users(admin_recipient_uids(), [
                'type'       => 'contact_message',
                'title'      => 'Nouveau message',
                'body'       => trim(($email !== '' ? $email . ' — ' : '') . $subject),
                'link'       => '/espace-adherents?tab=admin-messages',
                'icon'       => 'mail',
                'priority'   => 'normal',
                'data'       => ['messageId' => $view['id'] ?? null],
                'senderUid'  => $view['userId']   ?? null,
                'senderName' => $view['userEmail'] ?? null,
            ]);
        },
        'canList' => fn(?array $u) => (bool)$u,
        'canGet'  => fn(?array $u, array $r) => $u && ($r['user_id'] === $u['uid'] || is_admin($u) || user_has_permission($u, 'messages_inbox')),
        'canCreate' => fn(?array $u, array $p) => $u && ($u['status'] === 'active') && (($p['userId'] ?? null) === $u['uid']),
        'canUpdate' => fn(array $u, array $r, array $patch) => is_admin($u) || user_has_permission($u, 'messages_inbox'),
        'canDelete' => fn(array $u, array $r) => is_admin($u) || user_has_permission($u, 'messages_inbox'),
    ];

    // ---------------- documents (library) ----------------
    $specs['documents'] = [
        'table' => 'documents',
        'idColumn' => 'id',
        'orderBy' => ['created_at', 'DESC'],
        'toView' => fn(array $r) => [
            'id' => $r['id'],
            'name' => $r['name'],
            'url' => $r['url'],
            'fileBase64' => $r['url'], // compat alias for legacy frontend code
            'category' => $r['category'],
            'subCategory' => $r['sub_category'],
            // YYYY-MM-DD string (or null) — added by migration 009 for PAU docs.
            'approvalDate' => $r['approval_date'] ?? null,
            'fileType' => $r['file_type'],
            // Archive flag (migration 011) — admins can hide a document from
            // the member-facing list without deleting it.
            'archived' => (bool)($r['archived'] ?? 0),
            'archivedAt' => isset($r['archived_at']) && $r['archived_at']
                ? iso_datetime($r['archived_at']) : null,
            'createdAt' => iso_datetime($r['created_at']),
        ],
        'toRow' => function (array $p) {
            $row = [];
            if (array_key_exists('name', $p))         $row['name'] = $p['name'];
            if (array_key_exists('url', $p))          $row['url'] = $p['url'];
            if (array_key_exists('fileBase64', $p))   $row['url'] = $p['fileBase64'];
            if (array_key_exists('category', $p))     $row['category'] = $p['category'];
            if (array_key_exists('subCategory', $p))  $row['sub_category'] = $p['subCategory'];
            if (array_key_exists('approvalDate', $p)) $row['approval_date'] = $p['approvalDate'] !== '' ? $p['approvalDate'] : null;
            if (array_key_exists('fileType', $p))     $row['file_type'] = $p['fileType'];
            if (array_key_exists('archived', $p)) {
                $row['archived']    = $p['archived'] ? 1 : 0;
                $row['archived_at'] = $p['archived'] ? date('Y-m-d H:i:s') : null;
            }
            return $row;
        },
        // Members see the active library only; admins / library_manage roles
        // see archived rows too (they need to restore or edit them).
        'listFilter' => function (array $u, array $qs): array {
            if (is_admin($u) || user_has_permission($u, 'library_manage')) return [];
            return [['archived', '=', 0]];
        },
        'canList' => fn(?array $u) => is_active_member($u),
        'canGet'  => fn(?array $u, array $r) => is_active_member($u)
            && (!(int)($r['archived'] ?? 0) || is_admin($u) || user_has_permission($u, 'library_manage')),
        'canCreate' => fn(?array $u, array $p) => $u && (is_admin($u) || user_has_permission($u, 'library_manage')),
        'canUpdate' => fn(array $u, array $r, array $patch) => is_admin($u) || user_has_permission($u, 'library_manage'),
        'canDelete' => fn(array $u, array $r) => is_admin($u) || user_has_permission($u, 'library_manage'),
    ];

    // ---------------- profile_updates ----------------
    $specs['profile_updates'] = [
        'table' => 'profile_updates',
        'idColumn' => 'id',
        'orderBy' => ['created_at', 'DESC'],
        'toView' => fn(array $r) => [
            'id' => $r['id'],
            'uid' => $r['uid'], 'userEmail' => $r['user_email'],
            'firstName' => $r['first_name'], 'lastName' => $r['last_name'],
            'mobile' => $r['mobile'], 'category' => $r['category'],
            'licenseNumber' => $r['license_number'], 'address' => $r['address'],
            'status' => $r['status'],
            'createdAt' => iso_datetime($r['created_at']),
        ],
        'toRow' => function (array $p) {
            $row = [];
            if (array_key_exists('uid', $p))           $row['uid'] = $p['uid'];
            if (array_key_exists('userEmail', $p))     $row['user_email'] = $p['userEmail'];
            if (array_key_exists('firstName', $p))     $row['first_name'] = $p['firstName'];
            if (array_key_exists('lastName', $p))      $row['last_name'] = $p['lastName'];
            if (array_key_exists('mobile', $p))        $row['mobile'] = $p['mobile'];
            if (array_key_exists('category', $p))      $row['category'] = $p['category'];
            if (array_key_exists('licenseNumber', $p)) $row['license_number'] = $p['licenseNumber'];
            if (array_key_exists('address', $p))       $row['address'] = $p['address'];
            if (array_key_exists('status', $p))        $row['status'] = $p['status'];
            return $row;
        },
        'listFilter' => function (array $u, array $qs): array {
            if (is_admin($u) || user_has_permission($u, 'profileRequests_manage')) return [];
            return [['uid', '=', $u['uid']]];
        },
        'afterInsert' => function (array $row, array $view, array $payload): void {
            $name = trim(($view['firstName'] ?? '') . ' ' . ($view['lastName'] ?? '')) ?: (string)($view['userEmail'] ?? 'un membre');
            push_notifications_to_users(admin_recipient_uids(), [
                'type'     => 'profile_update_request',
                'title'    => 'Demande de mise à jour de profil',
                'body'     => $name,
                'link'     => '/espace-adherents?tab=admin-profile-requests',
                'icon'     => 'user-cog',
                'priority' => 'normal',
                'data'     => ['requestId' => $view['id'] ?? null],
            ]);
        },
        'canList' => fn(?array $u) => (bool)$u,
        'canGet'  => fn(?array $u, array $r) => $u && ($r['uid'] === $u['uid'] || is_admin($u) || user_has_permission($u, 'profileRequests_manage')),
        'canCreate' => fn(?array $u, array $p) => $u && $u['status'] === 'active' && (($p['uid'] ?? null) === $u['uid']) && (($p['status'] ?? 'pending') === 'pending'),
        'canUpdate' => fn(array $u, array $r, array $patch) => is_admin($u) || user_has_permission($u, 'profileRequests_manage'),
        'canDelete' => fn(array $u, array $r) => is_admin($u) || user_has_permission($u, 'profileRequests_manage'),
    ];

    // ---------------- event_registrations ----------------
    $specs['event_registrations'] = [
        'table' => 'event_registrations',
        'idColumn' => 'id',
        'orderBy' => ['created_at', 'DESC'],
        'toView' => fn(array $r) => [
            'id' => $r['id'],
            'fullName' => $r['full_name'], 'email' => $r['email'],
            'eventTitle' => $r['event_title'], 'message' => $r['message'],
            'createdAt' => iso_datetime($r['created_at']),
        ],
        'toRow' => function (array $p) {
            $row = [];
            if (array_key_exists('fullName', $p))   $row['full_name'] = $p['fullName'];
            if (array_key_exists('email', $p))      $row['email'] = $p['email'];
            if (array_key_exists('eventTitle', $p)) $row['event_title'] = $p['eventTitle'];
            if (array_key_exists('message', $p))    $row['message'] = $p['message'];
            return $row;
        },
        'validateCreate' => function (array $p): void {
            foreach (['fullName','email','eventTitle'] as $k) {
                if (empty($p[$k]) || !is_string($p[$k])) json_error('invalid_input', "Champ requis : $k", 400);
            }
            if (!filter_var($p['email'], FILTER_VALIDATE_EMAIL)) json_error('invalid_email', 'Email invalide.', 400);
        },
        'canList' => fn(?array $u) => $u && (is_admin($u) || user_has_permission($u, 'members_manage')),
        'canGet'  => fn(?array $u, array $r) => $u && (is_admin($u) || user_has_permission($u, 'members_manage')),
        'canCreate' => fn(?array $u, array $p) => true, // public form
        'canUpdate' => fn(array $u, array $r, array $patch) => is_admin($u) || user_has_permission($u, 'members_manage'),
        'canDelete' => fn(array $u, array $r) => is_admin($u) || user_has_permission($u, 'members_manage'),
    ];

    // ---------------- membership_applications ----------------
    $specs['membership_applications'] = [
        'table' => 'membership_applications',
        'idColumn' => 'id',
        'orderBy' => ['created_at', 'DESC'],
        'toView' => fn(array $r) => [
            'id' => $r['id'],
            'fullName' => $r['full_name'],
            'firstName' => $r['first_name'] ?? null,
            'lastName' => $r['last_name'] ?? null,
            'email' => $r['email'], 'phone' => $r['phone'],
            'category' => $r['category'], 'matricule' => $r['matricule'], 'city' => $r['city'],
            'birthDate' => $r['birth_date'] ?? null,
            'memberTypeLetter' => $r['member_type_letter'] ?? null,
            'cvFileName' => $r['cv_file_name'],
            'status' => $r['status'],
            'createdAt' => iso_datetime($r['created_at']),
        ],
        'toRow' => function (array $p) {
            $row = [];
            if (array_key_exists('fullName', $p))         $row['full_name'] = $p['fullName'];
            if (array_key_exists('firstName', $p))        $row['first_name'] = $p['firstName'];
            if (array_key_exists('lastName', $p))         $row['last_name'] = $p['lastName'];
            if (array_key_exists('email', $p))            $row['email'] = $p['email'];
            if (array_key_exists('phone', $p))            $row['phone'] = $p['phone'];
            if (array_key_exists('category', $p))         $row['category'] = $p['category'];
            if (array_key_exists('matricule', $p))        $row['matricule'] = $p['matricule'];
            if (array_key_exists('city', $p))             $row['city'] = $p['city'];
            if (array_key_exists('birthDate', $p))        $row['birth_date'] = $p['birthDate'];
            if (array_key_exists('memberTypeLetter', $p)) $row['member_type_letter'] = $p['memberTypeLetter'];
            if (array_key_exists('cvFileName', $p))       $row['cv_file_name'] = $p['cvFileName'];
            if (array_key_exists('status', $p))           $row['status'] = $p['status'];
            return $row;
        },
        'validateCreate' => function (array $p): void {
            foreach (['firstName','lastName','email','phone','category','city','birthDate','memberTypeLetter'] as $k) {
                if (empty($p[$k]) || !is_string($p[$k])) json_error('invalid_input', "Champ requis : $k", 400);
            }
            if (!filter_var($p['email'], FILTER_VALIDATE_EMAIL)) json_error('invalid_email', 'Email invalide.', 400);
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $p['birthDate'])) json_error('invalid_birthdate', 'Date de naissance invalide.', 400);
            if (strlen($p['memberTypeLetter']) !== 1) json_error('invalid_member_type', 'Type de membre invalide.', 400);
            // Un membre qui possède déjà un compte (actif, suspendu ou archivé)
            // ne doit pas déposer une nouvelle demande : il doit se connecter
            // ou utiliser « mot de passe oublié ».
            $email = strtolower(trim($p['email']));
            $q = db()->prepare('SELECT 1 FROM users WHERE LOWER(email) = ? LIMIT 1');
            $q->execute([$email]);
            if ($q->fetch()) {
                json_error(
                    'account_exists',
                    "Un compte adhérent existe déjà avec cette adresse e-mail. Connectez-vous à l'espace adhérents (ou utilisez « Mot de passe oublié ») au lieu de déposer une nouvelle demande.",
                    409
                );
            }
            $q = db()->prepare("SELECT 1 FROM membership_applications WHERE LOWER(email) = ? AND status = 'pending' LIMIT 1");
            $q->execute([$email]);
            if ($q->fetch()) {
                json_error(
                    'application_pending',
                    'Une demande d\'adhésion est déjà en cours de traitement pour cette adresse e-mail.',
                    409
                );
            }
        },
        'beforeInsert' => function (array $p): array {
            $p['status'] = $p['status'] ?? 'pending';
            // Derive fullName server-side so the admin list keeps working with a single display field.
            if (empty($p['fullName']) && (!empty($p['firstName']) || !empty($p['lastName']))) {
                $p['fullName'] = trim(($p['firstName'] ?? '') . ' ' . ($p['lastName'] ?? ''));
            }
            return $p;
        },
        'afterInsert' => function (array $row, array $view, array $payload): void {
            notify_membership_application($view);
        },
        'canList' => fn(?array $u) => $u && (is_admin($u) || user_has_permission($u, 'members_manage')),
        'canGet'  => fn(?array $u, array $r) => $u && (is_admin($u) || user_has_permission($u, 'members_manage')),
        'canCreate' => fn(?array $u, array $p) => true,
        'canUpdate' => fn(array $u, array $r, array $patch) => is_admin($u) || user_has_permission($u, 'members_manage'),
        'canDelete' => fn(array $u, array $r) => is_admin($u) || user_has_permission($u, 'members_manage'),
    ];

    // ---------------- partner_applications ----------------
    $specs['partner_applications'] = [
        'table' => 'partner_applications',
        'idColumn' => 'id',
        'orderBy' => ['created_at', 'DESC'],
        'toView' => fn(array $r) => [
            'id' => $r['id'],
            'contactName' => $r['contact_name'], 'email' => $r['email'], 'phone' => $r['phone'],
            'companyName' => $r['company_name'], 'activity' => $r['activity'],
            'sponsorshipType' => $r['sponsorship_type'], 'message' => $r['message'],
            'status' => $r['status'],
            'createdAt' => iso_datetime($r['created_at']),
        ],
        'toRow' => function (array $p) {
            $row = [];
            if (array_key_exists('contactName', $p))     $row['contact_name'] = $p['contactName'];
            if (array_key_exists('email', $p))           $row['email'] = $p['email'];
            if (array_key_exists('phone', $p))           $row['phone'] = $p['phone'];
            if (array_key_exists('companyName', $p))     $row['company_name'] = $p['companyName'];
            if (array_key_exists('activity', $p))        $row['activity'] = $p['activity'];
            if (array_key_exists('sponsorshipType', $p)) $row['sponsorship_type'] = $p['sponsorshipType'];
            if (array_key_exists('message', $p))         $row['message'] = $p['message'];
            if (array_key_exists('status', $p))          $row['status'] = $p['status'];
            return $row;
        },
        'validateCreate' => function (array $p): void {
            foreach (['contactName','email','phone','companyName','activity','sponsorshipType'] as $k) {
                if (empty($p[$k]) || !is_string($p[$k])) json_error('invalid_input', "Champ requis : $k", 400);
            }
            if (!filter_var($p['email'], FILTER_VALIDATE_EMAIL)) json_error('invalid_email', 'Email invalide.', 400);
        },
        'beforeInsert' => function (array $p): array {
            $p['status'] = $p['status'] ?? 'pending';
            return $p;
        },
        'afterInsert' => function (array $row, array $view, array $payload): void {
            notify_partner_application($view);
        },
        // Email au demandeur quand le statut passe à accepted / rejected.
        // Le front peut passer notifyApplicant=false pour ne pas l'envoyer,
        // et decisionMessage pour ajouter un message personnel.
        'afterUpdate' => function (array $u, array $before, array $after, array $view, array $patch): ?array {
            $old = (string)($before['status'] ?? '');
            $new = (string)($after['status'] ?? '');
            if ($old === $new || !in_array($new, ['accepted', 'rejected'], true)) return null;
            if (array_key_exists('notifyApplicant', $patch) && !$patch['notifyApplicant']) {
                return ['emailSent' => false];
            }
            $msg = isset($patch['decisionMessage']) ? mb_substr((string)$patch['decisionMessage'], 0, 5000) : '';
            return ['emailSent' => notify_partner_decision($view, $new, $msg)];
        },
        'canList' => fn(?array $u) => $u && (is_admin($u) || user_has_permission($u, 'partners_manage')),
        'canGet'  => fn(?array $u, array $r) => $u && (is_admin($u) || user_has_permission($u, 'partners_manage')),
        'canCreate' => fn(?array $u, array $p) => true,
        'canUpdate' => fn(array $u, array $r, array $patch) => is_admin($u) || user_has_permission($u, 'partners_manage'),
        'canDelete' => fn(array $u, array $r) => is_admin($u) || user_has_permission($u, 'partners_manage'),
    ];

    // ---------------- config ----------------
    // Admin-editable lookup lists used by the member-creation form:
    //   config/villes       → { list: string[] }
    //   config/memberTypes  → { list: { letter, label }[] }
    // Each document id is a well-known key; the JSON payload is spread
    // onto the view so the frontend can read item.list directly.
    //
    // IDs prefixed with `page` (pageHome, pageAbout, pagePartners, ...) hold
    // editable content for the public-facing pages and must be readable
    // without a session. Writes always require super-admin / config_manage.
    $specs['config'] = [
        'table' => 'config',
        'idColumn' => 'id',
        'orderBy' => ['id', 'ASC'],
        'toView' => function (array $r) {
            $value = is_string($r['value']) ? (json_decode($r['value'], true) ?: []) : (array)$r['value'];
            // Comité directeur : pour un visiteur non connecté, on ne livre que
            // les numéros des trésoriers (contacts de paiement) et ceux
            // explicitement marqués « téléphone public ».
            if (($r['id'] ?? '') === 'pageComite' && !current_user()
                && isset($value['content']['members']) && is_array($value['content']['members'])) {
                foreach ($value['content']['members'] as &$m) {
                    if (!is_array($m)) continue;
                    if (empty($m['treasurer']) && empty($m['phonePublic'])) $m['phone'] = '';
                }
                unset($m);
            }
            return array_merge(
                ['id' => $r['id'], 'updatedAt' => iso_datetime($r['updated_at'] ?? null)],
                $value
            );
        },
        'toRow' => function (array $p) {
            // Everything except reserved meta fields is stored as JSON in `value`.
            $value = $p;
            unset($value['id'], $value['updatedAt'], $value['createdAt']);
            return ['value' => json_encode($value, JSON_UNESCAPED_UNICODE)];
        },
        'canList' => fn(?array $u) => (bool)$u,
        'canGet'  => fn(?array $u, array $r) => (bool)$u || (isset($r['id']) && is_string($r['id']) && strpos($r['id'], 'page') === 0),
        'canCreate' => fn(?array $u, array $p) => $u && (is_super_admin($u) || user_has_permission($u, 'config_manage')),
        'canUpdate' => fn(array $u, array $r, array $patch) => is_super_admin($u) || user_has_permission($u, 'config_manage'),
        'canDelete' => fn(array $u, array $r) => is_super_admin($u) || user_has_permission($u, 'config_manage'),
    ];


    // ---------------- notifications ----------------
    // Une ligne par destinataire. Lecture/écriture restreinte au
    // destinataire (sauf admin pour la création unique). Le broadcast
    // multi-destinataires passe par /api/notifications/broadcast.
    $specs['notifications'] = [
        'table' => 'notifications',
        'idColumn' => 'id',
        'orderBy' => ['created_at', 'DESC'],
        'toView' => fn(array $r) => notification_view($r),
        'toRow'  => function (array $p) {
            $row = [];
            if (array_key_exists('recipientUid', $p)) $row['recipient_uid'] = (string)$p['recipientUid'];
            if (array_key_exists('type', $p))         $row['type'] = mb_substr((string)$p['type'], 0, 50);
            if (array_key_exists('title', $p))        $row['title'] = mb_substr((string)$p['title'], 0, 300);
            if (array_key_exists('body', $p))         $row['body'] = $p['body'] === null ? null : (string)$p['body'];
            if (array_key_exists('link', $p))         $row['link'] = $p['link'] === null ? null : mb_substr((string)$p['link'], 0, 500);
            if (array_key_exists('icon', $p))         $row['icon'] = $p['icon'] === null ? null : mb_substr((string)$p['icon'], 0, 50);
            if (array_key_exists('priority', $p)) {
                $row['priority'] = in_array($p['priority'], ['low','normal','high'], true) ? (string)$p['priority'] : 'normal';
            }
            if (array_key_exists('data', $p)) {
                $row['data'] = is_array($p['data']) ? json_encode($p['data'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null;
            }
            if (array_key_exists('senderUid', $p))  $row['sender_uid'] = $p['senderUid'];
            if (array_key_exists('senderName', $p)) $row['sender_name'] = $p['senderName'] === null ? null : mb_substr((string)$p['senderName'], 0, 200);
            if (array_key_exists('readAt', $p)) {
                $row['read_at'] = $p['readAt'] ? gmdate('Y-m-d H:i:s', strtotime((string)$p['readAt']) ?: time()) : null;
            }
            if (array_key_exists('archivedAt', $p)) {
                $row['archived_at'] = $p['archivedAt'] ? gmdate('Y-m-d H:i:s', strtotime((string)$p['archivedAt']) ?: time()) : null;
            }
            return $row;
        },
        'validateCreate' => function (array $p): void {
            if (empty($p['recipientUid']) || !is_string($p['recipientUid'])) {
                json_error('invalid_input', 'recipientUid requis.', 400);
            }
            if (empty($p['title']) || !is_string($p['title'])) {
                json_error('invalid_input', 'title requis.', 400);
            }
        },
        'beforeInsert' => function (array $p): array {
            $p['type'] = $p['type'] ?? 'system';
            $p['priority'] = $p['priority'] ?? 'normal';
            // Stamp the sender from the current session if not provided.
            if (empty($p['senderUid']) || empty($p['senderName'])) {
                $u = current_user();
                if ($u) {
                    $p['senderUid']  = $p['senderUid']  ?? ($u['uid'] ?? null);
                    $p['senderName'] = $p['senderName'] ?? ($u['displayName'] ?? null);
                }
            }
            return $p;
        },
        'listFilter' => function (array $u, array $qs): array {
            // Chaque user ne voit que ses propres notifications, point.
            // Les admins n'ont aucun super-pouvoir ici (c'est leur boîte
            // perso) — pour broadcaster ils utilisent /broadcast.
            return [['recipient_uid', '=', $u['uid']]];
        },
        'canList' => fn(?array $u) => (bool)$u,
        'canGet'  => fn(?array $u, array $r) => $u && ($r['recipient_uid'] === $u['uid'] || is_admin($u)),
        'canCreate' => function (?array $u, array $p): bool {
            if (!$u) return false;
            // Self-create autorisé (helpers internes / tests) — la
            // création par un autre user nécessite un permission admin.
            if (($p['recipientUid'] ?? null) === $u['uid']) return true;
            return is_admin($u) || user_has_permission($u, 'notifications_send');
        },
        'canUpdate' => function (array $u, array $r, array $patch): bool {
            // Le destinataire peut uniquement modifier readAt / archivedAt.
            if ($r['recipient_uid'] !== $u['uid']) return is_admin($u);
            $allowed = ['readAt', 'archivedAt'];
            foreach (array_keys($patch) as $k) {
                if (!in_array($k, $allowed, true)) return false;
            }
            return true;
        },
        'canDelete' => fn(array $u, array $r) => $u && ($r['recipient_uid'] === $u['uid'] || is_admin($u)),
    ];

    // ---------------- notification_preferences ----------------
    // Composite id "{uid}_{type}". Chaque user gère uniquement les siennes.
    $specs['notification_preferences'] = [
        'table' => 'notification_preferences',
        'idColumn' => 'id',
        'orderBy' => ['type', 'ASC'],
        'toView' => fn(array $r) => [
            'id'        => (string)$r['id'],
            'uid'       => (string)$r['uid'],
            'type'      => (string)$r['type'],
            'inApp'     => (int)($r['in_app'] ?? 1) === 1,
            'email'     => (int)($r['email'] ?? 0) === 1,
            'updatedAt' => iso_datetime($r['updated_at'] ?? null),
            'createdAt' => iso_datetime($r['created_at'] ?? null),
        ],
        'toRow' => function (array $p) {
            $row = [];
            if (array_key_exists('uid', $p))   $row['uid']   = (string)$p['uid'];
            if (array_key_exists('type', $p))  $row['type']  = mb_substr((string)$p['type'], 0, 50);
            if (array_key_exists('inApp', $p)) $row['in_app'] = $p['inApp'] ? 1 : 0;
            if (array_key_exists('email', $p)) $row['email']  = $p['email'] ? 1 : 0;
            return $row;
        },
        'beforeInsert' => function (array $p): array {
            // Force l'id composé pour pouvoir l'updater par PUT directement.
            $uid  = (string)($p['uid']  ?? '');
            $type = (string)($p['type'] ?? '');
            if ($uid !== '' && $type !== '') {
                $p['id'] = $uid . '_' . preg_replace('/[^a-zA-Z0-9_-]/', '_', $type);
            }
            return $p;
        },
        'listFilter' => function (array $u, array $qs): array {
            return [['uid', '=', $u['uid']]];
        },
        'canList' => fn(?array $u) => (bool)$u,
        'canGet'  => fn(?array $u, array $r) => $u && $r['uid'] === $u['uid'],
        'canCreate' => fn(?array $u, array $p) => $u && (($p['uid'] ?? null) === $u['uid']),
        'canUpdate' => fn(array $u, array $r, array $patch) => $u && $r['uid'] === $u['uid'],
        'canDelete' => fn(array $u, array $r) => $u && $r['uid'] === $u['uid'],
    ];

    // ---------------- chat_channels ----------------
    $specs['chat_channels'] = [
        'table' => 'chat_channels',
        'idColumn' => 'id',
        'orderBy' => ['last_activity_at', 'DESC'],
        'toView' => fn(array $r) => chat_channel_view($r),
        'toRow'  => function (array $p) {
            $row = [];
            if (array_key_exists('name', $p))            $row['name'] = (string)$p['name'];
            if (array_key_exists('description', $p))     $row['description'] = $p['description'];
            if (array_key_exists('type', $p))            $row['type'] = (string)$p['type'];
            if (array_key_exists('status', $p))          $row['status'] = (string)$p['status'];
            if (array_key_exists('isAllMembers', $p))    $row['is_all_members'] = $p['isAllMembers'] ? 1 : 0;
            if (array_key_exists('memberUids', $p))      $row['member_uids'] = json_encode((array)$p['memberUids'], JSON_UNESCAPED_UNICODE);
            if (array_key_exists('createdBy', $p))       $row['created_by'] = (string)$p['createdBy'];
            if (array_key_exists('createdByName', $p))   $row['created_by_name'] = (string)$p['createdByName'];
            if (array_key_exists('approvedBy', $p))      $row['approved_by'] = $p['approvedBy'];
            if (array_key_exists('approvedAt', $p))      $row['approved_at'] = chat_to_datetime($p['approvedAt']);
            if (array_key_exists('rejectedReason', $p))  $row['rejected_reason'] = $p['rejectedReason'];
            if (array_key_exists('iconColor', $p))       $row['icon_color'] = $p['iconColor'];
            if (array_key_exists('lastMessage', $p))     $row['last_message'] = $p['lastMessage'] === null ? null : json_encode($p['lastMessage'], JSON_UNESCAPED_UNICODE);
            if (array_key_exists('lastActivityAt', $p))  $row['last_activity_at'] = chat_to_datetime($p['lastActivityAt']);
            return $row;
        },
        'validateCreate' => function (array $p): void {
            if (empty($p['name']) || !is_string($p['name'])) json_error('invalid_input', 'Nom de canal requis.', 400);
            if (mb_strlen($p['name']) > 80) json_error('invalid_input', 'Nom de canal trop long.', 400);
        },
        'beforeInsert' => function (array $p): array {
            $p['type']   = $p['type']   ?? 'custom';
            $p['status'] = $p['status'] ?? 'pending';
            $p['memberUids'] = $p['memberUids'] ?? [];
            $p['lastActivityAt'] = $p['lastActivityAt'] ?? gmdate('c');
            return $p;
        },
        'canList' => fn(?array $u) => $u && (is_admin($u) || user_has_permission($u, 'chat_use') || user_has_permission($u, 'chat_manage')),
        'canGet'  => fn(?array $u, array $r) => $u && chat_user_can_access_channel_row($u, $r),
        'canCreate' => function (?array $u, array $p): bool {
            if (!$u) return false;
            if (is_admin($u) || user_has_permission($u, 'chat_manage')) return true;
            if (!user_has_permission($u, 'chat_create_channel')) return false;
            // Members proposing channels: status forced to 'pending' here
            return ($p['status'] ?? 'pending') === 'pending';
        },
        'canUpdate' => function (array $u, array $r, array $patch): bool {
            if (is_admin($u) || user_has_permission($u, 'chat_manage')) return true;
            // Creator may edit their own channel (members, description, lastMessage/Activity)
            if ($r['created_by'] !== $u['uid']) {
                // Any channel member may bump lastMessage / lastActivityAt by sending
                $allowedKeys = ['lastMessage', 'lastActivityAt'];
                foreach (array_keys($patch) as $k) {
                    if (!in_array($k, $allowedKeys, true)) return false;
                }
                return chat_user_can_access_channel_row($u, $r);
            }
            // Creator may not change status (admin only)
            if (isset($patch['status']) && $patch['status'] !== $r['status']) return false;
            return true;
        },
        'canDelete' => fn(array $u, array $r) => is_admin($u) || user_has_permission($u, 'chat_manage') || $r['created_by'] === $u['uid'],
    ];

    // ---------------- chat_messages ----------------
    $specs['chat_messages'] = [
        'table' => 'chat_messages',
        'idColumn' => 'id',
        'orderBy' => ['created_at', 'ASC'],
        'toView' => fn(array $r) => chat_message_view($r),
        'toRow'  => function (array $p) {
            $row = [];
            if (array_key_exists('channelId', $p))        $row['channel_id'] = (string)$p['channelId'];
            if (array_key_exists('text', $p))             $row['text'] = (string)$p['text'];
            if (array_key_exists('senderId', $p))         $row['sender_id'] = (string)$p['senderId'];
            if (array_key_exists('senderName', $p))       $row['sender_name'] = (string)$p['senderName'];
            if (array_key_exists('senderPhoto', $p))      $row['sender_photo'] = $p['senderPhoto'];
            if (array_key_exists('replyTo', $p))          $row['reply_to'] = $p['replyTo'] === null ? null : json_encode($p['replyTo'], JSON_UNESCAPED_UNICODE);
            if (array_key_exists('attachmentUrl', $p))    $row['attachment_url'] = $p['attachmentUrl'];
            if (array_key_exists('attachmentId', $p))     $row['attachment_id'] = $p['attachmentId'];
            if (array_key_exists('attachmentName', $p))   $row['attachment_name'] = $p['attachmentName'];
            if (array_key_exists('attachmentType', $p))   $row['attachment_type'] = $p['attachmentType'];
            if (array_key_exists('attachmentSize', $p))   $row['attachment_size'] = $p['attachmentSize'] === null ? null : (int)$p['attachmentSize'];
            if (array_key_exists('reactions', $p))        $row['reactions'] = $p['reactions'] === null ? null : json_encode((object)$p['reactions'], JSON_UNESCAPED_UNICODE);
            if (array_key_exists('editedAt', $p))         $row['edited_at'] = chat_to_datetime($p['editedAt']);
            if (array_key_exists('deletedAt', $p))        $row['deleted_at'] = chat_to_datetime($p['deletedAt']);
            return $row;
        },
        'validateCreate' => function (array $p): void {
            if (empty($p['channelId']) || !is_string($p['channelId'])) json_error('invalid_input', 'channelId requis.', 400);
            $hasText = !empty($p['text']) && is_string($p['text']);
            $hasFile = !empty($p['attachmentUrl']);
            if (!$hasText && !$hasFile) json_error('invalid_input', 'Message vide.', 400);
        },
        'listFilter' => function (array $u, array $qs): array {
            $cid = null;
            $where = (array)($qs['where'] ?? []);
            foreach ($where as $w) {
                $parts = explode(':', (string)$w, 3);
                if (count($parts) === 3 && $parts[0] === 'channel_id' && $parts[1] === '=') $cid = $parts[2];
            }
            if ($cid === null) json_error('bad_request', 'channel_id requis pour lister les messages.', 400);
            if (!chat_user_can_access_channel_id($u, $cid)) json_error('forbidden', 'Canal non autorisé.', 403);
            return [];
        },
        'canList' => fn(?array $u) => $u && (is_admin($u) || user_has_permission($u, 'chat_use') || user_has_permission($u, 'chat_manage')),
        'canGet'  => function (?array $u, array $r) {
            if (!$u) return false;
            return chat_user_can_access_channel_id($u, (string)$r['channel_id']);
        },
        'canCreate' => function (?array $u, array $p): bool {
            if (!$u) return false;
            if (!user_has_permission($u, 'chat_use') && !is_admin($u)) return false;
            if (($p['senderId'] ?? null) !== $u['uid']) return false;
            return chat_user_can_access_channel_id($u, (string)($p['channelId'] ?? ''));
        },
        'canUpdate' => function (array $u, array $r, array $patch): bool {
            if (is_admin($u) || user_has_permission($u, 'chat_manage')) return true;
            if (!chat_user_can_access_channel_id($u, (string)$r['channel_id'])) return false;
            // Sender may edit text / soft-delete; any member may toggle reactions
            $patchKeys = array_keys($patch);
            $forSenderOnly = ['text', 'editedAt', 'deletedAt', 'attachmentUrl', 'attachmentId', 'attachmentName', 'attachmentType', 'attachmentSize'];
            foreach ($patchKeys as $k) {
                if ($k === 'reactions') continue;
                if (in_array($k, $forSenderOnly, true)) {
                    if ($r['sender_id'] !== $u['uid']) return false;
                    continue;
                }
                return false; // other fields are not editable
            }
            return true;
        },
        'canDelete' => fn(array $u, array $r) => is_admin($u) || user_has_permission($u, 'chat_manage') || $r['sender_id'] === $u['uid'],
    ];

    // ---------------- chat_channel_reads ----------------
    $specs['chat_channel_reads'] = [
        'table' => 'chat_channel_reads',
        'idColumn' => 'id',
        'orderBy' => ['last_read_at', 'DESC'],
        'toView' => fn(array $r) => [
            'id' => $r['id'],
            'channelId' => $r['channel_id'],
            'uid' => $r['uid'],
            'lastReadAt' => iso_datetime($r['last_read_at']),
        ],
        'toRow' => function (array $p) {
            $row = [];
            if (array_key_exists('channelId', $p))  $row['channel_id'] = (string)$p['channelId'];
            if (array_key_exists('uid', $p))        $row['uid'] = (string)$p['uid'];
            if (array_key_exists('lastReadAt', $p)) $row['last_read_at'] = chat_to_datetime($p['lastReadAt']);
            return $row;
        },
        'beforeInsert' => function (array $p): array {
            $p['lastReadAt'] = $p['lastReadAt'] ?? gmdate('c');
            return $p;
        },
        'listFilter' => function (array $u, array $qs): array {
            // Users may only list their own read markers.
            return [['uid', '=', $u['uid']]];
        },
        'canList' => fn(?array $u) => (bool)$u,
        'canGet'  => fn(?array $u, array $r) => $u && $r['uid'] === $u['uid'],
        'canCreate' => fn(?array $u, array $p) => $u && (($p['uid'] ?? null) === $u['uid']),
        'canUpdate' => fn(array $u, array $r, array $patch) => $u && $r['uid'] === $u['uid'],
        'canDelete' => fn(array $u, array $r) => $u && ($r['uid'] === $u['uid'] || is_admin($u)),
    ];

    return $specs;
}

/**
 * Helpers shared by chat collection specs.
 */
function chat_channel_view(array $r): array
{
    $members = $r['member_uids'];
    if (is_string($members)) $members = json_decode($members, true) ?: [];
    $lastMessage = $r['last_message'];
    if (is_string($lastMessage)) $lastMessage = json_decode($lastMessage, true) ?: null;
    if (is_array($lastMessage) && isset($lastMessage['createdAt'])) {
        $lastMessage['createdAt'] = iso_datetime($lastMessage['createdAt']);
    }
    return [
        'id' => $r['id'],
        'name' => $r['name'],
        'description' => $r['description'],
        'type' => $r['type'],
        'status' => $r['status'],
        'isAllMembers' => (bool)$r['is_all_members'],
        'memberUids' => is_array($members) ? array_values($members) : [],
        'createdBy' => $r['created_by'],
        'createdByName' => $r['created_by_name'],
        'approvedBy' => $r['approved_by'],
        'approvedAt' => iso_datetime($r['approved_at']),
        'rejectedReason' => $r['rejected_reason'],
        'iconColor' => $r['icon_color'],
        'lastMessage' => $lastMessage,
        'lastActivityAt' => iso_datetime($r['last_activity_at']),
        'createdAt' => iso_datetime($r['created_at']),
    ];
}

function chat_message_view(array $r): array
{
    $reactions = $r['reactions'];
    if (is_string($reactions)) $reactions = json_decode($reactions, true) ?: new stdClass();
    $replyTo = $r['reply_to'];
    if (is_string($replyTo)) $replyTo = json_decode($replyTo, true) ?: null;
    return [
        'id' => $r['id'],
        'channelId' => $r['channel_id'],
        'text' => $r['text'],
        'senderId' => $r['sender_id'],
        'senderName' => $r['sender_name'],
        'senderPhoto' => $r['sender_photo'],
        'replyTo' => $replyTo,
        'attachmentUrl' => $r['attachment_url'],
        'attachmentId' => $r['attachment_id'],
        'attachmentName' => $r['attachment_name'],
        'attachmentType' => $r['attachment_type'],
        'attachmentSize' => $r['attachment_size'] === null ? null : (int)$r['attachment_size'],
        'reactions' => $reactions,
        'editedAt' => iso_datetime($r['edited_at']),
        'deletedAt' => iso_datetime($r['deleted_at']),
        'createdAt' => iso_datetime($r['created_at']),
    ];
}

function chat_user_can_access_channel_row(array $u, array $r): bool
{
    if (is_admin($u) || user_has_permission($u, 'chat_manage')) return true;
    if (($r['status'] ?? 'pending') !== 'approved') return $r['created_by'] === $u['uid'];
    // Les comptes partenaires ne font pas partie des canaux « tous les membres ».
    if ((int)($r['is_all_members'] ?? 0)) return !is_partner_account($u);
    $members = $r['member_uids'];
    if (is_string($members)) $members = json_decode($members, true) ?: [];
    return is_array($members) && in_array($u['uid'], $members, true);
}

function chat_user_can_access_channel_id(array $u, string $channelId): bool
{
    if ($channelId === '') return false;
    static $cache = [];
    $key = $u['uid'] . '|' . $channelId;
    if (array_key_exists($key, $cache)) return $cache[$key];
    $stmt = db()->prepare('SELECT * FROM chat_channels WHERE id = ? LIMIT 1');
    $stmt->execute([$channelId]);
    $row = $stmt->fetch();
    return $cache[$key] = ($row ? chat_user_can_access_channel_row($u, $row) : false);
}

function chat_to_datetime($value): ?string
{
    if ($value === null || $value === '') return null;
    if (!is_string($value)) return null;
    $ts = strtotime($value);
    if ($ts === false) return null;
    return gmdate('Y-m-d H:i:s', $ts);
}

// ==============================================================
// Generic handlers
// ==============================================================

function list_collection(array $spec): void
{
    $user = current_user();
    if (!($spec['canList'])($user)) {
        json_error('forbidden', 'Lecture non autorisée.', 403);
    }

    $orderCol = $spec['orderBy'][0];
    $orderDir = $spec['orderBy'][1];
    // Accept ?orderBy=field:asc|desc
    if (isset($_GET['orderBy'])) {
        [$f, $d] = array_pad(explode(':', (string)$_GET['orderBy']), 2, 'desc');
        if (preg_match('/^[a-zA-Z_][a-zA-Z0-9_]*$/', $f)) { $orderCol = $f; }
        $orderDir = strtoupper($d) === 'ASC' ? 'ASC' : 'DESC';
    }

    $where = [];
    $params = [];
    // Optional listFilter closure can force where-clauses (e.g. scope to current user)
    if (isset($spec['listFilter']) && $user) {
        foreach (($spec['listFilter'])($user, $_GET) as $f) {
            $where[] = "`{$f[0]}` {$f[1]} ?";
            $params[] = $f[2];
        }
    }
    // Client-provided ?where=col:op:value (repeatable). Only =, !=, <, <=, >, >= allowed.
    $clientWhere = $_GET['where'] ?? [];
    if (is_string($clientWhere)) $clientWhere = [$clientWhere];
    foreach ($clientWhere as $wEntry) {
        $parts = explode(':', (string)$wEntry, 3);
        if (count($parts) !== 3) continue;
        [$col, $op, $val] = $parts;
        if (!preg_match('/^[a-zA-Z_][a-zA-Z0-9_]*$/', $col)) continue;
        if (!in_array($op, ['=', '!=', '<', '<=', '>', '>='], true)) continue;
        $where[] = "`$col` $op ?";
        $params[] = $val;
    }

    $sql = "SELECT * FROM `{$spec['table']}`";
    if ($where) $sql .= ' WHERE ' . implode(' AND ', $where);
    $sql .= " ORDER BY `$orderCol` $orderDir";
    $stmt = db()->prepare($sql);
    $stmt->execute($params);

    $items = [];
    foreach ($stmt->fetchAll() as $row) {
        // Per-row read check (e.g. row-level ownership)
        if (isset($spec['canGet']) && !($spec['canGet'])($user, $row)) continue;
        $items[] = ($spec['toView'])($row);
    }
    json_response(['items' => $items]);
}

function get_one(array $spec, string $id): void
{
    $user = current_user();
    $stmt = db()->prepare("SELECT * FROM `{$spec['table']}` WHERE `{$spec['idColumn']}` = ? LIMIT 1");
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) json_error('not_found', 'Document introuvable.', 404);
    if (!($spec['canGet'])($user, $row)) {
        json_error('forbidden', 'Lecture non autorisée.', 403);
    }
    json_response(['item' => ($spec['toView'])($row)]);
}

function create_one(array $spec): void
{
    $user = current_user();
    $payload = read_json_body();

    if (isset($spec['validateCreate'])) ($spec['validateCreate'])($payload);
    if (!($spec['canCreate'])($user, $payload)) {
        json_error('forbidden', 'Création non autorisée.', 403);
    }
    if (isset($spec['beforeInsert'])) $payload = ($spec['beforeInsert'])($payload);

    $row = ($spec['toRow'])($payload);

    // IDs: prefer client-supplied one (e.g. users/{uid} with firebase UID during migration)
    $idCol = $spec['idColumn'];
    $id = (string)($payload['id'] ?? $payload[$idCol] ?? $payload['uid'] ?? '');
    if ($id === '') $id = new_id($idCol === 'uid' ? 24 : 20);
    $row[$idCol] = $id;

    if (empty($row['created_at'])) $row['created_at'] = gmdate('Y-m-d H:i:s');

    $cols = array_keys($row);
    $placeholders = array_map(fn($c) => ":$c", $cols);
    $sql = "INSERT INTO `{$spec['table']}` (`" . implode('`, `', $cols) . "`) VALUES (" . implode(', ', $placeholders) . ')';
    $stmt = db()->prepare($sql);
    foreach ($row as $k => $v) $stmt->bindValue(":$k", $v);
    $stmt->execute();

    $get = db()->prepare("SELECT * FROM `{$spec['table']}` WHERE `$idCol` = ? LIMIT 1");
    $get->execute([$id]);
    $freshRow = $get->fetch();
    $view = ($spec['toView'])($freshRow);

    // Optional after-insert hook — used for notification emails, audit logging, etc.
    // Failures are logged but never block the 200 response (the row is already saved).
    if (isset($spec['afterInsert'])) {
        try {
            ($spec['afterInsert'])($freshRow, $view, $payload);
        } catch (Throwable $e) {
            error_log('afterInsert hook failed for ' . $spec['table'] . ': ' . $e->getMessage());
        }
    }

    json_response(['item' => $view]);
}

function update_one(array $spec, string $id): void
{
    $user = require_auth();
    $get = db()->prepare("SELECT * FROM `{$spec['table']}` WHERE `{$spec['idColumn']}` = ? LIMIT 1");
    $get->execute([$id]);
    $row = $get->fetch();
    if (!$row) json_error('not_found', 'Document introuvable.', 404);

    $patch = read_json_body();
    if (!($spec['canUpdate'])($user, $row, $patch)) {
        json_error('forbidden', 'Modification non autorisée.', 403);
    }
    // Optional hook: validate / normalise the patch with knowledge of the
    // caller and the current row (e.g. force re-review on content change).
    if (isset($spec['beforeUpdate'])) $patch = ($spec['beforeUpdate'])($user, $row, $patch);

    $patchRow = ($spec['toRow'])($patch);
    if (!$patchRow) {
        json_response(['item' => ($spec['toView'])($row)]);
    }

    $assign = [];
    foreach ($patchRow as $col => $_) $assign[] = "`$col` = :$col";
    $sql = "UPDATE `{$spec['table']}` SET " . implode(', ', $assign) . " WHERE `{$spec['idColumn']}` = :_id";
    $stmt = db()->prepare($sql);
    foreach ($patchRow as $k => $v) $stmt->bindValue(":$k", $v);
    $stmt->bindValue(':_id', $id);
    $stmt->execute();

    $get->execute([$id]);
    $freshRow = $get->fetch();
    $view = ($spec['toView'])($freshRow);

    // Hook optionnel après mise à jour : ($user, $avant, $après, $view, $patch).
    // Peut renvoyer un tableau fusionné dans la réponse (ex. emailSent).
    // Ne bloque jamais la réponse.
    $extra = [];
    if (isset($spec['afterUpdate'])) {
        try {
            $res = ($spec['afterUpdate'])($user, $row, $freshRow, $view, $patch);
            if (is_array($res)) $extra = $res;
        } catch (Throwable $e) {
            error_log('afterUpdate hook failed for ' . $spec['table'] . ': ' . $e->getMessage());
        }
    }

    json_response(array_merge(['item' => $view], $extra));
}

function delete_one(array $spec, string $id): void
{
    $user = require_auth();
    $get = db()->prepare("SELECT * FROM `{$spec['table']}` WHERE `{$spec['idColumn']}` = ? LIMIT 1");
    $get->execute([$id]);
    $row = $get->fetch();
    if (!$row) json_error('not_found', 'Document introuvable.', 404);

    if (!($spec['canDelete'])($user, $row)) {
        json_error('forbidden', 'Suppression non autorisée.', 403);
    }
    // Optional hook: clean up dependent rows before the delete.
    if (isset($spec['beforeDelete'])) ($spec['beforeDelete'])($user, $row);
    db()->prepare("DELETE FROM `{$spec['table']}` WHERE `{$spec['idColumn']}` = ?")->execute([$id]);
    json_response(['ok' => true]);
}

/**
 * POST /collections/contact_messages/<id>/reply
 * Body: { body: string }
 *
 * Sends an HTML email via SMTP to the message author, then marks the row
 * as replied. SMTP failures are non-fatal — the DB update still happens
 * so the admin sees the reply was recorded; the response carries
 * { emailSent: false } so the UI can warn.
 */
function contact_messages_reply(string $id): void
{
    $user = require_auth();
    if (!is_admin($user) && !user_has_permission($user, 'messages_inbox')) {
        json_error('forbidden', 'Permission requise : messages_inbox', 403);
    }

    $pdo = db();
    $get = $pdo->prepare('SELECT * FROM `contact_messages` WHERE `id` = ? LIMIT 1');
    $get->execute([$id]);
    $row = $get->fetch();
    if (!$row) json_error('not_found', 'Message introuvable.', 404);

    $payload = read_json_body();
    $body = isset($payload['body']) && is_string($payload['body']) ? trim($payload['body']) : '';
    if ($body === '') json_error('invalid_input', 'Le corps de la réponse est requis.', 400);
    if (mb_strlen($body) > 10000) json_error('invalid_input', 'Réponse trop longue (10 000 caractères max).', 400);

    $toEmail = (string)($row['user_email'] ?? '');
    if ($toEmail === '' || !filter_var($toEmail, FILTER_VALIDATE_EMAIL)) {
        json_error('invalid_input', 'Le message ne contient pas d\'adresse email valide.', 400);
    }
    $toName = (string)($row['user_name'] ?? $toEmail);
    $originalSubject = (string)($row['subject'] ?? '');
    $subject = 'Re: ' . ($originalSubject !== '' ? $originalSubject : 'Votre message');

    $original = (string)($row['message'] ?? '');
    $bodyHtml = nl2br(htmlspecialchars($body, ENT_QUOTES | ENT_HTML5, 'UTF-8'));
    $originalHtml = nl2br(htmlspecialchars($original, ENT_QUOTES | ENT_HTML5, 'UTF-8'));
    $sentAt = date('d/m/Y H:i');

    $html = <<<HTML
<!DOCTYPE html>
<html lang="fr"><body style="font-family: Arial, Helvetica, sans-serif; color:#1f2937; max-width:640px; margin:0 auto; padding:24px;">
  <p>Bonjour,</p>
  <div style="margin:16px 0; line-height:1.6;">{$bodyHtml}</div>
  <p style="margin:24px 0 8px 0;">Cordialement,<br/>L'Association des Architectes de Jerba</p>
  <hr style="border:none; border-top:1px solid #e5e7eb; margin:24px 0;"/>
  <div style="font-size:12px; color:#6b7280;">
    <p style="margin:0 0 8px 0;"><strong>Message d'origine</strong> ({$sentAt})</p>
    <blockquote style="border-left:3px solid #d1d5db; padding-left:12px; margin:0; color:#4b5563;">{$originalHtml}</blockquote>
  </div>
</body></html>
HTML;

    $emailSent = false;
    try {
        $emailSent = send_mail($toEmail, $toName, $subject, $html, $body);
    } catch (Throwable $e) {
        error_log('[contact_messages_reply] mail error: ' . $e->getMessage());
        $emailSent = false;
    }

    $upd = $pdo->prepare(
        'UPDATE `contact_messages`
            SET `replied` = 1,
                `replied_at` = NOW(),
                `replied_by` = :uid,
                `reply_message` = :msg,
                `status` = CASE WHEN `status` = \'unread\' THEN \'read\' ELSE `status` END
          WHERE `id` = :id'
    );
    $upd->execute([
        ':uid' => (string)$user['uid'],
        ':msg' => $body,
        ':id'  => $id,
    ]);

    $get->execute([$id]);
    $fresh = $get->fetch();
    $spec = collection_spec('contact_messages');
    json_response([
        'item' => ($spec['toView'])($fresh),
        'emailSent' => $emailSent,
    ]);
}

/* -----------------------------------------------------------------
 * Espace publicitaire partenaires — helpers
 * ----------------------------------------------------------------- */

function partner_ads_is_manager(?array $u): bool
{
    return $u !== null && (is_admin($u) || user_has_permission($u, 'ads_manage'));
}

function partner_account_uid_visible(array $partnerRow): bool
{
    $u = current_user();
    if (!$u) return false;
    if (is_admin($u) || user_has_permission($u, 'partners_manage') || user_has_permission($u, 'ads_manage')) return true;
    return !empty($partnerRow['account_uid']) && $partnerRow['account_uid'] === $u['uid'];
}

/** Garde uniquement les champs éditables (+ extras autorisés). */
function partner_ads_whitelist(array $p, array $extra = []): array
{
    $editable = ['kind', 'title', 'description', 'imageUrl', 'imageFileId', 'linkUrl',
                 'ctaLabel', 'promoCode', 'startsAt', 'endsAt', 'placements'];
    $keep = array_merge($editable, $extra);
    return array_intersect_key($p, array_flip($keep));
}

function partner_ads_row_to_payload(array $r): array
{
    return [
        'kind' => $r['kind'], 'title' => $r['title'], 'description' => $r['description'],
        'imageUrl' => $r['image_url'], 'linkUrl' => $r['link_url'], 'ctaLabel' => $r['cta_label'],
        'promoCode' => $r['promo_code'], 'startsAt' => $r['starts_at'], 'endsAt' => $r['ends_at'],
        'placements' => partner_ads_decode_placements($r['placements'] ?? null),
    ];
}

/**
 * Emplacements et formats autorisés. Miroir : AD_PLACEMENTS dans
 * src/lib/partnerAds.ts.
 */
const PARTNER_AD_FORMATS = [
    'banner'   => ['split', 'wide', 'cinema', 'custom'],
    'showcase' => ['card', 'portrait', 'square', 'image', 'custom'],
    'sidebar'  => ['card', 'square', 'tall', 'custom'],
];

function partner_ads_decode_placements($raw): ?array
{
    if ($raw === null || $raw === '') return null;
    $v = is_string($raw) ? json_decode($raw, true) : $raw;
    return is_array($v) ? $v : null;
}

/** Valide et normalise la configuration des emplacements (ou null). */
function partner_ads_normalize_placements($raw): ?array
{
    global $CONFIG;
    if ($raw === null || $raw === '') return null;
    if (!is_array($raw)) json_error('invalid_input', 'Emplacements invalides.', 400);
    $base = rtrim((string)($CONFIG['site']['uploads_base'] ?? '/api/files'), '/') . '/';
    $out = [];
    $enabled = 0;
    foreach (PARTNER_AD_FORMATS as $slot => $formats) {
        $c = $raw[$slot] ?? null;
        if (!is_array($c)) $c = ['enabled' => false];
        $format = (string)($c['format'] ?? $formats[0]);
        if (!in_array($format, $formats, true)) json_error('invalid_input', 'Format d\'emplacement invalide.', 400);
        $fit = (string)($c['fit'] ?? 'cover');
        if (!in_array($fit, ['cover', 'contain'], true)) $fit = 'cover';
        $bg = (string)($c['bg'] ?? '#0a192f');
        if (!preg_match('/^#[0-9a-fA-F]{6}$/', $bg)) $bg = '#0a192f';
        $img = trim((string)($c['imageUrl'] ?? ''));
        if ($img !== '' && strpos($img, $base) !== 0) {
            json_error('invalid_input', 'Visuel d\'emplacement invalide (image déposée via le formulaire).', 400);
        }
        $on = !empty($c['enabled']);
        if ($on) $enabled++;
        // Format sur mesure : ratio entier W:H borné (0,25 à 5).
        $rw = max(1, min(100, (int)($c['ratioW'] ?? 16)));
        $rh = max(1, min(100, (int)($c['ratioH'] ?? 10)));
        if ($rw / $rh < 0.25 || $rw / $rh > 5) json_error('invalid_input', 'Ratio sur mesure hors limites (entre 1:4 et 5:1).', 400);
        $panel = $c['panelBg'] ?? null;
        $panel = (is_string($panel) && preg_match('/^#[0-9a-fA-F]{6}$/', $panel)) ? strtolower($panel) : null;
        $out[$slot] = [
            'enabled' => $on,
            'format' => $format,
            'fit' => $fit,
            'bg' => strtolower($bg),
            'imageUrl' => $img !== '' ? $img : null,
            'imageFileId' => ($img !== '' && !empty($c['imageFileId'])) ? substr((string)$c['imageFileId'], 0, 64) : null,
            'ratioW' => $rw,
            'ratioH' => $rh,
            'withText' => !empty($c['withText']),
            'zoom' => round(max(1.0, min(3.0, (float)($c['zoom'] ?? 1))), 2),
            'posX' => max(0, min(100, (int)round((float)($c['posX'] ?? 50)))),
            'posY' => max(0, min(100, (int)round((float)($c['posY'] ?? 50)))),
            'panelBg' => $panel,
            'textColor' => ($c['textColor'] ?? '') === 'dark' ? 'dark' : (($c['textColor'] ?? '') === 'light' ? 'light' : null),
            'imageSide' => ($c['imageSide'] ?? '') === 'right' ? 'right' : 'left',
            'showBadge' => !array_key_exists('showBadge', $c) || !empty($c['showBadge']),
        ];
    }
    if ($enabled === 0) json_error('invalid_input', 'Choisissez au moins un emplacement.', 400);
    return $out;
}

function partner_ads_validate(array $p, bool $isCreate): void
{
    global $CONFIG;
    $title = trim((string)($p['title'] ?? ''));
    if ($title === '') json_error('invalid_input', 'Le titre est requis.', 400);
    if (mb_strlen($title) > 120) json_error('invalid_input', 'Titre trop long (120 caractères max).', 400);
    if (mb_strlen((string)($p['description'] ?? '')) > 300) {
        json_error('invalid_input', 'Description trop longue (300 caractères max).', 400);
    }
    if (!in_array($p['kind'] ?? 'offer', ['offer', 'product'], true)) {
        json_error('invalid_input', 'Type de publicité invalide.', 400);
    }
    // Le visuel doit provenir de nos propres uploads (pas de hotlink externe).
    $img = (string)($p['imageUrl'] ?? '');
    $base = rtrim((string)($CONFIG['site']['uploads_base'] ?? '/api/files'), '/') . '/';
    if ($isCreate || array_key_exists('imageUrl', $p)) {
        if ($img === '' || strpos($img, $base) !== 0) {
            json_error('invalid_input', 'Visuel requis (image déposée via le formulaire).', 400);
        }
    }
    $link = trim((string)($p['linkUrl'] ?? ''));
    if ($link !== '') {
        $scheme = strtolower((string)parse_url($link, PHP_URL_SCHEME));
        if (!filter_var($link, FILTER_VALIDATE_URL) || !in_array($scheme, ['http', 'https'], true)) {
            json_error('invalid_input', 'Lien invalide : utilisez une adresse http(s)://', 400);
        }
    }
    foreach (['startsAt', 'endsAt'] as $k) {
        $v = (string)($p[$k] ?? '');
        if ($v !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) {
            json_error('invalid_input', 'Date invalide (AAAA-MM-JJ).', 400);
        }
    }
    if (!empty($p['startsAt']) && !empty($p['endsAt']) && $p['endsAt'] < $p['startsAt']) {
        json_error('invalid_input', 'La date de fin précède la date de début.', 400);
    }
    if (mb_strlen((string)($p['ctaLabel'] ?? '')) > 40) json_error('invalid_input', 'Libellé du bouton trop long.', 400);
    if (mb_strlen((string)($p['promoCode'] ?? '')) > 40) json_error('invalid_input', 'Code promo trop long.', 400);
}

/**
 * Nombre maximal de publicités actives (en ligne ou en validation, non
 * expirées) par niveau de partenaire. Miroir : src/lib/partnerAds.ts.
 */
const PARTNER_AD_QUOTAS = ['Platine' => 3, 'Or' => 2, 'Argent' => 1];
const PARTNER_AD_DEFAULT_QUOTA = 1;

function partner_ads_quota_for_tier(?string $tier): int
{
    return PARTNER_AD_QUOTAS[$tier ?? ''] ?? PARTNER_AD_DEFAULT_QUOTA;
}

/** Publicités du compte qui occupent une place (pending / approved non expirées). */
function partner_ads_active_count(string $uid, ?string $excludeId = null): int
{
    $stmt = db()->prepare(
        "SELECT COUNT(*) FROM partner_ads
          WHERE owner_uid = ? AND status IN ('pending', 'approved')
            AND (ends_at IS NULL OR ends_at = '' OR ends_at >= ?)
            AND id <> ?"
    );
    $stmt->execute([$uid, gmdate('Y-m-d'), $excludeId ?? '']);
    return (int)$stmt->fetchColumn();
}

function partner_ads_enforce_quota(string $uid, ?string $excludeId = null): void
{
    $partner = partner_ads_load_partner_for_account($uid);
    $tier = $partner['level'] ?? ($partner['category'] ?? null);
    $quota = partner_ads_quota_for_tier($tier);
    if (partner_ads_active_count($uid, $excludeId) >= $quota) {
        json_error(
            'quota_exceeded',
            'Quota atteint : ' . $quota . ' publicité' . ($quota > 1 ? 's' : '') . ' active'
                . ($quota > 1 ? 's' : '') . ' maximum' . ($tier ? " pour le niveau $tier" : '')
                . '. Mettez en pause ou supprimez une publicité pour en publier une autre.',
            409
        );
    }
}

/** Publiée et dans sa période de diffusion. */
function partner_ads_is_live(array $r): bool
{
    if (($r['status'] ?? '') !== 'approved') return false;
    $today = gmdate('Y-m-d');
    if (!empty($r['starts_at']) && $r['starts_at'] > $today) return false;
    if (!empty($r['ends_at']) && $r['ends_at'] < $today) return false;
    return true;
}

function partner_ads_load_partner_by_id(string $id): ?array
{
    $stmt = db()->prepare('SELECT * FROM partners WHERE id = ? LIMIT 1');
    $stmt->execute([$id]);
    return $stmt->fetch() ?: null;
}

function partner_ads_load_partner_for_account(string $uid): ?array
{
    try {
        $stmt = db()->prepare('SELECT * FROM partners WHERE account_uid = ? LIMIT 1');
        $stmt->execute([$uid]);
        return $stmt->fetch() ?: null;
    } catch (Throwable $e) {
        return null; // colonne absente sur une base non migrée
    }
}

/** Admins + rôles disposant de ads_manage. */
function partner_ads_manager_uids(): array
{
    $uids = admin_recipient_uids();
    try {
        $roles = [];
        foreach (db()->query('SELECT id, permissions, is_all_access FROM roles')->fetchAll() as $role) {
            $perms = json_decode((string)$role['permissions'], true) ?: [];
            if ((int)$role['is_all_access'] || !empty($perms['ads_manage'])) $roles[] = (string)$role['id'];
        }
        if ($roles) {
            $in = implode(',', array_fill(0, count($roles), '?'));
            $stmt = db()->prepare("SELECT uid FROM users WHERE status = 'active' AND role IN ($in)");
            $stmt->execute($roles);
            foreach ($stmt->fetchAll() as $row) $uids[] = (string)$row['uid'];
        }
    } catch (Throwable $e) {
        error_log('partner_ads_manager_uids: ' . $e->getMessage());
    }
    return array_values(array_unique($uids));
}

/**
 * POST /collections/partner_ads/<id>/click
 * Compteur de clics (statistique fournie au partenaire). Seuls les clics
 * d'adhérents sur une publicité en ligne sont comptés.
 */
function partner_ads_track_click(string $id): void
{
    $u = require_auth();
    $stmt = db()->prepare('SELECT * FROM partner_ads WHERE id = ? LIMIT 1');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) json_error('not_found', 'Publicité introuvable.', 404);
    if (is_active_member($u) && !is_admin($u) && $row['owner_uid'] !== $u['uid'] && partner_ads_is_live($row)) {
        db()->prepare('UPDATE partner_ads SET clicks = clicks + 1 WHERE id = ?')->execute([$id]);
    }
    json_response(['ok' => true]);
}
