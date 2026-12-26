const test = require('node:test');
const assert = require('node:assert');
const { parseRecipe, parseText, firstUrl, scale, classify, parseCaption, timers, duplicate, SORTS, quick } = require('../app/src/main/assets/recipe.js');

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


test('keeps to five courses', () => {
  assert.strictEqual(classify({ title: 'x', course: 'Soup' }).course, 'Main');
  assert.strictEqual(classify({ title: 'Greek salad' }).course, 'Side');
  assert.strictEqual(classify({ title: 'Lamb roast', ingredients: ['lamb'] }).course, 'Main');
});

test('finds timers in a step', () => {
  assert.deepStrictEqual(timers('Simmer 10-12 minutes, then bake 1 hour 30 minutes.').map(t => t.label), ['10 min', '1 hr 30 min']);
  assert.deepStrictEqual(timers('Beat 1 1/2 min, rest 30 seconds, chill 1½ hours').map(t => t.seconds), [90, 30, 5400]);
  assert.deepStrictEqual(timers('Heat to 180C and add 2 eggs'), []);
});

test('spots duplicates and sorts', () => {
  const saved = [{ id: '1', title: 'Pavlova Recipe', url: 'u' }];
  assert.ok(duplicate({ title: 'pavlova!' }, saved));
  assert.ok(duplicate({ title: 'Other', url: 'u' }, saved));
  assert.ok(!duplicate({ id: '1', title: 'Pavlova' }, saved));
  assert.ok(!duplicate({ title: 'Dal' }, saved));
  const list = [{ title: 'a', lastMade: '2026-01-01' }, { title: 'b' }];
  assert.deepStrictEqual(list.sort(SORTS.lately[1]).map(r => r.title), ['b', 'a']);
  assert.ok(quick({ minutes: 30 }) && !quick({ minutes: 0 }) && !quick({ minutes: 45 }));
});

test('only a picture of the dish itself is chosen', () => {
  const { choosePicture, pictureQuery } = require('../app/src/main/assets/recipe.js');
  const found = (...names) => JSON.stringify({ query: { pages: Object.fromEntries(names.map((title, i) =>
    [i, { title, index: i + 1, thumbnail: { source: 'https://upload.wikimedia.org/' + i + '.jpg' } }])) } });
  const at = i => 'https://upload.wikimedia.org/' + i + '.jpg';
  assert.strictEqual(pictureQuery("Mum's easy Pavlova recipe (sample)"), 'Pavlova');
  assert.strictEqual(choosePicture('Beef bolognese', found('Beef', 'Bolognese sauce')), at(1));
  assert.strictEqual(choosePicture('Fish tacos', found('Fish', 'Taco')), at(1));
  assert.strictEqual(choosePicture('Chicken stir-fry', found('Chicken', 'Stir frying')), at(1));
  assert.strictEqual(choosePicture('Lentil soup', found('Lentil', 'Lentil soup')), at(1));
  assert.strictEqual(choosePicture('Beef bolognese', found('Bologna', 'Beef Wellington')), '');
  assert.strictEqual(choosePicture('Pavlova', 'not json'), '');
});

test('pictures on the thumbnail server are accepted, and plain pasta is not', () => {
  const { choosePicture } = require('../app/src/main/assets/recipe.js');
  const found = (...names) => JSON.stringify({ query: { pages: Object.fromEntries(names.map((title, i) =>
    [i, { title, index: i + 1, thumbnail: { source: 'https://thumb.wikimedia.org/' + i + '.jpg?utm_source=x' } }])) } });
  const at = i => 'https://thumb.wikimedia.org/' + i + '.jpg?utm_source=x';
  assert.strictEqual(choosePicture('Butter chicken (sample)', found('Chicken tikka masala', 'Butter chicken')), at(1));
  assert.strictEqual(choosePicture('Fish tacos', found('Taco')), at(0));
  assert.strictEqual(choosePicture('Spaghetti Bolognese', found('Spaghetti', 'Bolognese sauce')), at(1));
});

test('recipe cards are read from a listing page', () => {
  const { parseCards } = require('../app/src/main/assets/recipe.js');
  const site = 'https://www.recipetineats.com/';
  const html = `<nav><a href="${site}category/soup-recipes/"><img src="${site}x.jpg" alt="Soups"></a></nav>
    <article><a class="entry-image-link" href="${site}pavlova-recipe/"><img src="data:image/gif;base64,AA" data-lazy-src="${site}pav.jpg?w=300" alt="Pav"></a>
    <h2 class="entry-title"><a class="entry-title-link" href="${site}pavlova-recipe/">Pavlova &#8211; the best</a></h2><a href="${site}pavlova-recipe/#comments">12</a></article>
    <article><h2><a href="${site}no-picture/">No picture</a></h2></article>`;
  assert.deepStrictEqual(parseCards(html), [
    { url: site + 'pavlova-recipe/', title: 'Pavlova – the best', image: site + 'pav.jpg?w=300' },
    { url: site + 'no-picture/', title: 'No picture', image: '' }]);
  assert.deepStrictEqual(parseCards(''), []);
});

