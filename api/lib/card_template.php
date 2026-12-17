<?php
declare(strict_types=1);

/**
 * Analyse par Gemini du modèle de carte importé dans le générateur de cartes
 * (onglet « Cartes des membres »). Deux passes, appelées par le navigateur :
 *
 *   mode = corners : sur l'image importée (photo ou fichier), trouver la
 *                    carte et ses 4 coins dans le sens de lecture, pour que le
 *                    navigateur la redresse ;
 *   mode = layout  : sur la carte redressée, repérer chaque élément (nom,
 *                    matricule, validité, intitulés, QR code, textes fixes),
 *                    sa boîte, sa couleur et la police la plus proche.
 *
 * Le redressement, l'effacement des données d'exemple et le calcul des tailles
 * sont faits dans le navigateur (src/lib/memberCardAutoTemplate.ts).
 */

const CARD_TEMPLATE_FONTS = ['helvetica', 'times', 'courier', 'montserrat', 'oswald', 'playfair'];

function card_template_point_schema(): array
{
    return [
        'type' => 'OBJECT',
        'properties' => ['x' => ['type' => 'NUMBER'], 'y' => ['type' => 'NUMBER']],
        'required' => ['x', 'y'],
    ];
}

function card_template_corners_schema(): array
{
    $pt = card_template_point_schema();
    return [
        'type' => 'OBJECT',
        'properties' => [
            'card_found'   => ['type' => 'BOOLEAN'],
            'is_photo'     => ['type' => 'BOOLEAN'],
            'orientation'  => ['type' => 'STRING', 'enum' => ['portrait', 'landscape']],
            'top_left'     => $pt,
            'top_right'    => $pt,
            'bottom_right' => $pt,
            'bottom_left'  => $pt,
            'notes'        => ['type' => 'STRING'],
        ],
        'required' => ['card_found', 'is_photo', 'orientation', 'top_left', 'top_right', 'bottom_right', 'bottom_left', 'notes'],
    ];
}

function card_template_layout_schema(): array
{
    return [
        'type' => 'OBJECT',
        'properties' => [
            'orientation'      => ['type' => 'STRING', 'enum' => ['portrait', 'landscape']],
            'background_color' => ['type' => 'STRING'],
            'qr_style'         => ['type' => 'STRING', 'enum' => ['dots_round_finders', 'dots_square_finders', 'squares', 'none']],
            'elements' => [
                'type' => 'ARRAY',
                'items' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'role' => ['type' => 'STRING', 'enum' => [
                            'name', 'matricule_label', 'matricule', 'validity_label', 'validity',
                            'qr_code', 'static_text', 'logo', 'other',
                        ]],
                        'text'           => ['type' => 'STRING'],
                        'box_2d'         => ['type' => 'ARRAY', 'items' => ['type' => 'INTEGER']],
                        'color'          => ['type' => 'STRING'],
                        'font'           => ['type' => 'STRING', 'enum' => CARD_TEMPLATE_FONTS],
                        'weight'         => ['type' => 'STRING', 'enum' => ['normal', 'medium', 'semibold', 'bold', 'extrabold']],
                        'uppercase'      => ['type' => 'BOOLEAN'],
                        'letter_spacing' => ['type' => 'STRING', 'enum' => ['none', 'slight', 'wide', 'very_wide']],
                        'align'          => ['type' => 'STRING', 'enum' => ['left', 'center', 'right']],
                    ],
                    'required' => ['role', 'text', 'box_2d', 'color', 'font', 'weight', 'uppercase', 'letter_spacing', 'align'],
                ],
            ],
            'summary' => ['type' => 'STRING'],
        ],
        'required' => ['orientation', 'background_color', 'qr_style', 'elements', 'summary'],
    ];
}

