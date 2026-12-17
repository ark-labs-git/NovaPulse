# NovaPulse PC

**Optimiseur PC & Benchmark gratuit** — Windows, macOS et Linux

## Fonctionnalités

- 🔍 **Diagnostic matériel** : Score /100 du CPU, GPU, RAM, stockage
- ⚡ **Boost 1-clic** : Nettoyage rapide des fichiers temporaires de plus de 24 h
- 🟢 **Préparation logicielle au démarrage** : précharge les mesures de NovaPulse sans lancer de test de charge CPU/GPU/RAM
- 🎮 **Mode Haute Performance** : plan d'alimentation haute performance, flush DNS/ARP et fermeture confirmée des applications non critiques ; le plan d'origine est restauré à la désactivation
- 📊 **Benchmark en direct** : CPU single-thread, crypto, débit mémoire, vitesse disque
- 🧹 **Grand nettoyage** : caches navigateurs sûrs (jamais les profils), Discord, Steam et fichiers temporaires de plus de 24 h
- 🧩 **Pilotes & périphériques** : inventaire en lecture seule, détection des pilotes non signés, anciens ou en erreur, liens officiels Windows Update / fabricant et point de restauration
- ⏱️ **Automatisation** : surveillance des temporaires, nettoyage planifié, garde-fou de disque plein et actions « Exécuter maintenant »
- 🌐 **Diagnostic réseau** : cartes actives, DNS et passerelle en lecture seule, rafraîchissement des caches DNS/ARP (jamais de reset Winsock)
- 🛟 **Raccourcis système** : restauration, gestionnaire des tâches, observateur d'événements et diagnostics via les écrans officiels Windows
- 🔍 **Détecteur de gros fichiers** : Trouve les fichiers > 200 Mo
- 🔄 **Mises à jour logicielles** : Détection via WinGet et installation après confirmation
- 🌍 **17 langues** : détection automatique + choix manuel, appliqué à toute l'interface
- 🎨 **Thèmes & palettes** : monochrome d'origine, modes sombre/clair et palettes premium (or, champagne, platine, minuit, émeraude, bordeaux)
- 📤 **Export** : Fiche technique (TXT) et carte de score (PNG)

## Langues

NovaPulse est livré avec **17 langues complètes** : English, Français, Deutsch, Español,
Italiano, Português, Nederlands, Polski, Türkçe, Русский, Українська, العربية, 日本語,
한국어, 中文, Svenska, हिन्दी.

- Par défaut, l'application suit la langue du système (`auto`).
- La langue choisie dans **Paramètres → Langue** est enregistrée et appliquée
  immédiatement à toute l'application : interface, panneau rapide, menu de la
  barre d'état, notifications et boîtes de dialogue natives.
- L'anglais sert de langue de base et de repli si une traduction manque.

## Sécurité et transparence

- **Aucun pilote non signé n'est installé automatiquement.** L'assistant pilotes
  reste un inventaire en lecture seule : il détecte les pilotes non signés,
  anciens ou en erreur, puis ouvre les sources officielles (Windows Update,
  Gestionnaire de périphériques ou site du fabricant). L'utilisateur garde la
  main sur l'installation.
- **Nettoyage prudent** : seuls les fichiers temporaires de plus de 24 h sont
  supprimés. Les fichiers récents, verrouillés ou ouverts par une application
  sont conservés. Les caches navigateurs sont ciblés dossier par dossier :
  mots de passe, favoris et profils ne sont jamais touchés.
- **Mode Haute Performance réversible** : le plan d'alimentation actif est
  mémorisé avant l'activation et restauré ensuite. Le reset Winsock n'est plus
  inclus ; seuls les caches DNS/ARP sont vidés, et la fermeture d'applications
  demande une confirmation.
- **Point de restauration** : sa création nécessite les droits administrateur ;
  sans élévation, l'application explique la marche à suivre au lieu d'échouer
  silencieusement.
- **Diagnostic réseau non destructif** : le rafraîchissement ne vide que les caches
  DNS et ARP ; il ne réinitialise jamais Winsock, les proxys ou les cartes réseau.
- **Raccourcis système** : les boutons ouvrent uniquement des écrans Windows
  whitelistés. NovaPulse ne lance aucune restauration et ne modifie aucun réglage
  depuis ces raccourcis.
- **Flux de mise à jour absent** : affiché comme « non configuré », sans erreur
  récurrente ni notification intempestive.

## Installation (développement)

```bash
npm install
npm start
```

