// Lightweight parser self-test. Run with: npm test
// Exercises the shapes that real recipe sites actually emit.
const assert = require('assert');
const { extractRecipe, parseDuration, normalizeImage, normalizeInstructions, formatIngredient } = require('../lib/parse');

let passed = 0;
const ok = (name, cond) => { assert.ok(cond, name); passed++; console.log('  ✓ ' + name); };

/* ----------------------------------------------- 1. JSON-LD, classic shape */

const classic = `
<!DOCTYPE html><html><head>
<title>Best Chocolate Cake - Yum Blog</title>
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Recipe",
  "name": "Best Chocolate Cake",
  "author": {"@type": "Person", "name": "Sam Baker"},
  "description": "A rich, moist chocolate cake. <b>Read me a story about grandma.</b>",
  "image": ["https://img.example.com/cake-16x9.jpg", "https://img.example.com/cake-1x1.jpg"],
  "recipeIngredient": ["2 cups flour", "1 cup sugar", "3 eggs"],
  "recipeInstructions": [
    {"@type": "HowToStep", "text": "Preheat oven to 350F."},
    {"@type": "HowToStep", "text": "Mix dry ingredients."},
    {"@type": "HowToStep", "text": "Bake for 30 minutes."}
  ],
  "recipeYield": "8 servings",
  "totalTime": "PT1H",
  "prepTime": "PT15M",
  "cookTime": "PT45M",
  "aggregateRating": {"@type": "AggregateRating", "ratingValue": "4.8", "ratingCount": "1203"}
}
</script>
</head><body><p>Lo, the wheat fields of my youth...</p></body></html>`;

const r1 = extractRecipe(classic, 'https://yumblog.example.com/cake');
ok('json-ld detected', r1.ok && r1.source === 'json-ld');
ok('name', r1.recipe.name === 'Best Chocolate Cake');
ok('author', r1.recipe.author === 'Sam Baker');
ok('description strips html', r1.recipe.description === 'A rich, moist chocolate cake. Read me a story about grandma.');
ok('image picks first absolute url', r1.recipe.image === 'https://img.example.com/cake-16x9.jpg');
ok('3 ingredients', r1.recipe.ingredients.length === 3);
ok('3 instructions', r1.recipe.instructions.length === 3);
ok('totalTime parsed', r1.recipe.totalTime === '1 hr');
ok('prepTime parsed', r1.recipe.prepTime === '15 min');
ok('yield', r1.recipe.yield === '8 servings');
ok('rating', r1.recipe.rating === '4.8 (1203)');
ok('title captured', r1.title === 'Best Chocolate Cake - Yum Blog');

/* -------------------------------- 2. @graph with article + nested recipe */

const graph = `
<html><head><script type="application/ld+json">
{"@context":"https://schema.org","@graph":[
  {"@type":"Article","headline":"How I learned to love baking","author":{"name":"A Writer"}},
  {"@type":"Recipe",
   "name":"Sourdough Bread",
   "image":{"@type":"ImageObject","url":"https://img.example.com/bread.jpg"},
   "recipeIngredient":["500g flour","10g salt","350g water"],
   "recipeInstructions":[
     {"@type":"HowToSection","name":"Levain","itemListElement":[
       {"@type":"HowToStep","text":"Mix starter."},
       {"@type":"HowToStep","text":"Wait 12 hours."}]},
     {"@type":"HowToSection","name":"Bulk","itemListElement":[
       {"@type":"HowToStep","text":"Mix all."}]}],
   "totalTime":"P1D"}]}
</script></head><body></body></html>`;

const r2 = extractRecipe(graph, 'https://example.com/bread');
ok('graph: picks recipe not article', r2.ok && r2.recipe.name === 'Sourdough Bread');
ok('graph: image inside object', r2.recipe.image === 'https://img.example.com/bread.jpg');
ok('graph: instructions flatten w/ section headings',
  r2.recipe.instructions.length === 5 &&
  r2.recipe.instructions[0].type === 'section' && r2.recipe.instructions[0].name === 'Levain' &&
  r2.recipe.instructions[3].type === 'section' && r2.recipe.instructions[3].name === 'Bulk');
ok('graph: multi-day duration', r2.recipe.totalTime === '1 day');

/* ----------------------------------------------- 3. Microdata fallback */

