# Documentation Technique, SAV & Passation — Mosaïque Santé (`IAE-SLOP`)

> **Statut du document** : Référentiel d'exploitation, de maintenance (MCO) et de passation technique  
> **Dernière mise à jour** : 25 décembre 2026  
> **Responsable / Référent technique** : Guilit KALUSEVI  
> **Contact** : `guilitkaludevi@gmail.com` · [LinkedIn](https://www.linkedin.com/in/guilit-kalusevi/)

---

## 1. Fiche d'identité

| Champ | Valeur |
| :--- | :--- |
| **Nom de l'application** | **Mosaïque Santé** — Executive Health & Care Management (`IAE-SLOP`) |
| **Public cible** | Jeunes diplômés, étudiants Master 2 MES (Management des Établissements de Santé), cadres, RQGR et futurs directeurs sanitaires, sociaux et médico-sociaux en France |
| **URL de production (GitHub Pages)** | `https://guilitkaludevi-creator.github.io/IAE-SLOP/` |
| **URL de production (Firebase Hosting)** | `https://iae-slop-3f7be.web.app` |
| **Projet Firebase** | `iae-slop-3f7be` (Messaging Sender ID : `686562280449`, Analytics ID : `G-1Z9WNSGYYT`) |
| **Dossier local source** | `C:\Users\g.kalusevi\Desktop\A_DEPLOYER_SUR_GITHUB_MOSAIQUE` |
| **Branche de production** | `main` |
| **Stack frontend** | HTML5, CSS3 (Cascade Layers + couche `apple-liquid-polish.css`), JavaScript ES Modules / Vanilla (zéro étape de compilation) |
| **Capacités PWA** | Manifeste `manifest.webmanifest`, Service Worker `sw.js` (stratégie **Network-First** avec fallback cache) |
| **Cache Service Worker actif** | `mosaique-sante-v2026-12-25-liquid-glass` |
| **Backend / Cloud** | Firebase Authentication, Cloud Firestore, Firebase Cloud Functions v2 (Node 20), passerelle optionnelle Cloudflare Worker (`cloudflare/`) pour Stripe Checkout ↔ Firestore |
| **Conformité & Données de santé** | **Application Non-HDS** — Aide à la décision managériale et pédagogique. Ne jamais saisir de données nominatives de patients, résidents ou soignants. |
| **Auteur / Passation** | Guilit KALUSEVI (`guilitkaludevi@gmail.com`, `https://www.linkedin.com/in/guilit-kalusevi/`) |

---

## 2. Architecture & arborescence

### 2.1 Vue d'ensemble logique

```mermaid
flowchart LR
    U["Navigateur / PWA Mobile & Desktop"] --> GHP["GitHub Pages (branche main)"]
    U --> FBH["Firebase Hosting (iae-slop-3f7be.web.app)"]
    U --> SW["Service Worker sw.js (Network-First)"]
    U --> FBA["Firebase Auth (Email / Google)"]
    U --> FS["Cloud Firestore (alumni, posts, access_codes)"]
    U -.->|"Optionnel sans plan Blaze"| CFW["Cloudflare Worker (mosaique-sante-stripe)"]
    CFW -.-> STRIPE["Stripe Checkout & Webhooks"]
    STRIPE -.-> CFW
    U -.->|"Plan Blaze"| FBF["Firebase Functions v2 (Node 20)"]
    FBF -.-> STRIPE
    FBF -.-> FS
```

### 2.2 Arborescence du dépôt

| Fichier / Dossier | Rôle |
| :--- | :--- |
| `index.html` | Point d'entrée unique (SPA multi-vues), métadonnées PWA/mobile-native (`viewport-fit=cover`, `interactive-widget=resizes-content`, dual `theme-color`), `importmap` Firebase SDK `10.12.0` CDN, chargement des scripts et feuilles de style. |
| `app.css` | Feuille de style principale structurée en Cascade Layers (`tokens, reset, shell, components, pages, responsive, motion`). |
| `apple-liquid-polish.css` | Couche de raffinement Apple Liquid Glass (Yadokari 0.1), Bento KPI accents (Admin V45), `tabular-nums`, transitions de pages fluides (`440ms cubic-bezier(0.22, 1, 0.36, 1)`), dock mobile flottant, accessibilité (`prefers-reduced-motion` et `prefers-reduced-transparency`). Chargée juste après `app.css`. |
| `app.js` | Cœur applicatif SPA : routage hash (`#accueil`, `#etablissements`, `#metiers`, `#flashcards`, `#reseau`, `#timeline`, `#secu`, `#abonnement`, etc.), rendu des pages, recherche globale, modales/sheets `<dialog>`, carte 3D des interactions, calculateurs RH. |
| `data.js` | Base documentaire locale (établissements, métiers, réunions, documents, acteurs, FAQ RH, logiciels, textes réglementaires). |
| `flashcards.js` | Module dédié aux flashcards de révision exécutive. |
| `home-motion.js` | Micro-interactions subtiles sur l'écran d'accueil (halo pointeur sur bureau, inclinaison icône bannière, révélation douce) désactivées sous `prefers-reduced-motion`. |
| `firebase-init.js` | Initialisation Firebase (`app`, `db`, `auth`, `analytics`), helpers Auth (email, Google, reset mot de passe, vérification email), abonnements temps réel Firestore (`alumni`, `posts`), activation de codes et appel Stripe via Cloudflare Worker. |
| `sw.js` | Service Worker PWA (precache `CORE` + stratégie **Network-First** + purge des anciens caches à l'activation). |
| `manifest.webmanifest` | Métadonnées d'installation PWA (`display: standalone`, thème `#0b1420`, icône vectorielle `icon.svg`). |
| `icon.svg` | Icône vectorielle de l'application (`any maskable`). |
| `firebase.json` | Configuration Firebase Hosting (en-têtes `Cache-Control`, liste d'exclusions `ignore`), chemin `firestore.rules` et source `functions/` (Node 20). |
| `.firebaserc` | Alias du projet Firebase par défaut (`iae-slop-3f7be`). |
| `firestore.rules` | Règles de sécurité Cloud Firestore strictes (lecture seule pour les agents — ne jamais modifier sans audit sécurité). |
| `functions/` | Cloud Functions v2 (`createCheckoutSession`, `stripeWebhook`, `redeemPremiumCode`), `package.json` (`firebase-admin ^13`, `firebase-functions ^6`, `stripe ^17`). |
| `cloudflare/` | Passerelle serverless **Cloudflare Worker** (`worker.js`, `wrangler.toml`, `README.md`) permettant d'encaisser Stripe Checkout et de mettre à jour Firestore sans plan payant Blaze Firebase. |
| `README.md` | Documentation utilisateur et notes de publication du dépôt. |
| `FICHE-PRESENTATION-APP.md` / `PITCH-ECOLES-ET-PRICING.md` | Supports commerciaux et présentation écoles/Campus. |

> **Dossiers locaux exclus de Git / du déploiement** : `.board_sessions/`, `.playwright-cli/`, `.playwright-mcp/`, `.vscode/`, `.firebase/`, `node_modules/`. Ne jamais les committer.

### 2.3 Stratégie de cache HTTP (Firebase Hosting)

Définie dans `firebase.json` :
- `/` et `/index.html` : `Cache-Control: no-cache, no-store, must-revalidate` (garantit le chargement immédiat du HTML pointant vers les versions `?v=...`).
- `sw.js` : `Cache-Control: no-cache`.
- `**/*.@(js|css)` : `Cache-Control: max-age=86400` (24 h, invalidé instantanément via query string `?v=...`).

---

## 3. Modèle Firestore (`iae-slop-3f7be`), Authentification & RBAC

Cette section reflète fidèlement le contenu réel de `firestore.rules` et `firebase-init.js`.

### 3.1 Authentification (Firebase Auth)

- Fournisseurs utilisés : **Email / Mot de passe** (avec vérification d'email envoyée à l'inscription) et **Google Sign-In** (`signInWithPopup` avec `prompt: "select_account"`).
- Custom Claims JWT vérifiés côté client (`firebase-init.js`) et côté règles (`firestore.rules`) :
  - `admin == true` : droits administrateur complets sur `alumni` et `posts`.
  - `premium == true` ou `verifiedPaid == true` : débloque l'état Premium côté UI (`html.is-premium-user`, masquage `.micro-ad`).
- État de session propagé dans `app.js` via l'événement `mosaique-auth-change`.

### 3.2 Collections Firestore et règles RBAC (`firestore.rules`)

| Collection | Lecture (`read`) | Création (`create`) | Mise à jour (`update`) | Suppression (`delete`) |
| :--- | :--- | :--- | :--- | :--- |
| **`alumni/{alumniId}`** | Publique (`if true`) | Ouverte **si** schéma strict (`hasOnlyAllowedFields`), types/longueurs bornés, email valide, `consent == true` et `createdAt` serveur (± 5 min) | `isAdmin()` **OU** titulaire (`email_verified == true` et `token.email == resource.data.email`), `createdAt` et `email` immuables | `isAdmin()` **OU** titulaire avec email vérifié |
| **`posts/{postId}`** | Publique (`if true`) | Utilisateur connecté (`isAuthenticated()`), `id == postId`, `type ∈ {job_offer, event, announcement}`, `authorUid == auth.uid`, `likes == 0`, `commentsCount == 0`, `comments == []`, `createdAt` serveur (± 5 min) | Utilisateur connecté **uniquement** sur `comments`, `commentsCount`, `likes` (`comments.size() <= 300`, `likes >= 0`) **OU** `isAdmin()` (champs `id`, `createdAt`, `authorUid` immuables) | `isAdmin()` **OU** auteur (`resource.data.authorUid == auth.uid`) |
| **`access_codes/{codeId}`** | Utilisateur connecté avec email vérifié **et** `resource.data.active == true` | Interdite (`false`) | Interdite (`false`) | Interdite (`false`) |
| **`/{document=**}`** | **Refusée par défaut (`false`)** | **Refusée** | **Refusée** | **Refusée** |

#### Champs autorisés par collection
- **`alumni`** (9 champs obligatoires, aucun champ supplémentaire autorisé) : `name` (2–80), `email` (5–120, regex), `region` (2–50), `sector` (2–50), `role` (2–80), `experience` (string 2–600 ou list 1–30), `summary` (string 0–1000), `consent` (bool `true`), `createdAt` (timestamp serveur).
- **`posts`** : obligatoires `id`, `type`, `title` (1–200), `content` (1–2000), `authorName` (1–80), `authorUid`, `likes`, `commentsCount`, `comments`, `createdAt` ; optionnels `organization`, `location`, `contract`, `contact`, `eventDate`, `authorRole`, `authorAvatar` (max 4), `authorLinkedin` (max 200).

### 3.3 Points de vigilance sécurité & SRE identifiés (à traiter avant commercialisation)

1. **Code de test public** : `redeemPremiumCode` dans `firebase-init.js` accepte `TEST-MOSAIQUE-COMPLET` (email vérifié) et persiste `localStorage["mosaique-premium-code"] = "1"`. À retirer avant toute mise en vente.
2. **Contenu Premium côté client** : Les données pédagogiques statiques (`data.js`, `flashcards.js`) sont publiques dans le dépôt statique. Un contrôle serveur strict nécessiterait de déplacer le contenu réservé derrière une API authentifiée.
3. **Anomalie structurelle dans `functions/index.js`** : `exports.redeemPremiumCode = onRequest(...)` est actuellement déclaré à l'intérieur du callback de `exports.stripeWebhook` (autour de la ligne 112). Avant tout déploiement Cloud Functions (`--only functions`), sortir `exports.redeemPremiumCode` au niveau racine du module.
4. **Exposition de l'annuaire `alumni`** : `allow read: if true;` rend les emails des fiches synchronisées lisibles publiquement. Restreindre à `isAuthenticated()` (voire masquer l'email hors contact interne) si une collecte collective est ouverte.
5. **URL Cloudflare Worker** : `window.MOSAQUE_CLOUDFLARE_WORKER_URL` n'est pas définie dans `index.html`, donc `firebase-init.js` retombe sur `https://mosaique-sante-stripe.workers.dev` (URL générique sans sous-domaine de compte). À renseigner après déploiement Wrangler.
6. **CORS Cloud Functions** : `functions/index.js` autorise `https://guilitkaludevi-creator.github.io` ; si Firebase Hosting (`https://iae-slop-3f7be.web.app`) appelle les Functions, ajouter cette origine dans `allowedOrigin`.

---

## 4. Déploiement double (GitHub Pages & Firebase Hosting)

> **Règle de sécurité critique** : ne jamais exécuter `firebase deploy` nu ni `firebase deploy --only firestore` sans revue sécurité dédiée. Déployer **exclusivement** l'hébergement statique avec `--only hosting`.

### 4.1 Pré-contrôles avant toute publication

```powershell
Set-Location "C:\Users\g.kalusevi\Desktop\A_DEPLOYER_SUR_GITHUB_MOSAIQUE"
node --check app.js
node --check sw.js
node --check home-motion.js
node --check data.js
node --check flashcards.js
node --check firebase-init.js
git status -s
```

### 4.2 Déploiement GitHub Pages (branche `main`)

1. Vérifier que les fichiers modifiés sont exclusivement ceux du code source (aucun dossier `.board_sessions/`, `.playwright-cli/`, `.playwright-mcp/`, `.vscode/`).
2. S'assurer que la constante `CACHE` dans `sw.js` et les `?v=...` dans `index.html` / `sw.js` sont incrémentés et identiques.
3. Committer et pousser sur `main` :

```powershell
git add index.html sw.js apple-liquid-polish.css DOC_TECHNIQUE_SAV_PASSATION.md
git commit -m "feat(ui): Apple Liquid Glass polish, Bento KPIs & SAV doc"
git push origin main
```

GitHub Pages publie automatiquement `https://guilitkaludevi-creator.github.io/IAE-SLOP/` depuis `main` (compter 30 s à 2 min).

### 4.3 Déploiement Firebase Hosting (`iae-slop-3f7be`)

```powershell
Set-Location "C:\Users\g.kalusevi\Desktop\A_DEPLOYER_SUR_GITHUB_MOSAIQUE"
npx firebase-tools deploy --only hosting --project iae-slop-3f7be
```

Vérifier immédiatement `https://iae-slop-3f7be.web.app` (HTTP 200, chargement de `apple-liquid-polish.css`, console sans erreur).

### 4.4 Déploiement optionnel de la passerelle Cloudflare Worker

```powershell
Set-Location "C:\Users\g.kalusevi\Desktop\A_DEPLOYER_SUR_GITHUB_MOSAIQUE\cloudflare"
npx wrangler login
npx wrangler secret put STRIPE_SECRET_KEY
npx wrangler secret put STRIPE_WEBHOOK_SECRET
npx wrangler deploy
```

### 4.5 Procédure de rollback rapide

- **GitHub Pages** : `git revert <commit_hash> ; git push origin main`.
- **Firebase Hosting** : dans la console Firebase → Hosting → Historique des versions → **Restaurer** la version précédente (instantané), ou `npx firebase-tools hosting:rollback` après checkout du commit sain.

---

## 5. Maintenance préventive (MCO)

| Fréquence | Action | Détail / Commande |
| :--- | :--- | :--- |
| **À chaque release** | Rotation du cache SW | Incrémenter `const CACHE = "mosaique-sante-vYYYY-MM-DD-label"` dans `sw.js` et synchroniser chaque `?v=...` entre `index.html` et `sw.js`. |
| **À chaque release** | Tests de non-régression | `node --check` sur tous les `.js`, vérification desktop `1440×900` (scroll vertical actif, zéro overflow horizontal) et mobile `390×844` (dock flottant, inputs ≥ 16 px). |
| **Mensuelle** | Contrôle des quotas & logs Firebase | Console Firebase `iae-slop-3f7be` : Lectures/Écritures Firestore, erreurs Auth, Analytics `G-1Z9WNSGYYT`. |
| **Trimestrielle** | Sauvegarde Firestore | Exporter `alumni`, `posts` et `access_codes` (console GCP / `gcloud firestore export` si Blaze actif, ou script d'export JSON local depuis l'interface administrateur). |
| **Trimestrielle** | Veille réglementaire & liens | Tester les liens externes dans `data.js` (Légifrance, HAS, CNSA, ANAP, FINESS, Service-Public, EHESP) et actualiser les références HAS / lois santé. |
| **Semestrielle** | Audit sécurité & dépendances | Vérifier `functions/package.json` (`npm audit` dans `functions/`), la version du CDN Firebase JS dans `index.html` (`10.12.0`), et le runtime Node 20. |

---

## 6. Runbook SAV — Top 8 incidents

| # | Incident / Symptôme | Cause probable | Diagnostic & Résolution | Escalade |
| :-: | :--- | :--- | :--- | :--- |
| **1** | **Ancienne version bloquée chez un utilisateur** | Service Worker ou cache HTTP non rafraîchi | Vérifier que `CACHE` dans `sw.js` et les `?v=` de `index.html` correspondent. Côté client : rechargement forcé (`Ctrl+Shift+R`) ou DevTools → Application → Service Workers → Unregister + Clear storage. | Vérifier `Cache-Control` sur `sw.js` et `index.html` dans `firebase.json`. |
| **2** | **Défilement (scroll) bloqué sur desktop** | `overflow: hidden` appliqué sur `html`/`body` (ex. classe `menu-open` restée active ou régression CSS) | Inspecter `getComputedStyle(document.documentElement).overflowY` et la présence de `body.menu-open`. S'assurer que le correctif du commit `4c38747` (`overflow-x: clip`, `html:has(body.menu-open)`) est présent et qu'aucun `transform` persistant n'est posé sur `.page`. | Retester en `1440×900` avec script CDP / Playwright avant redéploiement. |
| **3** | **Échec de connexion Google / pop-up bloquée ou `auth/unauthorized-domain`** | Domaine non autorisé dans Firebase Auth ou bloqueur de pop-up navigateur | Console Firebase → Authentication → Settings → Authorized domains : vérifier `guilitkaludevi-creator.github.io`, `iae-slop-3f7be.web.app`, `iae-slop-3f7be.firebaseapp.com` et `localhost`. Demander à l'utilisateur d'autoriser les pop-ups. | Vérifier les restrictions de clé API dans Google Cloud Console. |
| **4** | **`Missing or insufficient permissions` sur `alumni` ou `posts`** | Champ hors schéma strict (`hasOnlyAllowedFields`), `consent !== true`, `createdAt` hors fenêtre ± 5 min, ou email non vérifié pour update/delete | Lire le payload envoyé dans la console navigateur et comparer champ par champ avec la section 3.2 (`firestore.rules`). Vérifier `user.emailVerified` et l'horloge système client. | **Ne jamais** ouvrir `allow write: if true` en contournement. |
| **5** | **Code d'accès Premium refusé** | Email non vérifié, code expiré/inactif ou `maxUses` atteint | Vérifier le format (`^[A-Z0-9_-]{6,40}$`), le statut `emailVerified` de l'utilisateur et le document correspondant dans `access_codes`. | Vérifier si `MOSAQUE_PREMIUM_CODE_URL` ou Firestore `access_codes` est ciblé. |
| **6** | **Paiement Stripe indisponible / erreur passerelle Cloudflare** | URL Worker non configurée, secrets Wrangler absents ou webhook désactivé | Vérifier `window.MOSAQUE_CLOUDFLARE_WORKER_URL`, exécuter `npx wrangler tail` dans `cloudflare/`, contrôler les événements `checkout.session.completed` et `customer.subscription.deleted` dans le Dashboard Stripe. | Basculer temporairement sur l'activation par convention/code campus. |
| **7** | **Débordement horizontal mobile ou zoom intempestif sur les champs iOS** | Élément large sans `min-width: 0` ou `font-size < 16px` sur un `<input>`/`<select>` | Vérifier `document.documentElement.scrollWidth <= window.innerWidth` en `390×844` et la règle `font-size: max(16px, 1rem)` dans `apple-liquid-polish.css`. Contrôler le dégagement `env(safe-area-inset-bottom)` sous `.bottom-nav`. | Ajuster dans `apple-liquid-polish.css` et incrémenter `CACHE`. |
| **8** | **Une seule des deux URLs (GitHub Pages vs Firebase Hosting) est à jour** | Oubli du second déploiement après un push `main` | Comparer la version affichée (`CACHE` dans DevTools → Application → Cache Storage) sur les deux URLs. Relancer `git push origin main` et/ou `npx firebase-tools deploy --only hosting --project iae-slop-3f7be`. | Vérifier l'onglet **Actions / Pages** sur GitHub et l'historique Firebase Hosting. |

---

## 7. Checklist de passation post-départ

- [ ] **GitHub** : Transférer la propriété ou ajouter le successeur en *Admin* sur `guilitkaludevi-creator/IAE-SLOP` et vérifier le workflow GitHub Pages sur `main`.
- [ ] **Firebase (`iae-slop-3f7be`)** : Ajouter le successeur comme *Owner* (Projet + IAM GCP), vérifier les domaines autorisés dans Authentication et le suivi Analytics (`G-1Z9WNSGYYT`).
- [ ] **Cloudflare (si activé)** : Transférer l'accès au compte hébergeant le Worker `mosaique-sante-stripe` et documenter l'URL exacte dans `index.html`.
- [ ] **Stripe (si activé)** : Transférer les droits administrateur, vérifier le webhook endpoint et effectuer une **rotation** de `STRIPE_SECRET_KEY` et `STRIPE_WEBHOOK_SECRET`.
- [ ] **Cloud Functions (`functions/index.js`)** : Extraire `exports.redeemPremiumCode` hors de `stripeWebhook` et aligner CORS avant tout passage sur le plan Blaze.
- [ ] **Sécurité & pré-commercialisation** : Retirer le code de test `TEST-MOSAIQUE-COMPLET`, revoir `allow read: if true` sur `alumni` (emails) et valider la mention RGPD / Non-HDS avec le DPO / établissement partenaire.
- [ ] **Vérification opérationnelle finale** : Valider un parcours complet (connexion, navigation desktop avec scroll, flashcards mobile, recherche, modale) sur `https://guilitkaludevi-creator.github.io/IAE-SLOP/` et `https://iae-slop-3f7be.web.app`.
- [ ] **Contact de passation confirmé** : Guilit KALUSEVI — `guilitkaludevi@gmail.com` — `https://www.linkedin.com/in/guilit-kalusevi/`.
