<?php
declare(strict_types=1);

/**
 * /api/calls-ai — pré-remplissage du formulaire « Nouvel appel » par l'IA.
 *
 *   POST /api/calls-ai/extract   { fileIds: string[], categories?: string[] }
 *        → { ok: true, fields: { title, category, organizer, location,
 *            description, eligibility, requiredDocuments, deadline,
 *            externalLink }, model, skipped: string[] }
 *
 * Les fichiers ont déjà été envoyés via /api/files (dossier « calls »). Le
 * serveur les relit sur disque : les .docx sont convertis en texte, les PDF
 * et les images sont transmis tels quels à Gemini (même clé et même modèle
 * que la connexion par carte adhérent, réglés dans Paramètres).
 */

const CALLS_AI_MAX_FILES = 20;
const CALLS_AI_MAX_TEXT_PER_FILE = 60000;   // caractères
const CALLS_AI_MAX_TEXT_TOTAL = 200000;     // caractères
const CALLS_AI_MAX_INLINE_BYTES = 14000000; // ~14 Mo avant encodage base64 (limite Gemini : 20 Mo par requête)

function handle_calls_ai(string $method, array $rest): void
{
    $action = $rest[0] ?? '';
    if ($method === 'POST' && $action === 'extract') { calls_ai_extract(); return; }
    json_error('not_found', 'Endpoint inconnu.', 404);
}

