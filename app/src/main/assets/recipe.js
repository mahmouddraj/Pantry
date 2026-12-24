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

  const COURSES = [['Breakfast', /breakfast|brunch|pancake|porridge|granola/i], ['Dessert', /dessert|sweet|cake|pavlova|pudding|cookie|biscuit|brownie|ice cream/i],
    ['Soup', /soup/i], ['Salad', /salad/i], ['Drink', /drink|beverage|cocktail|smoothie/i], ['Side', /side dish|\bsides?\b/i],
    ['Appetiser', /appeti[sz]er|starter|entr[ée]e|mezz?e|\bdip\b/i], ['Snack', /snack/i], ['Main', /\bmains?\b|main course|dinner|lunch/i],
    ['Baking', /\bbread\b|baking|muffin|scone/i]];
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
      course: r.course ?? (first(COURSES, [r.courseText || '', tags, title]) || ''),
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

  function social(url) {
    const m = /^https?:\/\/(?:[\w-]+\.)*(instagram\.com|tiktok\.com)(?=[\/?#]|$)/i.exec(url || '');
    return m ? m[1].split('.')[0].toLowerCase() : '';
  }

  // Instagram puts the caption in the page's preview tags.
  function preview(html) {
    const meta = name => {
      const tag = new RegExp('<meta[^>]+property=["\']og:' + name + '["\'][^>]*>', 'i').exec(html);
      const content = tag && /content=(?:"([^"]*)"|'([^']*)')/i.exec(tag[0]);
      return content ? decode(content[1] ?? content[2]) : '';
    };
    const description = meta('description');
    const quoted = /:\s*["“]([\s\S]*)["”]\.?\s*$/.exec(description);
    return { caption: quoted ? quoted[1] : '', image: picture(meta('image')) };
  }

  // A TikTok video page carries its caption in the page data. Match the video's
  // own ID so a related video's caption is never picked up.
  function tiktokCaption(html, id) {
    const found = id && new RegExp('"id":"' + id + '","desc":("(?:[^"\\\\]|\\\\.)*")').exec(html);
    if (found) {
      try { return JSON.parse(found[1]); } catch { /* fall through to the preview tags */ }
    }
    const meta = /<meta[^>]+property="og:description"[^>]*content="([^"]*)"/i.exec(html);
    return meta ? decode(meta[1]) : '';
  }

  // Puts each ingredient of a run-together list on its own line. An amount starts
  // a new one, unless it is in brackets or continues the words before it.
  function splitAmounts(text) {
    const AMOUNT = /^(\d+\s\d\/\d|\d+\/\d+|\d+(\.\d+)?|[¼½¾⅓⅔⅛])(?![\d.\/])/;
    let out = '';
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '(') depth++;
      if (c === ')') depth = Math.max(0, depth - 1);
      if (!depth && i && text[i - 1] === ' ') {
        const amount = AMOUNT.exec(text.slice(i));
        if (amount && !/(\/|[-–+]|\b(aka|or|to|x|and|about|approx\.?|of|into|for))\s*$/i.test(out)) {
          out = out.trimEnd() + '\n' + amount[0];
          i += amount[0].length - 1;
          continue;
        }
      }
      out += c;
    }
    return out;
  }

  // TikTok's web page runs the whole caption into one line.
  function parseRunOn(caption, url) {
    const text = String(caption).replace(/#[\p{L}\p{N}_]+/gu, '').replace(/[\r\n\u2028\u2029]+/g, '  ').trim();
    const first = /(?:^|\s)1[.)]\s+(?=\p{Lu})/u.exec(text);
    if (!first) return null;
    // A wider gap usually separates the introduction from the ingredients.
    const parts = text.slice(0, first.index).trim().split(/\s{2,}/);
    // Everything from the first part that starts with an amount is ingredients.
    const from = parts.findIndex(p => /^[\d¼½¾⅓⅔⅛]/.test(p));
    const list = from < 0 ? parts.pop() || '' : parts.splice(from).join('\n');
    const headed = list.replace(/(?<!,)\s+((?:\p{Lu}{2,}\s+)*\p{Lu}{2,}(?:\s+-\s+\w+)?:)\s*/gu, '\n$1\n')
      .replace(/^.*\bingredients\b\s*:?/i, '');
    const ingredients = splitAmounts(headed).split('\n').map(s => s.trim()).filter(Boolean);
    if (ingredients.filter(l => /^[\d¼½¾⅓⅔⅛]/.test(l)).length < 3) return null;

    let rest = text.slice(first.index).trim();
    const steps = [];
    for (let n = 2; ; n++) {
      const next = new RegExp('\\s' + n + '[.)]\\s+(?=\\p{Lu})', 'u').exec(rest);
      steps.push(next ? rest.slice(0, next.index) : rest);
      if (!next) break;
      rest = rest.slice(next.index).trim();
    }

    // The dish name is usually in capitals just before the ingredients.
    const name = /((?:\p{Lu}[\p{Lu}'’-]+\s+)*\p{Lu}[\p{Lu}'’-]{3,}!*(?:\s+with\s+[\p{L} ]+)?)\s*$/u.exec(parts.join(' '));
    const title = name ? name[1].replace(/!/g, '').trim().replace(/\p{Lu}[\p{Lu}'’]+/gu, w => w[0] + w.slice(1).toLowerCase()) : '';
    return {
      title, servings: '', minutes: 0, ingredients,
      steps: steps.flatMap(s => s.split(/\s{2,}/)).map(s => s.trim().replace(/^\d+[.)]\s+/, '')).filter(Boolean),
      url: url || ''
    };
  }

  // Captions are looser than web pages, and often have no "Method" heading.
  function parseCaption(caption, url) {
    if (String(caption || '').split(/[\r\n\u2028\u2029]+/).some(line => line.length > 200)) {
      const runOn = parseRunOn(caption, url);
      if (runOn) return runOn;
    }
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

  function firstUrl(text) {
    const m = /https?:\/\/[^\s"<>]+/i.exec(text || '');
    return m ? m[0] : '';
  }

  const api = { parseRecipe, parseText, firstUrl, complete, scale, classify, social, preview, parseCaption, tiktokCaption };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Recipe = api;
})(this);
