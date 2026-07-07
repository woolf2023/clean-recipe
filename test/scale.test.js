// Tests for ingredient scaling. Run: node test/scale.test.js
const assert = require('assert');
const { scaleIngredient, parseQty, formatQty } = require('../scale.js');

let passed = 0;
const ok = (name, cond) => { assert.ok(cond, name); passed++; console.log('  ✓ ' + name); };
const eq = (input, factor, want) => {
  const got = scaleIngredient(input, factor);
  assert.strictEqual(got, want, `\n  scale(${JSON.stringify(input)}, ${factor})\n    = ${JSON.stringify(got)}\n    want ${JSON.stringify(want)}`);
  passed++; console.log(`  ✓ ${JSON.stringify(input)} ×${factor} → ${JSON.stringify(got)}`);
};

console.log('— parse / format helpers —');
ok('parseQty 1 1/2', parseQty('1 1/2') === 1.5);
ok('parseQty 1½', parseQty('1½') === 1.5);
ok('parseQty 1/2', parseQty('1/2') === 0.5);
ok('parseQty ½', parseQty('½') === 0.5);
ok('parseQty 1.5', parseQty('1.5') === 1.5);
ok('parseQty 150', parseQty('150') === 150);
ok('formatQty 3', formatQty(3) === '3');
ok('formatQty 1.5', formatQty(1.5) === '1½');
ok('formatQty 0.75', formatQty(0.75) === '¾');
ok('formatQty 2.25', formatQty(2.25) === '2¼');
ok('formatQty 0.5', formatQty(0.5) === '½');

console.log('\n— doubling —');
eq('150g blanched almonds', 2, '300g blanched almonds');
eq('2 large eggs', 2, '4 large eggs');
eq('1 tsp fine salt', 2, '2 tsp fine salt');
eq('1/2 cup caster sugar', 2, '1 cup caster sugar');
eq('1 1/2 cups plain flour', 2, '3 cups plain flour');
eq('1½ tsp vanilla extract', 2, '3 tsp vanilla extract');
eq('½ tsp vanilla extract', 2, '1 tsp vanilla extract');
eq('100ml whole milk', 2, '200ml whole milk');
eq('2-3 garlic cloves', 2, '4-6 garlic cloves');
eq('400g tin chopped tomatoes', 2, '800g tin chopped tomatoes');
eq('100g butter, plus 2 tbsp olive oil', 2, '200g butter, plus 4 tbsp olive oil');
eq('200g (7oz) caster sugar', 2, '400g (7oz) caster sugar');   // paren (alt unit / can size) left alone

console.log('\n— tripling / quadrupling —');
eq('2 large eggs', 3, '6 large eggs');
eq('1 tbsp olive oil', 4, '4 tbsp olive oil');
eq('2-3 garlic cloves', 3, '6-9 garlic cloves');

console.log('\n— halving —');
eq('150g blanched almonds', 0.5, '75g blanched almonds');
eq('3 large eggs', 0.5, '1½ large eggs');
eq('1 tsp fine salt', 0.5, '½ tsp fine salt');
eq('2 cups plain flour', 0.5, '1 cups plain flour');   // grammar (cup/cups) intentionally left as-is
eq('100g butter, plus 2 tbsp olive oil', 0.5, '50g butter, plus 1 tbsp olive oil');

console.log('\n— left untouched (no quantity to scale) —');
eq('28-day aged sirloin', 2, '28-day aged sirloin');
eq('2% milk', 2, '2% milk');
eq('sea salt and freshly ground black pepper', 2, 'sea salt and freshly ground black pepper');
eq('a pinch of salt', 2, 'a pinch of salt');
eq('1 (400g) can chickpeas', 2, '2 (400g) can chickpeas');     // count scales, can size doesn't
eq('9-inch springform tin', 2, '9-inch springform tin');       // pan size, hyphenated

console.log(`\nAll ${passed} scaler assertions passed.`);
