# MemorEZ

Application de révisions espacées et d’organisation quotidienne. Elle fonctionne dans le navigateur et s’installe comme PWA sur Android et les ordinateurs compatibles.
https://thomas-frsl.github.io/MemorEZ/

## Fonctionnalités

- Révisions à intervalles fixes personnalisables (J+1, J+3, J+7, J+30 par défaut), calendrier mensuel et hebdomadaire, historique et suivi quotidien.
- Planning indépendant : catégories, tâches, durées, tags, glisser-déposer et contrôle des chevauchements.
- Thèmes clair et sombre, interface tactile, notes avec liens, animation et son de fin de journée.
- Stockage IndexedDB, mode Tester sans compte, sauvegarde JSON et synchronisation Supabase facultative.

## Aperçus

| Calendrier | Organisation |
| --- | --- |
| ![Calendrier](screenshots/accueil-desktop.png) | ![Organisation](screenshots/planning-desktop.png) |

![Accueil mobile](screenshots/accueil-mobile.png)

Captures de la version initiale ; certains détails de l’interface ont évolué.

## Démarrage

Prérequis : Node.js 20 ou supérieur (22 recommandé). Aucun paquet npm à installer.

```sh
npm run dev
```

Ouvrir http://localhost:8080/ et sélectionner **Tester sans compte**. Sous PowerShell, utiliser `npm.cmd run dev` ou `node tools/serve.mjs` si nécessaire.

```sh
npm run check
npm test
npm run build
```

La dernière commande génère un site statique dans `dist/`. Ne pas ouvrir directement `index.html` avec `file://` : le fonctionnement hors ligne nécessite un service worker, disponible sur localhost ou HTTPS.

## Synchronisation

Pour utiliser un compte sur plusieurs appareils, configurer un projet Supabase. Voir [configuration et publication](docs/deploiement.md). Les révisions et le planning restent indépendants ; seules les matières sont communes.

La synchronisation automatique est facultative et locale au navigateur et au compte. Elle ne s’exécute pas lorsque l’application est fermée. Les sons importés restent locaux. Les données de démonstration ne sont jamais synchronisées.

## Structure

```text
src/
  app.mjs               Interface et interactions
  domain.mjs            Règles métier
  db.mjs                Persistance IndexedDB
  sync.mjs              Authentification et synchronisation Supabase
  notes.mjs             Liens sécurisés dans les notes
  device-settings.mjs   Préférences locales
  experience.mjs        Complétion des révisions
  completion-sound.mjs  Son personnalisé
  motion.mjs            Préférences d’animation
assets/                 Icônes
supabase/               Schéma SQL et politiques d’accès
tests/                  Tests Node.js
tools/                  Serveur local et construction statique
.github/workflows/      Tests et publication GitHub Pages
```

## Données et limites

Les données locales et les réglages sont propres à l’origine du site (protocole, hôte, port). Avant de changer d’adresse, synchroniser puis exporter une sauvegarde JSON. Les données IndexedDB et les exports ne sont pas chiffrés par l’application. Le mode compte utilise une session de navigateur : après fermeture complète de la session, une reconnexion en ligne peut être nécessaire.

Le dépôt ne contient aucune configuration Supabase personnelle. Ne jamais y déposer de sauvegardes, mots de passe, clés privées ou jetons. Voir [SECURITY.md](SECURITY.md).

Les tests automatisés couvrent les règles métier et une synchronisation simulée. La recette sur appareil réel, les scénarios de conflits entre appareils et les politiques SQL sur une instance de test restent nécessaires avant diffusion publique à grande échelle.

## Licence

[MIT](LICENSE).
