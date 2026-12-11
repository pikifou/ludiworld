#!/usr/bin/env node
/* Ludiworld : les pages statiques du site, lisibles sans JavaScript (pour les moteurs de recherche et les lecteurs sans script).
   Une page par jeu publié, une par fiche validée de « Ludiworld aime bien », les conseils pour les parents, en français et en anglais,
   puis docs/sitemap.xml et docs/robots.txt. Les listes de liens de les-jeux/ et aime-bien/ sont réécrites entre leurs marques.
   Rien n'est inventé : tout vient des fiches (docs/jeux/*.json, docs/aime-bien/fiches.json) et des articles (tools/conseils/*.html).

   node tools/pages.js            écrit les pages, puis vérifie les liens
   node tools/pages.js --verifier vérifie seulement : les pages sur le disque sont à jour, et tous les liens internes mènent quelque part
   Mode d'emploi : spec/pages.md. */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RACINE = path.join(__dirname, '..');
const DOCS = path.join(RACINE, 'docs');
const CONSEILS = path.join(__dirname, 'conseils');
const SITE = 'https://ludiworld.app/';
const MARQUE = '<!-- Généré par tools/pages.js : ne pas modifier à la main, relancer node tools/pages.js -->';
const NBSP = ' ';

// Les adresses. Le français garde les mots du site (jeu, aime-bien, conseils), l'anglais vit sous en/.
const CHEMINS = {
  jeu: { fr: (id) => `jeu/${id}/`, en: (id) => `en/game/${id}/` },
  aime: { fr: (id) => `aime-bien/${id}/`, en: (id) => `en/ludiworld-likes/${id}/` },
  conseils: { fr: 'conseils/', en: 'en/advice/' }
};
// Les dossiers que le générateur possède en entier (il y efface ce qui n'est plus produit), et ceux où il ne touche
// qu'aux sous-dossiers marqués comme les siens (aime-bien/ a aussi la page de la sélection).
const DOSSIERS_A_MOI = ['jeu', 'en', 'conseils'];
const DOSSIERS_PARTAGES = ['aime-bien'];

