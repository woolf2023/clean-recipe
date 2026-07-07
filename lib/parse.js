// Recipe extraction from raw HTML.
//
// Strategy (in order):
//   1. JSON-LD  — <script type="application/ld+json"> containing a schema.org/Recipe.
//                 Handles @graph, arrays, nested objects, multiple recipes, and the
//                 many valid shapes of image / instructions / yield / durations.
//   2. Microdata — <div itemscope itemtype=".../Recipe"> with itemprop attributes.
//   3. None      — returns ok:false so the UI can fall back to the page title + link.
//
// No AI, no network, no key. Pure parsing. Exported for unit testing.

const { parse } = require('node-html-parser');

/**
 * @param {string} html
 * @param {string} [url]   canonical URL of the page, used to resolve relative image links
 * @returns {{ok:boolean, source:string, recipe:object|null, url:string, title:string, host:string}}
 */
function extractRecipe(html, url = '') {
  let host = '';
  try { host = url ? new URL(url).hostname.replace(/^www\./, '') : ''; } catch { /* ignore */ }

  const doc = parse(html);
  const title = cleanText((doc.querySelector('title') || {}).text || '');

  // 1. JSON-LD
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    const raw = script.text || '';
    if (!raw.trim()) continue;
    let data;
    try { data = JSON.parse(raw); } catch { continue; } // malformed block → skip, keep scanning
    const recipes = collectRecipes(data);
    if (recipes.length) {
      const recipe = extractFromJsonLd(pickBest(recipes), url);
      if (recipe) return { ok: true, source: 'json-ld', recipe, url, title, host };
    }
  }

  // 2. Microdata
  const micro = extractFromMicrodata(doc, url);
  if (micro) return { ok: true, source: 'microdata', recipe: micro, url, title, host };

  // 3. Nothing usable
  return { ok: false, source: 'none', recipe: null, url, title, host };
}

/* ------------------------------------------------------------------ JSON-LD */

// Walk the entire JSON-LD tree and collect every object whose @type mentions "Recipe".
function collectRecipes(node, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) { node.forEach((n) => collectRecipes(n, acc)); return acc; }
  const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
  if (types.some((t) => typeof t === 'string' && /recipe/i.test(t))) acc.push(node);
  for (const key of Object.keys(node)) {
    const v = node[key];
    if (v && typeof v === 'object') collectRecipes(v, acc); // covers @graph and everything else
  }
  return acc;
}

// Prefer the recipe that actually has ingredients + instructions.
function pickBest(recipes) {
  const scored = recipes.map((r) => ({
    r,
    score: len(r.recipeIngredient || r.ingredients) + len(r.recipeInstructions) + (r.name ? 1 : 0),
  }));
  scored.sort((a, b) => b.score - a.score);
  return scored[0].r;
}

function extractFromJsonLd(r, url) {
  const recipe = {
    name: str(r.name || r.headline),
    description: cleanText(stripHtml(str(r.description))),
    author: authorName(r.author),
    image: normalizeImage(r.image, url),
    ingredients: normalizeList(r.recipeIngredient || r.ingredients),
    instructions: normalizeInstructions(r.recipeInstructions),
    yield: normalizeYield(r.recipeYield || r.yield),
    totalTime: parseDuration(r.totalTime),
    prepTime: parseDuration(r.prepTime),
    cookTime: parseDuration(r.cookTime),
    cuisine: str(r.recipeCuisine),
    category: str(r.recipeCategory),
    keywords: normalizeKeywords(r.keywords),
    rating: ratingValue(r.aggregateRating),
  };
  // Require at least *something* identifiable before trusting it.
  if (!recipe.name && !recipe.ingredients.length && !recipe.instructions.length) return null;
  return recipe;
}

/* --------------------------------------------------------------- Microdata */

function extractFromMicrodata(doc, base) {
  const container = doc.querySelector('[itemtype*="schema.org/Recipe"]');
  if (!container) return null;

  const one = (prop) => {
    const el = container.querySelector(`[itemprop="${prop}"]`);
    if (!el) return '';
    return cleanText(stripHtml(el.text || el.getAttribute('content') || el.textContent || ''));
  };
  const all = (prop) =>
    container
      .querySelectorAll(`[itemprop="${prop}"]`)
      .map((el) => cleanText(stripHtml(el.text || el.textContent || '')))
      .filter(Boolean);

  const imgEl = container.querySelector('[itemprop="image"]');
  const image = imgEl ? resolveUrl(imgEl.getAttribute('src') || imgEl.getAttribute('href') || '', base) : '';

  const instructions = all('recipeInstructions')
    .concat(all('instructions'))
    .map((t) => ({ type: 'step', text: t }));

  const recipe = {
    name: one('name'),
    description: '',
    author: one('author'),
    image,
    ingredients: all('recipeIngredient').concat(all('ingredients')).map(formatIngredient),
    instructions,
    yield: one('recipeYield') || one('yield'),
    totalTime: one('totalTime'),
    prepTime: one('prepTime'),
    cookTime: one('cookTime'),
    cuisine: one('recipeCuisine'),
    category: one('recipeCategory'),
    keywords: [],
    rating: '',
  };
  if (!recipe.name && !recipe.ingredients.length && !recipe.instructions.length) return null;
  return recipe;
}

/* ----------------------------------------------------------------- helpers */

function len(v) { return Array.isArray(v) ? v.length : v ? 1 : 0; }

function str(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.map(str).join(' ');
  if (typeof v === 'object') return v.name || v['@value'] || '';
  return String(v);
}

