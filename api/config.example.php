<?php
/**
 * AAJ API configuration.
 *
 * Copy this file to `config.php` on the server and fill in the values.
 * `config.php` is gitignored and protected from direct HTTP access by
 * the bundled .htaccess.
 */

return [
    // ---- Database (cPanel → MySQL Databases) ----
    'db' => [
        'host'     => 'localhost',
        'port'     => 3306,
        'name'     => 'cpaneluser_aaj',
        'user'     => 'cpaneluser_aaj',
        'password' => 'CHANGE_ME',
        'charset'  => 'utf8mb4',
    ],

    // ---- JWT (session tokens stored in an httpOnly cookie) ----
    // Generate a long random secret (e.g. `openssl rand -base64 48`)
    'jwt' => [
        'secret'        => 'CHANGE_ME_TO_A_LONG_RANDOM_SECRET',
        'issuer'        => 'aaj-api',
        'audience'      => 'aaj-web',
        'ttl_seconds'   => 60 * 60 * 24 * 7, // 7 days (jetons divers)
        'web_idle_seconds' => 30 * 60,          // PC : mise en veille après 30 min d'inactivité
        'web_resume_seconds' => 8 * 60 * 60,    // PC : reprise par mot de passe seul pendant 8 h, puis reconnexion complète
        'app_ttl_seconds'  => 60 * 60 * 24 * 365, // application : session longue, un seul téléphone
        'cookie_name'   => 'aaj_session',
        'cookie_secure' => true, // set to false for local HTTP testing only
    ],

    // ---- Site ----
    'site' => [
        'url'          => 'https://votre-domaine.tn',
        'reset_path'   => '/reset-password', // frontend route; token appended as ?oobCode=
        'uploads_base' => '/api/files',      // public download prefix
    ],

    // ---- SMTP (cPanel → Email Accounts) ----
    'smtp' => [
        'host'       => 'mail.votre-domaine.tn',
        'port'       => 587,
        'encryption' => 'tls', // 'tls' | 'ssl' | ''
        'username'   => 'no-reply@votre-domaine.tn',
        'password'   => 'CHANGE_ME',
        'from_email' => 'no-reply@votre-domaine.tn',
        'from_name'  => 'Architectes de Jerba',
        // Optional — who receives notifications for new membership / partner
        // applications. Accepts a single address or an array. If omitted,
        // all active super-admins and admins in the `users` table are notified.
        // 'admin_notify' => ['bureau@votre-domaine.tn'],
    ],

    // ---- Connexion par carte adhérent ----
    // Plus simple : tout se règle dans l'espace adhérents (super-admin) →
    // Paramètres → « Connexion par carte adhérent » (clé Gemini chiffrée en
    // base, carte obligatoire…). Ces valeurs-là priment sur celles ci-dessous.
    // Le membre scanne un QR à usage unique affiché sur l'ordinateur, saisit
    // le code à 2 chiffres, puis filme sa carte en suivant des gestes tirés au
    // hasard. Gemini analyse les images ; en cas de doute (ou si Gemini est
    // indisponible / quota atteint), un admin valide depuis l'espace adhérents
    // (onglet « Connexions carte »).
    'card_login' => [
        'enabled'             => true,
        // true = les membres ne peuvent plus se connecter par mot de passe
        // (les admins gardent le mot de passe, pour pouvoir valider les cartes).
        // Laisser false pendant la phase de test, puis passer à true.
        'require_for_members' => false,
        'session_days'        => 7,    // obsolète : la session carte suit les règles de 'jwt' (PC 30 min / application)
        'scan_ttl_seconds'    => 90,   // validité du QR affiché sur l'ordinateur
        'request_ttl_seconds' => 900,  // attente max (validation admin comprise)
        'frames_retention_days' => 30, // images gardées pour les cas douteux/refusés
        'gemini' => [
            // Clé gratuite : https://aistudio.google.com/apikey
            // ATTENTION : en offre gratuite, Google peut utiliser les images
            // envoyées pour améliorer ses produits. Le mentionner dans la
            // politique de confidentialité, ou activer la facturation.
            'api_key' => '',
            // Modèle multimodal ; vérifier les noms disponibles sur
            // https://ai.google.dev/gemini-api/docs/models
            'model'   => 'gemini-3.5-flash-lite',
        ],
    ],

    // ---- Portail Djerba UNESCO (site indépendant géré par l'INP) ----
    // Permet aux adhérents de se connecter au portail avec leur compte AAJ.
    // `shared_secret` (32 caractères minimum, `openssl rand -hex 32`) doit être
    // identique à 'aaj_sso' => 'shared_secret' dans la config du portail.
    'unesco_portal' => [
        'enabled'       => false,
        'url'           => 'https://unesco.votre-domaine.tn', // sans / final
        'shared_secret' => '',
    ],

    // ---- Uploads ----
    'uploads' => [
        // Storage path. Default is inside /api (protected by .htaccess).
        // For extra safety, move it above the webroot and set the absolute path here.
        'storage_dir'  => __DIR__ . '/uploads-storage',
        // App-level cap for most folders. Set to 0 to disable (PHP ini
        // limits still apply — see api/.user.ini). Folders listed in
        // $unlimitedFolders inside files.php bypass this cap regardless.
        'max_bytes'    => 200 * 1024 * 1024, // 200 MB
        'allowed_mime' => [
            'image/jpeg', 'image/png', 'image/gif', 'image/webp',
            'application/pdf',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ],
    ],
];