function calls_ai_extract(): void
{
    $user = require_auth();
    if (!calls_can_manage($user)) json_error('forbidden', 'Réservé aux gestionnaires des appels.', 403);

    $body = read_json_body();
    $ids = array_values(array_unique(array_filter(array_map('strval', (array)($body['fileIds'] ?? [])))));
    if (!$ids) json_error('invalid_input', 'Aucun fichier à analyser.', 400);
    $ids = array_slice($ids, 0, CALLS_AI_MAX_FILES);

    $categories = [];
    foreach ((array)($body['categories'] ?? []) as $c) {
        $c = trim((string)$c);
        if ($c !== '' && mb_strlen($c) <= 50) $categories[] = $c;
    }
    $categories = array_values(array_unique(array_slice($categories, 0, 40)));

    $cfg = card_login_config()['gemini'];
    if ($cfg['api_key'] === '') {
        json_error('ai_not_configured',
            "L'IA n'est pas configurée : enregistrez une clé Gemini dans Paramètres → « Connexion par carte adhérent ».", 503);
    }
    $cfg['timeout'] = max((int)$cfg['timeout'], 120);
    @set_time_limit(180);

    global $CONFIG;
    $storage = rtrim((string)$CONFIG['uploads']['storage_dir'], '/\\');
    $in = implode(',', array_fill(0, count($ids), '?'));
    $stmt = db()->prepare("SELECT * FROM files WHERE id IN ($in)");
    $stmt->execute($ids);
    $rows = [];
    foreach ($stmt->fetchAll() as $r) $rows[(string)$r['id']] = $r;

    $parts = [];
    $skipped = [];
    $textTotal = 0;
    $inlineTotal = 0;
    foreach ($ids as $id) {
        $row = $rows[$id] ?? null;
        if (!$row || ($row['folder'] ?? '') !== 'calls') continue;
        $name = (string)$row['original_name'];
        $mime = (string)$row['mime_type'];
        $path = $storage . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, (string)$row['stored_path']);
        if (!is_file($path)) { $skipped[] = $name; continue; }

        if ($mime === 'application/pdf' || str_starts_with($mime, 'image/')) {
            $size = (int)filesize($path);
            if ($inlineTotal + $size > CALLS_AI_MAX_INLINE_BYTES) { $skipped[] = $name; continue; }
            $data = @file_get_contents($path);
            if ($data === false) { $skipped[] = $name; continue; }
            $inlineTotal += $size;
            $parts[] = ['text' => "=== Document : $name ==="];
            $parts[] = ['inline_data' => ['mime_type' => $mime, 'data' => base64_encode($data)]];
            continue;
        }

        $text = calls_ai_file_text($path, $mime, $name);
        if ($text === null || trim($text) === '') { $skipped[] = $name; continue; }
        $text = mb_substr($text, 0, CALLS_AI_MAX_TEXT_PER_FILE);
        if ($textTotal + mb_strlen($text) > CALLS_AI_MAX_TEXT_TOTAL) {
            $text = mb_substr($text, 0, max(0, CALLS_AI_MAX_TEXT_TOTAL - $textTotal));
            if ($text === '') { $skipped[] = $name; continue; }
        }
        $textTotal += mb_strlen($text);
        $parts[] = ['text' => "=== Document : $name ===\n" . $text];
    }

    if (!$parts) {
        json_error('nothing_readable',
            "Aucun fichier lisible par l'IA (formats pris en charge : PDF, Word .docx, images).", 422, ['skipped' => $skipped]);
    }

    array_unshift($parts, ['text' => calls_ai_prompt($categories)]);
    $req = json_encode([
        'contents' => [['role' => 'user', 'parts' => $parts]],
        'generationConfig' => [
            'temperature'      => 0.2,
            'responseMimeType' => 'application/json',
            'responseSchema'   => calls_ai_schema($categories),
        ],
    ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);

    [$status, $raw, $transport] = card_login_gemini_post($cfg, (string)$req);
    if ($status === 404) {
        // Modèle retiré par Google : on essaie le premier modèle disponible.
        $next = card_login_gemini_list_models($cfg)[0] ?? '';
        if ($next !== '' && $next !== $cfg['model']) {
            $cfg['model'] = $next;
            [$status, $raw, $transport] = card_login_gemini_post($cfg, (string)$req);
        }
    }
    if ($raw === false || $status !== 200) {
        error_log('[calls-ai] gemini HTTP ' . $status . ': ' . substr((string)$raw, 0, 500));
        $err = json_decode((string)$raw, true);
        $detail = is_array($err) ? trim((string)($err['error']['message'] ?? '')) : '';
        if ($detail === '') {
            $detail = ($raw === false || $status === 0) ? card_login_explain_transport_error((string)$transport) : 'HTTP ' . $status;
        }
        json_error($status === 429 ? 'ai_quota' : 'ai_unavailable',
            ($status === 429 ? "Quota de l'IA atteint, réessayez plus tard. " : "L'IA n'a pas pu analyser les fichiers. ")
            . mb_substr($detail, 0, 300), 502);
    }

    $resp = json_decode((string)$raw, true);
    $text = '';
    foreach ((array)($resp['candidates'][0]['content']['parts'] ?? []) as $p) {
        if (isset($p['text']) && empty($p['thought'])) $text .= (string)$p['text'];
    }
    $out = json_decode($text, true);
    if (!is_array($out)) {
        error_log('[calls-ai] unparsable: ' . substr((string)$raw, 0, 500));
        json_error('ai_bad_response', "Réponse de l'IA illisible, réessayez.", 502);
    }

    $fields = [];
    foreach (['title', 'category', 'organizer', 'location', 'description', 'eligibility', 'requiredDocuments', 'deadline', 'externalLink'] as $k) {
        $fields[$k] = trim((string)($out[$k] ?? ''));
    }
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $fields['deadline'])) $fields['deadline'] = '';
    if ($fields['externalLink'] !== '' && !preg_match('#^https?://#i', $fields['externalLink'])) $fields['externalLink'] = '';
    if ($categories && !in_array($fields['category'], $categories, true)) $fields['category'] = '';
    $fields['title'] = mb_substr($fields['title'], 0, 300);
    $fields['organizer'] = mb_substr($fields['organizer'], 0, 200);
    $fields['location'] = mb_substr($fields['location'], 0, 200);

    json_response(['ok' => true, 'fields' => $fields, 'model' => $cfg['model'], 'skipped' => $skipped]);
}

