// Made-up entries for trying the whole flow. Every id starts with "sample-".
(function (root) {
  function make(today, addDays) {
    const recipe = (n, title, type, minutes, ingredients, steps) => ({
      id: 'sample-r' + n, title: title + ' (sample)', course: 'Main', type, minutes, servings: '4', url: '', ingredients, steps
    });
    const recipes = [
      recipe(1, 'Chicken stir-fry', 'Chicken', 20, ['600g chicken thighs', '2 capsicums', '1 broccoli', '3 tbsp soy sauce', '2 cups rice'],
        ['Cook the rice for 12 minutes.', 'Fry the chicken for 6 minutes, then add the vegetables and sauce.']),
      recipe(2, 'Beef bolognese', 'Beef', 45, ['500g beef mince', '1 onion', '2 cloves garlic', '400g can tomatoes', '500g spaghetti'],
        ['Brown the mince with the onion and garlic.', 'Add the tomatoes and simmer for 30 minutes.']),
      recipe(3, 'Butter chicken', 'Chicken', 40, ['700g chicken thighs', '1 cup cream', '2 tbsp butter', '1 jar butter chicken paste', '2 cups rice'],
        ['Fry the chicken, add the paste and cream, and simmer for 20 minutes.']),
      recipe(4, 'Fish tacos', 'Seafood', 25, ['500g white fish fillets', '8 tortillas', '1 lettuce', '2 tomatoes', '1 lime'],
        ['Fry the fish for 4 minutes each side.', 'Fill the tortillas.']),
      recipe(5, 'Lentil soup', 'Vegetarian', 35, ['1 cup red lentils', '1 onion', '2 carrots', '1 tsp cumin', '1 l vegetable stock'],
        ['Simmer everything for 25 minutes.'])
    ];
    const record = (id, of, fields) => ({ id: 'sample-' + id, kind: 'meal', of, title: '', ingredients: [], steps: [], ...fields });
    const meal = (id, day, fields) => record(id, undefined, { date: addDays(today, day), recipeId: '', servings: 0, ...fields });
    const made = (n, servings) => ({ recipeId: recipes[n].id, title: recipes[n].title, servings });
    const fromFreezer = (id, title) => ({ title: 'From freezer: ' + title, freezerId: 'sample-' + id });
    const frozen = (id, title, portions, freezer, age, ready) =>
      record(id, 'frozen', { title, portions, freezer, ready, frozen: addDays(today, -age) });

    const records = [
      record('freezer', 'freezer', { title: 'Garage (sample)', added: Date.now() }),
      frozen('f1', 'Bolognese (sample)', 4, 'freezer-main', 14, true),
      frozen('f2', 'Butter chicken (sample)', 3, 'sample-freezer', 7, true),
      frozen('f3', 'Lentil soup (sample)', 2, 'sample-freezer', 120, true),
      frozen('f4', 'Peas (sample)', 1, 'freezer-main', 30, false),
      meal('m1', -1, fromFreezer('f1', 'Bolognese (sample)')),
      meal('m2', 0, { ...made(0, 4), double: true }),
      meal('m3', 1, { title: 'Leftovers: ' + recipes[0].title, leftoverOf: 'sample-m2', lunch: true }),
      meal('m4', 1, fromFreezer('f2', 'Butter chicken (sample)')),
      meal('m5', 2, made(3, 4)),
      record('i1', 'item', { title: 'Coffee (sample)', done: false }),
      record('i2', 'item', { title: 'Dishwasher tablets (sample)', done: false })
    ];
    // Ordinary meals have no "of" at all.
    for (const r of records) if (!r.of) delete r.of;
    return { recipes, records };
  }

  const isSample = r => [r.id, r.recipeId, r.leftoverOf, r.freezerId].some(v => String(v || '').startsWith('sample-'));

  const api = { make, isSample };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Sample = api;
})(this);
