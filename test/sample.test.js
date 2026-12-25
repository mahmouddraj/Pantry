const test = require('node:test');
const assert = require('node:assert');
const { make, isSample } = require('../app/src/main/assets/sample.js');
const { addDays } = require('../app/src/main/assets/plan.js');

test('every sample entry can be found and removed again', () => {
  const { recipes, records } = make('2026-12-25', addDays);
  const all = [...recipes, ...records];
  assert.ok(all.every(r => isSample(r) && Array.isArray(r.ingredients) && typeof r.title === 'string'));
  assert.strictEqual(new Set(all.map(r => r.id)).size, all.length);
  assert.ok(!isSample({ id: 'meal-1', recipeId: '' }));
});
