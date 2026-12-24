const app = (() => {
  const main = document.getElementById('main');
  const stored = Native.load();
  let recipes = [];
  let broken = stored === null;
  try { if (!broken) recipes = JSON.parse(stored); } catch { broken = true; }
  let view = 'list';
  let waiting = '';
  let reason = '';
  let partial = null;

  // All recipe text goes in through textContent, never as HTML.
  function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(Boolean));
    return node;
  }
  const button = (label, onclick, className) => el('button', { textContent: label, onclick, className: className || '' });

  function show(name, ...nodes) {
    view = name;
    document.body.className = name;
    main.replaceChildren(...nodes.filter(Boolean));
    window.scrollTo(0, 0);
  }

  function persist(next) {
    if (broken || !Native.save(JSON.stringify(next))) {
      alert("Couldn't save. Nothing was changed.");
      return false;
    }
    recipes = next;
    return true;
  }

  function home() {
    const link = el('input', { type: 'url', placeholder: 'Paste a recipe link' });
    const search = el('input', { type: 'search', placeholder: 'Search recipes or ingredients' });
    const results = el('div');
    function draw() {
      const q = search.value.toLowerCase();
      const found = recipes
        .filter(r => [r.title, ...r.ingredients].join(' ').toLowerCase().includes(q))
        .sort((a, b) => a.title.localeCompare(b.title));
      results.replaceChildren(...found.map(r => el('button', { className: 'card', onclick: () => detail(r) },
        r.image && picture(r.image, 'thumb'),
        el('div', { textContent: r.title }),
        el('div', { className: 'meta', textContent: meta(r) }))));
      if (!found.length) results.append(el('p', { className: 'meta', textContent: recipes.length ? 'No matches.' : 'No recipes yet.' }));
    }
    search.oninput = draw;
    show('list',
      broken && el('p', { textContent: "Your saved recipes couldn't be read. Saving is off so they aren't overwritten." }),
      link,
      button('Import from link', () => importLink(link.value)),
      button('Paste recipe text', () => paste(), 'plain'),
      button('Add manually', () => edit(), 'plain'),
      search, results,
      button('Back up recipes', () => Native.exportBackup(JSON.stringify(recipes)), 'plain'),
      button('Restore from backup', () => Native.importBackup(), 'plain'),
      el('p', { className: 'meta', id: 'update', textContent: 'Version ' + Native.version() }),
      button('Check for update', () => {
        document.getElementById('update').textContent = 'Checking…';
        Native.checkUpdate();
      }, 'plain'));
    draw();
  }

  const meta = r => [r.minutes && r.minutes + ' min', r.servings && 'Serves ' + r.servings].filter(Boolean).join(' · ');

  const section = (title, ...nodes) => el('section', {}, el('h3', { textContent: title }), ...nodes);
  const picture = (src, className) => el('img', { src, className, alt: '', onerror() { this.remove(); } });
  const duration = m => (m >= 60 ? Math.floor(m / 60) + ' hr ' : '') + (m % 60 ? (m % 60) + ' mins' : '');

  function detail(r) {
    const base = parseInt(r.servings, 10) || 0;
    let serves = base;
    const ingredients = el('ul', { className: 'ingredients' });
    const size = el('span', { textContent: r.servings });
    function draw() {
      const factor = base ? serves / base : 1;
      size.textContent = factor === 1 ? r.servings : String(serves);
      ingredients.replaceChildren(...r.ingredients.map(line => {
        const [amount, rest] = Recipe.scale(line, factor);
        return el('li', {}, el('b', { textContent: amount }), rest);
      }));
    }
    const step = by => { serves = Math.max(1, serves + by); draw(); };
    const row = (label, ...value) => [el('dt', { textContent: label }), el('dd', {}, ...value)];
    const web = /^https?:/i.test(r.url);
    show('detail',
      el('div', { className: r.image ? 'hero photo' : 'hero' },
        r.image && picture(r.image),
        el('div', { className: 'bar' },
          button('←', home, 'pill'),
          el('span', { className: 'space' }),
          button('Share', () => Native.share(shareText(r)), 'pill'),
          button('Edit', () => edit(r), 'pill')),
        el('div', { className: 'caption' },
          el('h2', { textContent: r.title }),
          r.category && el('div', { textContent: r.category }))),
      el('dl', {},
        ...(web ? row('Source', el('a', { href: r.url, textContent: r.url })) : []),
        ...(r.servings ? row('Serving size', size,
          base && button('−', () => step(-1), 'step'), base && button('+', () => step(1), 'step')) : []),
        ...(r.prep ? row('Prep time', duration(r.prep)) : []),
        ...(r.cook ? row('Cook time', duration(r.cook)) : []),
        ...(!r.prep && !r.cook && r.minutes ? row('Total time', duration(r.minutes)) : [])),
      section('Ingredients', ingredients),
      section('Directions', el('ol', {}, ...r.steps.map(s => el('li', { textContent: s })))),
      r.nutrition?.length && section('Nutrition',
        el('p', { className: 'meta', textContent: 'Amount per serving' }),
        el('dl', {}, ...r.nutrition.flatMap(([label, amount]) => row(label, amount)))),
      button('Delete recipe', () => {
        if (confirm('Delete this recipe?') && persist(recipes.filter(x => x.id !== r.id))) home();
      }, 'plain'));
    draw();
  }

  const shareText = r => [r.title, '', 'Ingredients', ...r.ingredients, '', 'Method', ...r.steps, '', r.url].join('\n').trim();

  function edit(r) {
    const old = r || { title: '', servings: '', minutes: 0, ingredients: [], steps: [], url: '' };
    const saved = recipes.find(x => x.id === old.id);
    const field = (label, value, tag = 'input', rows) => {
      const input = el(tag, { value: value || '' });
      if (rows) input.rows = rows;
      return { input, nodes: [el('label', { textContent: label }), input] };
    };
    const title = field('Name', old.title);
    const category = field('Category', old.category);
    const image = field('Photo link (https)', old.image);
    const servings = field('Serves', old.servings);
    const prep = field('Prep minutes', old.prep);
    const cook = field('Cook minutes', old.cook);
    const ingredients = field('Ingredients (one per line)', old.ingredients.join('\n'), 'textarea', 8);
    const method = field('Method (one step per line)', old.steps.join('\n'), 'textarea', 8);
    const lines = f => f.input.value.split('\n').map(s => s.trim()).filter(Boolean);
    const number = f => parseInt(f.input.value, 10) || 0;
    show('edit',
      ...[title, category, image, servings, prep, cook, ingredients, method].flatMap(f => f.nodes),
      button('Save', () => {
        if (!title.input.value.trim()) return alert('Give the recipe a name.');
        const next = {
          ...old,
          id: old.id || crypto.randomUUID?.() || String(Date.now() + Math.random()),
          title: title.input.value.trim(),
          category: category.input.value.trim(),
          image: image.input.value.trim(),
          servings: servings.input.value.trim(),
          prep: number(prep),
          cook: number(cook),
          minutes: number(prep) + number(cook) === (old.prep || 0) + (old.cook || 0)
            ? old.minutes : number(prep) + number(cook),
          ingredients: lines(ingredients),
          steps: lines(method)
        };
        if (persist([...recipes.filter(x => x.id !== next.id), next])) detail(next);
      }),
      button('Cancel', () => (saved ? detail(saved) : home()), 'plain'));
  }

  // Importing a link again updates that recipe instead of adding a copy.
  function review(recipe) {
    const same = recipes.find(x => x.url && x.url === recipe.url);
    edit(same ? { ...recipe, id: same.id } : recipe);
  }

  function paste(url) {
    const box = el('textarea', { rows: 14, placeholder: 'Paste the recipe here, including the "Ingredients" and "Method" headings' });
    show('paste', box,
      button('Read recipe', () => {
        const recipe = Recipe.parseText(box.value, '', url);
        if (recipe) return edit(recipe);
        alert('I need an "Ingredients" line and a "Method" (or "Instructions") line.');
      }),
      button('Cancel', home, 'plain'));
  }

  function importLink(text) {
    const url = Recipe.firstUrl(text);
    if (!url) return alert("That doesn't look like a link.");
    waiting = url;
    show('loading', el('p', { textContent: 'Fetching the recipe…' }), button('Cancel', home, 'plain'));
    Native.fetch(url);
  }

  home();

  return {
    shared: importLink,
    updateStatus(message, available) {
      const note = document.getElementById('update');
      if (!note) return;
      note.textContent = message;
      document.getElementById('install')?.remove();
      if (!available) return;
      const install = button('Install update', () => {
        install.disabled = true;
        note.textContent = 'Downloading…';
        Native.installUpdate();
      });
      install.id = 'install';
      note.after(install);
    },
    fetched(url, html, error) {
      if (view !== 'loading' || url !== waiting) return;
      const recipe = html && Recipe.parseRecipe(html, url);
      if (Recipe.complete(recipe)) return review(recipe);
      partial = recipe || null;
      // Try again in a hidden browser before giving up.
      reason = error || 'No recipe in the page';
      Native.render(url);
    },
    rendered(url, html) {
      if (view !== 'loading' || url !== waiting) return;
      const recipe = (html && Recipe.parseRecipe(html, url)) || partial;
      if (recipe) {
        review(recipe);
        if (!Recipe.complete(recipe)) alert('Part of this recipe is missing. Add it from the page before saving.');
        return;
      }
      paste(url);
      alert("Couldn't read a recipe from that page (" + reason + '). You can copy it from your browser and paste it here.');
    },
    restored(json) {
      let incoming;
      try { incoming = JSON.parse(json); } catch { incoming = null; }
      const valid = r => r && typeof r.id === 'string' && typeof r.title === 'string' &&
        Array.isArray(r.ingredients) && Array.isArray(r.steps);
      if (!Array.isArray(incoming) || !incoming.every(valid)) return alert("That isn't a Pantry backup.");
      const ids = new Set(incoming.map(r => r.id));
      if (persist([...recipes.filter(r => !ids.has(r.id)), ...incoming])) home();
    },
    back() {
      if (view === 'list') return false;
      home();
      return true;
    }
  };
})();
