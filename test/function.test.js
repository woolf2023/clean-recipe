// End-to-end test of the serverless handler (no Vercel required).
// We fake Vercel's (req, res) signature and call the real handler against a live URL.
// Run: node test/function.test.js   (needs network egress)
const handler = require('../api/recipe');

function makeRes() {
  const headers = {};
  const state = { status: null, body: null };
  const res = {
    setHeader(k, v) { headers[k] = v; return this; },
    status(s) { state.status = s; return this; },
    json(b) { state.body = b; return this; },
    end() { return this; },
  };
  return { res, state, headers };
}

const URLS = [
  'https://www.bbcgoodfood.com/recipes/ultimate-spaghetti-carbonara-recipe',
  'not-a-url',
  'https://localhost/',          // SSRF guard
];

(async () => {
  let failures = 0;
  for (const url of URLS) {
    const { res, state, headers } = makeRes();
    const req = { method: 'GET', query: { url } };
    await handler(req, res);
    const b = state.body || {};
    console.log(`\n• ${url}`);
    console.log(`  status=${state.status}  cors=${headers['Access-Control-Allow-Origin'] || '(none)'}`);
    if (b.ok) {
      const r = b.recipe;
      const checks = [
        ['name present', !!r.name],
        ['ingredients array > 0', Array.isArray(r.ingredients) && r.ingredients.length > 0],
        ['instructions array > 0', Array.isArray(r.instructions) && r.instructions.length > 0],
        ['host set', !!b.host],
      ];
      checks.forEach(([n, ok]) => console.log(`  ${ok ? '✓' : '✗'} ${n}`));
      if (!checks.every(([, ok]) => ok)) failures++;
      console.log(`  → "${r.name}"  (${r.ingredients.length} ingredients, ${r.instructions.length} steps)`);
    } else {
      console.log(`  message: ${b.error || '(none)'}`);
      // Graceful = no thrown exception and a friendly message returned to the user.
      // (status may be 4xx or 5xx; what matters is the app didn't crash and explained it.)
      if (!b.error) failures++;
      // SSRF guard should reject localhost with a 400.
      if (/localhost|127\./.test(url) && state.status !== 400) failures++;
    }
  }
  console.log(`\n${failures ? failures + ' check(s) failed.' : 'All function checks passed.'}`);
  process.exit(failures ? 1 : 0);
})();