// ---------- Textes ----------
const TX = {
  fr: {
    langue: 'Français', autre: 'English', locale: 'fr_FR',
    accueil: 'Accueil', jeux: 'Les jeux', aime: 'Ludiworld aime bien', essayer: 'Essayer', conseils: 'Conseils',
    promesses: ['Sans pub', 'Rien à acheter', 'Aucun inconnu'], charte: 'La charte de Ludiworld',
    skip: 'Aller au contenu',
    pied: 'Les jeux de Julien, faits d\'abord pour son fils.', ecrire: 'Nous écrire', donnees: 'Ce que Ludiworld fait des données',
    ans: (a, b) => (a === b ? `${a} ans` : `${a} à ${b} ans`),
    min: (a, b) => (a === b ? `${a} min` : `${a} à ${b} min`),
    lire: { none: 'Sans lecture', some: 'Un peu de lecture', fluent: 'Il faut bien lire' },
    niveau: { core: 'Apprendre est le but', side: 'On apprend en passant', none: 'Pour le plaisir' },
    appareils: { phone: 'téléphone', tablet: 'tablette', computer: 'ordinateur' },
    langues: { fr: 'français', en: 'anglais' },
    kickerJeu: 'Les jeux de Julien',
    jouer: 'Jouer dans Ludiworld', essayerJeu: 'Essayer le jeu',
    images: 'Images du jeu',
    laFiche: 'La fiche', fAge: 'Âge', fPartie: 'Une partie', finClaire: 'avec une vraie fin', fLire: 'Lecture',
    fLangues: 'Langues du jeu', fAppareils: 'Sur', fReseau: 'Réseau', horsLigne: 'Marche sans réseau', enLigne: 'Demande du réseau',
    fJoueurs: 'Joueurs', aDeux: 'À deux possible',
    apprend: 'Ce qu\'on y apprend', comment: 'Comment ça se joue', aSavoir: 'À savoir',
    tiersAucun: 'Le jeu ne contacte aucun autre site.', tiers: (l) => `Le jeu contacte aussi : ${l}.`,
    horsEcran: 'Après le jeu, sans écran', ilFaut: 'Il faut', etapes: 'Les étapes',
    autresJeux: 'Les autres jeux', tousJeux: 'Tous les jeux, en images',
    titreJeu: (t, s, a) => `${t} : ${s.charAt(0).toLowerCase() + s.slice(1)} (${a}) · Ludiworld`,
    kickerAime: 'Ludiworld aime bien',
    type: { serie: 'Série', film: 'Film', appli: 'Appli' },
    par: (n) => `Recommandé par ${n}`,
    learn: 'Ce qu\'on y apprend', why: 'Pourquoi on aime', watch: 'À savoir', where: 'Où regarder', whereApp: 'Où la trouver', fLanguesAime: 'Langues',
    autresAime: 'Les autres fiches', touteSelection: 'Toute la sélection',
    titreAime: (t, ty) => `${t} (${ty.toLowerCase()}) · Ludiworld aime bien`,
    kickerConseils: 'Conseils pour les parents', autresConseils: 'Les autres conseils', tousConseils: 'Tous les conseils',
    enBref: 'En bref',
    conseilsTitre: 'Conseils pour les parents · Ludiworld',
    conseilsH1: 'Des conseils', conseilsH1em: 'pour les parents',
    conseilsLede: 'Les questions que se posent les parents sur les jeux et les écrans, avec des réponses concrètes.',
    conseilsDesc: 'Arrêter un jeu sans crise, reconnaître un jeu fait pour retenir, choisir un jeu pour un enfant de 7 ans : des conseils concrets pour les parents.',
    lirePlus: 'Lire',
    relaisJeux: 'Des jeux qui ouvrent les yeux sur le monde', relaisJeuxTexte: 'Les jeux de Julien, chacun avec sa fiche : l\'âge, la durée d\'une partie, ce qu\'on y apprend.', voirJeux: 'Voir les jeux',
    pagesJeux: 'Chaque jeu a aussi sa page :', pagesAime: 'Chaque fiche a aussi sa page :'
  },
  en: {
    langue: 'English', autre: 'Français', locale: 'en_GB',
    accueil: 'Home', jeux: 'The games', aime: 'Ludiworld likes', essayer: 'Try it', conseils: 'Advice',
    promesses: ['No ads', 'Nothing to buy', 'No strangers'], charte: 'The Ludiworld charter',
    skip: 'Skip to content',
    pied: 'Julien\'s games, made first for his son.', ecrire: 'Write to us', donnees: 'What Ludiworld does with data',
    ans: (a, b) => (a === b ? `age ${a}` : `ages ${a} to ${b}`),
    min: (a, b) => (a === b ? `${a} min` : `${a} to ${b} min`),
    lire: { none: 'No reading', some: 'Some reading', fluent: 'Fluent reading needed' },
    niveau: { core: 'Learning is the point', side: 'Some learning on the way', none: 'Just for fun' },
    appareils: { phone: 'phone', tablet: 'tablet', computer: 'computer' },
    langues: { fr: 'French', en: 'English' },
    kickerJeu: 'Julien\'s games',
    jouer: 'Play in Ludiworld', essayerJeu: 'Try the game',
    images: 'Pictures of the game',
    laFiche: 'The card', fAge: 'Age', fPartie: 'One session', finClaire: 'with a real ending', fLire: 'Reading',
    fLangues: 'Game languages', fAppareils: 'On', fReseau: 'Connection', horsLigne: 'Works offline', enLigne: 'Needs a connection',
    fJoueurs: 'Players', aDeux: 'Two can play',
    apprend: 'What it teaches', comment: 'How it plays', aSavoir: 'Worth knowing',
    tiersAucun: 'The game contacts no other site.', tiers: (l) => `The game also contacts: ${l}.`,
    horsEcran: 'After the game, away from the screen', ilFaut: 'You need', etapes: 'The steps',
    autresJeux: 'The other games', tousJeux: 'All the games, in pictures',
    titreJeu: (t, s, a) => `${t}: ${s.charAt(0).toLowerCase() + s.slice(1)} (${a}) · Ludiworld`,
    kickerAime: 'Ludiworld likes',
    type: { serie: 'Series', film: 'Film', appli: 'App' },
    par: (n) => `Recommended by ${n}`,
    learn: 'What it teaches', why: 'Why we like it', watch: 'Worth knowing', where: 'Where to watch', whereApp: 'Where to get it', fLanguesAime: 'Languages',
    autresAime: 'The other cards', touteSelection: 'The whole selection',
    titreAime: (t, ty) => `${t} (${ty.toLowerCase()}) · Ludiworld likes`,
    kickerConseils: 'Advice for parents', autresConseils: 'More advice', tousConseils: 'All the advice',
    enBref: 'In short',
    conseilsTitre: 'Advice for parents · Ludiworld',
    conseilsH1: 'Advice', conseilsH1em: 'for parents',
    conseilsLede: 'The questions parents ask about games and screens, with practical answers.',
    conseilsDesc: 'Stopping a game without a meltdown, spotting a game built to hook kids, choosing a game for a 7-year-old: practical advice for parents.',
    lirePlus: 'Read',
    relaisJeux: 'Games that open children\'s eyes to the world', relaisJeuxTexte: 'Julien\'s games, each with its card: the age, how long a session lasts, what it teaches.', voirJeux: 'See the games',
    pagesJeux: 'Each game also has its own page:', pagesAime: 'Each card also has its own page:'
  }
};

// ---------- Petits outils ----------
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
// Texte bilingue d'une fiche ; en français, espace insécable avant « ? ! : ; » comme sur le site.
function pick(bi, l) {
  const s = bi && typeof bi === 'object' ? (bi[l] || bi.fr || bi.en || '') : (typeof bi === 'string' ? bi : '');
  return l === 'fr' ? s.replace(/ ([?!:;»])/g, NBSP + '$1').replace(/« /g, '«' + NBSP) : s;
}
function t(s, l) { return esc(pick(s, l)); }
// Une description de moteur de recherche : 160 signes au plus, coupée à un mot.
function court(s, max = 158) {
  s = String(s).replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const c = s.slice(0, max - 1);
  return c.slice(0, c.lastIndexOf(' ')).replace(/[,;:.\s]+$/, '') + '…';
}
// Le chemin relatif d'une page vers la racine du site (« jeu/x/ » : « ../../ »).
function base(chemin) { return '../'.repeat(chemin.split('/').filter(Boolean).length); }
function majuscule(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function liste(mots, l) {
  if (mots.length < 2) return mots.join('');
  return mots.slice(0, -1).join(', ') + (l === 'fr' ? ' et ' : ' and ') + mots[mots.length - 1];
}

// Les noms des notions viennent de site/catalogue.js : la seule table du site pour ces noms.
let CATALOGUE = null;
function catalogue() {
  if (!CATALOGUE) {
    const ctx = { window: { addEventListener() {} } };
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(DOCS, 'site', 'catalogue.js'), 'utf8'), ctx);
    CATALOGUE = ctx.window.LudiCatalogue;
  }
  return CATALOGUE;
}

