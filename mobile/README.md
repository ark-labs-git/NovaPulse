# NovaPulse Mobile

Application Android et iPhone de NovaPulse, développée avec React Native et Expo.
La version actuelle est la préversion Android 0.4.0. Les sources sont partagées
avec iOS, mais NovaPulse Mobile n’a pas encore de version iPhone distribuée.

## Fonctions

- Tableau de bord avec charge, état de batterie et espace de stockage disponible.
- Fiches batterie, stockage et caractéristiques disponibles de l’appareil.
- Mesure de variation de charge pendant que la fiche batterie reste ouverte.
- Conseils prioritaires calculés à partir des mesures disponibles.
- Conseils et listes de rangement à cocher. Sur Android, les boutons peuvent ouvrir les réglages système correspondants. Sur iPhone, le chemin des réglages est indiqué.
- Analyses enregistrées localement, consultation, partage volontaire d’un rapport et effacement de l’historique.
- Introduction rejouable, interface française et anglaise, thèmes et les sept palettes de couleurs de NovaPulse PC.
- Tableau de bord personnalisable, graphiques des analyses et des tests enregistrés.
- Test de calcul JavaScript en trois passages, avec résultats et historique. Ce test ne mesure pas la puissance globale du processeur.
- Export CSV volontaire des analyses et des tests. Le rangement peut supprimer les exports temporaires de NovaPulse.
- Rapport PDF partageable avec la dernière analyse et le dernier test enregistrés.
- Alertes batterie faible et stockage presque plein quand NovaPulse est ouvert, avec option pour les masquer.
- Texte agrandi, contraste renforcé et interface simplifiée.
- Guide de préparation du téléphone aux jeux, avec accès rapide aux réglages de batterie, de stockage et aux réglages généraux.
- Formulaire de retour ouvrant un brouillon GitHub public à relire avant publication.
- Sur Android, vérification quotidienne facultative des préversions. NovaPulse télécharge l’APK depuis l’application et ouvre l’installateur Android. L’utilisateur confirme l’installation. Selon les réglages, Android peut demander d’autoriser NovaPulse comme source d’installation.

Les données dépendent des informations fournies par le téléphone. NovaPulse affiche un tiret quand une mesure est indisponible. Les alertes batterie et stockage apparaissent sur le tableau de bord quand NovaPulse est ouvert. Android et iOS limitent l’accès aux données des autres applications. NovaPulse ne peut pas vider leurs caches ou supprimer leurs fichiers automatiquement.

Consultez le [changelog mobile](CHANGELOG.md) pour le détail de cette préversion.

## Démarrage en développement

Installez Node.js LTS, puis depuis ce dossier

```sh
npm ci
npm start
```

Scannez le QR code avec une version compatible d’Expo Go. Le téléphone et le poste de développement doivent pouvoir se joindre. Pour un émulateur Android configuré, utilisez `npm run android`. Pour le simulateur iOS, utilisez `npm run ios` sur macOS avec Xcode.

## Vérifications

```sh
npm run typecheck
npm test
```

Les mesures réelles de batterie doivent être vérifiées sur un téléphone. Le simulateur iOS ne fournit pas toutes les données.

## Construire une application installable

Le fichier `eas.json` contient un profil `preview` pour créer un APK Android et une distribution interne iOS avec EAS Build. La création de ces versions nécessite un compte Expo et, pour iOS sur appareil, les autorisations de signature Apple appropriées. Consultez la documentation Expo avant d’envoyer un build au service.

Les identifiants de paquet sont `com.arklabs.novapulse`. Aucune application n’a été publiée sur les boutiques par ce projet.

## Aperçu Android sur GitHub

Le workflow `mobile-android-preview.yml` construit un APK autonome lorsque le tag
`mobile-v<version>` est envoyé. Pour la version 0.4.0, l’APK de test est joint à
la préversion `mobile-v0.4.0`. Cette préversion laisse la dernière version Windows
stable inchangée. Après une recherche de version, le bouton intégré télécharge
l’APK puis ouvre l’installateur Android; l’utilisateur confirme l’installation.