function cleanText(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

function stripHtml(s) {
  return String(s == null ? '' : s)
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

// Reformat a metric/imperial alternative so the second form sits in parentheses:
//   "150g/5½ blanched almonds"  -> "150g (5½) blanched almonds"
//   "100ml/3½fl oz milk"        -> "100ml (3½fl oz) milk"
// Only fires when a "/" sits between two numeric quantities AND the left one carries a
// unit, so genuine fractions such as "1/2 cup" or "2/3 cup" are left untouched.
function formatIngredient(text) {
  const num = '(?:\\d+(?:[.,]\\d+)?(?:[ \\u00A0]?(?:\\d+/\\d+|[\\u00BD\\u00BC\\u00BE\\u2153\\u2154]))?|\\d+/\\d+|[\\u00BD\\u00BC\\u00BE\\u2153\\u2154])';
  const unit = '(?:fl\\.?\\s?oz|tbsp|tbs|tsp|cups?|sticks?|kg|mg|cl|ml|lbs?|g|oz|l|cm|mm)';
  const re = new RegExp('^(' + num + ')\\s*(' + unit + ')\\b\\s*/\\s*(' + num + ')(?:\\s*(' + unit + ')\\b)?', 'i');
  return text.replace(re, (_, a, u, b, u2) => `${a}${u} (${b}${u2 || ''})`);
}

function normalizeList(v) {
  let out;
  if (v == null) out = [];
  else if (typeof v === 'string') out = splitLines(stripHtml(v));
  else if (Array.isArray(v)) out = v.map((x) => cleanText(stripHtml(typeof x === 'object' ? (x.text || x.name || '') : x))).filter(Boolean);
  else out = [];
  return out.map(formatIngredient);
}

// Instructions may be: a string, an array of HowToStep, an array containing HowToSection
// (each with its own itemListElement), or a mix. Flatten into a single ordered list of
// {type:'step'|'section'} so the UI can render section headings inline.
function normalizeInstructions(v) {
  const out = [];
  if (v == null) return out;
  const items = Array.isArray(v) ? v : [v];
  for (const item of items) {
    if (item == null) continue;
    if (typeof item === 'string') {
      splitLines(stripHtml(item)).forEach((t) => out.push({ type: 'step', text: t }));
    } else if (typeof item === 'object') {
      const t = String(item['@type'] || '');
      if (/HowToSection/i.test(t) || Array.isArray(item.itemListElement)) {
        if (cleanText(item.name)) out.push({ type: 'section', name: cleanText(stripHtml(item.name)) });
        (item.itemListElement || []).forEach((sub) => {
          const txt = typeof sub === 'string' ? sub : (sub && (sub.text || sub.name)) || '';
          splitLines(stripHtml(txt)).forEach((x) => out.push({ type: 'step', text: x }));
        });
      } else {
        const txt = item.text || item.name || '';
        splitLines(stripHtml(txt)).forEach((x) => out.push({ type: 'step', text: x }));
      }
    }
  }
  return out;
}

function splitLines(s) { return String(s || '').split(/\r|\n/).map(cleanText).filter(Boolean); }

// image may be: string | string[] | {url} | {contentUrl} | array of any of those.
function normalizeImage(v, base) {
  const urls = [];
  const push = (x) => {
    if (!x) return;
    if (typeof x === 'string') urls.push(x);
    else if (Array.isArray(x)) x.forEach(push);
    else if (typeof x === 'object') {
      if (typeof x.url === 'string') urls.push(x.url);
      if (typeof x.contentUrl === 'string') urls.push(x.contentUrl);
    }
  };
  push(v);
  const absolute = urls.find((u) => /^https?:\/\//i.test(u));
  return resolveUrl(absolute || urls[0] || '', base);
}

function normalizeYield(v) {
  if (v == null) return '';
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) v = v[0];
  return cleanText(stripHtml(str(v)));
}

// ISO-8601 duration (PT1H30M, PT45M, P1DT2H…) → "1 hr 30 min". Plain text passes through.
function parseDuration(v) {
  if (v == null || v === '') return '';
  const s = String(v).trim();
  if (/^P/i.test(s)) {
    const m = s.match(/^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
    if (m) {
      const parts = [];
      if (m[1]) parts.push(m[1] + 'y');
      if (m[2]) parts.push(m[2] + 'mo');
      if (m[3]) parts.push(m[3] + 'wk');
      if (m[4]) parts.push(m[4] + ' day' + (m[4] !== '1' ? 's' : ''));
      if (m[5]) parts.push(m[5] + ' hr');
      if (m[6]) parts.push(m[6] + ' min');
      if (m[7]) parts.push(m[7] + ' sec');
      if (parts.length) return parts.join(' ');
    }
  }
  return cleanText(s);
}

function authorName(v) {
  if (!v) return '';
  if (typeof v === 'string') return cleanText(v);
  if (Array.isArray(v)) return authorName(v[0]);
  if (typeof v === 'object') return cleanText(v.name || '');
  return '';
}

function normalizeKeywords(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v.map((x) => cleanText(String(x))).filter(Boolean);
  if (typeof v === 'string') return v.split(',').map(cleanText).filter(Boolean);
  return [];
}

function ratingValue(v) {
  if (!v || typeof v !== 'object') return '';
  const rv = v.ratingValue;
  if (rv == null || rv === '') return '';
  const rc = v.ratingCount || v.reviewCount;
  return rc ? `${rv} (${rc})` : String(rv);
}

function resolveUrl(u, base) {
  if (!u) return '';
  u = String(u).trim();
  if (/^https?:\/\//i.test(u)) return u;
  if (u.startsWith('//')) return 'https:' + u;
  if (base) { try { return new URL(u, base).href; } catch { /* ignore */ } }
  return u;
}

module.exports = {
  extractRecipe,
  collectRecipes,
  pickBest,
  extractFromJsonLd,
  extractFromMicrodata,
  parseDuration,
  normalizeImage,
  normalizeInstructions,
  normalizeList,
  formatIngredient,
};
