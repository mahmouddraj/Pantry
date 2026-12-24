const test = require('node:test');
const assert = require('node:assert');
const { parseRecipe, firstUrl } = require('../app/src/main/assets/recipe.js');

const page = data => `<html><script type="application/ld+json">${JSON.stringify(data)}</script></html>`;

test('reads a recipe nested in @graph with sections', () => {
  const r = parseRecipe(page({ '@graph': [{ '@type': 'WebPage' }, {
    '@type': ['Recipe'], name: 'Mum&#39;s Dal', recipeYield: ['4', '4 serves'], totalTime: 'PT1H5M',
    recipeIngredient: ['1 cup lentils', '&frac12; tsp salt'],
    recipeInstructions: [{ '@type': 'HowToSection', itemListElement: [{ text: '<p>Rinse.</p>' }, { text: 'Simmer.' }] }]
  }] }), 'https://example.com/dal');
  assert.deepStrictEqual(r, {
    title: "Mum's Dal", servings: '4', minutes: 65, ingredients: ['1 cup lentils', '½ tsp salt'],
    steps: ['Rinse.', 'Simmer.'], url: 'https://example.com/dal'
  });
});

test('adds prep and cook time and splits string instructions', () => {
  const r = parseRecipe(page({ '@type': 'Recipe', name: 'Toast', prepTime: 'PT5M', cookTime: 'PT3M', recipeInstructions: 'Slice.\nToast.' }));
  assert.strictEqual(r.minutes, 8);
  assert.deepStrictEqual(r.steps, ['Slice.', 'Toast.']);
});

test('skips broken JSON and returns null with no recipe', () => {
  assert.strictEqual(parseRecipe('<script type="application/ld+json">{oops</script>'), null);
});

test('finds the link inside shared text', () => {
  assert.strictEqual(firstUrl('Try this https://example.com/a?b=1 yum'), 'https://example.com/a?b=1');
});