test('recipe cards with the name inside the picture link are read', () => {
  const { parseCards } = require('../app/src/main/assets/recipe.js');
  const site = 'https://simplehomeedit.com/';
  const html = `<h2>Most loved</h2><a href="${site}recipe/beef-burgers/"><img src="${site}a.webp" alt="Close-up of burgers"><span>Beef Burgers</span> <span>GF</span></a>
    <a href="${site}recipe/soup/"><img src="${site}b.webp" alt="Soup"><h3>Lentil Soup</h3></a>
    <a href="${site}about/"><img src="${site}c.webp" alt="Me"></a><a href="https://elsewhere.com/recipe/x/"><img src="${site}d.webp" alt="Advert"></a>`;
  assert.deepStrictEqual(parseCards(html, site + 'recipes/'), [
    { url: site + 'recipe/beef-burgers/', title: 'Beef Burgers', image: site + 'a.webp' },
    { url: site + 'recipe/soup/', title: 'Lentil Soup', image: site + 'b.webp' }]);
});

test('US and imperial measures read as metric', () => {
  const { toMetric } = require('../app/src/main/assets/recipe.js');
  for (const [from, to] of [
    ['2 cups flour', '480 ml flour'], ['1 1/2 cups milk', '360 ml milk'], ['1-1/2 cups milk', '360 ml milk'], ['½ cup sugar', '120 ml sugar'],
    ['8 oz cream cheese', '225 g cream cheese'], ['2 lbs beef', '910 g beef'], ['3 lb lamb shoulder', '1.36 kg lamb shoulder'],
    ['4-6 ounces feta', '115-170 g feta'], ['8 fl oz stock', '240 ml stock'], ['1 stick butter', '115 g butter'], ['a 9-inch tin', 'a 23 cm tin'],
    ['Heat oven to 350°F.', 'Heat oven to 175°C.'], ['Preheat oven to 180C/350F.', 'Preheat oven to 180C/350F.'],
    ['1 lb (500g) mince', '1 lb (500g) mince'], ['2 tbsp oil', '2 tbsp oil'], ['1 dozen eggs', '1 dozen eggs'], ['2 cinnamon sticks', '2 cinnamon sticks']
  ]) assert.strictEqual(toMetric(from), to, from);
});

test('metric measures read as US', () => {
  const { toUS } = require('../app/src/main/assets/recipe.js');
  for (const [from, to] of [
    ['225 grams plain flour', '8 oz plain flour'], ['1 kg lamb', '2 1/4 lb lamb'], ['300 millilitres milk', '1 1/4 cups milk'],
    ['30 ml oil', '2 tbsp oil'], ['5 ml vanilla', '1 tsp vanilla'], ['2 g yeast', '2 g yeast'], ['Bake at 180°C.', 'Bake at 350°F.'],
    ['a 20 cm tin', 'a 7 7/8 inches tin'], ['180C/350F', '180C/350F'], ['1 lb (500g) mince', '1 lb (500g) mince'], ['2 large eggs', '2 large eggs']
  ]) assert.strictEqual(toUS(from), to, from);
});

test('writes short forms out for reading aloud', () => {
  assert.equal(require('../app/src/main/assets/recipe.js').spoken('2½ tsp baking powder'), '2 and a half teaspoons baking powder');
  assert.equal(require('../app/src/main/assets/recipe.js').spoken('½ cup milk'), 'half a cup milk');
  assert.equal(require('../app/src/main/assets/recipe.js').spoken('Bake 25-30 minutes at 180°C'), 'Bake 25 to 30 minutes at 180 degrees');
  assert.equal(require('../app/src/main/assets/recipe.js').spoken('200g flour, 250 ml milk'), '200 grams flour, 250 millilitres milk');
});

test('finds the method in a scan with no Method heading', () => {
  const r = parseCaption('Sticky Chilli Chicken with\nSesame Rice\nIngredients\n600g chicken thighs\n2 tbsp honey\nSalt and pepper\nHeat the oil in a large pan over\nmedium heat and add the chicken.\nStir in the honey and cook for\n5 minutes.');
  assert.strictEqual(r.title, 'Sticky Chilli Chicken with Sesame Rice');
  assert.deepStrictEqual(r.ingredients, ['600g chicken thighs', '2 tbsp honey', 'Salt and pepper']);
  assert.deepStrictEqual(r.steps, ['Heat the oil in a large pan over medium heat and add the chicken.', 'Stir in the honey and cook for 5 minutes.']);
});

test('keeps numbered steps from a scan together', () => {
  const r = parseCaption('Dal\n1 cup lentils\n2 cups water\n1 tsp salt\n1\nRinse the lentils well. Drain\nthem completely.\n2\nSimmer until soft and serve.');
  assert.deepStrictEqual(r.ingredients, ['1 cup lentils', '2 cups water', '1 tsp salt']);
  assert.deepStrictEqual(r.steps, ['Rinse the lentils well. Drain them completely.', 'Simmer until soft and serve.']);
});