// ---------- Données ----------
function lireJSON(f) { return JSON.parse(fs.readFileSync(f, 'utf8')); }
function jeuxPublies(docs = DOCS) {
  const idx = lireJSON(path.join(docs, 'jeux', 'index.json'));
  return (idx.games || []).map((f) => lireJSON(path.join(docs, 'jeux', f))).filter((g) => g.status === 'published' && /^[a-z0-9-]+$/.test(g.id));
}
function fichesValides(docs = DOCS) {
  return (lireJSON(path.join(docs, 'aime-bien', 'fiches.json')).items || []).filter((r) => r.status === 'valide' && /^[a-z0-9-]+$/.test(r.id));
}
// Un article : un en-tête « clé: valeur » jusqu'à la ligne « --- », puis le corps en HTML.
function lireArticle(f) {
  const brut = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
  const i = brut.indexOf('\n---\n');
  if (i < 0) throw new Error(`${f} : il manque la ligne --- après l'en-tête`);
  const meta = {};
  brut.slice(0, i).split('\n').forEach((ligne) => {
    const m = /^([a-z_]+):\s*(.*)$/.exec(ligne.trim());
    if (m) meta[m[1]] = m[2].trim();
  });
  ['lang', 'slug', 'paire', 'ordre', 'titre', 'description', 'chapeau', 'bref'].forEach((k) => { if (!meta[k]) throw new Error(`${f} : champ ${k} manquant`); });
  meta.corps = brut.slice(i + 5).trim();
  meta.fichier = path.basename(f);
  return meta;
}
function articles() {
  const tous = fs.readdirSync(CONSEILS).filter((f) => f.endsWith('.html')).sort().map((f) => lireArticle(path.join(CONSEILS, f)));
  const de = (l) => tous.filter((a) => a.lang === l).sort((a, b) => Number(a.ordre) - Number(b.ordre));
  const fr = de('fr'), en = de('en');
  fr.forEach((a) => {
    const b = en.find((x) => x.slug === a.paire);
    if (!b || b.paire !== a.slug) throw new Error(`${a.fichier} : pas de traduction anglaise qui renvoie vers lui (paire)`);
    a.autre = b; b.autre = a;
  });
  en.forEach((b) => { if (!b.autre) throw new Error(`${b.fichier} : pas d'article français qui renvoie vers lui`); });
  return { fr, en };
}
function cheminArticle(a) { return CHEMINS.conseils[a.lang] + a.slug + '/'; }

// ---------- La page commune ----------
function chiffreJSON(o) { return JSON.stringify(o, null, 2).replace(/</g, '\\u003c'); }

// La barre et le pied écrits en dur : la page se lit sans JavaScript. Avec, site/barre.js et site/site.js les remplacent.
function barre(l, b, actif, autre) {
  const D = TX[l];
  const accueil = b || './';
  const onglet = (k, href) => `<a class="lw-onglet lw-${k}" href="${href}"${k === actif ? ' aria-current="page"' : ''}>${esc(D[k])}</a>`;
  const langs = ['fr', 'en'].map((x) => (x === l
    ? `<span lang="${x}" aria-current="true">${x.toUpperCase()}</span>`
    : `<a lang="${x}" hreflang="${x}" href="${autre}">${x.toUpperCase()}</a>`)).join('');
  const pr = D.promesses.map((x) => `<span>${esc(x)}</span>`).join('<span class="lw-point" aria-hidden="true">·</span>');
  return `<div id="lw-barre"><header class="lw-barre">
    <a class="lw-marque" href="${accueil}" aria-label="Ludiworld">Ludi<span>world</span></a>
    <nav class="lw-onglets" aria-label="Ludiworld">${onglet('accueil', accueil)}${onglet('jeux', b + 'les-jeux/')}${onglet('aime', b + 'aime-bien/')}</nav>
    <div class="lw-cote"><div class="lw-langs pg-langs" role="group" aria-label="Langue / Language">${langs}</div><a class="lw-action" href="${b}app/#demarrer">${esc(D.essayer)}</a></div>
  </header><a class="lw-promesses" href="${accueil}#charte" title="${esc(D.charte)}">${pr}</a></div>`;
}
function pied(l, b) {
  const D = TX[l];
  return `<footer class="foot" id="lw-pied"><p><span>${esc(D.pied)}</span> <a href="mailto:bonjour@ludiworld.app">${esc(D.ecrire)}</a> <a href="${b}confidentialite/">${esc(D.donnees)}</a> <a href="${b}${CHEMINS.conseils[l]}">${esc(D.conseils)}</a></p></footer>`;
}

/* o : { lang, chemin, autre (chemin de la même page dans l'autre langue), titre, description, image (chemin depuis la racine),
         type ('website' | 'article'), actif (onglet de la barre), page (data-page), ld (données structurées), tete, corps,
         commentaire (en tête de page, facultatif) } */
