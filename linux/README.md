# NovaPulse PC pour Linux

Ce dossier contient la configuration et l'icône Linux de NovaPulse. Le code de
l'application reste partagé avec le dossier racine : les corrections et les
nouveautés restent ainsi identiques pour Windows, Linux et macOS.

Depuis un poste Linux, à la racine du projet :

```bash
npm install
npm run dist:linux
```

Ou depuis ce dossier :

```bash
npm run build
```

Le build peut tourner sur Linux directement. Depuis Windows ou macOS, la même
commande lance l'image Docker officielle d'electron-builder automatiquement :
Docker doit être installé et démarré. Les paquets AppImage et Debian sont générés
dans `linux/dist/`. La commande `npm run inspect` affiche la configuration sans
démarrer de build.

Les icônes de tailles Linux sont créées depuis `assets/icon.png` par
`tools/make-linux-icons.ps1`.
