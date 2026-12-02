// Les pages statiques (tools/pages.js) : à jour sur le disque, liens internes valides, rien d'inventé, ni lien vers le code des jeux.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { construire, verifierLiens, enRetard } = require('../tools/pages.js');

const DOCS = path.join(__dirname, '..', 'docs');
const produit = construire();
const pages = Object.keys(produit).filter((f) => f.endsWith('index.html') && /^(jeu|en|conseils|aime-bien\/[a-z0-9-]+)\//.test(f));

test('les pages produites sont à jour (sinon : node tools/pages.js)', () => {
  assert.deepStrictEqual(enRetard(produit), []);
});

test('tous les liens internes mènent à une page ou un fichier', () => {
  assert.deepStrictEqual(verifierLiens(produit), []);
});

test('une page FR et une page EN par jeu publié, par fiche validée, et les conseils', () => {
  const idx = JSON.parse(fs.readFileSync(path.join(DOCS, 'jeux', 'index.json'), 'utf8'));
  const jeux = idx.games.map((f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'jeux', f), 'utf8')));
  jeux.forEach((g) => {
    const ok = g.status === 'published';
    assert.strictEqual(!!produit[`jeu/${g.id}/index.html`], ok, g.id);
    assert.strictEqual(!!produit[`en/game/${g.id}/index.html`], ok, g.id);
  });
  const fiches = JSON.parse(fs.readFileSync(path.join(DOCS, 'aime-bien', 'fiches.json'), 'utf8')).items;
  fiches.forEach((r) => assert.strictEqual(!!produit[`aime-bien/${r.id}/index.html`], r.status === 'valide', r.id));
  assert.ok(produit['conseils/index.html'] && produit['en/advice/index.html']);
  assert.ok(Object.keys(produit).filter((f) => /^conseils\/[^/]+\/index\.html$/.test(f)).length >= 3);
});

test('chaque page : langue, canonical, hreflang, description, Open Graph, JSON-LD, barre et pied écrits en dur', () => {
  pages.forEach((f) => {
    const h = produit[f];
    const lang = f.startsWith('en/') ? 'en' : 'fr';
    assert.match(h, new RegExp(`<html lang="${lang}">`), f);
    assert.match(h, new RegExp(`<link rel="canonical" href="https://ludiworld\\.app/${f.replace('index.html', '').replace(/[.]/g, '\\.')}">`), f);
    ['fr', 'en', 'x-default'].forEach((x) => assert.match(h, new RegExp(`hreflang="${x}" href="https://ludiworld\\.app/`), `${f} ${x}`));
    assert.match(h, /<meta name="description" content="[^"]{40,}">/, f);
    assert.match(h, /<meta property="og:image" content="https:\/\/ludiworld\.app\/[^"]+">/, f);
    assert.match(h, /<script type="application\/ld\+json">/, f);
    assert.match(h, /<header class="lw-barre">/, f);
    assert.match(h, /<footer class="foot" id="lw-pied"><p>/, f);
    assert.match(h, /<h1>/, f);
    // pages.js avant site.js : la barre prend la langue de la page.
    assert.ok(h.indexOf('site/pages.js') < h.indexOf('site/site.js'), f);
    // Pas de script en ligne exécuté (la CSP de vercel.json l'interdit) : seul le JSON-LD, qui n'est pas exécuté.
    const scripts = h.match(/<script(?![^>]*\ssrc=)[^>]*>/g) || [];
    scripts.forEach((s) => assert.strictEqual(s, '<script type="application/ld+json">', f));
  });
});

test('ni lien vers le code des jeux, ni « faits par des parents », ni tiret long', () => {
  Object.keys(produit).forEach((f) => {
    const h = produit[f];
    assert.ok(!/github\.com/.test(h), `${f} : lien vers GitHub`);
    assert.ok(!/faits? par des parents|made by parents/i.test(h), f);
    assert.ok(!h.includes('—'), `${f} : tiret long`);
  });
});

test('les articles sont des premiers jets marqués, à relire', () => {
  Object.keys(produit).filter((f) => /^(conseils|en\/advice)\/[^/]+\/index\.html$/.test(f)).forEach((f) => {
    assert.ok(produit[f].includes('<!-- Premier jet, à relire par Julien -->'), f);
  });
});

test('robots.txt pointe le sitemap et ferme app/, compte/, bureau/ ; le sitemap liste les pages produites', () => {
  const r = produit['robots.txt'];
  assert.match(r, /Sitemap: https:\/\/ludiworld\.app\/sitemap\.xml/);
  ['app', 'compte', 'bureau'].forEach((d) => assert.match(r, new RegExp(`Disallow: /${d}/`)));
  const s = produit['sitemap.xml'];
  pages.forEach((f) => assert.ok(s.includes(`<loc>https://ludiworld.app/${f.replace('index.html', '')}</loc>`), f));
  assert.ok(!/ludiworld\.app\/(app|compte|bureau)\//.test(s));
});
