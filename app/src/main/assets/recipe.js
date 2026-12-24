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

  function parseRecipe(html, url) {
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
      return {
        title: clean(r.name),
        servings: clean(String(list(r.recipeYield)[0] ?? '')),
        minutes: minutes(r.totalTime) || minutes(r.prepTime) + minutes(r.cookTime),
        ingredients: list(r.recipeIngredient || r.ingredients).map(clean).filter(Boolean),
        steps: steps(r.recipeInstructions),
        url: url || ''
      };
    }
    return null;
  }

  function firstUrl(text) {
    const m = /https?:\/\/[^\s"<>]+/i.exec(text || '');
    return m ? m[0] : '';
  }

  const api = { parseRecipe, firstUrl };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Recipe = api;
})(this);