## Build

```bash
npm run dist
```

> **Requis** : Windows 10/11. Placez `assets/icon.ico` avant le build.

L'installeur NSIS est **multilingue** : il détecte la langue de Windows et propose
un sélecteur intégré à sa page d'accueil personnalisée. Les 17 langues prises en charge
sont déclarées dans `package.json` → `build.nsis.installerLanguages`. Le sélecteur natif
est désactivé car cette page personnalisée gère déjà le choix de langue.

> NSIS ne fournit pas de traduction hindi. Sur un Windows en hindi, l'installeur
> s'affiche donc en anglais ; l'application, elle, démarre bien en hindi.

### Aperçu de l'installeur

| Choix de la langue au démarrage | Fenêtre d'installation |
|---|---|
| ![Sélection de la langue](docs/installer-language.png) | ![Installation de NovaPulse PC](docs/installer-main.png) |

Le panneau latéral et l'en-tête de l'installeur sont personnalisés avec
`assets/installerSidebar.bmp` (164×314) et `assets/installerHeader.bmp` (150×57).
Pour les régénérer :

```bash
powershell -ExecutionPolicy Bypass -File tools/make-installer-assets.ps1
```

## Guide de téléchargement

Le dossier `download-guide/` contient une page autonome, dans le style monochrome
de NovaPulse :

- `index.html` — structure de la page
- `style.css` — design (noir, contraste élevé, cartes, animations douces)
- `guide.js` — traductions des 17 langues, détection automatique de la langue du
  navigateur, sélecteur manuel et mémorisation du choix (`localStorage`)

Ouvrez `download-guide/index.html` dans un navigateur, ou lancez un petit serveur
local :

```bash
npm run guide
# http://localhost:4173/download-guide/index.html
```

Le bouton de téléchargement pointe par défaut vers
`../dist/NovaPulse PC Setup 1.0.0.exe`. Pour une mise en ligne, modifiez la
constante `DOWNLOAD_URL` en haut de `download-guide/guide.js` (placez l'exécutable
à côté de la page, ou indiquez son URL).

## Scripts

| Commande | Description |
|---|---|
| `npm start` | Lance l'application en développement |
| `npm test` | Lance toute la suite de tests (services, i18n, pilotes, nettoyeur, etc.) |
| `npm run dist` | Build de l'installeur Windows NSIS multilingue |
| `npm run dist:linux` | Build Linux AppImage et Debian (`.deb`) dans `linux/dist/` |
| `npm run dist:macos` | Build macOS `.dmg` et `.zip` universels dans `macos/dist/` (sur un Mac) |
| `npm run lint` | Vérifie la qualité du code |
| `npm run locales` | Régénère les modules de langue depuis les `.json` |
| `npm run audit:i18n` | Détecte les textes codés en dur |
| `npm run check:guide` | Vérifie la complétude des 17 langues du guide |
| `npm run check:installer` | Vérifie la configuration des langues NSIS |
| `npm run guide` | Sert le guide de téléchargement en local |

### QA locale

Les harnais E2E sont conservés dans `tools/qa/` et utilisent un profil isolé :

```powershell
powershell -ExecutionPolicy Bypass -File .\tools\qa\run-sandbox-e2e.ps1
```

Le runner n'écrit ni dans la configuration réelle ni dans l'entrée de démarrage
automatique. Voir `tools/qa/README.md`.

## Architecture

```
src/
├── main/          # Processus principal Electron
│   ├── index.js   # Point d'entrée
│   ├── ipc/       # Gestionnaires IPC
│   └── services/  # Services (benchmark, cleaner, system-info, etc.)
├── preload/       # Preload sécurisé (contextBridge)
├── shared/        # i18n et palettes de couleurs partagées
└── renderer/      # UI (HTML/CSS/JS)
linux/             # Icônes et configuration du build Linux
macos/             # Icône et configuration du build macOS
download-guide/    # Page de téléchargement autonome (17 langues)
tools/qa/          # Harnais E2E sandbox (profil isolé)
.github/workflows/ # CI : lint, tests, i18n, guide, NSIS, build
tools/             # Build, audit et vérifications
```

Les outils propres à Windows (registre, WinGet et certains contrôles WMI)
restent spécifiques à Windows. Les builds Linux/macOS réutilisent l'interface et
les sources communes ; ces outils Windows devront être remplacés par leurs
équivalents système avant d'annoncer une parité complète entre les plateformes.

## Licence

MIT — NovaPulse Team
