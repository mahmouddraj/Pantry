const test = require('node:test');
const assert = require('node:assert');
const { week, addDays, eventsOn, busy, suggest } = require('../app/src/main/assets/plan.js');
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();

test('weeks start on Monday', () => {
  assert.deepStrictEqual([week('2026-12-27')[0], week('2026-12-28')[0], addDays('2026-12-31', 1)], ['2026-12-21', '2026-12-28', '2027-01-01']);
});

test('only evening commitments make a day busy', () => {
  assert.ok(busy([{ begin: at(28, 18), end: at(28, 19) }], '2026-12-28'));
  assert.ok(!busy([{ begin: at(28, 9), end: at(28, 17, 30) }], '2026-12-28'));
  assert.ok(!busy([{ begin: at(28, 18), end: at(28, 19), free: true }], '2026-12-28'));
  const holiday = [{ begin: Date.UTC(2026, 11, 28), end: Date.UTC(2026, 11, 29), allDay: true }];
  assert.deepStrictEqual([eventsOn(holiday, '2026-12-28').length, eventsOn(holiday, '2026-12-29').length], [1, 0]);
});

test('busy days get quick recipes and nothing repeats', () => {
  const recipes = [{ id: 'slow', minutes: 120, favourite: true, rating: 5 }, { id: 'fast', minutes: 20 }];
  const picks = suggest(['2026-12-28', '2026-12-29', '2026-12-30'], recipes, new Set(['2026-12-29']), [], [], '2026-12-25', () => 0);
  assert.deepStrictEqual(Object.entries(picks).map(([d, r]) => d.slice(8) + r.id).sort(), ['28slow', '29fast']);
});

test("repeats last week's dinner only when there is nothing else", () => {
  const one = (recipes, recent) => suggest(['2026-12-28'], recipes, new Set(), [], recent, '2026-12-25', () => 0)['2026-12-28'];
  assert.strictEqual(one([{ id: 'a', favourite: true }, { id: 'b' }], ['a']).id, 'b');
  assert.strictEqual(one([{ id: 'a' }], ['a']).id, 'a');
});

test('avoids the same protein two nights running', () => {
  const recipes = [{ id: 'a', type: 'Beef', favourite: true }, { id: 'b', type: 'Beef', favourite: true }, { id: 'c', type: 'Fish' }];
  const picks = suggest(['2026-12-28', '2026-12-29'], recipes, new Set(), [], [], '2026-12-25', () => 0, r => r.type, { '2026-12-27': 'Beef' });
  assert.deepStrictEqual([picks['2026-12-28'].id, picks['2026-12-29'].type], ['c', 'Beef']);
});

test('weeknights get quick meals and long cooks wait for the weekend', () => {
  const { suggest } = require('../app/src/main/assets/plan.js');
  const recipes = [['a', 210], ['b', 25], ['c', 40], ['d', 0]].map(([id, minutes]) => ({ id, minutes }));
  const days = ['2026-12-28', '2026-12-29', '2027-01-02', '2027-01-03'];
  for (const random of [() => 0, () => 0.99]) {
    const picks = suggest(days, recipes, new Set(), [], [], '2026-12-26', random, () => '', {}, new Set(days.slice(0, 2)));
    assert.deepStrictEqual([picks['2026-12-28'].id, picks['2026-12-29'].id], ['b', 'c']);
    assert.deepStrictEqual([picks['2027-01-02'].id, picks['2027-01-03'].id].sort(), ['a', 'd']);
  }
});
