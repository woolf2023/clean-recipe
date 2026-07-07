// Ingredient quantity scaling. Pure functions shared by the browser (exposed as
// window.scaleIngredient) and by Node tests (module.exports).
//
// Scales the leading quantity of an ingredient — and any later <qty><unit> pairs —
// by a factor (½, 1, 2, 3, 4). Leaves words alone: "28-day aged", "2% milk",
// "a pinch of salt", and amounts in parentheses (can sizes etc.) are untouched.
(function (root) {
  'use strict';

  const FRAC = { '½': 1 / 2, '¼': 1 / 4, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8 };
  const GLYPHS = '½¼¾⅓⅔⅛⅜⅝⅞';

  // One quantity token, most-specific first so fractions win over bare integers:
  //   "1 1/2" (mixed), "1½" (mixed unicode), "1/2", "½", "1.5", "150"
  const QTY = String.raw`(?:\d+(?:\.\d+)?\s?\d+\/\d+|\d+\s?[` + GLYPHS + String.raw`]|\d+\/\d+|[` + GLYPHS + String.raw`]|\d+(?:\.\d+)?)`;
  const UNIT = String.raw`(?:fl\s?oz|tablespoons?|teaspoons?|tbsp|tbs|tsp|cups?|cloves?|sprigs?|sticks?|cans?|tins?|packets?|pkts?|bunches?|slices?|sheets?|strips?|k?g|mg|cl|ml|lbs?|oz|cm|mm|inch(?:es)?)`;

  function parseQty(s) {
    s = String(s).trim();
    if (FRAC[s] !== undefined) return FRAC[s];
    let m;
    if ((m = s.match(/^(\d+(?:\.\d+)?)\s?([½¼¾⅓⅔⅛⅜⅝⅞])$/))) return parseFloat(m[1]) + FRAC[m[2]];   // 1½
    if ((m = s.match(/^(\d+(?:\.\d+)?)\s+(\d+)\/(\d+)$/))) return parseFloat(m[1]) + (+m[2]) / (+m[3]); // 1 1/2
    if ((m = s.match(/^(\d+)\/(\d+)$/))) return (+m[1]) / (+m[2]);                                     // 1/2
    if ((m = s.match(/^(\d+(?:\.\d+)?)$/))) return parseFloat(m[1]);                                   // 150 / 1.5
    return null;
  }

  function formatQty(v) {
    if (v == null || !isFinite(v)) return '';
    v = Math.round(v * 1e9) / 1e9;
    const ri = Math.round(v);
    if (Math.abs(v - ri) < 1e-9) return String(ri);
    const whole = Math.floor(v);
    const rem = v - whole;
    const fracs = [['½', 1 / 2], ['⅓', 1 / 3], ['⅔', 2 / 3], ['¼', 1 / 4], ['¾', 3 / 4], ['⅛', 1 / 8], ['⅜', 3 / 8], ['⅝', 5 / 8], ['⅞', 7 / 8]];
    for (const [g, f] of fracs) if (Math.abs(rem - f) < 0.02) return (whole > 0 ? whole : '') + g;
    return String(Math.round(v * 100) / 100);
  }

  function scaleOne(q, factor) {
    const n = parseQty(q);
    return n == null ? q : formatQty(n * factor);
  }

  function scalePairs(text, factor) {
    // Scale <qty><unit> pairs, but never inside parentheses (can/net sizes stay put).
    const pairRe = new RegExp('(' + QTY + ')(\\s*' + UNIT + '\\b)', 'g');
    return text.split(/(\([^)]*\))/).map((chunk) =>
      chunk.startsWith('(') ? chunk : chunk.replace(pairRe, (m, q, u) => scaleOne(q, factor) + u)
    ).join('');
  }

  function scaleIngredient(text, factor) {
    if (factor === 1 || text == null) return text;
    text = String(text);
    // 1) Leading quantity, optionally a range "2–3", then an optional unit.
    const leadRe = new RegExp('^(' + QTY + ')(?:\\s*([-–])\\s*(' + QTY + '))?(\\s*' + UNIT + '\\b)?');
    const lm = text.match(leadRe);
    let head = '';
    let rest = text;
    if (lm) {
      const q1 = lm[1], sep = lm[2], q2 = lm[3], unitAndSpace = lm[4];
      const badNext = text.slice(q1.length).match(/^\s*[-–%]/); // "28-day", "2% milk"
      if ((sep || unitAndSpace) || !badNext) {
        head = scaleOne(q1, factor) + (sep ? sep + scaleOne(q2, factor) : '') + (unitAndSpace || '');
        rest = text.slice(lm[0].length);
      }
    }
    return head + scalePairs(rest, factor);
  }

  root.scaleIngredient = scaleIngredient;
  root.parseQty = parseQty;
  root.formatQty = formatQty;
  if (typeof module !== 'undefined' && module.exports) module.exports = { scaleIngredient, parseQty, formatQty };
})(typeof window !== 'undefined' ? window : this);
