const test = require('node:test');
const assert = require('node:assert');
const { parseRecipe, parseText, firstUrl, scale, classify, social, preview, parseCaption, tiktokCaption } = require('../app/src/main/assets/recipe.js');

const page = data => `<html><script type="application/ld+json">${JSON.stringify(data)}</script></html>`;

test('reads a recipe nested in @graph with sections', () => {
  const r = parseRecipe(page({ '@graph': [{ '@type': 'WebPage' }, {
    '@type': ['Recipe'], name: 'Mum&#39;s Dal', recipeYield: ['4', '4 serves'], totalTime: 'PT1H5M',
    recipeIngredient: ['1 cup lentils', '&frac12; tsp salt'],
    recipeInstructions: [{ '@type': 'HowToSection', itemListElement: [{ text: '<p>Rinse.</p>' }, { text: 'Simmer.' }] }]
  }] }), 'https://example.com/dal');
  assert.deepStrictEqual(r, {
    title: "Mum's Dal", description: '', servings: '4', minutes: 65, ingredients: ['1 cup lentils', '½ tsp salt'],
    steps: ['Rinse.', 'Simmer.'], url: 'https://example.com/dal',
    image: '', category: '', courseText: '', cuisineText: '', prep: 0, cook: 0, nutrition: []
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

test('falls back to headings when a page has no recipe data', () => {
  const r = parseRecipe('<nav><li>Ingredients</li></nav><h1>Mansaf</h1><h2>Ingredients:</h2><ul>\n<li>1kg <b>lamb</b></li></ul><h2>Method</h2><p>Boil the\nlamb.</p><h3>Notes</h3><p>x</p>', 'u');
  assert.deepStrictEqual([r.title, r.ingredients, r.steps], ['Mansaf', ['1kg lamb'], ['Boil the lamb.']]);
});

test('reads pasted text, and gives up without headings', () => {
  const r = parseText('Dal\n\nIngredients (serves 4)\n• 1 cup lentils\nInstructions\nSimmer.');
  assert.deepStrictEqual([r.title, r.ingredients, r.steps], ['Dal', ['1 cup lentils'], ['Simmer.']]);
  assert.strictEqual(parseText('just some words'), null);
});

test('prefers the recipe card and drops notes from ingredients', () => {
  const r = parseText('Ingredients\nlamb\nNotes from Rouba\nbuy bones\nMethod\nlong story\nRecipe card\nIngredients\nlamb\nrice\nMethod\nCook.');
  assert.deepStrictEqual([r.ingredients, r.steps], [['lamb', 'rice'], ['Cook.']]);
  const s = parseText('Ingredients\nlamb\nNotes from Rouba\nbuy bones\nMethod\nCook.');
  assert.deepStrictEqual(s.ingredients, ['lamb']);
});

test('fills lists the recipe data leaves out from the page', () => {
  const html = page({ '@type': 'Recipe', name: 'Mansaf', recipeYield: '6-8', totalTime: 'PT3H30M' }) +
    '<h2>Ingredients</h2><ul><li>lamb</li></ul><h2>Method</h2><p>Boil.</p><h2>A Few Things</h2><p>x</p>';
  const r = parseRecipe(html);
  assert.deepStrictEqual([r.title, r.minutes, r.ingredients, r.steps], ['Mansaf', 210, ['lamb'], ['Boil.']]);
});

test('reads ingredients given as objects or groups', () => {
  const r = parseRecipe(page({ '@type': 'Recipe', name: 'x', recipeIngredient: [[{ name: 'lamb' }], { text: 'rice' }] }));
  assert.deepStrictEqual(r.ingredients, ['lamb', 'rice']);
});

test('reads photo, category, times and nutrition', () => {
  const r = parseRecipe(page({ '@type': 'Recipe', name: 'Pancakes', image: [{ url: 'https://example.com/p.jpg' }],
    recipeCategory: 'Breakfast, Brunch', recipeCuisine: ['Norwegian'], prepTime: 'PT30M', cookTime: 'PT30M',
    recipeIngredient: ['2 eggs'], recipeInstructions: ['Beat.'], nutrition: { calories: '150.6', fatContent: '4.7' } }));
  assert.deepStrictEqual([r.image, r.category, r.prep, r.cook, r.nutrition],
    ['https://example.com/p.jpg', 'Breakfast, Brunch, Norwegian', 30, 30, [['Calories', '150.6'], ['Total Fat', '4.7 g']]]);
});

test('scales ingredient amounts', () => {
  assert.deepStrictEqual(scale('1 1/4 cups white flour', 2), ['2 1/2 cups', ' white flour']);
  assert.deepStrictEqual(scale('½ tsp salt', 1), ['½ tsp', ' salt']);
  assert.deepStrictEqual(scale('1½kg lamb', 2), ['3kg', ' lamb']);
  assert.deepStrictEqual(scale('2-3 large onions', 2), ['4-6', ' large onions']);
  assert.deepStrictEqual(scale('Salt to taste', 2), ['', 'Salt to taste']);
});

test('shows awkward scaled amounts as kitchen fractions', () => {
  assert.strictEqual(scale('3 cups milk', 9 / 8)[0], '3 3/8 cups');
  assert.strictEqual(scale('250 g flour', 9 / 8)[0], '281 g');
});

test('works out course, cuisine and type', () => {
  assert.deepStrictEqual(classify({ title: 'Lebanese Lamb Mansaf', ingredients: ['lamb shoulder', 'chicken stock'], courseText: 'Main Course' }),
    { course: 'Main', cuisine: 'Lebanese', type: 'Lamb' });
  assert.deepStrictEqual(classify({ title: 'Norwegian Thin Pancakes', ingredients: ['2 eggs'], category: 'Breakfast, Brunch' }),
    { course: 'Breakfast', cuisine: 'Norwegian', type: 'Vegetarian' });
  assert.strictEqual(classify({ title: 'Risotto', ingredients: ['chicken stock', 'rice'] }).type, '');
  assert.strictEqual(classify({ title: 'Fried rice', ingredients: ['bacon'], type: 'Other' }).type, 'Other');
});

test('recognises social links without being fooled', () => {
  assert.strictEqual(social('https://vt.tiktok.com/abc/'), 'tiktok');
  assert.strictEqual(social('https://www.instagram.com/reel/x/'), 'instagram');
  assert.strictEqual(social('https://instagram.com.evil.example/x'), '');
});

test('reads a recipe from a caption', () => {
  const p = preview('<meta property="og:description" content="5 likes - cook on 1 May: &quot;Garlic pasta&#xa;Ingredients:&#xa;- 200g pasta&#xa;- 2 garlic&#xa;1. Boil.&#xa;2. Toss. #pasta #yum&quot;." />');
  const r = parseCaption(p.caption, 'u');
  assert.deepStrictEqual([r.title, r.ingredients, r.steps], ['Garlic pasta', ['200g pasta', '2 garlic'], ['Boil.', 'Toss.']]);
  assert.strictEqual(parseCaption('so good #food'), null);
});

test('reads the right TikTok caption from page data', () => {
  const html = '{"id":"9","desc":"other"},{"id":"7","desc":"Dal \\"easy\\"\\nIngredients"}';
  assert.strictEqual(tiktokCaption(html, '7'), 'Dal "easy"\nIngredients');
  assert.strictEqual(tiktokCaption(html, '8'), '');
});

test('reads a caption with no Ingredients or Method headings', () => {
  const r = parseCaption('4 instant noodle cakes\nMONGOLIAN BEEF SAUCE - Mix:\n2 tbsp dark soy sauce\n3 tbsp hoisin sauce\nFOR COOKING:\n500g/ 1 lb beef mince\n\n1. Heat oil.\n2. Add noodles. #noodles');
  assert.strictEqual(r.title, '');
  assert.deepStrictEqual(r.ingredients, ['4 instant noodle cakes', 'MONGOLIAN BEEF SAUCE - Mix:', '2 tbsp dark soy sauce', '3 tbsp hoisin sauce', 'FOR COOKING:', '500g/ 1 lb beef mince']);
  assert.deepStrictEqual(r.steps, ['Heat oil.', 'Add noodles.']);
  assert.strictEqual(parseCaption('We visited 3 cafes\n2 were great'), null);
});

test('splits captions on any kind of line break', () => {
  const r = parseCaption('Dal\u2028Ingredients\r1 cup lentils<br>Method\u2029Simmer.');
  assert.deepStrictEqual([r.ingredients, r.steps], [['1 cup lentils'], ['Simmer.']]);
});

test('rebuilds a real TikTok caption that arrives as one line', () => {
  const r = parseCaption("🌟NEW!🌟 This One-pan Mongolian Beef just landed on my website! The noodles get cooked in the same pan as everything else rather than boiling or soaking them separately, so it makes this an extra fast dinner with the bonus of less washing up - win! It tastes like your favourite Mongolian Lamb, except we’re using it for noodles. And heres’ a good amount of broccoli too so it’s a complete meal in one pan. See recipe below! - N x ❤️ ONE PAN MONGOLIAN BEEF NOODLES with broccoli   4 instant noodle cakes^ (aka 2 minute noodles, instant ramen noodles), UNCOOKED MONGOLIAN BEEF SAUCE - Mix: 2 tbsp dark soy sauce* 3 tbsp hoisin sauce 2 tbsp mirin** 1/4 tsp Chinese Five Spice Powder 2 tsp sesame oil FOR COOKING: 2 tbsp oil – anything plain flavoured (eg canola, vegetable, peanut) 2 garlic cloves, finely minced 1 onion, halved then sliced 500g/ 1 lb beef mince (ground beef) 5 cups broccoli florets, cut small 2 1/4 cups water   1. Heat oil in a large deep pan over high heat (30cm/12”, or use a large pot). Cook onion and garlic 30 seconds. Add beef and cook, breaking it up as you go, until you no longer see raw beef. Add sauce and stir well until all the beef is coated. Add broccoli and stir just to coat in the sauce. 2. Add water, stir, and let it come up to a simmer. Break noodle cakes in half along the direction of the noodles then squidge into the sauce and beef. Leave 30 seconds, then turn. Leave another 30 seconds then start untangling the noodles, and continue tossing until all the noodles are soft. #noodles");
  assert.strictEqual(r.title, 'One Pan Mongolian Beef Noodles with broccoli');
  assert.deepStrictEqual(r.ingredients, [
    '4 instant noodle cakes^ (aka 2 minute noodles, instant ramen noodles), UNCOOKED', 'MONGOLIAN BEEF SAUCE - Mix:',
    '2 tbsp dark soy sauce*', '3 tbsp hoisin sauce', '2 tbsp mirin**', '1/4 tsp Chinese Five Spice Powder', '2 tsp sesame oil',
    'FOR COOKING:', '2 tbsp oil – anything plain flavoured (eg canola, vegetable, peanut)', '2 garlic cloves, finely minced',
    '1 onion, halved then sliced', '500g/ 1 lb beef mince (ground beef)', '5 cups broccoli florets, cut small', '2 1/4 cups water']);
  assert.strictEqual(r.steps.length, 2);
  assert.ok(r.steps[0].startsWith('Heat oil') && r.steps[1].startsWith('Add water'));
});

test('copes with stray line breaks in a run-together caption', () => {
  const intro = 'A crack free Aussie Pav that is so structurally sound you can pick it up. Comment RECIPE or see below. - N x ❤️ PAVLOVA!   ';
  const list = '160 ml (160g / 2/3 cup) egg whites – 5 to 6 large eggs 270g (1 1/3 cups) caster sugar 1 tsp white vinegar WHIPPED CREAM: 2 cups thickened cream 2 tbsp white sugar';
  const method = '    1. Preheat oven to 180C/350F (160C fan). 2. Beat egg whites for a long while until the mixture is glossy and there are no sugar grains left, then keep going for another minute or so to be sure.';
  for (const text of [intro + list + method + '\nEnjoy', intro + list.replace('WHIPPED', '\nWHIPPED') + method]) {
    const r = parseCaption(text);
    assert.strictEqual(r.title, 'Pavlova');
    assert.strictEqual(r.ingredients.length, 6);
    assert.strictEqual(r.ingredients[0], '160 ml (160g / 2/3 cup) egg whites – 5 to 6 large eggs');
    assert.ok(r.steps[0].startsWith('Preheat'));
  }
});
