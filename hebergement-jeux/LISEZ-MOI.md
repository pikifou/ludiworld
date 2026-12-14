# jeux.ludiworld.app

Les jeux de Ludiworld sous l'adresse de Ludiworld (Julien, 2026-12-14). Ce dossier est le projet Vercel `ludiworld-jeux` :
il ne contient aucun jeu, seulement `vercel.json`, qui sert chaque jeu depuis sa publication GitHub Pages
(`jeux.ludiworld.app/<jeu>/` sert `pikifou.github.io/<jeu>/`, ou `pikifou.github.io/ludigames/<jeu>/`).
Publier un jeu ne change pas : on pousse son dépôt, et la nouvelle version est servie ici.

Les jeux restent sur une autre origine que ludiworld.app : un jeu ne peut pas lire les données de l'appli.

Un nouveau jeu : ajouter sa ligne dans `vercel.json`, puis `vercel deploy --prod --yes` depuis ce dossier.
