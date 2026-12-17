# Déploiement cPanel — Architectes de Jerba

Ce document décrit l'architecture (PHP + MySQL sur cPanel) et les étapes
de déploiement.

## 1. Architecture

```
┌──────────────────────────────────────────────────────────────┐
│ cPanel — single domaine (ex. architectes-jerba.tn)           │
│                                                              │
│  /public_html/                                               │
│    index.html, assets/, …                 ← build Vite (SPA) │
│    api/                                                      │
│      index.php          ← router                             │
│      lib/               ← config, PDO, JWT, SMTP, helpers    │
│      endpoints/         ← auth.php, collections.php, files.php│
│      scripts/           ← bootstrap-admin.php                │
│      uploads-storage/   ← fichiers uploadés (accès denied)   │
│      schema.sql                                              │
│      config.php         ← secrets (NON committé)             │
│                                                              │
│  MySQL : cpaneluser_aaj  (13 tables, voir api/schema.sql)    │
└──────────────────────────────────────────────────────────────┘
```

- Auth : JWT HS256 stocké dans un cookie `aaj_session` httpOnly.
- API : sous `/api/*` sur le même domaine (pas de CORS à gérer).
- Fichiers : uploadés sur disque, servis via `/api/files/{id}` avec
  contrôle d'accès identique aux anciennes storage.rules.
- Rôles / permissions : table `roles` alimentée automatiquement avec les
  4 rôles système (super-admin, admin, representative, member).

## 2. Pré-requis cPanel

- PHP ≥ 8.0 avec extensions `pdo_mysql`, `fileinfo`, `mbstring`, `openssl`.
- MySQL / MariaDB ≥ 5.7.
- Accès SMTP (cPanel → Email Accounts → créer `no-reply@…`).
- Un compte de messagerie pour les resets (nous l'avons paramétré dans
  `api/config.php`).

## 3. Installation initiale

1. **Base de données**
   - Créer une base dans cPanel : `cpaneluser_aaj` + utilisateur dédié.
   - Importer `api/schema.sql` via phpMyAdmin.

2. **Upload des fichiers**
   - Copier le contenu du dépôt dans `/public_html/` (le dossier `api/`
     y compris).
   - Construire le frontend localement : `npm install && npm run build`.
   - Uploader le contenu de `dist/` à la racine du site.

3. **Configuration API**
   ```bash
   cp api/config.example.php api/config.php
   # Puis éditer api/config.php :
   #  - db : identifiants MySQL
   #  - jwt.secret : openssl rand -base64 48
   #  - site.url : https://aaj-web.com
   #  - smtp : identifiants du compte no-reply
   ```

4. **Permissions disque**
   - Dans cPanel → File Manager, naviguer vers `api/uploads-storage/`,
     clic droit → Permissions → `750`.

5. **Création du super-admin**
   - **Avec SSH** (si dispo) : `php api/scripts/bootstrap-admin.php email "mot_de_passe" "Display Name"`.
   - **Sans SSH** (cas cPanel Oxahost) : créer manuellement via phpMyAdmin
     une ligne dans `users` avec `role='super-admin'`, `status='active'`,
     `must_reset=1`, `password_hash = '$2y$10$...'` (générer le hash via
     un outil externe tel que `htpasswd -bnBC 10 "" mot_de_passe`), puis
     se connecter — le flux first-login impose un changement de mot de
     passe immédiatement.
   - Alternative plus simple : importer `schema.sql` sans super-admin,
     puis utiliser l'endpoint `POST /api/auth/accounts` depuis une
     session déjà authentifiée comme super-admin (circulaire : nécessite
     un premier super-admin).

6. **Test**
   - `GET https://<domaine>/api/health` → `{"ok":true,"time":"..."}`
   - Se connecter sur `/espace-adherents` avec le super-admin.

## 4. Référence API

