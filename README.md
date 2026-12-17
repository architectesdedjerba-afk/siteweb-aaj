# AAJ — Association des Architectes de Jerba

Site officiel de l'Association des Architectes de Jerba (AAJ) : présentation de l'association, actualités, partenaires, et espace dédié aux adhérents.

## Stack

- **Front-end** : React 19, TypeScript, Vite 6, Tailwind CSS v4, react-router v7, motion, lucide-react
- **Back-end** : PHP 8 + MySQL, servi sur cPanel sous `/api`
- **Auth** : JWT HS256 dans un cookie httpOnly (`aaj_session`)
- **Fichiers** : uploads streamés sur disque via `/api/files/{id}` (ACL par dossier)
- **i18n** : système interne léger (FR / AR / EN)

## Arborescence

```
.
├── api/                                # Back-end PHP (servi sous /api)
│   ├── index.php                       # Router front controller
│   ├── .htaccess                       # Rewrites + headers de sécurité
│   ├── config.example.php              # Modèle → copier en config.php côté serveur
│   ├── schema.sql                      # Tables MySQL (13)
│   ├── migrations/                     # ALTER SQL idempotents (auto-appliqués)
│   ├── endpoints/
│   │   ├── auth.php                    # login, logout, me, password-reset, accounts
│   │   ├── collections.php             # CRUD générique avec ACL par collection
│   │   └── files.php                   # Upload/download avec contrôle d'accès
│   ├── lib/
│   │   ├── auth.php                    # JWT + profils
│   │   ├── db.php                      # PDO MySQL
│   │   ├── jwt.php                     # HS256
│   │   ├── mail.php                    # Client SMTP minimal (STARTTLS/SSL)
│   │   ├── permissions.php             # Rôles + seed auto
│   │   ├── migrations.php              # Runner idempotent au cold start
│   │   ├── ids.php, json.php, bootstrap.php
│   │   └── ...
│   ├── scripts/
│   │   └── bootstrap-admin.php         # Création CLI du super-admin initial
│   └── uploads-storage/                # Binaires (bloqué via .htaccess)
├── src/                                # SPA React
│   ├── App.tsx                         # Routing + providers
│   ├── lib/
│   │   ├── api.ts                      # Client HTTP vers /api
│   │   ├── firebase.ts                 # Shim compat (garde l'ancienne surface
│   │   │                                 onSnapshot/addDoc/etc. en routant
│   │   │                                 vers /api avec polling 8 s)
│   │   ├── storage.ts                  # uploadFile/deleteFile via /api/files
│   │   ├── AuthContext.tsx, permissions.ts, memberConfig.ts
│   │   ├── toast.tsx, i18n.tsx, validation.ts, tunisianDelegations.ts
│   │   └── useFirestoreCollection.ts, useChat.ts
│   ├── components/                     # Navbar, Footer, ErrorBoundary, Chat, …
│   └── pages/                          # 10 pages
├── .htaccess                           # SPA fallback + cache + headers
└── DEPLOYMENT.md                       # Runbook cPanel complet
```

> **Note sur `src/lib/firebase.ts`** : conservé comme compat shim. Il expose la même surface que le SDK Firebase d'origine (`onSnapshot`, `addDoc`, `getDoc`, etc.) mais route tout vers `/api`. Les `onSnapshot` font du polling 8 s (configurable via `DEFAULT_POLL_MS`). Cette couche évite de réécrire chaque page ; à terme les pages migreront une par une directement vers `src/lib/api.ts`.

## Routes front

| Route                      | Page                     | Accès          |
|----------------------------|--------------------------|----------------|
| `/`                        | Accueil                  | Public         |
| `/aaj`                     | À propos                 | Public         |
| `/evennements`             | Évènements               | Public         |
| `/partenaires`             | Partenaires              | Public         |
| `/inscription-evenement`   | Inscription évènement    | Public         |
| `/demander-adhesion`       | Demande d'adhésion       | Public         |
| `/devenir-partenaire`      | Devenir partenaire       | Public         |
| `/espace-adherents`        | Espace adhérents         | Authentifié    |
| `/reset-password`          | Réinitialisation MDP     | Public (token) |
| `/mentions-legales`        | Mentions légales / RGPD  | Public         |

## Collections MySQL

`users`, `roles`, `news`, `partners`, `commission_pvs`, `contact_messages`, `documents`, `profile_updates`, `event_registrations`, `membership_applications`, `partner_applications`, `chat_channels`, `chat_messages`, `partner_ads`.

Schéma complet dans [`api/schema.sql`](api/schema.sql). Les migrations incrémentales vivent dans `api/migrations/*.sql` et sont auto-appliquées au premier appel API après déploiement (runner idempotent dans `api/lib/migrations.php`).

## Rôles & permissions

- `super-admin` — accès total (`isAllAccess`)
- `admin` — gestion membres/news/partenaires/bibliothèque/messages/demandes
- `representative` — peut déposer des PV de commission
- `member` — accès standard (dashboard, annuaire, biblio, messagerie, profil)
- `partner` — **accès limité** : dépôt de publicités (offres, nouveaux produits) dans l'espace adhérents, rien d'autre

## Espace publicitaire partenaires