function page(o) {
  const l = o.lang, D = TX[l], b = base(o.chemin);
  const url = SITE + o.chemin, urlAutre = SITE + o.autre;
  const fr = l === 'fr' ? url : urlAutre, en = l === 'en' ? url : urlAutre;
  const autreRel = b + o.autre;
  return `<!doctype html>
${o.commentaire ? o.commentaire + '\n' : ''}${MARQUE}
<html lang="${l}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${esc(o.titre)}</title>
  <meta name="description" content="${esc(o.description)}">
  <link rel="canonical" href="${url}">
  <link rel="alternate" hreflang="fr" href="${fr}">
  <link rel="alternate" hreflang="en" href="${en}">
  <link rel="alternate" hreflang="x-default" href="${fr}">
  <meta property="og:site_name" content="Ludiworld">
  <meta property="og:type" content="${o.type || 'website'}">
  <meta property="og:title" content="${esc(o.titreCourt || o.titre)}">
  <meta property="og:description" content="${esc(o.description)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${SITE + o.image}">
  <meta property="og:locale" content="${D.locale}">
  <meta property="og:locale:alternate" content="${TX[l === 'fr' ? 'en' : 'fr'].locale}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="theme-color" content="#a94f24">
  <link rel="icon" href="${b}icons/ludiworld-192.png">
  <link rel="apple-touch-icon" href="${b}icons/ludiworld-180.png">
  <link rel="preload" href="${b}fonts/fraunces.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="${b}fonts/baloo2-800.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="${b}fonts/lexend.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="${b}site/barre.css">
  <link rel="stylesheet" href="${b}site/site.css">
  <link rel="stylesheet" href="${b}site/pages.css">
  <script type="application/ld+json">
${chiffreJSON(o.ld)}
  </script>
</head>
<body data-page="${o.page}" data-base="${b}" data-autre="${autreRel}" class="pg ${o.classe || ''}">
  <a class="skip" href="#contenu">${esc(D.skip)}</a>
  ${barre(l, b, o.actif, autreRel)}

${o.tete}

${o.corps}

  ${pied(l, b)}

  <script src="${b}site/pages.js" defer></script>
  <script src="${b}site/barre.js" defer></script>
  <script src="${b}site/site.js" defer></script>
</body>
</html>
`;
}

// ---------- Une page par jeu ----------
function pageJeu(g, l, jeux, arts) {
  const D = TX[l], C = catalogue();
  const chemin = CHEMINS.jeu[l](g.id), autre = CHEMINS.jeu[l === 'fr' ? 'en' : 'fr'](g.id), b = base(chemin);
  const titre = pick(g.title, l);
  const sujets = C.sujets(g, l);
  const ans = D.ans(g.age.min, g.age.max);
  const portrait = g.screens === 'portrait';
  const shots = (g.screenshots || []).filter((s) => /^img\/[a-z0-9-]+\.webp$/.test(s.src || ''));
  const lv = g.learning || {};
  const notions = (lv.domains || []).map((d) => C.notion(d, l)).filter(Boolean);

  const faits = [
    [D.fAge, esc(ans)],
    [D.fPartie, esc(D.min(g.session.minutes[0], g.session.minutes[1])) + (g.session.natural_end ? `, ${esc(D.finClaire)}` : '')],
    [D.fLire, esc(D.lire[g.reading] || '')],
    [D.fLangues, esc(majuscule(liste((g.languages || []).map((x) => D.langues[x] || x), l)))],
    [D.fAppareils, esc(majuscule(liste((g.devices || []).map((x) => D.appareils[x] || x), l)))],
    [D.fReseau, esc(g.offline ? D.horsLigne : D.enLigne)],
    g.together === true ? [D.fJoueurs, esc(D.aDeux)] : null
  ].filter(Boolean);

  const images = shots.length ? `
    <ul class="pg-images ${portrait ? 'pg-portrait' : 'pg-paysage'}" aria-label="${esc(D.images)}">
${shots.map((s, i) => `      <li><figure><img src="${b}jeux/${s.src}" alt="${t(s.alt, l)}" width="${portrait ? 720 : 960}" height="${portrait ? 1280 : 540}"${i ? ' loading="lazy"' : ''} decoding="async"><figcaption>${t(s.alt, l)}</figcaption></figure></li>`).join('\n')}
    </ul>` : '';

  const tiers = (g.third_parties || []).length ? D.tiers(g.third_parties.join(', ')) : D.tiersAucun;
  let horsEcran = '';
  if (g.after) {
    const a = g.activity;
    horsEcran = `
        <section class="pg-bloc pg-hors-ecran" aria-labelledby="pg-hors">
          <h2 id="pg-hors">${esc(D.horsEcran)}</h2>
          <p class="pg-idee">${t(g.after, l)}</p>${a ? `
          <h3>${t(a.title, l)}</h3>${a.need ? `
          <p class="pg-besoin"><strong>${esc(D.ilFaut)}</strong> ${t(a.need, l)}</p>` : ''}
          <ol class="pg-etapes" aria-label="${esc(D.etapes)}">
${a.steps.map((s) => `            <li><img src="${b}jeux/${esc(s.img)}" alt="" width="240" height="180" loading="lazy" decoding="async"><p>${t(s.text, l)}</p></li>`).join('\n')}
          </ol>` : ''}
        </section>`;
  }

  const autres = jeux.filter((x) => x.id !== g.id);
  const tete = `  <header class="page-tete pg-tete pg-tete-jeu">
    <p class="kicker">${esc(D.kickerJeu)}</p>
    <div class="pg-titre">
      ${/^https:\/\//.test(g.icon || '') ? `<img class="pg-icone" src="${esc(g.icon)}" alt="" width="96" height="96" decoding="async">` : ''}
      <h1>${esc(titre)} <em>${esc(sujets)}</em></h1>
    </div>
    <p class="lede">${t(g.pitch, l)}</p>
    <p class="pg-actions">
      <a class="btn btn-sun" href="${b}app/#jouer=${g.id}">${esc(D.jouer)}</a>
      ${/^https:\/\//.test(g.url || '') ? `<a class="btn btn-paper" href="${esc(g.url)}" target="_blank" rel="noopener">${esc(D.essayerJeu)}</a>` : ''}
    </p>
  </header>`;

  const corps = `  <main id="contenu" class="page-corps pg-corps">${images}
    <div class="pg-grille">
      <aside class="pg-fiche" aria-labelledby="pg-fiche-titre">
        <h2 id="pg-fiche-titre">${esc(D.laFiche)}</h2>
        <dl>
${faits.map(([k, v]) => `          <div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('\n')}
        </dl>
      </aside>
      <div class="pg-texte">
        <section class="pg-bloc" aria-labelledby="pg-apprend">
          <h2 id="pg-apprend">${esc(D.apprend)}</h2>
          <p class="pg-niveau">${esc(D.niveau[lv.level] || '')}${notions.length ? ` · ${esc(notions.join(', '))}` : ''}</p>
          <p>${t(lv.what, l)}</p>
        </section>
        <section class="pg-bloc" aria-labelledby="pg-comment">
          <h2 id="pg-comment">${esc(D.comment)}</h2>
          <p>${t(lv.how, l)}</p>
        </section>
        <section class="pg-bloc" aria-labelledby="pg-savoir">
          <h2 id="pg-savoir">${esc(D.aSavoir)}</h2>
          <p>${t(g.content, l)}</p>
          <p>${esc(tiers)}</p>
        </section>${horsEcran}
      </div>
    </div>
    <nav class="pg-autres" aria-labelledby="pg-autres-titre">
      <h2 id="pg-autres-titre">${esc(D.autresJeux)}</h2>
      <ul>