| Méthode | Chemin | Description |
|---------|--------|-------------|
| `POST`  | `/api/auth/login` | `{ email, password }` → set cookie, renvoie user+role |
| `POST`  | `/api/auth/logout` | efface cookie |
| `GET`   | `/api/auth/me` | session courante |
| `POST`  | `/api/auth/password-reset/request` | `{ email }` → envoie mail SMTP |
| `POST`  | `/api/auth/password-reset/verify` | `{ oobCode }` → vérifie |
| `POST`  | `/api/auth/password-reset/confirm` | `{ oobCode, password }` |
| `POST`  | `/api/auth/accounts` | création admin (`accounts.create` requis) |
| `GET`   | `/api/collections/{name}` | list, params `?orderBy=...&where=...` |
| `POST`  | `/api/collections/{name}` | create |
| `GET`   | `/api/collections/{name}/{id}` | get |
| `PUT`   | `/api/collections/{name}/{id}` | update |
| `DELETE`| `/api/collections/{name}/{id}` | delete |
| `POST`  | `/api/files` | upload multipart (`file`, `folder`) |
| `GET`   | `/api/files/{id}` | download (contrôle d'accès) |
| `DELETE`| `/api/files/{id}` | delete |

Collections disponibles : `users`, `roles`, `news`, `partners`,
`commission_pvs`, `contact_messages`, `documents`, `profile_updates`,
`event_registrations`, `membership_applications`, `partner_applications`,
`chat_channels`, `chat_messages`.

## 5. Fonctionnement temps-réel

Le shim `src/lib/firebase.ts` implémente `onSnapshot` via un **polling
toutes les 8 secondes** de l'endpoint `GET` correspondant. Pour l'espace
adhérent (petit volume, quelques admins connectés simultanément) c'est
largement suffisant. Pour ajuster : modifier `DEFAULT_POLL_MS` dans
`src/lib/firebase.ts`.

## 6. Migrations de schéma

Les ALTER incrémentaux vivent dans `api/migrations/*.sql` et sont
appliqués automatiquement au premier appel API après déploiement
(runner idempotent dans `api/lib/migrations.php`, basé sur
`information_schema`). Pas d'action manuelle requise en prod.

## 6 bis. Connexion par carte adhérent

Parcours :

1. Sur l'ordinateur, « Se connecter avec ma carte adhérent » affiche un QR
   code **à usage unique, valable 90 s**, et un **code à 2 chiffres**.
2. Le membre scanne le QR avec son téléphone, vérifie l'appareil indiqué
   (« Chrome sur Windows ») et **tape le code à 2 chiffres** vu sur
   l'ordinateur. Un code erroné annule la demande (protection contre
   l'envoi d'un QR piégé).
3. Le téléphone photographie la carte en 2 étapes, chacune déclenchée par
   le membre (bouton « Capturer ») : la face avec le nom et le QR code, puis
   un geste tiré au hasard (doigt sur le nom, le matricule, la validité ou
   le QR code, ou carte inclinée à gauche / à droite), montré par un petit
   dessin animé et une zone surlignée dans le cadre. 3 images par étape, 6 au total. Si la
   carte part en validation admin, le membre voit les points non validés et
   peut « Refaire un essai » (3 essais par demande).
4. Le serveur demande à **Gemini** si c'est une vraie carte AAJ tenue en main
   (pas un écran, pas une photocopie), lit le nom, le matricule et la validité,
   puis vérifie en base : matricule connu (`users.license_number`), compte
   actif, carte non désactivée, année en cours dans la validité, nom cohérent.
5. Décision : validée automatiquement, refusée (fraude nette, carte expirée,
   compte inactif), ou **envoyée à un admin** (doute, Gemini indisponible,
   3 refus en 24 h). Les admins sont notifiés (cloche + email) et valident
   dans l'onglet **Connexions carte**.
6. L'ordinateur reçoit une session normale du site : **déconnexion après
   30 minutes d'inactivité**. Le membre voit ses ordinateurs connectés dans
   l'application (page « Connecter un ordinateur ») et peut les déconnecter
   (table `card_login_sessions`, jeton `sid`).

Configuration (super-admin) : **Espace adhérents → Paramètres → Connexion
par carte adhérent**.
1. Créer une clé gratuite sur https://aistudio.google.com/apikey.
2. La coller dans « Clé API Gemini » → Enregistrer, puis « Tester la clé ».
   La clé est chiffrée en base (table `app_secrets`, clé dérivée de
   `jwt.secret`) et n'est jamais renvoyée au navigateur. Si `jwt.secret`
   change, il faut la saisir à nouveau.
3. Si le test indique « modèle introuvable » (Google retire régulièrement
   des modèles), cliquer sur un des modèles proposés puis tester à nouveau.
4. Après un premier essai réussi, cocher « Carte obligatoire pour les
   membres », puis éventuellement « Carte obligatoire aussi pour les
   administrateurs ». Le super-admin garde toujours son mot de passe (accès
   de secours) ; personne ne peut valider sa propre connexion.

Sans clé, toutes les connexions par carte passent par un admin. La section
`card_login` de `api/config.php` reste possible (voir `config.example.php`),
mais les valeurs saisies dans l'écran Paramètres sont prioritaires.

Onglet admin **Connexions carte** :
- **À valider** : images, gestes demandés, avis de l'IA, boutons Valider /
  Refuser (le matricule peut être corrigé avant validation) ;
- **Cartes des membres** : « Carte perdue » (refuse la carte et déconnecte
  le membre partout), « Déconnecter partout », « Validité » (années de la
  carte en cours, pour refuser les anciennes cartes après réémission).

- **Statistiques** : validations automatiques / par un admin, refus,
  Gemini indisponible, points non validés les plus fréquents, taux d'échec de
  chaque geste de l'étape 2.