test('reads a two column cookbook page by where the lines sit', () => {
  const { parseLayout } = require('../app/src/main/assets/recipe.js');
  const at = (x, y, t, h = 30, w = t.length * 9) => ({ t, x, y, w: Math.min(w, x < 600 ? 450 : 750), h });
  const page = [
    at(180, 200, 'Plum Chicken with', 80), at(180, 290, 'Ginger Rice', 70), at(180, 370, 'serves 4-6', 22),
    at(170, 480, '1 kg chicken thighs, bone in and'), at(200, 520, 'skin on'), at(168, 560, '2 tablespoons plum sauce'),
    at(166, 600, 'salt'), at(164, 640, '300 g rice'), at(134, 900, 'EAT WITH'), at(134, 940, 'A green salad'),
    at(690, 480, 'A short story about plums that goes on for a while.'),
    at(688, 620, '1 Season the chicken and leave it to rest for a'), at(688, 660, 'few minutes.'),
    at(686, 760, '2 Roast until golden, then serve with the rice'), at(686, 800, 'and the sauce.'),
    at(680, 900, 'DO AHEAD Marinate overnight.'), at(120, 1500, '96 SIMPLE SUPPERS', 24)
  ];
  const r = parseLayout(page);
  assert.strictEqual(r.title, 'Plum Chicken with Ginger Rice');
  assert.strictEqual(r.servings, '4-6');
  assert.deepStrictEqual(r.ingredients, ['1 kg chicken thighs, bone in and skin on', '2 tablespoons plum sauce', 'salt', '300 g rice']);
  assert.deepStrictEqual(r.steps, ['Season the chicken and leave it to rest for a few minutes.', 'Roast until golden, then serve with the rice and the sauce.']);
  assert.strictEqual(r.description, 'A short story about plums that goes on for a while. DO AHEAD Marinate overnight.');
  assert.strictEqual(parseLayout(page.filter(l => l.x < 600)), null);
});

test('reads a tilted page the same, with halves and quarters repaired', () => {
  const { parseLayout } = require('../app/src/main/assets/recipe.js');
  const tilt = 0.05;
  const at = (x, y, t, h = 30, w = t.length * 9) => ({ t, h, w: Math.min(w, x < 600 ? 450 : 750), a: tilt,
    x: Math.round(x * Math.cos(tilt) - y * Math.sin(tilt)), y: Math.round(y * Math.cos(tilt) + x * Math.sin(tilt)) });
  const page = [
    at(180, 200, 'Plum Chicken with', 80), at(180, 290, 'Ginger Rice', 70),
    at(690, 440, 'A long story about plums that goes on and on for a while.', 34),
    at(170, 480, '1.8 kg chicken thighs (bone in,'), at(170, 518, 'skin on)'), at(168, 560, '100 g light brown'), at(200, 598, 'sugar'),
    at(166, 640, '125 ml (4 fl oz/h cup) vinegar'), at(166, 680, '60 ml (2 f oz/ya cup) lime juice'), at(164, 720, 'h shallot, sliced'),
    at(688, 620, '1 Season the chicken and leave it to rest for a'), at(688, 660, 'few minutes.'),
    at(686, 760, '2 Roast until golden and serve.'), at(680, 850, 'DO AHEAD Marinate overnight.')
  ];
  const r = parseLayout(page);
  assert.strictEqual(r.title, 'Plum Chicken with Ginger Rice');
  assert.deepStrictEqual(r.ingredients, ['1.8 kg chicken thighs (bone in, skin on)', '100 g light brown sugar', '125 ml (4 fl oz/½ cup) vinegar',
    '60 ml (2 f oz/¼ cup) lime juice', '½ shallot, sliced']);
  assert.deepStrictEqual(r.steps, ['Season the chicken and leave it to rest for a few minutes.', 'Roast until golden and serve.']);
  assert.match(r.description, /^A long story/);
});

test('knows which recipes to marinate the day before', () => {
  const { marinates } = require('../app/src/main/assets/recipe.js');
  const steps = (...s) => ({ steps: s });
  assert.ok(marinates(steps('Coat the chicken in the marinade and refrigerate overnight.')));
  assert.ok(marinates(steps('Marinate for at least 4 hours.')));
  assert.ok(marinates({ description: 'DO AHEAD The chicken can be dry brined 1 day ahead.' }));
  assert.ok(!marinates(steps('Marinate for 30 minutes.', 'Roast for 1 hour.')));
  assert.ok(!marinates(steps('The sauce can be made a day ahead.')));
  assert.ok(!marinates({ ahead: 'no', steps: ['Marinate overnight.'] }));
  assert.ok(marinates({ ahead: 'yes', steps: [] }));
});