${autres.map((x) => `        <li><a href="${b}${CHEMINS.jeu[l](x.id)}">${t(x.title, l)}</a> <span>${esc(C.sujets(x, l))}</span></li>`).join('\n')}
      </ul>
      <p><a class="pg-fleche" href="${b}les-jeux/">${esc(D.tousJeux)}</a></p>
    </nav>${lienConseils(l, b, arts)}
  </main>`;

  const ld = {
    '@context': 'https://schema.org',
    '@type': 'VideoGame',
    name: titre,
    description: pick(g.pitch, l),
    url: SITE + chemin,
    image: shots.map((s) => SITE + 'jeux/' + s.src),
    inLanguage: g.languages,
    typicalAgeRange: `${g.age.min}-${g.age.max}`,
    genre: sujets,
    gamePlatform: 'Web browser',
    applicationCategory: 'Game',
    author: { '@type': 'Person', name: g.author && g.author.name ? g.author.name : 'Julien' },
    publisher: { '@type': 'Organization', name: 'Ludiworld', url: SITE }
  };
  if (notions.length) ld.about = notions;
  return {
    chemin,
    html: page({
      lang: l, chemin, autre, page: 'jeux', actif: 'jeux', classe: 'pg-jeu',
      titre: D.titreJeu(titre, sujets, ans), titreCourt: titre,
      description: court(pick(g.pitch, l)),
      image: shots.length ? 'jeux/' + shots[0].src : 'img/salon.webp',
      ld, tete, corps
    })
  };
}
function lienConseils(l, b, arts) {
  if (!arts || !arts[l].length) return '';
  const D = TX[l];
  return `
    <nav class="pg-autres pg-autres-conseils" aria-labelledby="pg-conseils-titre">
      <h2 id="pg-conseils-titre">${esc(D.kickerConseils)}</h2>
      <ul>
${arts[l].map((a) => `        <li><a href="${b}${cheminArticle(a)}">${esc(a.titre.replace('|', ' '))}</a></li>`).join('\n')}
      </ul>
    </nav>`;
}

// ---------- Une page par fiche de « Ludiworld aime bien » ----------
function pageAime(r, l, fiches, arts) {
  const D = TX[l];
  const chemin = CHEMINS.aime[l](r.id), autre = CHEMINS.aime[l === 'fr' ? 'en' : 'fr'](r.id), b = base(chemin);
  const titre = pick(r.title, l), type = D.type[r.type] || r.type;
  const meta = [type, r.age ? D.ans(r.age.min, r.age.max) : null, r.format ? pick(r.format, l) : null].filter(Boolean).join(' · ');
  const champs = [
    [D.learn, r.learn], [D.why, r.why], [D.watch, r.watch_out], [r.type === 'appli' ? D.whereApp : D.where, r.where]
  ].filter(([, v]) => v);
  if (r.languages && r.languages.length) champs.push([D.fLanguesAime, majuscule(liste(r.languages.map((x) => D.langues[x] || x), l))]);
  const autres = fiches.filter((x) => x.id !== r.id);
  const tete = `  <header class="page-tete pg-tete tete-aime">
    <p class="kicker">${esc(D.kickerAime)}</p>
    <h1>${esc(titre)} <em>${esc(meta)}</em></h1>
    <p class="lede">${t(r.pitch, l)}</p>
  </header>`;
  const corps = `  <main id="contenu" class="page-corps pg-corps">
    <div class="pg-grille pg-grille-aime">
      <article class="reco reco-${esc(r.type)} pg-reco">
        <p class="reco-type">${esc(type)}</p>
        <dl class="reco-fiche">
${champs.map(([k, v]) => `          <dt>${esc(k)}</dt><dd>${typeof v === 'string' ? esc(v) : t(v, l)}</dd>`).join('\n')}
        </dl>
        <p class="pg-par">${esc(D.par(r.by))}</p>
      </article>
      <nav class="pg-autres pg-autres-aime" aria-labelledby="pg-autres-titre">
        <h2 id="pg-autres-titre">${esc(D.autresAime)}</h2>
        <ul>
