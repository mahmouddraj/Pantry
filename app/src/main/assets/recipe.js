// Reads the schema.org Recipe data that most recipe sites embed in their pages.
(function (root) {
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', frac12: '½', frac14: '¼', frac34: '¾', deg: '°' };

  function decode(s) {
    return s.replace(/&(#x?[0-9a-f]+|[a-z0-9]+);/gi, (all, e) => {
      if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n <= 0x10ffff ? String.fromCodePoint(n) : all;
    });
  }

  function clean(value) {
    if (typeof value !== 'string') return '';
    return decode(value).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  const list = v => (Array.isArray(v) ? v : v == null ? [] : [v]);

  function findRecipe(node) {
    if (!node || typeof node !== 'object') return null;
    if (list(node['@type']).includes('Recipe')) return node;
    for (const child of Object.values(node)) {
      const found = findRecipe(child);
      if (found) return found;
    }
    return null;
  }

  function steps(value) {
    if (typeof value === 'string') return value.split(/\n|<\/p>|<br\s*\/?>|<\/li>/i).map(clean).filter(Boolean);
    if (Array.isArray(value)) return value.flatMap(steps);
    if (!value) return [];
    if (value.itemListElement) return steps(value.itemListElement);
    return [clean(value.text || value.name)].filter(Boolean);
  }

  function minutes(iso) {
    const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i.exec(iso || '');
    return m ? (m[1] || 0) * 1440 + (m[2] || 0) * 60 + Number(m[3] || 0) : 0;
  }

  // Fallback for pages and pasted text with no recipe data: go by the headings.
  function parseText(text, title, url) {
    const lines = String(text).split('\n').map(s => s.replace(/\s+/g, ' ').trim().replace(/^(?:[•▢*-]\s*)+/, '')).filter(Boolean);
    const heading = words => new RegExp('^(?:' + words + ')(?:\\s*[:(].{0,30}|\\s+for\\b.{0,30})?$', 'i');
    const isIngredients = heading('ingredients?');
    const isMethod = heading('method|instructions|directions|preparation|steps');
    const isEnd = /^(a few things|notes?|nutrition|tips|comments?|reviews?|leave a |related|you (may|might)|share\b|did you make)/i;
    // Use the last complete pair: it's usually the recipe card, free of notes.
    let start = -1;
    lines.forEach((l, i) => {
      if (isIngredients.test(l) && lines.slice(i + 1).some(x => isMethod.test(x))) start = i;
    });
    const middle = lines.findIndex((l, i) => i > start && isMethod.test(l));
    if (start < 0 || middle < 0) return null;
    let end = lines.findIndex((l, i) => i > middle && isEnd.test(l));
    if (end < 0) end = Math.min(lines.length, middle + 41);
    let ingredients = lines.slice(start + 1, middle);
    const notes = ingredients.findIndex(l => /^notes?\b/i.test(l));
    if (notes >= 0) ingredients = ingredients.slice(0, notes);
    const method = lines.slice(middle + 1, end);
    if (!ingredients.length || !method.length || ingredients.length > 80) return null;
    return { title: title || (start > 0 ? lines[0] : ''), servings: '', minutes: 0, ingredients, steps: method, url: url || '' };
  }

  function parsePage(html, url) {
    const body = html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|nav|header|footer|svg|noscript)\b[\s\S]*?<\/\1>/gi, '\n')
      .replace(/\s+/g, ' ')
      .replace(/<\/?(p|div|li|ul|ol|h[1-6]|br|tr|section|article)\b[^>]*>/gi, '\n')
      .replace(/<[^>]*>/g, '');
    const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
    return parseText(decode(body), h1 ? clean(h1[1]) : '', url);
  }

  // Some sites list ingredients as objects or nested groups, not plain text.
  function items(value) {
    if (Array.isArray(value)) return value.flatMap(items);
    if (value && typeof value === 'object') return items(value.itemListElement || value.text || value.name || value.value);
    return [clean(value)].filter(Boolean);
  }

  const https = v => (typeof v === 'string' && /^https:\/\//i.test(v.trim()) ? v.trim() : '');

  function picture(value) {
    for (const v of list(value)) {
      const found = https(decode(String((v && typeof v === 'object' ? v.url || v.contentUrl : v) || '')));
      if (found) return found;
    }
    return '';
  }

  const NUTRIENTS = [
    ['calories', 'Calories', ''], ['fatContent', 'Total Fat', 'g'], ['saturatedFatContent', 'Saturated Fat', 'g'],
    ['cholesterolContent', 'Cholesterol', 'mg'], ['sodiumContent', 'Sodium', 'mg'],
    ['carbohydrateContent', 'Total Carbohydrate', 'g'], ['fiberContent', 'Dietary Fiber', 'g'],
    ['sugarContent', 'Sugars', 'g'], ['proteinContent', 'Protein', 'g']
  ];

  function nutrition(value) {
    if (!value) return [];
    return NUTRIENTS.map(([key, label, unit]) => {
      let amount = clean(String(value[key] ?? ''));
      if (unit && /^[\d.]+$/.test(amount)) amount += ' ' + unit;
      return [label, amount];
    }).filter(([, amount]) => amount);
  }

  const categories = r => [...new Set([r.recipeCategory, r.recipeCuisine].flatMap(list)
    .flatMap(v => clean(v).split(',')).map(v => v.trim()).filter(Boolean))].join(', ');

  const FRACTIONS = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
  const NUMBER = '(?:\\d+\\s+\\d+[/⁄]\\d+|\\d+[/⁄]\\d+|\\d*\\s?[¼½¾⅓⅔⅛]|\\d+(?:\\.\\d+)?)';
  const UNITS = '(?:tablespoons?|tbsps?|teaspoons?|tsps?|cups?|grams?|g|kilograms?|kg|millilitres?|milliliters?|ml|litres?|liters?|l|ounces?|oz|pounds?|lbs?|cloves?|pinch(?:es)?|cans?|tins?|bunch(?:es)?)';
  const QUANTITY = new RegExp('^(' + NUMBER + ')(?:(\\s*(?:-|–|to)\\s*)(' + NUMBER + '))?(\\s*' + UNITS + '(?![a-z]))?', 'i');

  function value(text) {
    return text.trim().replace(/\s*([¼½¾⅓⅔⅛])/, ' $1').trim().split(/\s+/).reduce((sum, part) => {
      if (part in FRACTIONS) return sum + FRACTIONS[part];
      const [a, b] = part.split(/[/⁄]/);
      return sum + (b ? a / b : Number(a));
    }, 0);
  }

  // Rounds to the nearest kitchen fraction.
  function format(n) {
    if (n >= 20) return String(Math.round(n));
    const choices = [['', 0], ['1/8', 0.125], ['1/4', 0.25], ['1/3', 1 / 3], ['3/8', 0.375], ['1/2', 0.5],
      ['5/8', 0.625], ['2/3', 2 / 3], ['3/4', 0.75], ['7/8', 0.875], ['', 1]];
    let whole = Math.floor(n);
    const rest = n - whole;
    const [text, size] = choices.reduce((best, c) => (Math.abs(rest - c[1]) < Math.abs(rest - best[1]) ? c : best));
    if (size === 1) whole += 1;
    if (!whole && !text) return '1/8';
    return [whole || '', text].filter(Boolean).join(' ');
  }

  // Splits "1 1/4 cups flour" into its amount and the rest, scaling the amount.
  function scale(line, factor) {
    const m = QUANTITY.exec(line);
    if (!m) return ['', line];
    const [all, first, dash, second, unit] = m;
    const amount = factor === 1 ? all
      : format(value(first) * factor) + (second ? dash + format(value(second) * factor) : '') + (unit || '');
    return [amount, line.slice(all.length)];
  }

  const complete = r => Boolean(r && r.ingredients.length && r.steps.length);

  function parseRecipe(html, url) {
    let partial = null;
    const scripts = html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi);
    for (const [, body] of scripts) {
      let data;
      try {
        // Raw line breaks inside strings are a common mistake on real sites.
        data = JSON.parse(body.replace(/[\u0000-\u001f]+/g, ' '));
      } catch {
        continue;
      }
      const r = findRecipe(data);
      if (!r) continue;
      const found = {
        title: clean(r.name),
        servings: clean(String(list(r.recipeYield)[0] ?? '')),
        minutes: minutes(r.totalTime) || minutes(r.prepTime) + minutes(r.cookTime),
        ingredients: items(r.recipeIngredient || r.ingredients),
        steps: steps(r.recipeInstructions),
        url: url || '',
        image: picture(r.image),
        category: categories(r),
        prep: minutes(r.prepTime),
        cook: minutes(r.cookTime),
        nutrition: nutrition(r.nutrition)
      };
      if (complete(found)) return found;
      partial = partial || found;
    }
    // Fill whatever the recipe data left out from the page itself.
    const page = parsePage(html, url);
    const og = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(html);
    const image = (partial && partial.image) || picture(og && og[1]);
    if (page) page.image = image;
    if (partial) partial.image = image;
    if (!partial || !page) return partial || page;
    return {
      ...partial,
      title: partial.title || page.title,
      ingredients: partial.ingredients.length ? partial.ingredients : page.ingredients,
      steps: partial.steps.length ? partial.steps : page.steps
    };
  }

  function firstUrl(text) {
    const m = /https?:\/\/[^\s"<>]+/i.exec(text || '');
    return m ? m[0] : '';
  }

  const api = { parseRecipe, parseText, firstUrl, complete, scale };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Recipe = api;
})(this);
