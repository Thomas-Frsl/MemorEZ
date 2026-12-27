# Déploiement et installation

## Avant de changer de version ou d’adresse

Dans l’application existante, exporter les données JSON, lancer une synchronisation et vérifier qu’il ne reste aucune modification ni conflit. Conserver l’ancien dossier et la sauvegarde jusqu’à validation de la nouvelle adresse. Ne pas importer la sauvegarde dans un espace déjà synchronisé sans nécessité.

## GitHub Pages

1. Créer un dépôt public vide `MemorEZ` (sans README, licence ni gitignore générés).
2. Initialiser Git dans le dossier du projet. Vérifier la liste des fichiers indexés avant le premier commit.
3. Publier sur la branche `main` depuis GitHub Desktop ou Git.
4. Ouvrir Settings > Pages, puis sélectionner GitHub Actions comme source. Dans Actions, lancer « Vérification et publication » si la première exécution a eu lieu avant la configuration de Pages.
5. Ouvrir l’URL affichée dans Settings > Pages, généralement `https://<compte>.github.io/MemorEZ/`.

Le workflow lance les vérifications, les tests et la génération de `dist/`. Seuls les fichiers nécessaires au fonctionnement sont publiés. Le fichier `config.js` généré est volontairement vide. Le code source reste accessible dans le dépôt ; les données personnelles ne sont pas incluses.

Pour une instance personnelle, utiliser de préférence un compte/hôte de confiance : les projets Pages d’un même compte partagent une origine Web et donc les mécanismes de stockage. Un domaine HTTPS dédié constitue une meilleure isolation entre projets.

## Supabase

### Instance existante

Ne pas réexécuter le SQL : le modèle n’a pas changé depuis la v1.3.2. Dans Authentication > URL Configuration, définir l’URL HTTPS publiée comme Site URL et ajouter cette URL exacte aux Redirect URLs. Conserver les éventuelles anciennes URL nécessaires. Les liens de récupération/confirmation doivent pointer vers une adresse configurée.

Sur l’écran d’entrée de MemorEZ, choisir Configurer Supabase et saisir l’URL de l’instance et la clé publique `anon` déjà utilisée. La clé `anon` historique est celle validée avec la version précédente. Ne jamais saisir de clé `service_role`, `sb_secret_...` ou un jeton d’administration. Connecter le compte existant et utiliser Paramètres > Synchroniser maintenant pour récupérer les données.

### Réinitialisation de mot de passe

Dans **Authentication > URL Configuration**, vérifier que **Site URL** contient l’adresse complète de MemorEZ, sous-répertoire et barre oblique finale inclus. Exemple : `https://<compte>.github.io/MemorEZ/` (et non `https://<compte>.github.io/`). Ajouter cette même adresse exacte aux **Redirect URLs**. Pour un déploiement local supplémentaire, ajouter aussi l’adresse locale réellement utilisée, sans remplacer la Site URL de production.

La demande de récupération précise l’adresse de retour calculée depuis la page courante, sans ses paramètres ni son fragment. Supabase doit autoriser cette adresse ; sinon, il peut utiliser une URL de repli. Si le modèle d’e-mail **Reset password** a été personnalisé, vérifier qu’il utilise le lien Supabase `{{ .ConfirmationURL }}`.

Demander un nouveau lien après toute modification, puis l’ouvrir dans un navigateur où MemorEZ est déjà configuré pour le même projet Supabase. Ne pas partager le lien de récupération : il permet de modifier le mot de passe. Aucun changement de schéma SQL n’est requis.

### Nouvelle instance

Créer un projet Supabase dédié, activer l’authentification e-mail/mot de passe et installer `supabase/schema.sql` dans SQL Editor. Configurer les URL de redirection et la confirmation d’adresse. Vérifier les politiques RLS et les RPC avec deux comptes distincts avant ouverture à des tiers.

## Android

1. Ouvrir l’adresse HTTPS de GitHub Pages dans Chrome.
2. Menu Chrome > Installer l’application (ou Ajouter à l’écran d’accueil > Installer selon la version).
3. Ouvrir MemorEZ depuis son icône. Configurer Supabase si nécessaire, se connecter et synchroniser.
4. Dans Paramètres > Synchronisation, activer l’automatisme sur ce téléphone si souhaité.

Après synchronisation, vérifier les leçons, tâches et tags. En mode avion, tester une modification locale dans une session ouverte, puis revenir en ligne et synchroniser. La session actuelle est stockée dans `sessionStorage` ; Android peut la perdre après fermeture complète de l’application, auquel cas une connexion Internet est nécessaire pour s’identifier de nouveau. Une installation PWA n’est pas un APK natif. Le stockage peut être supprimé par le navigateur ou Android ; garder une sauvegarde et synchroniser régulièrement.

## Mises à jour

Après modification du code : `npm run check`, `npm test`, `npm run build`, puis commit et push sur `main`. Le build calcule une révision du cache à partir des ressources. Les appareils récupèrent la nouvelle version du service worker ; une nouvelle ouverture ou actualisation peut être nécessaire.