${autres.map((x) => `          <li><a href="${b}${CHEMINS.aime[l](x.id)}">${t(x.title, l)}</a> <span>${esc(D.type[x.type] || x.type)}</span></li>`).join('\n')}
        </ul>
        <p><a class="pg-fleche" href="${b}aime-bien/">${esc(D.touteSelection)}</a></p>
      </nav>
    </div>${lienConseils(l, b, arts)}
  </main>`;
  const quoi = { serie: 'TVSeries', film: 'Movie', appli: 'SoftwareApplication' }[r.type] || 'CreativeWork';
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: titre,
    description: pick(r.pitch, l),
    url: SITE + chemin,
    inLanguage: l,
    about: Object.assign({ '@type': quoi, name: titre }, r.age ? { typicalAgeRange: `${r.age.min}-${r.age.max}` } : {}),
    publisher: { '@type': 'Organization', name: 'Ludiworld', url: SITE }
  };
  return {
    chemin,
    html: page({
      lang: l, chemin, autre, page: 'aime', actif: 'aime', classe: 'pg-aime',
      titre: D.titreAime(titre, type), titreCourt: titre,
      description: court(pick(r.pitch, l)), image: 'img/salon.webp', ld, tete, corps
    })
  };
}

// ---------- Les conseils ----------
// Les jeux de Ludiworld pour un âge donné, depuis les fiches (dans l'article « choisir un jeu »).
function jeuxPourAge(age, l, b, jeux) {
  const D = TX[l], C = catalogue();
  const ok = jeux.filter((g) => g.age && g.age.min <= age && age <= g.age.max);
  return `<ul class="pg-jeux-age">
${ok.map((g) => `  <li><a href="${b}${CHEMINS.jeu[l](g.id)}">${t(g.title, l)}</a> <span>${esc([D.ans(g.age.min, g.age.max), D.lire[g.reading], D.min(g.session.minutes[0], g.session.minutes[1]), C.sujets(g, l)].join(' · '))}</span></li>`).join('\n')}
</ul>`;
}
function pageArticle(a, arts, jeux) {
  const l = a.lang, D = TX[l];
  const chemin = cheminArticle(a), autre = cheminArticle(a.autre), b = base(chemin);
  const [h1, h1em] = a.titre.split('|');
  const titrePlein = a.titre.replace('|', ' ');
  const corpsArticle = pick(a.corps, l)
    .replace(/\{base\}/g, b)
    .replace(/\{\{jeux-age-(\d+)\}\}/g, (m, n) => jeuxPourAge(Number(n), l, b, jeux));
  const autres = arts[l].filter((x) => x !== a);
  const tete = `  <header class="page-tete pg-tete pg-tete-conseil">
    <p class="kicker"><a href="${b}${CHEMINS.conseils[l]}">${esc(D.kickerConseils)}</a></p>
    <h1>${esc(h1)}${h1em ? ` <em>${esc(h1em)}</em>` : ''}</h1>
    <p class="lede">${esc(pick(a.chapeau, l))}</p>
  </header>`;
  const corps = `  <main id="contenu" class="page-corps pg-corps">
    <div class="pg-grille pg-grille-article">
      <aside class="pg-bref" aria-labelledby="pg-bref-titre">
        <h2 id="pg-bref-titre">${esc(D.enBref)}</h2>
        <ul>
${a.bref.split('|').map((x) => `          <li>${esc(pick(x.trim(), l))}</li>`).join('\n')}
        </ul>
      </aside>
      <article class="pg-texte pg-prose">
${corpsArticle}
      </article>
    </div>
    <aside class="relais">
      <h2>${esc(D.relaisJeux)}</h2>
      <p>${esc(D.relaisJeuxTexte)}</p>
      <a class="btn btn-sun" href="${b}les-jeux/">${esc(D.voirJeux)}</a>
    </aside>
    <nav class="pg-autres" aria-labelledby="pg-autres-titre">
      <h2 id="pg-autres-titre">${esc(D.autresConseils)}</h2>
      <ul>
${autres.map((x) => `        <li><a href="${b}${cheminArticle(x)}">${esc(x.titre.replace('|', ' '))}</a></li>`).join('\n')}
      </ul>
      <p><a class="pg-fleche" href="${b}${CHEMINS.conseils[l]}">${esc(D.tousConseils)}</a></p>
    </nav>
  </main>`;
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: titrePlein,
    description: a.description,
    url: SITE + chemin,
    inLanguage: l,
    image: SITE + 'img/salon.webp',
    author: { '@type': 'Organization', name: 'Ludiworld', url: SITE },
    publisher: { '@type': 'Organization', name: 'Ludiworld', url: SITE }
  };
  return {
    chemin,
    html: page({
      lang: l, chemin, autre, page: 'conseils', actif: null, classe: 'pg-conseil', type: 'article',
      titre: `${titrePlein} · Ludiworld`, titreCourt: titrePlein, description: a.description, image: 'img/salon.webp',
      ld, tete, corps, commentaire: '<!-- Premier jet, à relire par Julien -->'
    })
  };
}
function pageConseils(l, arts) {
  const D = TX[l];
  const chemin = CHEMINS.conseils[l], autre = CHEMINS.conseils[l === 'fr' ? 'en' : 'fr'], b = base(chemin);
  const tete = `  <header class="page-tete pg-tete pg-tete-conseil">
    <p class="kicker">Ludiworld</p>
    <h1>${esc(D.conseilsH1)} <em>${esc(D.conseilsH1em)}</em></h1>
    <p class="lede">${esc(D.conseilsLede)}</p>
  </header>`;
  const corps = `  <main id="contenu" class="page-corps pg-corps">
    <ol class="pg-articles">
${arts[l].map((a) => `      <li><a href="${b}${cheminArticle(a)}"><h2>${esc(a.titre.replace('|', ' '))}</h2><p>${esc(pick(a.chapeau, l))}</p><span class="pg-fleche">${esc(D.lirePlus)}</span></a></li>`).join('\n')}
    </ol>
    <aside class="relais">
      <h2>${esc(D.relaisJeux)}</h2>
      <p>${esc(D.relaisJeuxTexte)}</p>
      <a class="btn btn-sun" href="${b}les-jeux/">${esc(D.voirJeux)}</a>
    </aside>
  </main>`;
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${D.conseilsH1} ${D.conseilsH1em}`,
    description: D.conseilsDesc,
    url: SITE + chemin,
    inLanguage: l,
    hasPart: arts[l].map((a) => ({ '@type': 'Article', headline: a.titre.replace('|', ' '), url: SITE + cheminArticle(a) })),
    publisher: { '@type': 'Organization', name: 'Ludiworld', url: SITE }
  };
  return { chemin, html: page({ lang: l, chemin, autre, page: 'conseils', actif: null, classe: 'pg-conseils', titre: D.conseilsTitre, description: D.conseilsDesc, image: 'img/salon.webp', ld, tete, corps }) };
}

