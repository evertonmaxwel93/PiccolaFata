import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

test('1. Static files and GitHub Pages artifacts exist', () => {
  const requiredFiles = [
    'index.html',
    'style.css',
    'app.js',
    '.nojekyll',
    '.gitignore',
    'README.md',
    'assets/images/logo.png',
    'assets/images/hero-stationery.jpg',
    'assets/images/planners-cadernos.jpg',
    'assets/images/canetas-escrita.jpg',
    'assets/images/adesivos-washi.jpg',
    'assets/images/estojos-organizacao.jpg',
    'assets/images/kits-presentes.jpg',
    'assets/images/mimos-lembrancinhas.jpg',
    'assets/images/og-cover.jpg'
  ];

  for (const rel of requiredFiles) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `Expected file to exist: ${rel}`);
    if (rel !== '.nojekyll') {
      const stat = fs.statSync(full);
      assert.ok(stat.size > 0, `Expected non-empty file: ${rel}`);
    }
  }
});

test('2. index.html contains authoritative brand info, SEO metadata, valid JSON-LD, and valid local asset paths', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

  // Authoritative brand & task strings
  assert.match(html, /Piccola Fata/i);
  assert.match(html, /Papelaria/i);
  assert.match(html, /Um mundo de magia em cada detalhe/i);
  assert.match(html, /Papelaria\s*[•·]\s*Presentes/i);
  assert.match(html, /Entregamos em todo RJ/i);
  assert.match(html, /Sonhe\s*[•·]\s*Planeje\s*[•·]\s*Crie/i);
  assert.match(html, /\(21\)\s*98331-9142/);
  assert.match(html, /5521983319142/);

  // Semantic HTML & Accessibility checks
  assert.match(html, /<html[^>]+lang="pt-BR"/i);
  assert.match(html, /<header[\s>]/i);
  assert.match(html, /<nav[\s>]/i);
  assert.match(html, /<main[^>]+id="conteudo-principal"[^>]+tabindex="-1"/i);
  assert.match(html, /<footer[\s>]/i);

  // Open Graph & WhatsApp/Twitter rich link preview validation (>= 1200x630, < 300KB)
  const ogImgMatch = html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i);
  assert.ok(ogImgMatch, 'Expected og:image meta tag');
  assert.doesNotMatch(ogImgMatch[1], /logo\.png$/i, 'og:image must not use 150x150 logo.png (< 200x200 Meta minimum)');
  assert.match(html, /<meta\s+property="og:image:width"\s+content="1200"/i);
  assert.match(html, /<meta\s+property="og:image:height"\s+content="630"/i);
  assert.match(html, /<meta\s+property="og:image:alt"\s+content="[^"]+"/i);
  assert.match(html, /<meta\s+name="twitter:card"\s+content="summary_large_image"/i);

  // ARIA tablist / tabpanel linkage
  assert.match(html, /id="product-grid"[^>]*role="tabpanel"/i);
  const tabTags = [...html.matchAll(/<button\b[^>]*role="tab"[^>]*>/gi)].map((m) => m[0]);
  assert.equal(tabTags.length, 6);
  for (const tabTag of tabTags) {
    assert.match(tabTag, /aria-controls="product-grid"/i);
    assert.match(tabTag, /tabindex="(0|-1)"/);
  }

  // Every <img> must have a non-empty alt attribute and existing local file if relative
  const imgTags = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  assert.ok(imgTags.length >= 7, `Expected at least 7 <img> tags, found ${imgTags.length}`);
  for (const tag of imgTags) {
    const altMatch = tag.match(/\balt="([^"]*)"/i);
    assert.ok(altMatch && altMatch[1].trim().length > 0, `Image missing descriptive alt attribute: ${tag}`);
    const srcMatch = tag.match(/\bsrc="([^"]+)"/i);
    assert.ok(srcMatch, `Image missing src attribute: ${tag}`);
    const src = srcMatch[1];
    if (!src.startsWith('http://') && !src.startsWith('https://') && !src.startsWith('data:')) {
      const cleanRel = src.replace(/^\.\//, '');
      assert.ok(fs.existsSync(path.join(ROOT, cleanRel)), `Broken local image src: ${src}`);
    }
  }

  // All 6 catalog product cards must use 6 unique product photos (no duplicate hero image reuse)
  const productCardImgs = [...html.matchAll(/<article\s+class="product-card"[\s\S]*?<img\s+src="([^"]+)"/gi)].map((m) => m[1]);
  assert.equal(productCardImgs.length, 6);
  assert.equal(new Set(productCardImgs).size, 6, 'Expected 6 distinct images across the 6 product cards');

  // JSON-LD validity
  const jsonLdMatch = html.match(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/i);
  assert.ok(jsonLdMatch, 'Expected application/ld+json structured data script');
  const schema = JSON.parse(jsonLdMatch[1]);
  assert.equal(schema.name, 'Piccola Fata | Papelaria');
  assert.match(schema.telephone, /\+55-21-98331-9142/);
  assert.equal(schema.areaServed.name, 'Rio de Janeiro');
});

