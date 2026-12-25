// Turns the planned meals' ingredients into one shopping list.
(function (root) {
  const Recipe = root.Recipe || require('./recipe.js');

  const UNITS = [['kg', /^(kilograms?|kg)$/, 'g', 1000], ['g', /^(grams?|g)$/, 'g', 1], ['l', /^(litres?|liters?|l)$/, 'ml', 1000],
    ['ml', /^(millilitres?|milliliters?|ml)$/, 'ml', 1], ['tbsp', /^(tablespoons?|tbsps?)$/, 'tbsp', 1], ['tsp', /^(teaspoons?|tsps?)$/, 'tsp', 1],
    ['cup', /^cups?$/, 'cup', 1], ['oz', /^(ounces?|oz)$/, 'g', 28.35], ['lb', /^(pounds?|lbs?)$/, 'g', 453.6], ['clove', /^cloves?$/, 'clove', 1],
    ['pinch', /^pinch(es)?$/, 'pinch', 1], ['can', /^(cans?|tins?)$/, 'can', 1], ['bunch', /^bunch(es)?$/, 'bunch', 1]];
  // Words about preparation, which don't change what you buy.
  const PREP = /\b(finely|roughly|thinly|freshly|lightly|chopped|diced|sliced|peeled|melted|softened|grated|beaten|sifted|rinsed|drained|halved|quartered|trimmed|shredded(?! cheese)|large|medium|small|heaped|level|extra(?! virgin)|sized?)\b/g;

  const singular = name => name.replace(/(tomato|potato|mango)es$/, '$1').replace(/(berr|cherr|anchov)ies$/, '$1y')
    .replace(/leaves$/, 'leaf').replace(/(\w{2}[^s])s$/, (all, stem) => (/(hummu|couscou|asparagu|molasse|oat|green)$/.test(stem) ? all : stem));

  function parse(line, factor = 1) {
    let text = String(line).toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text || text.endsWith(':')) return null;
    const juice = /^(?:the )?(?:juice|zest)(?: and (?:juice|zest))? (?:of|from) (.+)$/.exec(text);
    if (juice) text = juice[1];
    text = text.replace(/^(a|an|one) /, '1 ').replace(/^(\d+)\s*x\s*[\d.]+\s?(?:g|ml)\b/, '$1');
    let [amount, rest] = Recipe.scale(text, 1);
    let quantity = 0;
    let unit = '';
    if (amount) {
      // For a range, buy the larger amount.
      const numbers = amount.replace(/[a-z]+$/, '').split(/\s*(?:-|–|to)\s*/).filter(Boolean);
      quantity = Recipe.value(numbers[numbers.length - 1]) * factor;
      const word = (/[a-z]+$/.exec(amount) || [''])[0];
      const found = UNITS.find(([, pattern]) => pattern.test(word));
      if (found) { unit = found[2]; quantity *= found[3]; }
    }
    let name = rest.replace(/^\s*\/\s*[\d.]+\s*[a-z]+/, '').split(/,| - | – /)[0]
      .replace(/\b(to taste|to serve|for serving|for frying|for greasing|for garnish|to garnish|optional|as needed|plus extra)\b.*$/, '')
      .replace(PREP, ' ').replace(/\s+/g, ' ').trim().replace(/^(of|x) /, '').replace(/^(cans?|tins?) (of )?/, '').replace(/^(and|&) /, '');
    name = name.replace(/\b(sea|kosher|cooking|table) salt\b/, 'salt').replace(/\b(ground )?black pepper\b/, 'black pepper');
    if (!name) return null;
    return { name, key: singular(name), quantity, unit };
  }

  const AISLES = [
    ['Pantry', /\b(stock|broth|sauce|paste|passata|canned|tinned|coconut (milk|cream)|peanut butter|vinegar|oil|flour|sugar|honey|syrup|rice|pasta|spaghetti|noodles?|lentils?|chickpeas?|beans? (can|tin)|oats?|breadcrumbs|baking (powder|soda)|bicarb|yeast|vanilla|cocoa|chocolate|nuts?|almonds?|pistachios?|walnuts?|cashews?|sultanas|raisins|tahini|mayonnaise|mustard|jameed|couscous|quinoa|cornflour|cornstarch)\b/],
    ['Herbs & spices', /\b(salt|black pepper|white pepper|^pepper|cumin|paprika|turmeric|cinnamon|cardamom|cloves|nutmeg|allspice|oregano|thyme|sumac|za'?atar|curry|masala|powder|flakes|dried|seeds?|saffron|bay lea(f|ves)|seasoning|spice)\b/],
    ['Frozen', /\bfrozen\b|ice ?cream/],
    ['Meat & seafood', /\b(chicken|beef|lamb|pork|turkey|bacon|ham|sausages?|mince|steak|brisket|chorizo|prosciutto|fish|salmon|tuna|prawns?|shrimp|calamari|squid|mussels?|barramundi|cod|thighs?|drumsticks?)\b/],
    ['Dairy & eggs', /\b(milk|butter|cream|cheese|yoghurt|yogurt|eggs?|egg (white|yolk)s?|parmesan|mozzarella|feta|ricotta|haloumi|ghee)\b/],
    ['Bakery', /\b(bread|buns?|rolls?|pita|tortillas?|wraps?|naan|shrak|pastry|sourdough|baguette)\b/],
    ['Fruit & veg', /\b(onions?|shallots?|garlic|ginger|tomato(es)?|potato(es)?|carrots?|celery|capsicums?|bell peppers?|chilli(es)?|chili|zucchinis?|eggplant|cucumbers?|lettuce|spinach|kale|cabbage|cauliflower|broccoli|mushrooms?|pumpkin|corn|peas|beans?|leeks?|lemons?|limes?|oranges?|apples?|bananas?|berr(y|ies)|strawberr(y|ies)|passionfruit|mango(es)?|kiwi|avocados?|parsley|coriander|mint|basil|dill|rosemary|chives|scallions?|spring onions?|herbs)\b/]
  ];
  const ORDER = ['Fruit & veg', 'Meat & seafood', 'Dairy & eggs', 'Bakery', 'Pantry', 'Herbs & spices', 'Frozen', 'Other'];
  const aisle = name => (AISLES.find(([, pattern]) => pattern.test(name)) || ['Other'])[0];

  function show(quantity, unit) {
    // You can't buy half a lettuce.
    if (/^(|can|bunch)$/.test(unit)) quantity = Math.ceil(quantity - 0.01);
    if (unit === 'g' && quantity >= 1000) return Math.round(quantity / 10) / 100 + ' kg';
    if (unit === 'ml' && quantity >= 1000) return Math.round(quantity / 10) / 100 + ' l';
    const n = unit === 'g' || unit === 'ml' ? String(Math.round(quantity)) : Recipe.format(quantity);
    return unit ? n + ' ' + unit + (quantity > 1 && /^(cup|clove|can)$/.test(unit) ? 's' : quantity > 1 && /^(pinch|bunch)$/.test(unit) ? 'es' : '') : n;
  }

  // One line per product, adding up what each recipe needs in matching units.
  function build(meals, recipes) {
    const items = new Map();
    for (const meal of meals) {
      const recipe = recipes.find(r => r.id === meal.recipeId);
      if (!recipe) continue;
      const base = parseInt(recipe.servings, 10);
      const factor = (base && meal.servings ? meal.servings / base : 1) * (meal.double ? 2 : 1);
      for (const line of recipe.ingredients) {
        const part = parse(line, factor);
        if (!part || part.key === 'water') continue;
        if (!items.has(part.key)) items.set(part.key, { key: part.key, name: part.name, totals: new Map(), recipes: new Set() });
        const item = items.get(part.key);
        // Show the plural if any recipe wrote it that way.
        if (part.name !== part.key) item.name = part.name;
        item.recipes.add(recipe.title);
        if (part.quantity) item.totals.set(part.unit, (item.totals.get(part.unit) || 0) + part.quantity);
      }
    }
    // "1 onion" twice is 2 onions.
    for (const i of items.values()) {
      if (i.totals.get('') > 1 && i.name === i.key && /(onion|carrot|lemon|lime|tomato|potato|egg|capsicum|zucchini|apple|banana)$/.test(i.name)) {
        i.name += /to$/.test(i.name) ? 'es' : 's';
      }
    }
    return [...items.values()].map(i => ({
      key: i.key, name: i.name, aisle: aisle(i.name), recipes: [...i.recipes],
      amount: [...i.totals].map(([unit, quantity]) => show(quantity, unit)).join(' + ')
    })).sort((a, b) => ORDER.indexOf(a.aisle) - ORDER.indexOf(b.aisle) || a.name.localeCompare(b.name));
  }

  const colesLink = name => 'https://www.coles.com.au/search/products?q=' + encodeURIComponent(name);
  // Only a Coles product page is worth remembering.
  const isProduct = url => /^https:\/\/www\.coles\.com\.au\/product\/[\w.%-]+$/.test(url || '');
  const STAPLES = ['salt', 'pepper', 'black pepper', 'salt and pepper', 'salt and black pepper'];

  const api = { parse, build, aisle, colesLink, isProduct, STAPLES, ORDER };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Shopping = api;
})(this);