// ---------- Les liens depuis les pages existantes ----------
// Entre deux marques, dans le HTML (français) et dans le en.js (anglais, appliqué par site/site.js) de la page.
function liensPage(l, items, b) {
  return items.map((x) => `<a href="${b}${x.chemin[l]}">${esc(x.titre[l])}</a>`).join('<span aria-hidden="true"> · </span>');
}
function remplacer(texte, debut, fin, contenu, fichier) {
  const i = texte.indexOf(debut), j = texte.indexOf(fin);
  if (i < 0 || j < i) throw new Error(`${fichier} : marques ${debut} … ${fin} introuvables`);
  return texte.slice(0, i + debut.length) + contenu + texte.slice(j);
}
function injecter(docs, dossier, cle, titreFR, items, enTitre) {
  const out = {};
  const fHtml = path.join(docs, dossier, 'index.html'), fEn = path.join(docs, dossier, 'en.js');
  const html = fs.readFileSync(fHtml, 'utf8').replace(/\r\n/g, '\n'), en = fs.readFileSync(fEn, 'utf8').replace(/\r\n/g, '\n');
  const nav = `\n    <nav class="pg-liens" aria-label="${esc(titreFR.replace(/\s*:$/, ''))}"><p data-t="${cle}">${esc(titreFR)} ${liensPage('fr', items, '../')}</p></nav>\n    `;
  out[`${dossier}/index.html`] = remplacer(html, '<!-- pages:debut -->', '<!-- pages:fin -->', nav, fHtml);
  const ligne = `\n  ${cle}: ${JSON.stringify(esc(enTitre) + ' ' + liensPage('en', items, '../'))},\n  `;
  out[`${dossier}/en.js`] = remplacer(en, '/* pages:debut */', '/* pages:fin */', ligne, fEn);
  return out;
}

// ---------- sitemap.xml et robots.txt ----------
// Les pages du site écrites à la main qui doivent être trouvées (pas app/, compte/, bureau/ ; pas creer/ ni decouvrir/, qui renvoient
// ailleurs ; pas explorer/, lié nulle part pour l'instant). idees/ entre quand sa page existe.
const PAGES_MAIN = ['', 'les-jeux/', 'aime-bien/', 'confidentialite/', 'idees/'];
function sitemap(docs, paires) {
  const url = (loc, alt) => `  <url>\n    <loc>${SITE + loc}</loc>${alt ? `\n    <xhtml:link rel="alternate" hreflang="fr" href="${SITE + alt.fr}"/>\n    <xhtml:link rel="alternate" hreflang="en" href="${SITE + alt.en}"/>\n    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE + alt.fr}"/>` : ''}\n  </url>`;
  const lignes = PAGES_MAIN.filter((p) => fs.existsSync(path.join(docs, p, 'index.html'))).map((p) => url(p));
  paires.forEach((p) => { lignes.push(url(p.fr, p)); lignes.push(url(p.en, p)); });
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Généré par tools/pages.js -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${lignes.join('\n')}
</urlset>
`;
}
function robots() {
  return `# Généré par tools/pages.js
User-agent: *
Disallow: /app/
Disallow: /compte/
Disallow: /bureau/