test('3. app.js business logic: WhatsApp constant, catalog normalization, and accent-insensitive filtering', () => {
  const app = require(path.join(ROOT, 'app.js'));

  assert.equal(app.WHATSAPP_NUMBER, '5521983319142');
  assert.ok(Array.isArray(app.CATALOG) && app.CATALOG.length >= 6);

  // Category filter
  const presentes = app.filterProducts(app.CATALOG, { category: 'presentes', query: '' });
  assert.ok(presentes.length >= 1);
  assert.ok(presentes.every((item) => item.category === 'presentes'));

  // Accent-insensitive & case-insensitive search
  const orgAccent = app.filterProducts(app.CATALOG, { category: 'all', query: 'ORGANIZAÇÃO' });
  const orgPlain = app.filterProducts(app.CATALOG, { category: 'all', query: 'organizacao' });
  assert.ok(orgAccent.length >= 1);
  assert.deepEqual(orgAccent, orgPlain);

  // Whitespace query returns all in category
  const allFromSpaces = app.filterProducts(app.CATALOG, { category: 'all', query: '   ' });
  assert.equal(allFromSpaces.length, app.CATALOG.length);

  // Non-matching query returns empty array
  const none = app.filterProducts(app.CATALOG, { category: 'all', query: 'xyznonexistent999' });
  assert.deepEqual(none, []);
});

test('4. app.js bag state edge cases: empty inputs, invalid IDs, quantity boundaries (1..99), removal', () => {
  const app = require(path.join(ROOT, 'app.js'));
  const firstId = app.CATALOG[0].id;

  assert.equal(app.normalizeQuantity(0), 0);
  assert.equal(app.normalizeQuantity(-5), 0);
  assert.equal(app.normalizeQuantity('abc'), 0);
  assert.equal(app.normalizeQuantity(3.7), 3);
  assert.equal(app.normalizeQuantity(250), 99);

  // Reject unknown product ID safely
  let bag = {};
  bag = app.addItemToBag(bag, 'unknown-item-id', 2);
  assert.deepEqual(bag, {});
  bag = app.addItemToBag(bag, '', 1);
  assert.deepEqual(bag, {});

  // Add valid item & cap at 99
  bag = app.addItemToBag(bag, firstId, 1);
  assert.equal(bag[firstId], 1);
  bag = app.addItemToBag(bag, firstId, 150);
  assert.equal(bag[firstId], 99);

  // Decrement and auto-remove when reaching 0
  bag = app.setItemQuantity(bag, firstId, 1);
  assert.equal(bag[firstId], 1);
  bag = app.updateItemDelta(bag, firstId, -1);
  assert.equal(bag[firstId], undefined);
  assert.equal(app.getBagTotalCount(bag), 0);
});

test('5. app.js WhatsApp URL builder: handles empty bag, populated kit, special chars, XSS strings, and length limit', () => {
  const app = require(path.join(ROOT, 'app.js'));

  // Default / empty state inquiry
  const defaultUrl = app.buildWhatsAppUrl({ bag: {}, kitConfig: null });
  assert.ok(defaultUrl.startsWith('https://wa.me/5521983319142?text='));
  const decodedDefault = decodeURIComponent(defaultUrl.split('?text=')[1]);
  assert.match(decodedDefault, /Piccola Fata/);

  // Populated bag + custom kit + tricky characters (&, #, %, <script>, overlong note)
  const longMaliciousNote = '   Para Maria & João #100% amor <script>alert("xss")</script> ' + '✨'.repeat(320);
  const firstProduct = app.CATALOG[0];
  const populatedUrl = app.buildWhatsAppUrl({
    bag: { [firstProduct.id]: 2 },
    kitConfig: {
      occasion: 'Presente de Aniversário',
      palette: 'Rosa Fada & Coquette',
      items: ['Caderno ou Planner', 'Embalagem de Presente com Laço'],
      budget: 'Kit Encantado (R$ 50 a R$ 100)',
      region: 'Rio de Janeiro (Capital)',
      note: longMaliciousNote
    }
  });

  // URL must have single valid query param without raw unencoded # or & breaking wa.me
  const parsed = new URL(populatedUrl);
  assert.equal(parsed.origin, 'https://wa.me');
  assert.equal(parsed.pathname, '/5521983319142');
  assert.equal(parsed.hash, '');
  assert.equal([...parsed.searchParams.keys()].length, 1);

  const text = parsed.searchParams.get('text');
  assert.ok(text.includes(firstProduct.name));
  assert.ok(text.includes('2x'));
  assert.ok(text.includes('Presente de Aniversário'));
  assert.ok(text.includes('Rosa Fada & Coquette'));
  assert.ok(text.includes('Rio de Janeiro (Capital)'));
  assert.ok(text.includes('Para Maria & João #100% amor'));
  // Note portion must be capped to <= 300 UTF-16 units and never split a surrogate pair (URIError safety)
  const noteLine = text.split('\n').find((line) => line.includes('Recadinho / Observações:'));
  assert.ok(noteLine && noteLine.length <= 340);

  // Explicit surrogate-pair boundary test at index 299..300
  const boundaryEmojiNote = 'a'.repeat(299) + '🧚🏻‍♀️';
  const sanitizedBoundary = app.sanitizeNote(boundaryEmojiNote);
  assert.equal(sanitizedBoundary.length, 299);
  assert.doesNotThrow(() => encodeURIComponent(sanitizedBoundary));
});

test('6. app.js storage wrapper survives corrupted JSON and throwing storage engines', () => {
  const app = require(path.join(ROOT, 'app.js'));
  const firstId = app.CATALOG[0].id;

  const corruptedStorage = {
    getItem: () => '{bad-json///',
    setItem: () => { throw new Error('QuotaExceededError'); }
  };

  assert.deepEqual(app.loadBagFromStorage(corruptedStorage), {});
  assert.equal(app.saveBagToStorage(corruptedStorage, { [firstId]: 2 }), false);

  // Sanitize invalid keys / negative quantities stored in JSON
  const dirtyStorage = {
    getItem: () => JSON.stringify({ [firstId]: 3, fakeId: 5, badQty: -2 })
  };
  assert.deepEqual(app.loadBagFromStorage(dirtyStorage), { [firstId]: 3 });
});
