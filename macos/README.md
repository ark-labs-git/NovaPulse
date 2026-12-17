# NovaPulse PC pour macOS

Ce dossier contient la configuration, le script d'icône et l'icône macOS de
NovaPulse. L'application utilise les mêmes sources que Windows et Linux.

Sur un Mac, à la racine du projet :

```bash
npm install
npm run dist:macos
```

Ou depuis ce dossier :

```bash
npm run build
```

Les formats `.dmg` et `.zip` universels sont générés dans `macos/dist/`.
`npm run inspect` affiche la configuration sans démarrer de build. Le `.icns` est
généré depuis `assets/icon.png` par `tools/make-macos-icon.ps1`. Le build doit
tourner sur macOS ; la signature et la notarisation Apple seront à configurer
avant une distribution publique.