/** Texte brut d'un fichier Word (.docx), OpenDocument (.odt) ou texte. */
function calls_ai_file_text(string $path, string $mime, string $name): ?string
{
    $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
    if (str_starts_with($mime, 'text/') || in_array($ext, ['txt', 'md', 'csv'], true)) {
        $t = @file_get_contents($path);
        return $t === false ? null : (mb_check_encoding($t, 'UTF-8') ? $t : mb_convert_encoding($t, 'UTF-8', 'Windows-1252'));
    }
    $isDocx = $ext === 'docx' || str_contains($mime, 'wordprocessingml');
    $isOdt = $ext === 'odt' || str_contains($mime, 'opendocument.text');
    if (($isDocx || $isOdt) && class_exists('ZipArchive')) {
        $zip = new ZipArchive();
        if ($zip->open($path) !== true) return null;
        $xml = '';
        if ($isDocx) {
            // Corps du document, puis en-têtes / pieds de page / notes.
            $xml = (string)$zip->getFromName('word/document.xml');
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $n = (string)$zip->getNameIndex($i);
                if (preg_match('#^word/(header|footer|footnotes|endnotes)\d*\.xml$#', $n)) $xml .= "\n" . $zip->getFromIndex($i);
            }
            $xml = preg_replace(['#<w:tab\b[^>]*/>#', '#<w:br\b[^>]*/>#', '#</w:p>#', '#</w:tc>#', '#</w:tr>#'],
                ["\t", "\n", "\n", ' | ', "\n"], $xml);
        } else {
            $xml = (string)$zip->getFromName('content.xml');
            $xml = preg_replace(['#<text:tab/>#', '#<text:line-break/>#', '#</text:p>#', '#</text:h>#', '#</table:table-cell>#'],
                ["\t", "\n", "\n", "\n", ' | '], $xml);
        }
        $zip->close();
        $text = html_entity_decode(strip_tags((string)$xml), ENT_QUOTES | ENT_XML1, 'UTF-8');
        $text = preg_replace(["/[ \t]+\n/", "/\n+ \| /"], ["\n", ' | '], $text);
        return preg_replace("/\n{3,}/", "\n\n", (string)$text);
    }
    if ($ext === 'doc' || $mime === 'application/msword') {
        // Ancien format Word : on récupère les suites de caractères lisibles.
        $bin = @file_get_contents($path);
        if ($bin === false) return null;
        $u16 = @mb_convert_encoding($bin, 'UTF-8', 'UTF-16LE');
        preg_match_all('/[\p{L}\p{N}\p{P}\p{Zs}\r\n]{20,}/u', (string)$u16, $m);
        $text = implode("\n", $m[0] ?? []);
        if (mb_strlen($text) < 200) {
            preg_match_all('/[\x20-\x7E\xC0-\xFF\r\n]{20,}/', $bin, $m2);
            $text = mb_convert_encoding(implode("\n", $m2[0] ?? []), 'UTF-8', 'Windows-1252');
        }
        return $text;
    }
    return null;
}

function calls_ai_prompt(array $categories): string
{
    $today = date('Y-m-d');
    $cats = $categories
        ? 'Catégories possibles (choisis exactement l\'une d\'elles, la plus pertinente) : ' . implode(' ; ', $categories) . '.'
        : 'Catégorie : un mot court (ex. Concours, Consultation, Marché, Formation).';
    return <<<PROMPT
Tu es l'assistant de l'Association des Architectes de Jerba (AAJ). Un administrateur publie, dans l'espace adhérents, un « appel à candidatures » destiné aux architectes membres. Il a joint les documents ci-dessous (appel à candidature, termes de référence, règlement, cahier des charges, contrat type, annexes…). Lis-les tous et remplis les champs de la fiche de l'appel, en français.

Règles :
- N'invente rien : si une information n'apparaît pas dans les documents, renvoie une chaîne vide.
- title : intitulé court et précis de l'appel (max 150 caractères), tel qu'on l'afficherait dans une liste.
- {$cats}
- organizer : maître d'ouvrage / organisme qui lance l'appel.
- location : ville ou lieu du projet (ex. « Djerba Midoun »).
- description : présentation claire pour les adhérents (objet, contexte, consistance de la mission, lots éventuels, calendrier, modalités et adresse de dépôt, critères d'évaluation), 120 à 350 mots, en paragraphes séparés par une ligne vide. Si les documents couvrent plusieurs lots, présente-les tous.
- eligibility : conditions de participation / d'éligibilité (une par ligne, précédée de « - »).
- requiredDocuments : liste des pièces à fournir par le candidat (une par ligne, précédée de « - »).
- deadline : date limite de dépôt des candidatures au format AAAA-MM-JJ (aujourd'hui : {$today}), sinon vide.
- externalLink : URL citée dans les documents pour plus d'informations ou pour le dépôt (http/https), sinon vide.
PROMPT;
}

function calls_ai_schema(array $categories): array
{
    $str = ['type' => 'STRING'];
    $cat = $categories ? ['type' => 'STRING', 'enum' => $categories] : $str;
    return [
        'type' => 'OBJECT',
        'properties' => [
            'title' => $str,
            'category' => $cat,
            'organizer' => $str,
            'location' => $str,
            'description' => $str,
            'eligibility' => $str,
            'requiredDocuments' => $str,
            'deadline' => $str,
            'externalLink' => $str,
        ],
        'required' => ['title', 'category', 'organizer', 'location', 'description', 'eligibility', 'requiredDocuments', 'deadline', 'externalLink'],
    ];
}
