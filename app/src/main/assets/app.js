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

  const filters = { course: '', cuisine: '', type: '' };
  let query = '';

  // All recipe text goes in through textContent, never as HTML.
  function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(Boolean));
    return node;
  }
  const button = (label, onclick, className) => el('button', { textContent: label, onclick, className: className || 'filled' });

  const ICONS = {
    back: 'M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z',
    add: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z',
    more: 'M12 8a2 2 0 100-4 2 2 0 000 4zm0 2a2 2 0 100 4 2 2 0 000-4zm0 6a2 2 0 100 4 2 2 0 000-4z',
    edit: 'M3 17.2V21h3.8L17.8 10 14 6.2 3 17.2zM20.7 7a1 1 0 000-1.4l-2.3-2.3a1 1 0 00-1.4 0l-1.8 1.8L19 8.9z',
    share: 'M18 16c-.8 0-1.4.3-2 .8l-7.1-4.2a3 3 0 000-1.2L16 7.2A3 3 0 1015 5v.6L7.9 9.8a3 3 0 100 4.4l7.1 4.2V19a3 3 0 103-3z'
  };
  function iconButton(name, label, onclick, className) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return el('button', { onclick, className: className || 'icon', ariaLabel: label }, svg);
  }
  const appBar = (title, back) => el('header', {}, back && iconButton('back', 'Back', back), el('h1', { textContent: title }));

  function show(name, ...nodes) {
    if (view === 'detail') Native.keepAwake(false);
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

  const closeSheet = () => document.querySelector('.scrim')?.remove();

  function addSheet() {
    const link = el('input', { type: 'url', placeholder: ' ' });
    const act = run => () => { closeSheet(); run(); };
    const sheet = el('div', { className: 'sheet' },
      el('h2', { textContent: 'Add a recipe' }),
      field('Recipe link', link),
      button('Import from link', () => { if (Recipe.firstUrl(link.value)) { closeSheet(); importLink(link.value); } else alert("That doesn't look like a link."); }),
      button('Paste recipe text', act(() => paste()), 'tonal'),
      button('Type it in', act(() => edit()), 'text'));
    main.append(el('div', { className: 'scrim', onclick: e => { if (e.target.className === 'scrim') closeSheet(); } }, sheet));
  }

  function settings() {
    show('settings', appBar('Settings', home),
      el('div', { className: 'panel' }, el('h3', { textContent: 'Your recipes' }),
        button('Back up recipes', () => Native.exportBackup(JSON.stringify(recipes)), 'tonal'),
        button('Restore from backup', () => Native.importBackup(), 'tonal')),
      el('div', { className: 'panel' }, el('h3', { textContent: 'App' }),
        el('p', { className: 'meta', id: 'update', textContent: 'Version ' + Native.version() }),
        button('Check for update', () => {
          document.getElementById('update').textContent = 'Checking…';
          Native.checkUpdate();
        }, 'tonal')));
  }

  function home() {
    const search = el('input', { type: 'search', className: 'search', placeholder: 'Search recipes or ingredients', value: query });
    const bars = el('div');
    const results = el('div', { className: 'cards' });
    const tagged = recipes.map(r => [r, Recipe.classify(r)]);
    function draw() {
      query = search.value;
      const q = query.toLowerCase();
      bars.replaceChildren(...[['course', 'Course'], ['type', 'Type'], ['cuisine', 'Cuisine']].map(([key, label]) => {
        const values = [...new Set(tagged.map(([, t]) => t[key]).filter(Boolean))].sort();
        if (!values.includes(filters[key])) filters[key] = '';
        return values.length && el('div', { className: 'filters' },
          el('span', { textContent: label }),
          el('div', { className: 'chips' }, ...values.map(v => el('button', {
            textContent: v, className: filters[key] === v ? 'chip selected' : 'chip',
            ariaPressed: String(filters[key] === v),
            onclick: () => { filters[key] = filters[key] === v ? '' : v; draw(); }
          }))));
      }).filter(Boolean));
      const found = tagged
        .filter(([r, t]) => Object.keys(filters).every(k => !filters[k] || t[k] === filters[k]))
        .filter(([r]) => [r.title, ...r.ingredients].join(' ').toLowerCase().includes(q))
        .sort(([a], [b]) => a.title.localeCompare(b.title));
      results.replaceChildren(...found.map(([r, t]) => el('button', { className: 'card', onclick: () => detail(r) },
        r.image && picture(r.image, 'thumb'),
        el('div', { className: 'title', textContent: r.title }),
        el('div', { className: 'meta', textContent: [r.rating && '★ ' + r.rating, t.course, t.cuisine, meta(r)].filter(Boolean).join(' · ') }))));
      if (!found.length) results.append(el('p', { className: 'meta empty', textContent: recipes.length ? 'No recipes match.' : 'No recipes yet. Tap Add recipe to start.' }));
    }
    search.oninput = draw;
    const header = appBar('Pantry');
    header.append(iconButton('more', 'Settings', settings));
    show('list', header,
      broken && el('p', { textContent: "Your saved recipes couldn't be read. Saving is off so they aren't overwritten." }),
      search, bars, results,
      el('button', { className: 'fab', onclick: addSheet }, iconButton('add', '', null, 'fabicon'), 'Add recipe'));
    draw();
  }

  const meta = r => [r.minutes && r.minutes + ' min', r.servings && 'Serves ' + r.servings].filter(Boolean).join(' · ');

  function field(label, input, list) {
    const wrap = el('label', { className: 'field' }, input, el('span', { textContent: label }));
    if (list) {
      input.setAttribute('list', 'list-' + label);
      wrap.append(el('datalist', { id: 'list-' + label }, ...list.map(v => el('option', { value: v }))));
    }
    return wrap;
  }

  const section = (title, ...nodes) => el('section', { className: 'panel' }, el('h3', { textContent: title }), ...nodes);
  const picture = (src, className) => el('img', { src, className, alt: '', onerror() { this.remove(); } });
  const duration = m => (m >= 60 ? Math.floor(m / 60) + ' hr ' : '') + (m % 60 ? (m % 60) + ' mins' : '');

  // Changes made on the recipe page save straight away.
  function update(r, changes) {
    const next = { ...r, ...changes };
    return persist(recipes.map(x => (x.id === r.id ? next : x))) ? next : null;
  }

  const today = () => new Date().toISOString();
  const date = iso => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });

  function stars(r) {
    const row = el('div', { className: 'stars' });
    const draw = () => row.replaceChildren(...[1, 2, 3, 4, 5].map(n => el('button', {
      textContent: n <= (r.rating || 0) ? '★' : '☆', ariaLabel: n + ' stars',
      onclick: () => { r = update(current(r), { rating: r.rating === n ? 0 : n }) || r; draw(); }
    })));
    draw();
    return row;
  }
  const current = r => recipes.find(x => x.id === r.id) || r;

  function lastMade(r) {
    const label = el('span');
    const draw = () => { label.textContent = 'Last made: ' + (r.lastMade ? date(r.lastMade) : 'never'); };
    draw();
    return el('div', { className: 'made' }, label,
      button('Made it today', () => { r = update(current(r), { lastMade: today() }) || r; draw(); }, 'chip'));
  }

  function comments(r) {
    const list = el('div');
    const box = el('textarea', { rows: 3, placeholder: 'e.g. Less salt next time' });
    function draw() {
      const all = current(r).comments || [];
      list.replaceChildren(...all.map((c, i) => el('div', { className: 'comment' },
        el('div', { className: 'meta', textContent: date(c.date) }),
        el('p', { textContent: c.text }),
        button('Delete', () => {
          if (confirm('Delete this comment?') && update(current(r), { comments: all.filter((_, j) => j !== i) })) draw();
        }, 'link'))));
    }
    draw();
    return el('section', { className: 'panel' }, el('h3', { textContent: 'Comments' }), list, box,
      button('Add comment', () => {
        const text = box.value.trim();
        if (!text) return;
        if (update(current(r), { comments: [...(current(r).comments || []), { date: today(), text }] })) {
          box.value = '';
          draw();
        }
      }, 'tonal'));
  }

  function detail(r) {
    const ticked = new Set();
    const base = parseInt(r.servings, 10) || 0;
    let serves = base;
    const ingredients = el('ul', { className: 'ingredients' });
    const size = el('span', { textContent: r.servings });
    function draw() {
      const factor = base ? serves / base : 1;
      size.textContent = factor === 1 ? r.servings : String(serves);
      ingredients.replaceChildren(...r.ingredients.map((line, i) => {
        const [amount, rest] = Recipe.scale(line, factor);
        const box = el('input', { type: 'checkbox', checked: ticked.has(i),
          onchange: () => (box.checked ? ticked.add(i) : ticked.delete(i)) });
        return el('li', {}, el('label', {}, box, el('span', {}, el('b', { textContent: amount }), rest)));
      }));
    }
    const step = by => { serves = Math.max(1, serves + by); draw(); };
    const row = (label, ...value) => [el('dt', { textContent: label }), el('dd', {}, ...value)];
    const web = /^https?:/i.test(r.url);
    const tags = Recipe.classify(r);
    show('detail',
      el('div', { className: r.image ? 'hero photo' : 'hero' },
        r.image && picture(r.image),
        el('div', { className: 'bar' },
          iconButton('back', 'Back', home, 'icon tonal'),
          el('span', { className: 'space' }),
          iconButton('share', 'Share', () => Native.share(shareText(r)), 'icon tonal'),
          iconButton('edit', 'Edit', () => edit(current(r)), 'icon tonal')),
        el('div', { className: 'caption' }, el('h2', { textContent: r.title }))),
      el('div', { className: 'chips' }, ...[tags.course, tags.type, tags.cuisine].filter(Boolean)
        .map(v => el('span', { className: 'chip', textContent: v }))),
      stars(r),
      r.description && el('p', { textContent: r.description }),
      lastMade(r),
      el('dl', { className: 'panel' },
        ...(web ? row('Source', el('a', { href: r.url, textContent: r.url })) : []),
        ...(r.servings ? row('Serving size', size,
          base && button('−', () => step(-1), 'step'), base && button('+', () => step(1), 'step')) : []),
        ...(r.prep ? row('Prep time', duration(r.prep)) : []),
        ...(r.cook ? row('Cook time', duration(r.cook)) : []),
        ...(!r.prep && !r.cook && r.minutes ? row('Total time', duration(r.minutes)) : [])),
      section('Ingredients', ingredients,
        button('Copy ingredients', () => Native.copy([...ingredients.querySelectorAll('li')].map(li => li.textContent).join('\n')), 'text')),
      el('div', { className: 'heading' }, el('h2', { textContent: 'Instructions' }), cookMode()),
      ...r.steps.map((s, i) => el('section', { className: 'panel step-card', onclick: e => e.currentTarget.classList.toggle('done') },
        el('h3', { textContent: 'Step ' + (i + 1) }), el('p', { textContent: s }))),
      r.nutrition?.length && section('Nutrition',
        el('p', { className: 'meta', textContent: 'Amount per serving' }),
        el('dl', {}, ...r.nutrition.flatMap(([label, amount]) => row(label, amount)))),
      comments(r),
      button('Delete recipe', () => {
        if (confirm('Delete this recipe?') && persist(recipes.filter(x => x.id !== r.id))) home();
      }, 'text'));
    draw();
  }

  function cookMode() {
    let on = false;
    const toggle = button('Cook mode', () => {
      on = !on;
      Native.keepAwake(on);
      toggle.className = on ? 'chip selected' : 'chip';
      toggle.ariaPressed = String(on);
    }, 'chip');
    return toggle;
  }

  const shareText = r => [r.title, '', 'Ingredients', ...r.ingredients, '', 'Method', ...r.steps, '', r.url].join('\n').trim();

  function edit(r) {
    const old = r || { title: '', servings: '', minutes: 0, ingredients: [], steps: [], url: '' };
    const saved = recipes.find(x => x.id === old.id);
    const tags = Recipe.classify(old);
    const inputs = {};
    const add = (key, label, value, list, rows) => {
      const input = el(rows ? 'textarea' : 'input', { value: value || '', placeholder: ' ' });
      if (rows) input.rows = rows;
      inputs[key] = input;
      return field(label, input, list);
    };
    const known = key => [...new Set(recipes.map(x => Recipe.classify(x)[key]).filter(Boolean))];
    const options = (key, defaults) => [...new Set([...defaults, ...known(key)])].sort();
    const form = [
      add('title', 'Name', old.title),
      add('description', 'Description', old.description, null, 3),
      add('course', 'Course', tags.course, options('course', ['Breakfast', 'Main', 'Side', 'Salad', 'Soup', 'Dessert', 'Snack', 'Appetiser', 'Baking', 'Drink'])),
      add('type', 'Type', tags.type, options('type', ['Beef', 'Chicken', 'Lamb', 'Pork', 'Seafood', 'Turkey', 'Vegetarian'])),
      add('cuisine', 'Cuisine', tags.cuisine, options('cuisine', ['Lebanese', 'Italian', 'Indian', 'Chinese', 'Thai', 'Mexican', 'Greek', 'Australian'])),
      add('image', 'Photo link (https)', old.image),
      add('servings', 'Serves', old.servings),
      add('prep', 'Prep minutes', old.prep),
      add('cook', 'Cook minutes', old.cook),
      add('ingredients', 'Ingredients (one per line)', old.ingredients.join('\n'), null, 8),
      add('steps', 'Method (one step per line)', old.steps.join('\n'), null, 8)
    ];
    const text = key => inputs[key].value.trim();
    const lines = key => inputs[key].value.split('\n').map(s => s.trim()).filter(Boolean);
    const number = key => parseInt(inputs[key].value, 10) || 0;
    const cancel = () => (saved ? detail(saved) : home());
    show('edit', appBar(saved ? 'Edit recipe' : 'New recipe', cancel), ...form,
      button('Save', () => {
        if (!text('title')) return alert('Give the recipe a name.');
        const next = {
          ...old,
          id: old.id || crypto.randomUUID?.() || String(Date.now() + Math.random()),
          title: text('title'),
          description: text('description'),
          image: text('image'),
          servings: text('servings'),
          prep: number('prep'),
          cook: number('cook'),
          minutes: number('prep') + number('cook') === (old.prep || 0) + (old.cook || 0)
            ? old.minutes : number('prep') + number('cook'),
          ingredients: lines('ingredients'),
          steps: lines('steps')
        };
        // Store a tag only when it was changed, so automatic ones can still improve.
        for (const key of ['course', 'type', 'cuisine']) if (text(key) !== tags[key]) next[key] = text(key);
        if (persist([...recipes.filter(x => x.id !== next.id), next])) detail(next);
      }),
      button('Cancel', cancel, 'text'));
  }

  // Importing a link again updates that recipe instead of adding a copy.
  function review(recipe) {
    const same = recipes.find(x => x.url && x.url === recipe.url);
    edit(same ? { ...same, ...recipe, id: same.id } : recipe);
  }

  function paste(url) {
    const box = el('textarea', { rows: 14, placeholder: 'Paste the recipe here, including the "Ingredients" and "Method" headings' });
    show('paste', appBar('Paste recipe', home), box,
      button('Read recipe', () => {
        const recipe = Recipe.parseText(box.value, '', url);
        if (recipe) return edit(recipe);
        alert('I need an "Ingredients" line and a "Method" (or "Instructions") line.');
      }),
      button('Cancel', home, 'text'));
  }

  function importLink(text) {
    const url = Recipe.firstUrl(text);
    if (!url) return alert("That doesn't look like a link.");
    waiting = url;
    show('loading', appBar('Importing', home), el('div', { className: 'progress' }), el('p', { textContent: 'Fetching the recipe…' }));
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
      if (document.querySelector('.scrim')) { closeSheet(); return true; }
      if (view === 'list') return false;
      home();
      return true;
    }
  };
})();
