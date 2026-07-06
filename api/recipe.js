// Vercel serverless function: GET /api/recipe?url=<recipe-url>
// Fetches the page server-side (avoids browser CORS), parses out the recipe, returns clean JSON.
// No API key, no AI — pure parsing. CORS is open since this is a public read-only endpoint.

const { extractRecipe } = require('../lib/parse');

const FETCH_TIMEOUT_MS = 9000;
const MAX_HTML_BYTES = 5_000_000;

module.exports = async (req, res) => {
  // CORS — allow the static site (and anyone) to call us.
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Vary', 'Origin');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed. Use GET.' });

  // Validate input.
  const raw = (req.query.url || '').trim();
  if (!raw) return send(res, 400, { error: 'Missing "url". Try /api/recipe?url=<recipe-url>' });

  let target;
  try {
    target = new URL(raw.startsWith('http') ? raw : 'https://' + raw);
  } catch {
    return send(res, 400, { error: "That doesn't look like a valid web address." });
  }
  if (!/^https?:$/.test(target.protocol)) return send(res, 400, { error: 'Only http and https links are supported.' });
  if (isDisallowedHost(target.hostname)) return send(res, 400, { error: 'That host is not allowed.' });

  // Fetch the page looking like a regular browser.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let page;
  try {
    page = await fetch(target.href, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; RecipeCleaner/1.0; +https://github.com/woolf2023/clean-recipe)',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
  } catch {
    clearTimeout(timer);
    return send(res, 502, { error: "Couldn't reach that site — it may be down or blocking automated requests." });
  }
  clearTimeout(timer);

  if (!page.ok) {
    return send(res, 502, {
      error: `The recipe site answered with status ${page.status}. It may be blocking automated requests or require an account.`,
    });
  }

  let html = '';
  try {
    html = await page.text();
  } catch {
    return send(res, 502, { error: 'Could not read the page contents.' });
  }
  if (html.length > MAX_HTML_BYTES) html = html.slice(0, MAX_HTML_BYTES); // cap memory

  const result = extractRecipe(html, target.href);

  if (!result.ok) {
    return send(res, 200, {
      ok: false,
      source: 'none',
      title: result.title,
      host: result.host,
      url: target.href,
      error: "Couldn't find a structured recipe on this page. Some sites hide recipes behind JavaScript or a paywall.",
    });
  }

  return send(res, 200, {
    ok: true,
    source: result.source,
    host: result.host,
    url: target.href,
    recipe: result.recipe,
  });
};

function send(res, status, body) {
  // Recipes change rarely — cache at the edge to make repeat views instant.
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=86400');
  res.status(status).json(body);
}

// Basic SSRF guard: reject loopback, private, link-local, and cloud-metadata hosts.
function isDisallowedHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h === '0.0.0.0') return true;

  const ip = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ip) {
    const [a, b] = [+ip[1], +ip[2]];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true; // multicast / reserved
  }

  if (h.includes(':')) {
    // IPv6 literals: block loopback, unspecified, link-local, unique-local.
    if (h === '::1' || h === '::') return true;
    if (h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
  }
  return false;
}
