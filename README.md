# TBVJMT GESTION

Première version fonctionnelle de l'interface propriétaire, connectée au projet Supabase existant.

## Inclus
- Authentification propriétaire (création de compte et connexion)
- Création automatique de la fiche maquis à l'inscription via le trigger Supabase existant
- Chargement des données selon le maquis associé au compte
- Tableau de bord alimenté par les données réellement présentes
- Gestion des catégories (ajout / suppression)
- Gestion des produits (ajout / modification / suppression)
- Vue des stocks bas
- Vues de lecture des tables, commandes et dépenses
- Interface responsive téléphone / ordinateur

## Configuration
Les variables publiques Supabase sont déjà préremplies dans `.env`.
Elles peuvent aussi être remplacées avec les valeurs du projet Supabase.

## Lancer en développement
1. Installer Node.js (version LTS recommandée).
2. Dans ce dossier, exécuter `npm install`.
3. Exécuter `npm run dev`.
4. Pour vérifier la compilation de production : `npm run build`.

## Sécurité
- La clé incluse est une clé publishable (publique), prévue pour le navigateur.
- Ne jamais ajouter la clé `service_role` dans le frontend.
- Les autorisations réelles sont contrôlées par les politiques RLS Supabase.
- Les comptes employés doivent être créés par le flux d'invitation sécurisé déjà prévu dans Supabase.

## À compléter ensuite
- Flux complet d'acceptation d'invitation employé
- Commandes : création, modification de statut, lignes de commande
- Paiements et calcul du reste à payer
- Mouvements de stock transactionnels liés aux ventes
- Dépenses : création et édition
- Rapports détaillés
- Administration plateforme et gestion des abonnements


## Commandes — version 1.1

La section Commandes permet maintenant de préparer une vente avec plusieurs produits, de choisir le type (sur place, à emporter ou livraison), d'associer une table disponible, d'ajouter une remise et d'enregistrer la commande via la fonction PostgreSQL `create_maquis_order`. La base recalcule les prix depuis le catalogue, vérifie les quantités disponibles, enregistre les lignes, décrémente le stock suivi et crée les mouvements de stock de type `sale` dans une seule transaction.

La fonction est exécutée avec des privilèges contrôlés : elle exige un utilisateur authentifié et un accès valide au maquis (rôle autorisé, essai/abonnement valide, absence de suspension). L'exécution est accordée à `authenticated` uniquement, pas à `anon` ni à `PUBLIC`.

## Vérification

Le code JSX a été analysé/transpilé sans diagnostic de syntaxe. La compilation Vite complète n'a pas pu être vérifiée dans l'environnement de création car l'installation des dépendances a dépassé le délai disponible. Aucun test de vente réelle n'a été exécuté : il faut un compte authentifié et un maquis avec des produits pour effectuer ce test.

## Déploiement sur Firebase Hosting

Le projet est une application React + Vite. Firebase héberge le résultat compilé, pas le dossier `src` directement.

1. Installer les dépendances : `npm install`
2. Générer le site : `npm run build` (cela crée le dossier `dist`)
3. Installer Firebase CLI si nécessaire : `npm install -g firebase-tools`
4. Se connecter : `firebase login`
5. Associer le projet Firebase : `firebase use --add`
6. Publier : `firebase deploy --only hosting`

Le fichier `firebase.json` est déjà préparé pour publier le dossier `dist` et rediriger les routes vers `index.html`.

**Important :** le déploiement Firebase ne remplace pas Supabase. Supabase reste la base de données et le service d'authentification. Dans les paramètres d'authentification Supabase, ajoutez le domaine Firebase publié aux URL autorisées. La clé `VITE_SUPABASE_ANON_KEY` est une clé publique destinée au navigateur ; ne placez jamais une clé `service_role` dans ce projet.

## État fonctionnel de cette version

- Connexion et création de compte propriétaire.
- Catalogue des produits et catégories.
- Enregistrement des commandes avec vérification du stock côté base de données.
- Consultation et mise à jour de l'état des tables.
- Enregistrement et historique des dépenses.
- Enregistrement et historique des paiements (espèces, Mobile Money, carte, virement, autre).

Les invitations d'employés, l'espace Super Admin, les rapports avancés et les tests complets de bout en bout restent à terminer. L'installation des dépendances et la compilation doivent être exécutées avant publication.


## Publication automatique
Le workflow GitHub Actions `deploy-firebase.yml` compile l'application puis la publie sur Firebase Hosting à chaque mise à jour de `main`.