Sitemap: ${SITE}sitemap.xml
`;
}

// ---------- Tout construire ----------
// Rend { 'chemin/depuis/docs': contenu } : rien n'est écrit ici.
function construire(docs = DOCS) {
  const jeux = jeuxPublies(docs), fiches = fichesValides(docs), arts = articles();
  const out = {}, paires = [];
  const poser = (p) => { out[p.chemin + 'index.html'] = p.html; };
  jeux.forEach((g) => {
    ['fr', 'en'].forEach((l) => poser(pageJeu(g, l, jeux, arts)));
    paires.push({ fr: CHEMINS.jeu.fr(g.id), en: CHEMINS.jeu.en(g.id) });
  });
  fiches.forEach((r) => {
    ['fr', 'en'].forEach((l) => poser(pageAime(r, l, fiches, arts)));
    paires.push({ fr: CHEMINS.aime.fr(r.id), en: CHEMINS.aime.en(r.id) });
  });
  ['fr', 'en'].forEach((l) => poser(pageConseils(l, arts)));
  paires.push({ fr: CHEMINS.conseils.fr, en: CHEMINS.conseils.en });
  arts.fr.forEach((a) => {
    poser(pageArticle(a, arts, jeux));
    poser(pageArticle(a.autre, arts, jeux));
    paires.push({ fr: cheminArticle(a), en: cheminArticle(a.autre) });
  });
  const titres = (x, f) => ({ fr: pick(f(x), 'fr'), en: pick(f(x), 'en') });
  Object.assign(out, injecter(docs, 'les-jeux', 'pagesJeux', TX.fr.pagesJeux,
    jeux.map((g) => ({ chemin: { fr: CHEMINS.jeu.fr(g.id), en: CHEMINS.jeu.en(g.id) }, titre: titres(g, (x) => x.title) })), TX.en.pagesJeux));
  Object.assign(out, injecter(docs, 'aime-bien', 'pagesAime', TX.fr.pagesAime,
    fiches.map((r) => ({ chemin: { fr: CHEMINS.aime.fr(r.id), en: CHEMINS.aime.en(r.id) }, titre: titres(r, (x) => x.title) })), TX.en.pagesAime));
  out['sitemap.xml'] = sitemap(docs, paires);
  out['robots.txt'] = robots();
  return out;
}

// ---------- Vérifier les liens ----------
// Chaque href / src relatif, et chaque adresse https://ludiworld.app/, d'une page produite doit mener à un fichier (ou à une page produite).
function existe(rel, docs, produit) {
  rel = rel.replace(/[#?].*$/, '');
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  return Object.prototype.hasOwnProperty.call(produit, rel) || fs.existsSync(path.join(docs, rel));
}
function verifierLiens(produit, docs = DOCS) {
  const erreurs = [];
  Object.keys(produit).forEach((f) => {
    const txt = produit[f];
    const dossier = path.posix.dirname(f) === '.' ? '' : path.posix.dirname(f) + '/';
    const adresses = [];
    if (f.endsWith('.html')) {
      txt.replace(/\s(?:href|src)="([^"]*)"/g, (m, u) => { adresses.push(u); return m; });
      txt.replace(/content="(https:\/\/ludiworld\.app\/[^"]*)"/g, (m, u) => { adresses.push(u); return m; });
      if (!/^<!doctype html>/i.test(txt)) erreurs.push(`${f} : pas de <!doctype html>`);
      const ids = new Set();
      txt.replace(/\sid="([^"]+)"/g, (m, id) => { if (ids.has(id)) erreurs.push(`${f} : id en double ${id}`); ids.add(id); return m; });
      txt.replace(/\shref="#([^"]+)"/g, (m, id) => { if (!ids.has(id)) erreurs.push(`${f} : ancre #${id} absente`); return m; });
      txt.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (m, j) => { try { JSON.parse(j); } catch (e) { erreurs.push(`${f} : JSON-LD illisible`); } return m; });
    } else if (f.endsWith('.js')) {
      txt.replace(/href=\\?"([^"\\]*)\\?"/g, (m, u) => { adresses.push(u); return m; });
    } else if (f.endsWith('.xml') || f.endsWith('.txt')) {
      txt.replace(/(https:\/\/ludiworld\.app\/[^\s"<]*)/g, (m, u) => { adresses.push(u); return m; });
    }
    adresses.forEach((u) => {
      if (/^(mailto:|#)/.test(u)) return;
      let rel;
      if (u.startsWith(SITE)) rel = u.slice(SITE.length);
      else if (/^[a-z]+:/i.test(u) || u.startsWith('//')) return; // ailleurs (le jeu, son icône)
      else {
        const sans = u.replace(/[#?].*$/, '');
        let n = path.posix.normalize(dossier + sans);
        if (n.startsWith('../')) { erreurs.push(`${f} : ${u} sort du site`); return; }
        n = n === '.' || n === './' ? '' : n.replace(/\/$/, '');
        rel = n && (sans === '' || sans.endsWith('/')) ? n + '/' : n;
      }
      if (!existe(rel, docs, produit)) erreurs.push(`${f} : ${u} ne mène à rien`);
    });
  });
  return erreurs;
}

// ---------- Écrire ----------
function aMoi(fichier) {
  try { return fs.readFileSync(fichier, 'utf8').includes(MARQUE); } catch (e) { return false; }
}
// Les fichiers produits avant et plus produits maintenant (un jeu retiré, un article renommé).
function perimes(produit, docs = DOCS) {
  const out = [];
  function parcourir(rel) {
    const abs = path.join(docs, rel);
    if (!fs.existsSync(abs)) return;
    fs.readdirSync(abs, { withFileTypes: true }).forEach((e) => {
      const r = rel + '/' + e.name;
      if (e.isDirectory()) parcourir(r);
      else if (e.name === 'index.html' && aMoi(path.join(docs, r)) && !produit[r]) out.push(r);
    });
  }
  DOSSIERS_A_MOI.concat(DOSSIERS_PARTAGES).forEach(parcourir);
  return out;
}
function ecrire(produit, docs = DOCS) {
  let n = 0;
  Object.keys(produit).forEach((rel) => {
    const abs = path.join(docs, rel);
    if (fs.existsSync(abs) && fs.readFileSync(abs, 'utf8') === produit[rel]) return;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, produit[rel]);
    n++;
  });
  perimes(produit, docs).forEach((rel) => {
    fs.unlinkSync(path.join(docs, rel));
    let d = path.dirname(path.join(docs, rel));
    while (d.startsWith(docs) && d !== docs && fs.readdirSync(d).length === 0) { fs.rmdirSync(d); d = path.dirname(d); }
    n++;
  });
  return n;
}
function enRetard(produit, docs = DOCS) {
  const out = Object.keys(produit).filter((rel) => {
    const abs = path.join(docs, rel);
    return !fs.existsSync(abs) || fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') !== produit[rel];
  });
  return out.concat(perimes(produit, docs));
}

module.exports = { construire, verifierLiens, enRetard, ecrire, CHEMINS, MARQUE };

if (require.main === module) {
  const produit = construire();
  const verifier = process.argv.includes('--verifier');
  if (!verifier) {
    const n = ecrire(produit);
    console.log(`${Object.keys(produit).length} fichiers produits, ${n} écrits ou retirés.`);
  } else {
    const r = enRetard(produit);
    if (r.length) { console.error('Pas à jour (relancer node tools/pages.js) :\n  ' + r.join('\n  ')); process.exitCode = 1; }
  }
  const e = verifierLiens(produit);
  if (e.length) { console.error('Liens :\n  ' + e.join('\n  ')); process.exitCode = 1; } else console.log('Liens internes : tous valides.');
}