const micro = `
<html><head><title>Pancakes</title></head><body>
<div itemscope itemtype="https://schema.org/Recipe">
  <h1 itemprop="name">Fluffy Pancakes</h1>
  <span itemprop="recipeIngredient">1 cup flour</span>
  <span itemprop="recipeIngredient">1 egg</span>
  <span itemprop="recipeIngredient">1 cup milk</span>
  <div itemprop="recipeInstructions">Mix everything. Cook on a hot griddle.</div>
  <meta itemprop="recipeYield" content="Makes 6">
</div></body></html>`;

const r3 = extractRecipe(micro, 'https://example.com/pancakes');
ok('microdata detected', r3.ok && r3.source === 'microdata');
ok('microdata name', r3.recipe.name === 'Fluffy Pancakes');
ok('microdata 3 ingredients', r3.recipe.ingredients.length === 3);
ok('microdata instructions', r3.recipe.instructions.length === 1 && /Mix everything/.test(r3.recipe.instructions[0].text));
ok('microdata yield', r3.recipe.yield === 'Makes 6');

/* ----------------------------------------------- 4. No recipe data */

const none = `<html><head><title>Some Random Blog</title></head><body><p>No recipe here.</p></body></html>`;
const r4 = extractRecipe(none, 'https://example.com/random');
ok('no recipe → ok false', r4.ok === false && r4.source === 'none');
ok('no recipe → still has title + url', r4.title === 'Some Random Blog' && r4.url === 'https://example.com/random');

/* ----------------------------------------------- 5. Unit: durations */

ok('PT1H30M', parseDuration('PT1H30M') === '1 hr 30 min');
ok('PT2H', parseDuration('PT2H') === '2 hr');
ok('PT45M', parseDuration('PT45M') === '45 min');
ok('plain text passthrough', parseDuration('about an hour') === 'about an hour');
ok('empty', parseDuration('') === '');

/* ----------------------------------------------- 6. Unit: instructions as single string */

const single = normalizeInstructions('Step one.\nStep two.\nStep three.');
ok('string instructions split on newline', single.length === 3 && single[0].text === 'Step one.');

/* ---------------------------------- 7. Ingredient slash -> parentheses */
const slashCases = [
  ['150g/5½ blanched almonds', '150g (5½) blanched almonds'],
  ['150g/5 1/2 blanched almonds', '150g (5 1/2) blanched almonds'],
  ['100ml/3½fl oz milk', '100ml (3½fl oz) milk'],
  ['400g/14oz tin chopped tomatoes', '400g (14oz) tin chopped tomatoes'],
  ['25g/1oz butter', '25g (1oz) butter'],
  ['1/2 cup plain flour', '1/2 cup plain flour'],            // fraction, not an alternative
  ['2/3 cup caster sugar', '2/3 cup caster sugar'],           // fraction, not an alternative
  ['2 large eggs', '2 large eggs'],                            // no slash
  ['sea salt and freshly ground black pepper', 'sea salt and freshly ground black pepper'],
];
for (const [input, want] of slashCases) ok(`slash→parens: "${input}"`, formatIngredient(input) === want);

// And flowing through the full parser:
const slashed = `<html><head><script type="application/ld+json">
{"@type":"Recipe","name":"Almond Cake",
 "recipeIngredient":["150g/5½ blanched almonds","1/2 cup flour","2 eggs"],
 "recipeInstructions":[]}</script></head><body></body></html>`;
const rs = extractRecipe(slashed, 'https://example.com/cake');
ok('end-to-end: slashed ingredient parenthesised', rs.recipe.ingredients[0] === '150g (5½) blanched almonds');
ok('end-to-end: plain fraction untouched', rs.recipe.ingredients[1] === '1/2 cup flour');

/* ----------------------------------------------- (optional) live smoke test */

if (process.env.LIVE_URL) {
  console.log('\nFetching live page: ' + process.env.LIVE_URL);
  (async () => {
    try {
      const res = await fetch(process.env.LIVE_URL, {
        headers: { 'User-Agent': 'Mozilla/5.0 (clean-recipe-parser-test)' },
      });
      const html = await res.text();
      const out = extractRecipe(html, process.env.LIVE_URL);
      console.log('  source=' + out.source + '  name=' + (out.recipe ? out.recipe.name : '(none)') +
        '  ingredients=' + (out.recipe ? out.recipe.ingredients.length : 0));
    } catch (e) { console.log('  (live fetch skipped: ' + e.message + ')'); }
  })();
}

console.log('\nAll ' + passed + ' parser assertions passed.');
