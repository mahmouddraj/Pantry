const test = require('node:test');
const assert = require('node:assert');
const { parse, build } = require('../app/src/main/assets/shopping.js');
const { isDinner } = require('../app/src/main/assets/recipe.js');

test('reads ingredient lines', () => {
  const read = line => { const p = parse(line); return [p.quantity, p.unit, p.key]; };
  assert.deepStrictEqual(read('1.5 kg lamb shoulder, diced'), [1500, 'g', 'lamb shoulder']);
  assert.deepStrictEqual(read('2 large brown onions, finely chopped'), [2, '', 'brown onion']);
  assert.deepStrictEqual(read('2-3 cloves garlic (minced)'), [3, 'clove', 'garlic']);
  assert.deepStrictEqual(read('1 x 400g can tomatoes'), [1, 'can', 'tomato']);
  assert.deepStrictEqual(read('Juice of 1 lemon'), [1, '', 'lemon']);
  assert.deepStrictEqual(read('250g/8oz butter, softened'), [250, 'g', 'butter']);
  assert.deepStrictEqual(read('Salt and pepper, to taste'), [0, '', 'salt and pepper']);
  assert.strictEqual(parse('For the sauce:'), null);
});

test('adds up across meals, scaled to servings, grouped by aisle', () => {
  const recipes = [{ id: 'a', title: 'A', servings: '4', ingredients: ['2 onions', '500 g beef mince', '1 cup chicken stock'] },
    { id: 'b', title: 'B', servings: '2', ingredients: ['1 onion', '1 kg beef mince', '1 cup water'] }];
  const list = build([{ recipeId: 'a', servings: 8 }, { recipeId: 'b', servings: 2 }, { recipeId: '' }], recipes);
  assert.deepStrictEqual(list.map(i => [i.aisle, i.name, i.amount]), [
    ['Fruit & veg', 'onions', '5'], ['Meat & seafood', 'beef mince', '2 kg'], ['Pantry', 'chicken stock', '2 cups']]);
});

test('untagged vegetarian meals can be dinner', () => {
  const lines = ['lentils', 'onion', 'cumin', 'rice', 'oil'];
  assert.ok(isDinner({ title: 'Mujadara', ingredients: lines }));
  assert.ok(!isDinner({ title: 'Hummus', ingredients: ['chickpeas', 'tahini'] }));
  assert.ok(!isDinner({ title: 'Lentil cake', ingredients: lines }));
});

test('a double batch buys twice as much', () => {
  const recipes = [{ id: 'a', title: 'A', servings: '', ingredients: ['500 g beef mince'] }];
  assert.strictEqual(build([{ recipeId: 'a', servings: 0, double: true }], recipes)[0].amount, '1 kg');
});

test('plurals and aisles for counted vegetables', () => {
  const list = build([{ recipeId: 'a' }], [{ id: 'a', title: 'A', ingredients: ['1 onion', '1 onion', '2 capsicums'] }]);
  assert.deepStrictEqual(list.map(i => [i.aisle, i.name]), [['Fruit & veg', 'capsicums'], ['Fruit & veg', 'onions']]);
});
