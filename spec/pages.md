# Les pages statiques (pour les moteurs de recherche)

La page « Les jeux », les fiches et « Ludiworld aime bien » se dessinent en JavaScript à partir des fichiers de données : les moteurs de recherche en voient peu. `tools/pages.js` écrit donc de vraies pages HTML, lisibles sans JavaScript, en français et en anglais.

## Relancer à chaque publication
```
node tools/pages.js            # écrit les pages, retire celles qui ne sont plus produites, vérifie les liens
node tools/pages.js --verifier # vérifie seulement (pages à jour, liens internes valides)
node --test tests/*.test.js    # tests/pages.test.js échoue si une page n'est pas à jour
```
À relancer après toute modification d'une fiche de jeu (`docs/jeux/`), de `docs/aime-bien/fiches.json`, d'un article (`tools/conseils/`) ou de `tools/pages.js`. Sans dépendance, Node seul.

## Ce qui est produit
| Adresse (français) | Adresse (anglais) | D'où |
|---|---|---|
| `jeu/<id>/` | `en/game/<id>/` | chaque fiche `docs/jeux/<id>.json` en `published` |
| `aime-bien/<id>/` | `en/ludiworld-likes/<id>/` | chaque fiche `valide` de `docs/aime-bien/fiches.json` |
| `conseils/` et `conseils/<article>/` | `en/advice/` et `en/advice/<article>/` | `tools/conseils/*.html` |

Plus `docs/sitemap.xml` (les pages du site à indexer et toutes les pages produites, avec leurs paires FR / EN) et `docs/robots.txt` (ferme `app/`, `compte/`, `bureau/`, pointe le sitemap). Les pages du site écrites à la main qui entrent dans le sitemap sont dans `PAGES_MAIN` (`tools/pages.js`) ; une page qui n'existe pas encore est sautée.

Le générateur réécrit aussi, entre leurs marques, la ligne de liens « Chaque jeu a aussi sa page » de `docs/les-jeux/index.html` (`<!-- pages:debut -->` … `<!-- pages:fin -->`) et son anglais dans `docs/les-jeux/en.js` (`/* pages:debut */` … `/* pages:fin */`) ; de même pour `docs/aime-bien/`. Ne pas écrire entre ces marques à la main.

Chaque page produite porte la marque `Généré par tools/pages.js` : le générateur n'efface que des pages qui la portent.

## Ce que contient une page
- Seulement ce que dit la fiche : rien d'inventé, pas de note, pas d'avis, pas de lien vers le code des jeux. Les noms des notions viennent de `docs/site/catalogue.js` (la seule table du site).
- `lang`, `canonical` vers https://ludiworld.app/, `hreflang` fr / en / x-default, `description`, Open Graph (image du jeu, sinon `img/salon.webp`), données structurées JSON-LD sobres (`VideoGame` pour un jeu, `WebPage` dont le sujet est la série, le film ou l'appli, `Article` pour un conseil).
- La barre et le pied sont écrits dans la page : elle se lit sans JavaScript. Avec, `site/barre.js` et `site/site.js` les remplacent comme partout.
- `site/pages.js`, chargé avant `site/site.js`, donne à la barre la langue de la page sans changer la langue choisie sur l'appareil, et fait de FR / EN un lien vers la même page dans l'autre langue.
- Le JSON-LD est un `<script type="application/ld+json">` : la CSP de `docs/vercel.json` (`script-src 'self'`) ne l'exécute pas et ne le signale pas (vérifié dans Chromium avec l'en-tête).

## Écrire un conseil
Un fichier par langue dans `tools/conseils/`, un en-tête puis `---` puis le corps en HTML :
```
lang: fr
ordre: 1
slug: arreter-un-jeu-sans-crise
paire: stopping-a-game-without-a-meltdown   (le slug de la traduction)
titre: Arrêter un jeu|sans crise             (ce qui suit | va en italique sous le titre)
description: …                               (160 signes environ, pour les moteurs)
chapeau: …
bref: point 1 | point 2 | …                  (l'encadré « En bref »)
---
<h2>…</h2><p>…</p>
```
Dans le corps : `{base}` devient le chemin vers la racine du site (`{base}conseils/…/`), `{{jeux-age-7}}` la liste des jeux qui conviennent à 7 ans, tirée des fiches. `<p class="pg-regarder">` fait une note « À regarder ». Les articles portent `<!-- Premier jet, à relire par Julien -->` tant que Julien ne les a pas relus (dans `pageArticle`, `tools/pages.js`).