function card_template_prompt(string $mode): string
{
    if ($mode === 'corners') {
        return <<<PROMPT
The image shows the FRONT of a membership card of the "Association des Architectes de Jerba" (AAJ). It is either a flat digital design / scan, or a photo of a physical card (possibly held in a hand, tilted, with perspective).

Find the card and return its 4 outer corners, in image coordinates normalized to 0–1000 (x from the left edge, y from the top edge of the image).
- Name the corners as seen when the card is turned so that its text reads upright and horizontal: "top_left" is the top-left corner of the card in reading orientation, even if the card is rotated in the image.
- Use the card's straight outer edges: for rounded corners, give the point where the two straight edges would meet. Do not include fingers, shadows or the background.
- If the image is already exactly the card (flat file, edges at the image borders), return the image corners.
- "orientation": "portrait" if the card is taller than wide in reading orientation, else "landscape".
- "is_photo": true for a photo of a physical card (perspective, hand, background, reflections), false for a flat digital file or a flat scan.
- "card_found": false if no card is visible.
- "notes": one short sentence in French about the image (e.g. photo tenue en main, reflets).
PROMPT;
    }

    $fonts = implode(', ', CARD_TEMPLATE_FONTS);
    return <<<PROMPT
The image is the FRONT of a membership card of the "Association des Architectes de Jerba" (AAJ), already cropped and straightened: the image borders are the card edges. It is a template: the member-specific fields contain sample values (e.g. "PRÉNOM NOM", "AAJ000000A", a year range such as "2026-2027", a sample QR code).

List every visible element in "elements", each with:
- "role":
  - "name": the member's full name (or its placeholder such as PRÉNOM NOM);
  - "matricule_label": the word "MATRICULE" (or similar label) printed above/near the code;
  - "matricule": the code shaped like AAJ + 6 digits + 1 letter (or placeholder);
  - "validity_label": the word "VALIDITÉ" (or similar) near the year range;
  - "validity": the year range (e.g. 2026-2027);
  - "qr_code": the QR code;
  - "static_text": any other fixed text (association name, "CARTE ADHÉRENT", etc.);
  - "logo": logos or decorative graphics;
  - "other": anything else.
  Use each of the roles name, matricule_label, matricule, validity_label, validity, qr_code at most once.
- "text": the text exactly as printed ("" for qr_code and logo).
- "box_2d": the TIGHT bounding box [ymin, xmin, ymax, xmax] normalized to 0–1000 over the image height (y) and width (x). For text, enclose exactly the glyphs (top of capitals to baseline, plus descenders if any), not the surrounding space. For the QR code, the outer edges of its three position markers.
- "color": the dominant ink color of the element as "#RRGGBB" (for metallic/silver ink, the average visible color).
- "font": the closest font among: {$fonts} (helvetica = neutral sans-serif like Arial; montserrat = geometric wide sans-serif; oswald = condensed sans-serif; times / playfair = serif; courier = monospace).
- "weight": normal, medium, semibold, bold or extrabold. "uppercase": true if written in capitals.
- "letter_spacing": extra spacing between letters (none, slight, wide, very_wide).
- "align": horizontal alignment of the element on the card (left, center or right).

Also return "background_color" (dominant card background color "#RRGGBB"), "orientation", "qr_style" (dots_round_finders = round dots with circular position markers; dots_square_finders; squares = classic square modules; none) and "summary": 1–2 sentences in French describing the card design.
PROMPT;
}

/**
 * @return array data|['error' => …]
 */
function card_template_analyze(string $mode, string $imageB64, string $mime): array
{
    $cfg = card_login_config()['gemini'];
    if ($cfg['api_key'] === '') {
        return ['error' => 'gemini_not_configured', 'detail' => 'Clé Gemini non configurée (Paramètres → Connexion par carte).'];
    }
    // Images plus lourdes : laisser plus de temps à l'analyse.
    $cfg['timeout'] = max($cfg['timeout'], 60);
    $schema = $mode === 'corners' ? card_template_corners_schema() : card_template_layout_schema();
    $parts = [
        ['text' => card_template_prompt($mode)],
        ['inline_data' => ['mime_type' => $mime, 'data' => $imageB64]],
    ];
    $res = card_login_gemini_json($cfg, $parts, $schema);
    if (isset($res['error'])) return $res;
    $data = $res['data'];
    $data['model'] = $res['model'];
    return $data;
}

/** POST /auth/card/admin/template/analyze  { mode: corners|layout, image: base64, mime? } */
function card_admin_template_analyze(): void
{
    $body = read_json_body();
    $mode = (string)($body['mode'] ?? '');
    if (!in_array($mode, ['corners', 'layout'], true)) json_error('invalid_input', 'Mode inconnu.', 400);
    $mime = (string)($body['mime'] ?? 'image/jpeg');
    if (!in_array($mime, ['image/jpeg', 'image/png', 'image/webp'], true)) json_error('invalid_input', 'Format d\'image refusé.', 400);
    $image = (string)($body['image'] ?? '');
    if ($image === '' || strlen($image) > 12 * 1024 * 1024 || base64_decode($image, true) === false) {
        json_error('invalid_input', 'Image manquante ou trop lourde.', 400);
    }
    $res = card_template_analyze($mode, $image, $mime);
    if (isset($res['error'])) {
        $msg = $res['detail'] ?? 'Analyse automatique indisponible.';
        if ($res['error'] === 'gemini_quota') $msg = 'Quota Gemini atteint, réessayez plus tard.';
        json_error($res['error'], 'Analyse du modèle impossible : ' . $msg, 502);
    }
    json_response($res);
}
