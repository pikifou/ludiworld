# Ludiworld

**FR** · Les jeux de Julien : de petits jeux qui ouvrent les yeux sur le monde, sans pub, sans achat, sans pièges. Chaque jeu a une fiche honnête : ce qu'on y apprend et comment, l'âge conseillé, la durée d'une partie. Le parent choisit les jeux et le temps de jeu, le soleil dit quand on s'arrête.

**EN** · Julien's games: small games that open children's eyes to the world, with no ads, no purchases and no dark patterns. Every game comes with an honest card: what it teaches and how, recommended age, session length. Parents choose the games and the play time, the sun says when to stop.

- https://ludiworld.app
- Nous écrire / Write to us : bonjour@ludiworld.app

## Développement
- `docs/` est le site (GitHub Pages, branche `main`, dossier `/docs`), sans build.
- `python3 tools/dev.py` : le launcher et les jeux clonés à côté de ce dépôt, servis depuis le disque sur http://localhost:7357/ludiworld/ (jeux reconstruits à la volée, pas de cache). Chaque jeu reste jouable seul sur http://localhost:7357/<jeu>/.
- Les jeux chargent le kit (`docs/kit/ludi.js`, spec dans `spec/kit.md`) et publient une fiche `ludi.json` (`spec/fiche.md`).
- `node --test tests/*.test.js` lance les tests du kit, des règles du temps et valide les fiches.
- `python3 tests/captures.py <sortie> ..` : parcours complet dans un navigateur, sans réseau, avec captures.
