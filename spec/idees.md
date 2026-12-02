# Vos idées : la boîte à idées et les sondages

Décidé par Julien le 2026-11-24 (`factory/decisions.md`, « un catalogue de jeux, dirigé par Julien », points 7, 10 à 13) : les familles envoient des idées, tout simplement, et les parents votent pour les prochains jeux ; de temps en temps un sondage. Pas de journal de fabrication, pas de liste d'envies annoncée, pas de rythme promis.

## Où
- La page `docs/idees/` (`ludiworld.app/idees/`) : `index.html` (le français), `en.js` (l'anglais, y compris les textes qui changent), `idees.js`, `idees.css`. Dans la barre du site : « Vos idées » / « Your ideas » (`site/barre.js`).
- Côté parent de l'appli : en bas de « Tous les jeux », un lien « Vos idées pour les prochains jeux » (`app.js`, `parent.linkIdeas` dans `textes.js`).
- Le bureau : rubrique « Les idées » (`bureau/#idees`), et le nombre d'idées à relire dans l'aperçu.
- La base : `supabase/migrations/20261202120000_idees.sql`. Le client : `LudiNuage.ideesPubliques`, `sondagesPublics`, `mesIdees`, `proposerIdee`, `moiAussi`, `retirerIdee`, `repondreSondage` (`site/nuage.js`).

## Ce que voit une famille
- Lire est ouvert à tous, sans compte. Proposer, dire « Moi aussi » et répondre à un sondage demandent un compte de parent connecté, à l'adresse confirmée : un « Moi aussi » par compte et par idée, une réponse par compte et par sondage (modifiable tant qu'il est ouvert). « Se connecter » depuis la page y ramène (`ludiworld.retourCompte`, lu par `compte/compte.js`).
- Une idée : une phrase (8 à 200 caractères). « C'est l'idée de mon enfant » ajoute une tranche d'âge (4-5, 6-7, 8-10, 11-12), jamais un prénom. Le formulaire rappelle « Sans prénom ni nom ». Aucun nom de parent n'est montré : « Un parent ».
- Une idée n'est montrée qu'une fois acceptée dans le bureau. Le parent voit les siennes sous le formulaire, avec leur état (En relecture, Montrée, Pas montrée, Sortie) et « Retirer » (sauf une idée sortie).
- Chaque idée montre le nombre de parents qui la veulent (l'auteur compte pour un). L'ordre suit ce nombre, puis la date ; « Les plus récentes » trie par date.
- « Sorti » : l'idée est devenue un jeu ; elle passe dans « Devenues des jeux », avec un tampon et le lien vers sa fiche (`les-jeux/#<jeu>`). Plus de « Moi aussi » dessus.
- Les sondages : une question et 2 à 6 choix, en français et en anglais. Ouvert : un parent connecté choisit, puis voit les pourcentages, sa réponse marquée d'une coche (« Votre réponse ») ; sans compte, on voit les pourcentages et « Connectez-vous pour répondre ». Fermé : les résultats restent lisibles (les trois derniers).
- Sans base configurée : « Les idées des familles arrivent bientôt ici. » et l'adresse bonjour@ludiworld.app. Hors ligne : « Les idées n'ont pas pu se charger. Réessayez avec du réseau. »

## Les profils d'exemple (décisions 10 et 11)
- Six parents imaginés par Ludiworld (Sofia, Karim, Hélène, Thomas, Inès, Bastien), dans la table `profils_exemple`, chacun avec une ligne qui dit quel genre de parent il représente. Chacun propose une idée et dit « Moi aussi » à une ou deux autres.
- Marqués partout : le badge « Profil d'exemple » sur leur nom et sur leurs « Moi aussi », leurs idées sur un papier plus pâle à bord en pointillés, une phrase sous le titre de la liste qui dit ce qu'ils sont.
- Leurs « Moi aussi » ne s'ajoutent jamais au nombre de parents : ils se montrent à part (« + 1 profil d'exemple : Thomas ») et ne changent pas l'ordre.
- Pourquoi dans la base et pas dans un fichier du site : leurs idées et leurs voix sont dans les mêmes tables, donc la page, le bureau et les totaux séparés viennent d'une seule lecture. Les retirer : `update public.profils_exemple set actif = false` (ils disparaissent de la page) ou `delete` (qui emporte leurs idées et leurs voix).

## La base (règles d'accès)
- Tables `idees`, `idees_voix`, `sondages`, `sondages_reponses`, `profils_exemple`. Rien n'est lisible directement par le public : seulement `idees_publiques()` et `sondages_publics()`, qui ne donnent ni compte ni adresse.
- Un parent relit ses idées, ses « Moi aussi » et ses réponses (règles RLS) ; il n'écrit que par `proposer_idee`, `moi_aussi`, `repondre_sondage` ; il peut retirer ses idées (pas une idée sortie). Garde-fous : 5 idées en relecture au plus, 30 en tout, par compte.
- Le bureau seul (`exiger_admin`) : `bureau_idees` (parents et profils d'exemple comptés à part, sans adresse), `bureau_relire_idee`, `bureau_sortie_idee`, `bureau_creer_sondage`, `bureau_fermer_sondage`, `bureau_sondages`.
- Effacer son compte efface ses idées, ses « Moi aussi » et ses réponses.

## Vérifier
- `node supabase/verifier.mjs <dossier avec PGlite>` : les règles, sur un vrai Postgres.
- `node --test tests/*.test.js` : le client (`tests/idees.test.js`).
- `python tests/idees.py <captures> [<adresse du site>]` : la page, le côté parent et le bureau dans le navigateur, contre un faux Supabase, sur un site déjà servi.