- Un admin (ou un rôle avec `ads_manage`) crée un **accès partenaire** depuis *Publicités Partenaires → Accès partenaires* : compte au rôle `partner` relié à la fiche partenaire (`partners.account_uid`).
- Le partenaire se connecte sur `/espace-adherents` et ne voit que *Mes publicités* + *Mon profil*. Il dépose un visuel (recadré en 16:10, 1200 × 750), un titre, un lien cliquable, un code promo et une période de diffusion.
- **Quota par niveau** : Platine 3, Or 2, Argent 1 publicité(s) active(s) (en ligne ou en validation, non expirées ; 1 si pas de niveau). Les pubs en pause, refusées ou expirées ne comptent pas ; les gestionnaires ne sont pas limités. Valeurs : `PARTNER_AD_QUOTAS` (API) et `AD_QUOTAS` (front).
- **Emplacements & formats** : chaque publicité choisit ses emplacements (bannière d'accueil, vitrine, menu latéral — au moins un) et, pour chacun, un format (prédéfini ou sur mesure W:H, avec ou sans texte), un visuel dédié facultatif, le cadrage (remplir / image entière, zoom, point de cadrage par glisser, couleur de fond), les couleurs du bloc texte, la position du visuel et la pastille. Aperçu de chaque format dans son espace avant publication. Gestionnaires : modification d'une pub publiée sans repasser en validation. Valeurs : `PARTNER_AD_FORMATS` (API) et `AD_SLOTS` (front), colonne `partner_ads.placements` (migration 027).
- Chaque dépôt ou modification passe en `pending` et doit être validé (notifications aux gestionnaires, puis au partenaire).
- Diffusion aux adhérents actifs : bannière carrousel (Vue d'ensemble), encart « Partenaires » sous le menu, vitrine dans *Nos Partenaires*. Ordre Platine → Or → Argent. Clics comptés (`POST /api/collections/partner_ads/{id}/click`).
- Côté API, les comptes `partner` n'ont accès ni aux avis, ni à la bibliothèque, ni aux canaux de discussion, ni aux fichiers réservés aux membres.

Les 4 rôles système sont seedés automatiquement au premier boot de l'API. Matrice complète dans [`src/lib/permissions.ts`](src/lib/permissions.ts).

## Circuit des demandes d'avis INP (Djerba UNESCO)

1. **Origine** : dossier refusé à la commission des permis de bâtir (la municipalité demande l'avis INP), ou dépôt direct par l'architecte.
2. **Dépôt** sur la plateforme par l'architecte (origine, municipalité et dossier architecture obligatoires).
3. **Réception INP** simultanée : DG Tunis (`inp-tunis`), inspection régionale du Sud-Est à Sfax (`inp-sfax`), architecte INP Djerba (`inp-djerba`).
4. **Architecte INP Djerba** : enquête sur terrain → rectification d'emplacement ou renvoi pour révision (l'architecte corrige puis renvoie ; le dossier reprend à l'étape où il était) → avis transmis à l'INP Tunis (interne INP).
5. **Commission nationale** (INP Tunis) : avis définitif (favorable / avec réserves / défavorable) avec un n° (`INP-DJ-AAAA-0001`) et un code de vérification uniques. L'avis et le dossier architecture visé d'un QR code sur chaque page se téléchargent en PDF (architecte, INP, municipalité). Le QR code ouvre `/verification-avis/<code>`.
6. **Dossier refusé** : l'architecte peut faire une nouvelle demande reprenant les mêmes informations et pièces, modifiables avant dépôt.

Chaque étape notifie les personnes concernées (in-app + email « Avis INP — étape du circuit »). Les comptes `municipalite` voient les dossiers de la municipalité choisie dans *Rôles & Permissions*. Code : `api/lib/unesco_workflow.php`, `api/endpoints/unesco.php`, migration 031.

## Lancement local (frontend)

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # Build production → dist/
npm run typecheck  # TypeScript
npm run lint       # ESLint
npm run format     # Prettier
```

Pour pointer le frontend vers un backend distant (prod ou staging), modifier `API_BASE` dans `src/lib/api.ts` (par défaut : même origine, `/api`).

## Déploiement

Voir [`DEPLOYMENT.md`](DEPLOYMENT.md) pour la procédure cPanel complète (base de données, `config.php`, SMTP, création du super-admin, permissions disque).

Le CI (`.github/workflows/deploy.yml`) déploie automatiquement sur `main` via FTPS :
- Build Vite → `dist/` → racine du `public_html`
- Dossier `api/` synchronisé tel quel

Pas d'accès SSH côté cPanel — toutes les opérations serveur passent par File Manager, phpMyAdmin, ou l'API REST elle-même.

## Sécurité

- JWT HS256 en cookie httpOnly Secure SameSite=Strict (7 jours)
- Password hashing : `password_hash(PASSWORD_BCRYPT)`
- Permissions vérifiées côté API sur **chaque** requête (miroir des anciennes rules)
- Uploads : taille + type MIME vérifiés, `.htaccess` interdit l'exécution dans `uploads-storage`
- Validation serveur PDO prepared statements partout
- `api/config.php` gitignoré (secrets DB/JWT/SMTP) + protégé par `.htaccess`
- SPF + DKIM + DMARC configurés sur `aaj-web.com` (pour que les mails `no-reply` ne finissent pas en spam Gmail)

## Accessibilité

- Skip-link vers contenu principal
- Navigation clavier (focus-visible)
- `aria-live` pour notifications
- `prefers-reduced-motion` respecté
- Labels `htmlFor`/`id` sur tous les formulaires

## Roadmap

- [ ] Migrer progressivement les pages de `lib/firebase.ts` (shim) vers `lib/api.ts` direct
- [ ] Remplacer les blobs base64 existants par des fichiers disque (`/api/files`)
- [ ] Refactor MemberSpace en sous-composants
- [ ] Paiement cotisations en ligne
- [ ] Export annuaire (PDF/Excel)
- [ ] Tests (Vitest + React Testing Library)

## Licence

Apache-2.0
