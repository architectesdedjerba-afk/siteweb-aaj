<?php
declare(strict_types=1);

/**
 * File upload/download.
 *
 * Uploads are multipart/form-data:
 *   field "file"    — the binary
 *   field "folder"  — logical bucket: news | partners | users | documents | commission_pvs | contact_messages
 *   field "access"  — "public" | "members" | "private" (default: inferred from folder)
 *
 * Downloads go through /api/files/{id}. Access is enforced based on the
 * file's `access` column, roughly mirroring storage.rules.
 */

function handle_files(string $method, array $rest): void
{
    $id = $rest[0] ?? null;
    if ($method === 'POST' && $id === null) { files_upload(); return; }
    if ($method === 'GET'  && $id !== null) { files_download($id); return; }
    if ($method === 'DELETE' && $id !== null) { files_delete($id); return; }
    json_error('method_not_allowed', 'Méthode non autorisée.', 405);
}

function files_upload(): void
{
    global $CONFIG;

    // We resolve auth lazily so the `jobs_cv` folder can accept anonymous
    // CV/portfolio attachments from the public job request form. All other
    // folders still require an authenticated session.
    $user = current_user();

    if (empty($_FILES['file']) || !is_uploaded_file($_FILES['file']['tmp_name'])) {
        json_error('no_file', 'Aucun fichier envoyé.', 400);
    }
    $folder = preg_replace('/[^a-z0-9_\-]/', '', strtolower((string)($_POST['folder'] ?? 'misc'))) ?: 'misc';
    if (!in_array($folder, ['news', 'partners', 'users', 'documents', 'commission_pvs', 'contact_messages', 'chat', 'unesco', 'unesco_permits', 'jobs_cv', 'partner_ads', 'calls', 'call_applications', 'payment_proofs', 'misc'], true)) {
        json_error('invalid_folder', 'Dossier inconnu.', 400);
    }

    if ($folder !== 'jobs_cv' && !$user) {
        json_error('unauthenticated', 'Authentification requise.', 401);
    }
    // Essai 24h expiré : seul le justificatif de paiement reste autorisé
    // (cf. trial_route_allowed dans api/lib/auth.php).
    if ($user && $folder !== 'payment_proofs' && trial_expired($user)) {
        json_error('trial_expired', "Période d'essai expirée.", 403);
    }

    // Folder-level authorization
    switch ($folder) {
        case 'news':
            if (!(is_admin($user) || user_has_permission($user, 'news_manage'))) json_error('forbidden', 'Upload réservé aux administrateurs.', 403);
            break;
        case 'partners':
            if (!(is_admin($user) || user_has_permission($user, 'partners_manage'))) json_error('forbidden', 'Upload réservé aux administrateurs.', 403);
            break;
        case 'documents':
            if (!(is_admin($user) || user_has_permission($user, 'library_manage'))) json_error('forbidden', 'Upload réservé aux administrateurs.', 403);
            break;
        case 'commission_pvs':
            if (!(is_admin($user) || user_has_permission($user, 'commissions_create') || (is_representative($user) && $user['status'] === 'active'))) {
                json_error('forbidden', 'Upload non autorisé.', 403);
            }
            break;
        case 'chat':
            if (!(is_admin($user) || user_has_permission($user, 'chat_use'))) json_error('forbidden', 'Upload réservé aux membres autorisés.', 403);
            if ($user['status'] !== 'active' && !is_admin($user)) json_error('forbidden', 'Compte inactif.', 403);
            break;
        case 'unesco':
            require_module('unesco', 'Djerba UNESCO');
            if (!(is_admin($user) || user_has_permission($user, 'unesco_manage'))) json_error('forbidden', 'Upload UNESCO réservé aux gestionnaires.', 403);
            break;
        case 'unesco_permits':
            require_module('unesco', 'Djerba UNESCO');
            if (!(is_admin($user)
                || user_has_permission($user, 'unesco_permits_submit')
                || user_has_permission($user, 'unesco_permits_review')
                || user_has_permission($user, 'unesco_inp_local')
                || user_has_permission($user, 'unesco_inp_national')
                || user_has_permission($user, 'unesco_manage'))) {
                json_error('forbidden', 'Upload réservé aux utilisateurs autorisés.', 403);
            }
            if ($user['status'] !== 'active' && !is_admin($user)) json_error('forbidden', 'Compte inactif.', 403);
            break;
        case 'calls':
            if (!(is_admin($user) || user_has_permission($user, 'calls_manage'))) json_error('forbidden', 'Upload réservé aux gestionnaires des appels.', 403);
            break;
        case 'call_applications':
            if (!(is_admin($user) || user_has_permission($user, 'calls_apply'))) json_error('forbidden', 'Upload réservé aux adhérents autorisés.', 403);
            if ($user['status'] !== 'active' && !is_admin($user)) json_error('forbidden', 'Compte inactif.', 403);
            break;
        case 'partner_ads':
            // Visuels publicitaires déposés par les partenaires (rôle « partner »)
            // ou par un gestionnaire des publicités.
            if (!(is_admin($user) || user_has_permission($user, 'ads_submit') || user_has_permission($user, 'ads_manage'))) {
                json_error('forbidden', 'Upload réservé aux partenaires autorisés.', 403);
            }
            if ($user['status'] !== 'active' && !is_admin($user)) json_error('forbidden', 'Compte inactif.', 403);
            break;
        case 'payment_proofs':
            // Justificatif de paiement joint par l'adhérent à sa déclaration :
            // accepté même si l'accès est bloqué (cotisation ou essai expiré).
            break;
        case 'jobs_cv':
            // Anonymous CV/portfolio upload from the public job request form.
            // No auth required; mime + size restrictions enforced below; the
            // download endpoint gates access to members so anonymous visitors
            // can't enumerate uploaded CVs.
            break;
        case 'users':
        case 'contact_messages':
        case 'misc':
        default:
            if ($user['status'] !== 'active' && !is_admin($user)) json_error('forbidden', 'Compte inactif.', 403);
    }

    $up = $_FILES['file'];
    if ($up['error'] !== UPLOAD_ERR_OK) json_error('upload_failed', 'Erreur d\'upload.', 400);

    // Some folders are explicitly exempted from the app-level size cap (the
    // OS/PHP upload limits still apply — see api/.user.ini).
    $unlimitedFolders = ['commission_pvs', 'unesco_permits'];
    if (!in_array($folder, $unlimitedFolders, true)) {
        $maxBytes = (int)$CONFIG['uploads']['max_bytes'];
        if ($maxBytes > 0 && $up['size'] > $maxBytes) {
            json_error('too_large', 'Fichier trop volumineux.', 413);
        }
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = files_office_mime((string)$finfo->file($up['tmp_name']), $up['tmp_name'], (string)$up['name']);
    $allowed = (array)$CONFIG['uploads']['allowed_mime'];
    // Documents des appels à candidatures : Word et OpenDocument toujours
    // acceptés, quelle que soit la liste de config.php.
    if ($folder === 'calls') {
        $allowed = array_merge($allowed, [
            'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.oasis.opendocument.text',
        ]);
    }
    // Commission PVs accept any image/* or PDF — architects often submit a
    // stack of phone photos of the paper PV instead of a scanned PDF.
    $isImageOrPdf = (strpos($mime, 'image/') === 0) || $mime === 'application/pdf';
    if ($folder === 'commission_pvs' || $folder === 'jobs_cv') {
        if (!$isImageOrPdf) json_error('invalid_mime', 'Seules les images et les PDF sont acceptés.', 415);
    } elseif ($folder === 'payment_proofs') {
        // Photo ou PDF du reçu bancaire — pas de SVG (script embarqué).
        if (!in_array($mime, ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'], true)) {
            json_error('invalid_mime', 'Formats acceptés : photo (JPG, PNG, WebP) ou PDF.', 415);
        }
    } elseif ($folder === 'partner_ads') {
        // Visuels publicitaires : images bitmap uniquement (pas de SVG, qui
        // peut embarquer du script).
        if (!in_array($mime, ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], true)) {
            json_error('invalid_mime', 'Formats acceptés : JPG, PNG, WebP ou GIF.', 415);
        }
    } elseif (!in_array($mime, $allowed, true)) {
        json_error('invalid_mime', 'Type de fichier non autorisé.', 415);
    }

    $storageDir = rtrim((string)$CONFIG['uploads']['storage_dir'], '/\\');
    $folderDir = $storageDir . DIRECTORY_SEPARATOR . $folder;
    if (!is_dir($folderDir)) {
        if (!mkdir($folderDir, 0750, true) && !is_dir($folderDir)) {
            json_error('storage_error', 'Impossible de créer le dossier de stockage.', 500);
        }
    }

    $id = new_id(24);
    $ext = pathinfo($up['name'], PATHINFO_EXTENSION);
    $ext = preg_replace('/[^a-zA-Z0-9]/', '', (string)$ext);
    $fileName = $id . ($ext ? ".$ext" : '');
    $storedPath = $folder . '/' . $fileName; // relative, for DB

    $dest = $folderDir . DIRECTORY_SEPARATOR . $fileName;
    if (!move_uploaded_file($up['tmp_name'], $dest)) {
        json_error('storage_error', 'Échec de sauvegarde du fichier.', 500);
    }

    $access = (string)($_POST['access'] ?? ($folder === 'news' || $folder === 'partners' ? 'public' : 'members'));
    // Anonymous CVs are always gated to logged-in members regardless of the
    // posted `access` field — the upload route is public, the download is not.
    if ($folder === 'jobs_cv') $access = 'members';
    // Dossiers de candidature : visibles du seul candidat et des gestionnaires
    // (voir files_download). Pièces jointes des appels : tous les adhérents.
    if ($folder === 'call_applications') $access = 'private';
    // Justificatifs de paiement : l'adhérent et les gestionnaires des adhésions.
    if ($folder === 'payment_proofs') $access = 'private';
    if ($folder === 'calls') $access = 'members';
    // Les visuels publicitaires ne sont diffusés que dans l'espace adhérents.
    if ($folder === 'partner_ads') $access = 'members';

    db()->prepare(
        'INSERT INTO files (id, folder, owner_uid, original_name, stored_path, mime_type, size_bytes, access)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )->execute([$id, $folder, $user['uid'] ?? null, $up['name'], $storedPath, $mime, (int)$up['size'], $access]);

    $publicUrl = rtrim((string)$CONFIG['site']['uploads_base'], '/') . '/' . $id;

    json_response([
        'ok'   => true,
        'id'   => $id,
        'url'  => $publicUrl,
        'path' => $storedPath,
        'name' => $up['name'],
        'size' => (int)$up['size'],
        'type' => $mime,
    ]);
}

/**
 * Corrige le type détecté des documents bureautiques. Selon la version de
 * libmagic de l'hébergeur, un .docx est vu comme « application/zip » ou
 * « application/octet-stream », et un .doc comme « application/CDFV2 » :
 * on se fie alors à l'extension, après une vérification du contenu.
 */
function files_office_mime(string $mime, string $tmpPath, string $name): string
{
    $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
    $generic = in_array($mime, ['application/zip', 'application/x-zip-compressed', 'application/octet-stream',
        'application/encrypted', 'application/CDFV2', 'application/x-ole-storage', 'application/vnd.ms-office'], true);
    if (!$generic) return $mime;
    $head = (string)@file_get_contents($tmpPath, false, null, 0, 8);
    $isZip = str_starts_with($head, "PK\x03\x04");
    $isOle = str_starts_with($head, "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1");
    if ($ext === 'docx' && $isZip) {
        if (class_exists('ZipArchive')) {
            $zip = new ZipArchive();
            if ($zip->open($tmpPath) === true) {
                $ok = $zip->locateName('word/document.xml') !== false;
                $zip->close();
                if (!$ok) return $mime;
            }
        }
        return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
    if ($ext === 'odt' && $isZip) return 'application/vnd.oasis.opendocument.text';
    if ($ext === 'doc' && $isOle) return 'application/msword';
    return $mime;
}

function files_download(string $id): void
{
    global $CONFIG;

    $stmt = db()->prepare('SELECT * FROM files WHERE id = ? LIMIT 1');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) { http_response_code(404); exit; }

    $access = $row['access'] ?? 'private';
    $user = current_user();

    if ($access === 'members') {
        if (!$user || ($user['status'] !== 'active' && !is_admin($user))) {
            http_response_code(403); exit;
        }
        // Un compte partenaire n'accède qu'à ses propres fichiers et aux
        // visuels publicitaires — pas aux documents réservés aux adhérents.
        if (is_partner_account($user)
            && ($row['folder'] ?? '') !== 'partner_ads'
            && ($row['owner_uid'] ?? null) !== $user['uid']) {
            http_response_code(403); exit;
        }
    } elseif ($access === 'private') {
        if (!$user) { http_response_code(403); exit; }
        $isCallReviewer = ($row['folder'] ?? '') === 'call_applications' && user_has_permission($user, 'calls_manage');
        $isPaymentReviewer = ($row['folder'] ?? '') === 'payment_proofs' && user_has_permission($user, 'members_manage');
        // Pièces d'une demande d'avis INP : l'INP (Djerba, Sfax, Tunis) et la
        // municipalité concernée les consultent comme l'architecte déposeur.
        $isUnescoReader = !is_admin($user) && $row['owner_uid'] !== $user['uid']
            && ($row['folder'] ?? '') === 'unesco_permits'
            && unesco_file_access_allowed($user, (string)$row['id']);
        if (!is_admin($user) && $row['owner_uid'] !== $user['uid'] && !$isCallReviewer && !$isPaymentReviewer && !$isUnescoReader) { http_response_code(403); exit; }
    }

    $full = rtrim((string)$CONFIG['uploads']['storage_dir'], '/\\') . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, (string)$row['stored_path']);
    if (!is_file($full)) { http_response_code(404); exit; }

    header('Content-Type: ' . $row['mime_type']);
    header('Content-Length: ' . (int)$row['size_bytes']);
    header('Content-Disposition: inline; filename="' . rawurlencode((string)$row['original_name']) . '"');
    header('Cache-Control: private, max-age=3600');
    readfile($full);
    exit;
}

function files_delete(string $id): void
{
    global $CONFIG;
    $user = require_auth();

    $stmt = db()->prepare('SELECT * FROM files WHERE id = ? LIMIT 1');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) json_error('not_found', 'Fichier introuvable.', 404);

    if (!is_admin($user) && $row['owner_uid'] !== $user['uid']) {
        json_error('forbidden', 'Suppression non autorisée.', 403);
    }

    $full = rtrim((string)$CONFIG['uploads']['storage_dir'], '/\\') . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, (string)$row['stored_path']);
    if (is_file($full)) @unlink($full);
    db()->prepare('DELETE FROM files WHERE id = ?')->execute([$id]);

    json_response(['ok' => true]);
}
