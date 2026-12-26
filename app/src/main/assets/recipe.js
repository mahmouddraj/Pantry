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

  const COURSE_NAMES = ['Breakfast', 'Main', 'Side', 'Dessert', 'Snack'];
  const COURSES = [['Breakfast', /breakfast|brunch|pancake|porridge|granola/i], ['Dessert', /dessert|sweet|cake|pavlova|pudding|cookie|biscuit|brownie|ice cream/i],
    ['Side', /side dish|\bsides?\b|salad/i], ['Snack', /snack|appeti[sz]er|starter|entr[ée]e|mezz?e|\bdip\b|drink|beverage|smoothie|muffin|scone|baking/i],
    ['Main', /\bmains?\b|main course|dinner|lunch|soup/i]];
  // Courses saved by earlier versions.
  const OLD_COURSES = { Soup: 'Main', Salad: 'Side', Appetiser: 'Snack', Drink: 'Snack', Baking: 'Snack' };
  const CUISINES = ['Middle Eastern', 'Mediterranean', 'Lebanese', 'Jordanian', 'Turkish', 'Moroccan', 'Greek', 'Italian', 'French', 'Spanish',
    'Mexican', 'Indian', 'Chinese', 'Japanese', 'Korean', 'Thai', 'Vietnamese', 'American', 'Australian', 'British', 'Norwegian'];
  const TYPES = [['Lamb', /\blamb\b/i], ['Chicken', /\bchicken\b/i], ['Beef', /\b(beef|steak|brisket)\b/i],
    ['Pork', /\b(pork|bacon|ham|chorizo|prosciutto)\b/i], ['Turkey', /\bturkey\b/i],
    ['Seafood', /\b(fish|salmon|tuna|prawns?|shrimp|calamari|squid|mussels?|barramundi|cod|seafood)\b/i]];
  // Stocks and sauces don't decide what kind of dish it is.
  const FLAVOURING = /\b(chicken|beef|fish|lamb|pork)[ -](stock|broth|bouillon|sauce|seasoning|powder)\b/gi;

  const first = (table, texts) => {
    for (const text of texts) {
      const found = table.find(([, pattern]) => pattern.test(text));
      if (found) return found[0];
    }
    return '';
  };
  const titleCase = s => s.replace(/\b[a-z]/g, c => c.toUpperCase());

  // Anything the user (or the site) set wins; the rest is worked out from the text.
  function classify(r) {
    const tags = r.category || '';
    const title = r.title || '';
    const lines = (r.ingredients || []).join('\n');
    const cuisines = CUISINES.map(c => [c, new RegExp('\\b' + c + '\\b', 'i')]);
    let type = first(TYPES, [title, lines.replace(FLAVOURING, ' ')]);
    if (!type && lines && !TYPES.some(([, p]) => p.test(lines)) && !/gelatine?\b|anchov|\bmince\b|sausage|duck|veal|goat/i.test(title + lines)) type = 'Vegetarian';
    return {
      course: OLD_COURSES[r.course] || (r.course ?? (first(COURSES, [r.courseText || '', tags, title]) || (type && type !== 'Vegetarian' ? 'Main' : ''))),
      cuisine: r.cuisine ?? (titleCase((r.cuisineText || '').split(',')[0].trim()) || first(cuisines, [tags, title])),
      type: r.type ?? type
    };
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
        description: clean(r.description),
        servings: clean(String(list(r.recipeYield)[0] ?? '')),
        minutes: minutes(r.totalTime) || minutes(r.prepTime) + minutes(r.cookTime),
        ingredients: items(r.recipeIngredient || r.ingredients),
        steps: steps(r.recipeInstructions),
        url: url || '',
        image: picture(r.image),
        category: categories(r),
        courseText: list(r.recipeCategory).map(clean).join(', '),
        cuisineText: list(r.recipeCuisine).map(clean).join(', '),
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

  // Looser reading for pasted or scanned text, which may lack headings.
  function parseCaption(caption, url) {
    const lines = String(caption || '').split(/\r\n?|\n|\u2028|\u2029|<br\s*\/?>/i)
      .map(s => s.replace(/(?:#[\p{L}\p{N}_]+\s*)+$/u, '').replace(/\s+/g, ' ').trim().replace(/^(?:[•▢*-]\s*)+/, ''))
      .filter(Boolean);
    if (!lines.length) return null;
    const amount = l => /^(\d|[¼½¾⅓⅔⅛]|a (pinch|handful)\b)/i.test(l) && !/^\d+\s*[.)]\s/.test(l);
    const heading = amount(lines[0]) || /:$/.test(lines[0]);
    const title = heading ? '' : lines[0].length > 80 ? lines[0].slice(0, 77) + '…' : lines[0];
    const numbered = l => l.replace(/^(step\s*)?\d+\s*[.):]\s+/i, '');
    const full = parseText(lines.join('\n'), title, url);
    if (full) return { ...full, steps: full.steps.map(numbered) };
    const isHeading = l => l.length < 40 && /^\W*(method|instructions|directions|steps|how to)\b/i.test(l);
    const isStep = l => /^(step\s*)?\d+\s*[.):](?!\d)/i.test(l);
    let start = lines.findIndex(l => l.length < 40 && /\bingredients?\b/i.test(l)) + 1;
    let end = lines.findIndex((l, i) => i >= start && (isHeading(l) || isStep(l) || (start && l.length > 90)));
    if (end < 0) end = lines.length;
    if (!start) {
      // No "Ingredients" heading: look for several amounts ahead of the method.
      start = lines.findIndex(amount);
      if (start < 0 || lines.slice(start, end).filter(amount).length < 3) return null;
      if (start > 1 && /:$/.test(lines[start - 1])) start -= 1;
    }
    if (end <= start) return null;
    return {
      title, servings: '', minutes: 0, ingredients: lines.slice(start, end),
      steps: lines.slice(end).filter(l => !isHeading(l)).map(numbered), url: url || ''
    };
  }

  // Finds cooking times in a method step, so each can start a timer.
  function timers(step) {
    const amount = '(\\d+\\s\\d\\/\\d|\\d+\\/\\d+|\\d+(?:\\.\\d+)?\\s?[¼½¾]?|[¼½¾])';
    const pattern = new RegExp(amount + '(?:\\s*(?:-|–|to)\\s*' + amount + ')?\\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?)\\b(?:\\s*(?:and\\s+)?(\\d+)\\s*(?:minutes?|mins?)\\b)?', 'gi');
    const found = [];
    for (const [, low, , unit, extra] of String(step).matchAll(pattern)) {
      const size = /^h/i.test(unit) ? 3600 : /^m/i.test(unit) ? 60 : 1;
      // For a range such as 10-12 minutes, ring at the start so you can check.
      const seconds = Math.round(value(low) * size + (size === 3600 && extra ? extra * 60 : 0));
      if (seconds >= 5 && seconds <= 86400 && !found.some(t => t.seconds === seconds)) {
        const label = [seconds >= 3600 && Math.floor(seconds / 3600) + ' hr', seconds % 3600 >= 60 && Math.floor(seconds % 3600 / 60) + ' min',
          seconds % 60 && seconds % 60 + ' sec'].filter(Boolean).join(' ');
        found.push({ seconds, label });
      }
    }
    return found;
  }

  const simple = title => String(title).toLowerCase().replace(/\b(recipe|the|a)\b/g, '').replace(/[^\p{L}\p{N}]/gu, '');

  // A saved recipe that looks like this one: same page, or the same name.
  function duplicate(recipe, saved) {
    return saved.find(r => r.id !== recipe.id &&
      ((recipe.url && r.url === recipe.url) || (simple(recipe.title) && simple(r.title) === simple(recipe.title))));
  }

  const SORTS = {
    name: ['Name', (a, b) => a.title.localeCompare(b.title)],
    added: ['Recently added', (a, b) => (b.created || 0) - (a.created || 0) || a.title.localeCompare(b.title)],
    rating: ['Top rated', (a, b) => (b.rating || 0) - (a.rating || 0) || a.title.localeCompare(b.title)],
    lately: ['Not made lately', (a, b) => String(a.lastMade || '').localeCompare(String(b.lastMade || '')) || a.title.localeCompare(b.title)]
  };
  const quick = r => r.minutes > 0 && r.minutes <= 30;

  // Whether to suggest it for dinner. Untagged vegetarian dishes count if they're substantial.
  function isDinner(r) {
    const { course, type } = classify(r);
    return course === 'Main' || (!course && type === 'Vegetarian' && r.ingredients.length >= 5);
  }

  function firstUrl(text) {
    const m = /https?:\/\/[^\s"<>]+/i.exec(text || '');
    return m ? m[0] : '';
  }

  // Finding a picture for a recipe that has none.
  const pictureQuery = title => String(title || '').replace(/\([^)]*\)|\b(easy|best|quick|simple|homemade|classic|recipe|mum['’]?s|my|the)\b/gi, ' ')
    .replace(/\s+/g, ' ').trim();
  const dishWords = text => pictureQuery(text).toLowerCase().split(/[^a-zà-ÿ]+/)
    .filter(w => w && !/^(and|with|in|of|a|sauce|soup|cuisine|dish|food)$/.test(w))
    .map(w => w.replace(/(ing|es|s)$/, '').replace(/ie$/, 'y'));
  // A page about only an ingredient would show the raw food or the animal.
  const PLAIN = new Set(['chicken', 'beef', 'lamb', 'pork', 'fish', 'turkey', 'rice', 'egg', 'potato', 'potat', 'tomato', 'tomat', 'onion', 'garlic', 'butter', 'lentil', 'bean', 'pasta', 'spaghetti', 'noodl', 'cheese', 'lemon']);

  // Picks from a Wikipedia search only a page whose whole name is in the recipe's.
  function choosePicture(title, json) {
    let pages;
    try { pages = Object.values(JSON.parse(json).query.pages); } catch { return ''; }
    const wanted = new Set(dishWords(title));
    const soup = /\bsoup\b/i.test(title);
    for (const page of pages.sort((a, b) => a.index - b.index)) {
      const source = page.thumbnail?.source || '';
      const words = dishWords(page.title);
      if (!/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(source) || /\.svg/i.test(source) || !words.length) continue;
      if (words.length === 1 && PLAIN.has(words[0]) && !(soup && /\bsoup\b/i.test(page.title))) continue;
      if (words.every(w => wanted.has(w))) return source;
    }
    return '';
  }

  // Reads the recipe cards on a site's listing or search page.
  const host = url => /^https:\/\/(?:www\.)?([^\/?#]+)/i.exec(url)?.[1].toLowerCase() || '';
  const NOT_POSTS = /^\/(category|tag|author|blog|page|recipes|recipe-index|about|contact|my-recipetin|cookbooks?|privacy|terms|shop|subscribe|wp-[a-z]+)([\/-]|$)/i;

  function parseCards(html, base = 'https://www.recipetineats.com/') {
    const site = host(base);
    const post = url => {
      if (host(url) !== site || /[?#]/.test(url)) return false;
      const path = url.replace(/^https:\/\/[^\/]+/, '');
      return /^\/(recipes?\/)?[a-z0-9_-]+\/?$/i.test(path) && !NOT_POSTS.test(path);
    };
    const attr = (tag, name) => new RegExp('\\s' + name + '\\s*=\\s*["\']([^"\']*)["\']', 'i').exec(tag)?.[1] || '';
    const source = String(html || '').replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' ');
    const cards = new Map();
    const card = url => {
      if (!cards.has(url)) cards.set(url, { url, heading: '', label: '', alt: '', image: '' });
      return cards.get(url);
    };
    for (const [, open, inner] of source.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      const url = attr(open, 'href');
      const img = /<img\b[^>]*>/i.exec(inner)?.[0];
      if (!post(url) || !img) continue;
      const src = [attr(img, 'data-lazy-src'), attr(img, 'data-src'), attr(img, 'src')].find(s => s.startsWith('https://'));
      const entry = card(url);
      if (src && !entry.image) { entry.image = clean(src); entry.alt = clean(attr(img, 'alt')); }
      // Some sites put the name inside the same link as the picture.
      const inside = /<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(inner);
      entry.label = entry.label || clean(inside ? inside[1] : inner).replace(/(\s+(GF|DF|VG|VO|V))+$/, '');
    }
    for (const [, inner] of source.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)) {
      const link = /<a\b([^>]*)>([\s\S]*?)<\/a>/i.exec(inner);
      const url = link && attr(link[1], 'href');
      if (url && post(url) && clean(link[2])) card(url).heading = card(url).heading || clean(link[2]);
    }
    let found = [...cards.values()];
    // Where a site keeps its recipes under /recipe/, other pages aren't recipes.
    if (found.some(c => /\/recipes?\/[^\/]+\/?$/.test(c.url))) found = found.filter(c => /\/recipes?\/[^\/]+\/?$/.test(c.url));
    // Where cards have linked headings, lone pictures are adverts and sidebars.
    else if (found.some(c => c.heading)) found = found.filter(c => c.heading);
    return found.map(c => ({ url: c.url, title: c.heading || c.label || c.alt, image: c.image }))
      .filter(c => c.title).slice(0, 40);
  }

  // US and imperial measures in metric, for reading. The saved recipe isn't changed.
  // Spoons stay as they are, and so does anything that already gives a metric amount.
  const AMOUNT = '(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?\\s*[¼½¾⅓⅔⅛]?|[¼½¾⅓⅔⅛])';
  const IMPERIAL = new RegExp('(' + AMOUNT + ')(?:(\\s*(?:-|–|to)\\s*)(' + AMOUNT + '))?[\\s-]*' +
    '(fl\\.?\\s?oz|fluid ounces?|cups?|ounces?|oz|pounds?|lbs?|pints?|quarts?|gallons?|sticks?(?=\\s+(?:of\\s+)?(?:unsalted\\s+|salted\\s+)?butter)|inch(?:es)?)(?![a-z])\\.?', 'gi');
  const measure = unit => /^fl/i.test(unit) ? [30, 'ml'] : /^cup/i.test(unit) ? [240, 'ml'] : /^(oz|ounce)/i.test(unit) ? [28.35, 'g']
    : /^(lb|pound)/i.test(unit) ? [453.6, 'g'] : /^pint/i.test(unit) ? [475, 'ml'] : /^quart/i.test(unit) ? [950, 'ml']
    : /^gallon/i.test(unit) ? [3800, 'ml'] : /^stick/i.test(unit) ? [113, 'g'] : [2.54, 'cm'];

  function toMetric(text) {
    let out = String(text);
    if (!/\d\s?°?\s?C\b|celsius/i.test(out)) {
      out = out.replace(/\b([2-5]\d\d)\s?(?:°\s?F|º\s?F|F|degrees?\s?F(?:ahrenheit)?)(?![a-z])/g,
        (all, f) => Math.round((f - 32) * 5 / 9 / 5) * 5 + '°C');
    }
    if (/\d\s?(?:g|kg|ml|l|cm|grams?|litres?|millilitres?)(?![a-z])/i.test(out)) return out;
    return out.replace(/(\d)-(\d\/\d)/g, '$1 $2').replace(IMPERIAL, (all, low, dash, high, unit) => {
      const [size, to] = measure(unit);
      const top = value(high || low) * size;
      const big = to !== 'cm' && top >= 1000;
      const round = n => to === 'cm' ? Math.round(n) : big ? Math.round(n / 10) / 100
        : n < 20 ? Math.round(n) : n < 250 ? Math.round(n / 5) * 5 : Math.round(n / 10) * 10;
      return (high ? round(value(low) * size) + dash : '') + round(top) + ' ' + (big ? (to === 'g' ? 'kg' : 'l') : to);
    });
  }

  // The other way: metric read as cups, ounces, pounds, inches and °F.
  const METRIC = new RegExp('(' + AMOUNT + ')(?:(\\s*(?:-|–|to)\\s*)(' + AMOUNT + '))?[\\s-]*' +
    '(kilograms?|kg|grams?|g|millilitres?|milliliters?|ml|litres?|liters?|l|centimetres?|cm)(?![a-z])', 'gi');

  function toUS(text) {
    let out = String(text);
    if (!/°\s?F|º\s?F|\d\s?F\b|fahrenheit/i.test(out)) {
      out = out.replace(/\b(\d{2,3})\s?(?:°\s?C|º\s?C|C(?![a-z])|degrees?\s?C(?:elsius)?(?![a-z]))/g, (all, c) => {
        const f = c * 9 / 5 + 32;
        const step = f >= 275 ? 25 : 5;
        return Math.round(f / step) * step + '°F';
      });
    }
    if (/\d\s?(?:cups?|oz|ounces?|lbs?|pounds?|inch(?:es)?)(?![a-z])/i.test(out)) return out;
    const plural = (n, unit) => format(n) + ' ' + unit + (n > 1 && unit === 'cup' ? 's' : '');
    return out.replace(METRIC, (all, low, dash, high, unit) => {
      const scale = /^(kg|kilo)/i.test(unit) || /^(l|lit)/i.test(unit) ? 1000 : 1;
      const top = value(high || low) * scale;
      let size, name;
      if (/^(c)/i.test(unit)) { size = 1 / 2.54; name = 'inch'; }
      else if (/^(g|kg|kilo)/i.test(unit)) {
        if (top < 14) return all;
        [size, name] = top >= 450 ? [1 / 453.6, 'lb'] : [1 / 28.35, 'oz'];
      } else [size, name] = top >= 60 ? [1 / 240, 'cup'] : top >= 15 ? [1 / 15, 'tbsp'] : [1 / 5, 'tsp'];
      const near = n => (name === 'oz' || name === 'lb' ? Math.round(n * 4) / 4 : n);
      const last = near(top * size);
      const unitText = name === 'inch' ? format(last) + (last > 1 ? ' inches' : ' inch') : plural(last, name);
      return (high ? format(near(value(low) * scale * size)) + dash : '') + unitText;
    });
  }

  // Reads the recipes.html inside a Recipe Keeper export.
  function parseKeeper(html, photos = {}) {
    const course = name => /breakfast|brunch/i.test(name) ? 'Breakfast' : /main/i.test(name) ? 'Main' : /side|salad/i.test(name) ? 'Side'
      : /dessert/i.test(name) ? 'Dessert' : /snack|appeti|starter/i.test(name) ? 'Snack' : '';
    return String(html).split(/(?=<div class="recipe-details")/).filter(b => b.startsWith('<div class="recipe-details"')).map(block => {
      const metas = prop => [...block.matchAll(new RegExp('<meta content="([^"]*)" itemprop="' + prop + '"', 'g'))].map(m => clean(m[1]));
      const spans = prop => [...block.matchAll(new RegExp('<span itemprop="' + prop + '">([\\s\\S]*?)</span>', 'g'))].map(m => clean(m[1]));
      const paragraphs = prop => {
        const body = new RegExp('itemprop="' + prop + '">([\\s\\S]*?)</div>').exec(block)?.[1] || '';
        return [...body.matchAll(/<p>([\s\S]*?)<\/p>/g)].map(m => {
          const text = clean(m[1]);
          // Headings inside a list, such as "For the sauce", end with a colon.
          const heading = /^\s*<b>[\s\S]*<\/b>\s*$/.test(m[1]) || (/[A-Z]{3}/.test(text) && text === text.toUpperCase() && !/\d/.test(text));
          return text && heading && !text.endsWith(':') ? text + ':' : text;
        }).filter(Boolean);
      };
      const courses = [...spans('recipeCourse'), ...metas('recipeCourse')].filter(Boolean);
      const categories = [...spans('recipeCategory'), ...metas('recipeCategory')].filter(Boolean);
      const source = /itemprop="recipeSource">\s*<a href="(https?:\/\/[^"]+)"/.exec(block)?.[1] || '';
      const image = /<img src="(images\/[^"]+)" class="recipe-photo"/.exec(block)?.[1];
      const prep = minutes(metas('prepTime')[0]);
      const cook = minutes(metas('cookTime')[0]);
      const type = categories.find(c => TYPES.some(([name]) => name === c) || c === 'Vegetarian');
      const nutrition = [...block.matchAll(/<meta content="([^"]+)" itemprop="recipeNut(\w+)"/g)].map(m => {
        const label = m[2].replace(/([a-z])([A-Z])/g, '$1 $2').replace('Total ', '').replace('Dietary ', '');
        return [label, m[1] + (/Calories|Serving/.test(m[2]) ? '' : /Sodium|Cholesterol/.test(m[2]) ? 'mg' : 'g')];
      });
      const rating = Number(metas('recipeRating')[0]) || 0;
      return {
        id: 'rk-' + (metas('recipeId')[0] || ''),
        title: clean(/<h2 itemprop="name">([\s\S]*?)<\/h2>/.exec(block)?.[1]),
        course: course(courses[0] || ''),
        category: [...courses, ...categories].join(', '),
        ...(type && { type }),
        servings: (spans('recipeYield')[0] || '').replace(/^serves:?\s*/i, ''),
        prep, cook, minutes: prep + cook,
        ingredients: paragraphs('recipeIngredients'),
        steps: paragraphs('recipeDirections').map(s => s.replace(/^\d{1,2}[.)]\s+/, '')),
        url: clean(source),
        image: '',
        photo: (image && photos[image]) || '',
        notes: paragraphs('recipeNotes').join('\n'),
        favourite: metas('recipeIsFavourite')[0] === 'True',
        ...(rating && { rating }),
        ...(nutrition.length && { nutrition })
      };
    }).filter(x => x.title && x.id !== 'rk-' && (x.ingredients.length || x.steps.length));
  }

  // Short forms and fractions written out, so a voice reads them properly.
  const SAID = [[/(\d)\s*½/g, '$1 and a half'], [/(\d)\s*¼/g, '$1 and a quarter'], [/(\d)\s*¾/g, '$1 and three quarters'],
    [/½/g, 'half a'], [/¼/g, 'a quarter'], [/¾/g, 'three quarters'], [/⅓/g, ' one third'], [/⅔/g, ' two thirds'], [/⅛/g, ' one eighth'],
    [/\btbsps?\b\.?/gi, 'tablespoons'], [/\btsps?\b\.?/gi, 'teaspoons'], [/(\d)\s*ml\b/gi, '$1 millilitres'],
    [/(\d)\s*kg\b/gi, '$1 kilograms'], [/(\d)\s*g\b/g, '$1 grams'], [/(\d)\s*°\s*C\b/g, '$1 degrees'],
    [/(\d)\s*°\s*F\b/g, '$1 degrees Fahrenheit'], [/(\d)\s*[–-]\s*(?=\d)/g, '$1 to '], [/\s+/g, ' ']];
  const spoken = text => SAID.reduce((out, [from, to]) => out.replace(from, to), String(text)).trim();

  const api = { spoken, toUS, parseKeeper, toMetric, parseCards, pictureQuery, choosePicture, parseRecipe, parseText, firstUrl, complete, scale, classify, parseCaption, COURSE_NAMES, timers, duplicate, SORTS, quick, isDinner, value, format };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Recipe = api;
})(this);