Alerte : après 3 analyses en échec d'affilée (clé, quota, modèle retiré…),
les super-admins reçoivent une notification et un e-mail (au plus toutes les
6 h), puis un message « rétablie » à la première analyse réussie.

Renouvellement des cartes (Paramètres → Connexion par carte adhérent) :
- **Nouvelles cartes émises** : enregistre la validité (ex. `2028-2029`) pour
  tous les membres actifs, ou ceux d'une validité donnée ; leur ancienne
  carte est alors refusée.
- **Prolongation provisoire** : les cartes valables jusqu'à l'année choisie
  restent acceptées (même expirées ou remplacées) jusqu'à la date choisie.

Limite connue : une carte imprimée ne contient aucun secret. L'analyse vidéo
avec geste demandé rend la fraude difficile (il faut une reproduction
physique convaincante de la carte), mais ne la rend pas impossible.

Images : supprimées immédiatement après une validation automatique ; gardées
`frames_retention_days` jours (30 par défaut) pour les cas validés par un
admin ou refusés, dans `uploads-storage/card-login/` (accès HTTP interdit,
consultables seulement par les admins via l'API).

### Application Android : connecter un ordinateur sans la carte

- **Connexion à l'application** : le téléphone vérifie la carte lui-même
  (pas de QR, pas de code) ; la session de l'application est celle d'un seul
  téléphone (`users.app_session_id`).
- Une carte vérifiée **dans l'application** marque ce téléphone
  (`users.app_card_asid` = sa session, `app_card_verified_at`).
- **Ordinateur** : l'application (bouton « PC » en haut de l'espace
  adhérents, page `/scanner-connexion`) scanne le QR de l'ordinateur ; le
  membre tape le code à 2 chiffres puis « Autoriser » : l'ordinateur est
  connecté sans la carte (`POST /api/auth/card/app-approve`).
- Conditions : requête de l'application, session de l'application valide,
  carte vérifiée sur CE téléphone depuis moins de **6 mois**
  (`CARD_LOGIN_APP_CARD_DAYS`), compte actif, carte non désactivée. Une
  session ouverte par mot de passe ne suffit jamais. Au-delà de 6 mois,
  l'application redemande la carte (même téléphone, sans conflit).
- « Carte perdue » efface aussi ce marquage ; « Déconnecter partout »
  libère le téléphone.
- La caméra dans l'application demande une version de l'APK ≥ celle qui
  accorde la permission caméra à la WebView (fichier `MainActivity.java`).
  L'iPhone (site ajouté à l'écran d'accueil) n'est pas concerné : il utilise
  la vérification de la carte à chaque connexion.

## 6 ter. File d'attente des emails

Les envois en nombre (ex. publication d'un appel à candidatures, qui
prévient tous les adhérents) passent par la table `email_queue` : l'API
expédie un lot d'environ 25 messages après chaque réponse HTTP, sans faire
attendre l'utilisateur (PHP-FPM / LiteSpeed). Un message est réessayé
3 fois avant d'être marqué `failed`.

Sur un site peu fréquenté, un cron rend l'envoi plus régulier (cPanel →
**Cron Jobs**, toutes les 5 minutes) :

```
php /home/<compte>/public_html/api/scripts/process-email-queue.php
```

Les modèles (objet, texte, destinataires supplémentaires, activation) se
règlent dans l'espace adhérents → Paramètres → Notifications email.

## 7. Dépannage

- **500 au premier appel** : `api/config.php` manquant ou droits MySQL.
  Vérifier via cPanel → Errors, ou `api/error_log` via File Manager.
- **`storage_error` à l'upload** : le dossier `api/uploads-storage/`
  n'est pas writable. `chmod 750` + vérifier l'utilisateur PHP.
- **Upload volumineux qui échoue en 413/500** : `api/.user.ini` fixe
  `upload_max_filesize` / `post_max_size` à 512 Mo, mais les hôtes en
  PHP-FPM rechargent ce fichier toutes les ~5 min. Si les limites ne
  bougent pas, les forcer via cPanel → **Select PHP Version → Options**
  (`upload_max_filesize`, `post_max_size`, `memory_limit`,
  `max_execution_time`). Le cap applicatif est dans
  `api/config.php → uploads.max_bytes` (0 pour désactiver).
- **Emails d'appels non reçus** : `SELECT status, attempts, last_error
  FROM email_queue ORDER BY id DESC LIMIT 20;` montre l'état de la file.
- **SMTP muet** : vérifier cPanel → **Track Delivery** pour voir si le
  message est parti (Exim). Si oui mais mail jamais reçu côté Gmail,
  check cPanel → **Email Deliverability** : il faut que SPF + DKIM +
  DMARC soient `VALID`. Sans ça Gmail drop silencieusement.
- **DB "Access denied"** : le compte MySQL référencé dans
  `api/config.php` n'a pas les droits — cPanel → MySQL Databases →
  « Add User To Database ».
