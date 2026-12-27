const app = (() => {
  const main = document.getElementById('main');
  const stored = Native.load();
  let recipes = [];
  let broken = stored === null;
  let tombstones = [];
  // Planned meals are kept and synced alongside the recipes. Shopping ticks, extra
  // items and shared settings travel with them, marked with `of`.
  let plan = [];
  const isMeal = r => r.kind === 'meal';
  try {
    if (!broken) {
      const all = JSON.parse(stored);
      recipes = all.filter(r => !r.deleted && !isMeal(r));
      plan = all.filter(r => !r.deleted && isMeal(r));
      tombstones = all.filter(r => r.deleted);
    }
  } catch { broken = true; }
  let syncTimer = 0;
  let syncNote = '';
  let syncing = false;
  let again = false;
  let conflicts = 0;
  let view = 'list';
  let showEarlier = false;
  let waiting = '';
  let reason = '';
  let partial = null;

  // Android shows these as its own dialogs. The parts are title, message and button names.
  const say = (title, message = '') => alert([title, message].join('\u0001'));
  const ask = (title, message, yes, no = 'Cancel') => confirm([title, message, yes, no].join('\u0001'));

  const theme = dark => document.documentElement.classList.toggle('dark', !!dark);
  theme(Native.dark?.());

  // For troubleshooting. Never pass tokens or recipe text in here.
  const log = message => Native.log?.(message);
  window.onerror = (message, source, line) => log('script error: ' + message + ' at line ' + line);

  const filters = { course: '', cuisine: '', type: '' };
  let query = '';
  let quickOnly = false;
  let favouritesOnly = false;
  let onPhoto = null;
  let onDuration = null;
  let weekOf = Plan.key(new Date());
  let events = [];
  let eventsFor = '';
  let calendarNote = '';
  // Set while Plan settings is open, to take the list of calendars.
  let showCalendars = null;
  let origin = 'list';
  // What to tick when an item is added from the Coles screen.
  let colesTicks = new Map();
  let freezerShown = '';
  let freezerQuery = '';
  // What a barcode or photo is being added to.
  let capture = null;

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
    heart: 'M12 21.4l-1.5-1.3C5.4 15.4 2 12.3 2 8.5 2 5.4 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 19.6 3 22 5.4 22 8.5c0 3.8-3.4 6.9-8.5 11.6z',
    heartOutline: 'M16.5 3c-1.7 0-3.4.8-4.5 2.1C10.9 3.8 9.2 3 7.5 3 4.4 3 2 5.4 2 8.5c0 3.8 3.4 6.9 8.5 11.5L12 21.4l1.5-1.3C18.6 15.4 22 12.3 22 8.5 22 5.4 19.6 3 16.5 3zm-4.4 15.6h-.2C7.1 14.2 4 11.4 4 8.5 4 6.5 5.500 5 7.5 5c1.5 0 3 1 3.6 2.400h1.900C13.500 6 15 5 16.500 5c2 0 3.500 1.500 3.500 3.500 0 2.900-3.100 5.700-7.900 10.100z',
    search: 'M15.500 14h-.800l-.300-.300A6.500 6.500 0 109.500 16c1.600 0 3.100-.600 4.200-1.600l.300.300v.800l5 5 1.500-1.500zm-6 0a4.500 4.500 0 110-9 4.500 4.500 0 010 9z',
    filter: 'M10 18h4v-2h-4v2zM3 6v2h18V6H3zm3 7h12v-2H6v2z',
    edit: 'M3 17.2V21h3.8L17.8 10 14 6.2 3 17.2zM20.7 7a1 1 0 000-1.4l-2.3-2.3a1 1 0 00-1.4 0l-1.8 1.8L19 8.9z',
    recipes: 'M18 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V4a2 2 0 00-2-2zM6 4h5v8l-2.500-1.500L6 12z',
    plan: 'M19 3h-1V1h-2v2H8V1H6v2H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V5a2 2 0 00-2-2zm0 16H5V8h14zM7 10h5v5H7z',
    shop: 'M7 18a2 2 0 100 4 2 2 0 000-4zM1 2v2h2l3.600 7.600L5.200 14c-.800 1.300.200 3 1.800 3h12v-2H7.400l1-2h7.500c.800 0 1.400-.400 1.800-1L21.300 5c.400-.700-.100-1-.900-1H5.200l-.900-2zm16 16a2 2 0 100 4 2 2 0 000-4z',
    freezer: 'M22 11h-4.200l3.200-3.200L19.600 6.400 15 11h-2V9l4.600-4.600L16.200 3 13 6.200V2h-2v4.200L7.800 3 6.400 4.400 11 9v2H9L4.400 6.400 3 7.800 6.200 11H2v2h4.200L3 16.200l1.400 1.400L9 13h2v2l-4.600 4.600L7.800 21l3.200-3.200V22h2v-4.200l3.200 3.200 1.400-1.400L13 15v-2h2l4.600 4.600 1.400-1.400-3.200-3.200H22z',
    settings: 'M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z',
    barcode: 'M2 5h2v14H2zm3 0h1v14H5zm3 0h3v14H8zm4 0h1v14h-1zm3 0h2v14h-2zm3 0h1v14h-1zm2 0h2v14h-2z',
    camera: 'M9 3L7.200 5H4a2 2 0 00-2 2v12a2 2 0 002 2h16a2 2 0 002-2V7a2 2 0 00-2-2h-3.200L15 3zm3 15a5 5 0 110-10 5 5 0 010 10zm0-2a3 3 0 100-6 3 3 0 000 6z',
    sync: 'M12 4V1L8 5l4 4V6a6 6 0 015.200 9l1.500 1.500A8 8 0 0012 4zm0 14a6 6 0 01-5.200-9L5.300 7.500A8 8 0 0012 20v3l4-4-4-4z',
    invite: 'M15 12a4 4 0 100-8 4 4 0 000 8zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2zm9 4c-2.700 0-8 1.300-8 4v2h16v-2c0-2.700-5.300-4-8-4z',
    join: 'M11 7L9.600 8.400l2.600 2.600H2v2h10.200l-2.600 2.600L11 17l5-5zm9 12h-8v2h8a2 2 0 002-2V5a2 2 0 00-2-2h-8v2h8z',
    backup: 'M19.400 10A7.500 7.500 0 005.400 8 6 6 0 006 20h13a5 5 0 00.400-10zM14 13v4h-4v-4H7l5-5 5 5z',
    restore: 'M19.400 10A7.500 7.500 0 005.400 8 6 6 0 006 20h13a5 5 0 00.400-10zM17 13l-5 5-5-5h3V9h4v4z',
    update: 'M19 9h-4V3H9v6H5l7 7zM5 18v2h14v-2z',
    clear: 'M6 19a2 2 0 002 2h8a2 2 0 002-2V7H6zM19 4h-3.500l-1-1h-5l-1 1H5v2h14z',
    theme: 'M20 15.3l3.300-3.300L20 8.700V4h-4.700L12 .700 8.700 4H4v4.700L.700 12 4 15.300V20h4.700l3.300 3.300 3.300-3.300H20zM12 18V6a6 6 0 010 12z',
    units: 'M21 6H3a2 2 0 00-2 2v8a2 2 0 002 2h18a2 2 0 002-2V8a2 2 0 00-2-2zm0 10H3V8h2v4h2V8h2v4h2V8h2v4h2V8h2v4h2V8h2z',
    textsize: 'M9 4v3h5v12h3V7h5V4zm-6 8h3v7h3v-7h3V9H3z',
    discover: 'M12 2a10 10 0 100 20 10 10 0 000-20zm2.200 12.200L6 18l3.800-8.200L18 6z',
    share: 'M18 16c-.8 0-1.4.3-2 .8l-7.1-4.2a3 3 0 000-1.2L16 7.2A3 3 0 1015 5v.6L7.9 9.8a3 3 0 100 4.4l7.1 4.2V19a3 3 0 103-3z'
  };
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }
  const iconButton = (name, label, onclick, className) =>
    el('button', { onclick, className: className || 'icon', ariaLabel: label }, icon(name));
  const tabBar = title => {
    const header = appBar(title);
    header.append(iconButton('more', 'Settings', settings));
    return header;
  };
  const appBar = (title, back) => el('header', {}, back && iconButton('back', 'Back', back), el('h1', { textContent: title }));

  function show(name, ...nodes) {
    if (view === 'detail') {
      Native.keepAwake(false);
      Native.stopSpeaking?.();
    }
    view = name;
    document.body.className = name;
    main.replaceChildren(...nodes.filter(Boolean));
    window.scrollTo(0, 0);
  }

  function write(live, dead, meals = plan) {
    if (broken || !Native.save(JSON.stringify([...live, ...meals, ...dead]))) {
      say("Couldn't save", 'Nothing was changed. Please try again.');
      return false;
    }
    recipes = live;
    tombstones = dead;
    plan = meals;
    noteMarinades();
    return true;
  }

  function noteMarinades() {
    const ids = JSON.stringify(recipes.filter(Recipe.marinates).map(r => r.id));
    if (ids !== setting('ahead')) Native.setSetting?.('ahead', ids);
  }

  // Stamps what changed and remembers deletions, so other devices can follow.
  function persist(next) {
    const now = Date.now();
    const before = new Set(recipes);
    const known = new Set(recipes.map(r => r.id));
    const live = next.map(r => (before.has(r) ? r : { ...r, updatedAt: now, ...(!known.has(r.id) && { created: r.created || now }) }));
    const ids = new Set(live.map(r => r.id));
    const dead = [
      ...tombstones.filter(t => !ids.has(t.id)),
      ...recipes.filter(r => !ids.has(r.id)).map(r => ({ id: r.id, deleted: true, updatedAt: now }))
    ];
    if (!write(live, dead)) return false;
    syncSoon();
    return true;
  }

  function savePlan(next) {
    const now = Date.now();
    const before = new Set(plan);
    const meals = next.map(m => (before.has(m) ? m : { ...m, updatedAt: now }));
    const ids = new Set(meals.map(m => m.id));
    const dead = [...tombstones.filter(t => !ids.has(t.id)), ...plan.filter(m => !ids.has(m.id)).map(m => ({ id: m.id, deleted: true, updatedAt: now }))];
    if (!write(recipes, dead, meals)) return false;
    syncSoon();
    return true;
  }

  const setting = key => Native.getSetting(key);

  function syncSoon() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncNow, 1500);
  }

  function syncStatus(text) {
    syncNote = text;
    log('sync: ' + text);
    const note = document.getElementById('sync');
    if (note) note.textContent = text;
  }

  function syncNow() {
    if (broken || !setting('repo') || !setting('token')) return;
    if (syncing) { again = true; return; }
    syncing = true;
    syncStatus('Syncing…');
    Native.pull(setting('repo'), setting('token'));
  }

  function syncDone(message) {
    syncing = false;
    syncStatus(message);
    if (again) { again = false; syncSoon(); }
  }

  const synced = () => {
    conflicts = 0;
    // Also removes photos that no recipe uses any more.
    const photos = recipes.map(r => r.photo).filter(Boolean);
    Native.syncPhotos?.(setting('repo'), setting('token'), JSON.stringify(photos));
    syncDone('Synced at ' + new Date().toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }));
    findPictures();
  };

  const closeSheet = () => document.querySelector('.scrim')?.remove();

  function scan(start) {
    waiting = 'scan';
    show('loading', appBar('Scanning', home), el('div', { className: 'progress' }), el('p', { textContent: 'Reading your recipe…' }));
    start();
  }

  function addSheet() {
    const link = el('input', { type: 'url', placeholder: ' ' });
    const act = run => () => { closeSheet(); run(); };
    const sheet = el('div', { className: 'sheet' },
      el('h2', { textContent: 'Add a recipe' }),
      field('Recipe link', link),
      button('Import from link', () => { if (Recipe.firstUrl(link.value)) { closeSheet(); importLink(link.value); } else say('Check the link', 'Paste the full web address of the recipe.'); }),
      button('Take a photo', act(() => scan(() => Native.takePhoto())), 'tonal'),
      button('Choose photos or PDF', act(() => scan(() => Native.pickFiles())), 'tonal'),
      button('Paste recipe text', act(() => paste()), 'text'),
      button('Type it in', act(() => edit()), 'text'));
    main.append(el('div', { className: 'scrim', onclick: e => { if (e.target.className === 'scrim') closeSheet(); } }, sheet));
  }

  const listRow = (name, title, note, onclick) => el('button', { className: 'row', onclick }, icon(name),
    el('span', {}, el('b', { textContent: title }), note && (typeof note === 'string' ? el('small', { textContent: note }) : note)));
  const group = (title, ...rows) => el('section', { className: 'panel group' }, el('h3', { textContent: title }), ...rows.filter(Boolean));

  const backToTab = () => ({ discover, plan: planner, shop: shopping, freezer }[origin] || home)();
  // Default shows a recipe as it was written.
  const units = () => (['us', 'metric'].includes(setting('units')) ? setting('units') : '');
  const measured = text => (units() === 'us' ? Recipe.toUS(text) : units() === 'metric' ? Recipe.toMetric(text) : text);
  const UNITS = [['Default', ''], ['Standard (US)', 'us'], ['Metric', 'metric']];
  const unitChoice = redo => el('div', { className: 'segments' }, ...UNITS.map(([label, value]) =>
    el('button', { textContent: label, className: units() === value ? 'selected' : '', ariaPressed: String(units() === value),
      onclick: () => { const at = window.scrollY; Native.setSetting('units', value); redo(); window.scrollTo(0, at); } })));

  // The types and cuisines on offer: the usual ones, any a recipe uses and any added, less those removed.
  const TAGS = {
    type: { title: 'Types', one: 'type', usual: ['Beef', 'Chicken', 'Lamb', 'Pork', 'Seafood', 'Turkey', 'Vegetarian'] },
    cuisine: { title: 'Cuisines', one: 'cuisine', usual: ['Australian', 'Chinese', 'Greek', 'Indian', 'Italian', 'Lebanese', 'Mexican', 'Thai'] }
  };
  const tagEdits = key => ({ added: [], removed: [], ...shared(key + 'Tags', {}) });
  function tagsOf(r) {
    const tags = Recipe.classify(r);
    for (const key in TAGS) if (tagEdits(key).removed.includes(tags[key])) tags[key] = '';
    return tags;
  }
  const tagList = key => {
    const { added, removed } = tagEdits(key);
    return [...new Set([...TAGS[key].usual, ...added, ...recipes.map(r => Recipe.classify(r)[key]).filter(Boolean)])]
      .filter(v => !removed.includes(v)).sort();
  };

  function tagSheet(key) {
    const { title, one } = TAGS[key];
    const chips = el('div', { className: 'chips' });
    const input = el('input', { placeholder: ' ' });
    const change = (added, removed) => {
      if (share(key + 'Tags', { added, removed })) fill();
    };
    const fill = () => chips.replaceChildren(...tagList(key).map(v => {
      const gone = chip(v + '  ✕', false, () => {
        const { added, removed } = tagEdits(key);
        change(added.filter(x => x !== v), [...removed, v]);
      });
      gone.ariaLabel = 'Remove ' + v;
      return gone;
    }));
    fill();
    const sheet = el('div', { className: 'sheet' }, el('h2', { textContent: title }),
      el('p', { className: 'meta', textContent: 'Tap one to remove it. Recipes are kept, and adding it back restores their ' + one + '.' }),
      chips,
      field('New ' + one, input),
      button('Add', () => {
        const typed = input.value.trim().replace(/\s+/g, ' ');
        if (!typed) return;
        const { added, removed } = tagEdits(key);
        const same = x => x.toLowerCase() === typed.toLowerCase();
        const name = removed.find(same) || tagList(key).find(same) || typed[0].toUpperCase() + typed.slice(1);
        input.value = '';
        change([...new Set([...added, name])], removed.filter(x => x !== name));
      }, 'tonal'),
      button('Done', () => dismiss(), 'text'));
    main.append(el('div', { className: 'scrim', onclick: e => { if (e.target.className === 'scrim') dismiss(); } }, sheet));
  }

  const SIZES = [['Small', 'small'], ['Medium', 'medium'], ['Large', 'large'], ['Extra large', 'xlarge']];
  const textSize = () => (SIZES.some(([, v]) => v === setting('textSize')) ? setting('textSize') : 'medium');

  function sizePicker(redo) {
    const select = el('select', { className: 'units', ariaLabel: 'Text size' },
      ...SIZES.map(([label, value]) => el('option', { textContent: label + ' text', value })));
    select.value = textSize();
    select.onchange = () => { Native.setSetting('textSize', select.value); redo(select.value); };
    return select;
  }

  // A row whose value is picked from the phone's own list.
  function choiceRow(name, title, options, value, pick) {
    const select = el('select', { ariaLabel: title }, ...options.map(([label, v]) => el('option', { textContent: label, value: v })));
    select.value = value;
    select.onchange = () => { const at = window.scrollY; pick(select.value); settings(); window.scrollTo(0, at); };
    return el('label', { className: 'row choice' }, icon(name), el('b', { textContent: title }), select);
  }

  function settings() {
    const connected = !!(setting('repo') && setting('token'));
    const expiry = connected && setting('tokenExpiry') ? ' · token expires ' + date(setting('tokenExpiry').slice(0, 10)) : '';
    const sites = sources().map(x => x.name).join(', ');
    // Once connected, joining again is only needed when sync fails or the token is running out.
    const canJoin = !connected || (tokenDays() ?? 99) <= 14 || syncNote.startsWith('Couldn');
    show('settings', appBar('Settings', backToTab),
      group('Display',
        choiceRow('theme', 'Theme', [['Same as phone', ''], ['Light', 'light'], ['Dark', 'dark']], setting('theme'),
          value => { Native.setSetting('theme', value); Native.appearance?.(value); }),
        choiceRow('units', 'Measurements', UNITS, units(), value => Native.setSetting('units', value)),
        choiceRow('textsize', 'Recipe text size', SIZES, textSize(), value => Native.setSetting('textSize', value))),
      group('Recipes',
        listRow('discover', 'Recipe websites', sites || 'None', websiteSheet),
        ...Object.keys(TAGS).map(key => listRow('filter', TAGS[key].title, tagList(key).join(', ') || 'None', () => tagSheet(key)))),
      group('Meal plan',
        listRow('plan', 'Planning and reminders', 'Who you cook for, days and reminders', planSettings)),
      group('Sync and family',
        listRow('sync', 'Sync', el('small', { id: 'sync', textContent: syncNote || (connected ? 'Ready' + expiry : 'Not set up') }), syncSheet),
        connected && listRow('invite', 'Invite family', '', inviteSheet),
        canJoin && listRow('join', 'Join with an invite', '', joinSheet)),
      group('Backup',
        listRow('backup', 'Back up recipes', 'Photos not included', () => Native.exportBackup(JSON.stringify([...recipes, ...plan]))),
        listRow('restore', 'Restore from backup', '', () => Native.importBackup())),
      group('About',
        listRow('update', 'Check for update', el('small', { id: 'update', textContent: 'Version ' + Native.version() }), () => {
          document.getElementById('update').textContent = 'Checking…';
          Native.checkUpdate();
        }),
        listRow('share', 'Share logs', 'For fixing problems. Your token is left out.', () => Native.shareLog()),
        listRow('clear', 'Clear logs', '', () => { Native.clearLog(); say('Logs cleared'); }),
        // Only for a phone that still has some from before.
        [...recipes, ...plan].some(isSample) && listRow('clear', 'Remove sample data', '', removeSample)));
  }

  function syncSheet() {
    const repo = el('input', { value: setting('repo'), placeholder: ' ', autocapitalize: 'off' });
    const token = el('input', { type: 'password', value: setting('token'), placeholder: ' ' });
    sheetOf('Sync',
      el('p', { className: 'meta', textContent: 'Keeps your phones in step through a private GitHub repo.' }),
      field('Private repo (owner/name)', repo),
      field('GitHub token (or paste a family invite)', token),
      button('Save and sync', () => {
        // An invite pasted here is joined, not saved as if it were a token.
        const invite = [token.value, repo.value].find(v => /PANTRY-[\w-]{20}/.test(v));
        if (invite) return join(invite);
        const name = repo.value.trim();
        if (name && !/^[\w.-]+\/[\w.-]+$/.test(name)) return say('Check the repo name', 'Enter it as owner/name, for example yourname/pantry-data.');
        Native.setSetting('repo', name);
        Native.setSetting('token', token.value.trim());
        closeSheet();
        settings();
        if (name) syncNow(); else syncStatus('Sync is off');
      }));
  }

  const DOWNLOAD = 'https://github.com/mahmouddraj/Pantry/releases/latest/download/pantry.apk';

  function inviteSheet() {
    const token = el('input', { type: 'password', value: setting('familyToken'), placeholder: ' ', autocomplete: 'off' });
    sheetOf('Invite family',
      el('p', { className: 'meta', textContent: 'Best: make a second GitHub token for the family (same repo, Contents read and write) and paste it here. Deleting it later removes their access without affecting yours.' }),
      field('Family token (optional)', token),
      el('p', { className: 'meta', textContent: 'Anyone with the invite can see and change everything in Pantry. Send it only to family.' }),
      button('Send invite', () => {
        const own = !token.value.trim();
        const code = Sync.invite(setting('repo'), token.value.trim() || setting('token'));
        if (!code) return say('Check the token', "That doesn't look like a GitHub token. Copy it again from GitHub.");
        if (own && !ask('Send your own token?', 'To remove their access later, you would have to replace your token.', 'Send mine')) return;
        // Ask GitHub first, so a dead token isn't sent to anyone.
        checkToken(setting('repo'), token.value.trim() || setting('token'), problem => {
          if (problem) return say("Invite not sent", problem + (own ? ' Replace your token in Sync settings.' : ' Make a new family token, or clear the box to send yours.'));
          Native.setSetting('familyToken', token.value.trim());
          closeSheet();
          Native.share('Join our Pantry!\n\n1. Install the app: ' + DOWNLOAD
            + '\n2. Then share this whole message to Pantry, or paste it in Settings → Join with an invite.\n\n' + code);
        });
      }));
  }

  let onChecked = null;
  function checkToken(repo, token, then) {
    onChecked = then;
    Native.checkToken(repo, token);
  }

  function joinSheet() {
    const code = el('textarea', { rows: 4, placeholder: ' ' });
    sheetOf('Join your family',
      field('Paste the invite message', code),
      button('Join', () => join(code.value)));
  }

  function join(text) {
    const found = Sync.readInvite(text);
    if (!found) return say("Invite isn't complete", 'Copy the whole message and try again.');
    if (!ask('Join this family?', 'This phone will sync with ' + found.repo + '. What is already on it will be shared with them.\n\nOnly join if a family member sent the invite.', 'Join')) return;
    checkToken(found.repo, found.token, problem => {
      // Whatever this phone had stays as it was.
      if (problem) return say("Couldn't join", problem + ' Ask for a new invite.');
      Native.setSetting('repo', found.repo);
      Native.setSetting('token', found.token);
      Native.setSetting('tokenExpiry', '');
      closeSheet();
      home();
      syncNow();
      say("You're in", 'Recipes will appear in a moment.');
    });
  }

  // Sample entries made by earlier versions. Every id starts with "sample-".
  const isSample = r => [r.id, r.recipeId, r.leftoverOf, r.freezerId].some(v => String(v || '').startsWith('sample-'));

  function removeSample() {
    if (!ask('Remove sample data?', 'Only the made-up entries are removed. Your own stay.', 'Remove')) return;
    const rest = plan.filter(m => !isSample(m))
      // Anything of yours in the sample freezer moves to another.
      .map(m => (m.of === 'frozen' && m.freezer === 'sample-freezer' ? { ...m, freezer: 'freezer-main' } : m));
    if (persist(recipes.filter(r => !isSample(r))) && savePlan(rest)) {
      settings();
      say('Sample data removed');
    }
  }

  const PLURALS = { Breakfast: 'Breakfast', Main: 'Mains', Side: 'Sides', Dessert: 'Desserts', Snack: 'Snacks' };
  const chip = (label, selected, onclick) => el('button', {
    textContent: label, onclick, className: selected ? 'chip selected' : 'chip', ariaPressed: String(selected)
  });

  const FOODS = { Lamb: '🍖', Chicken: '🍗', Beef: '🥩', Pork: '🥓', Turkey: '🦃', Seafood: '🐟', Vegetarian: '🥗' };
  const placeholder = (r, t = Recipe.classify(r)) =>
    el('span', { textContent: FOODS[t.type] || (t.course === 'Dessert' ? '🍰' : t.course === 'Breakfast' ? '🍳' : '🍽️'), ariaHidden: 'true' });

  const sortKey = () => (Recipe.SORTS[setting('sort')] ? setting('sort') : 'name');

  function filterSheet(tagged, draw) {
    const body = el('div');
    const fill = () => body.replaceChildren(...[['type', 'Type'], ['cuisine', 'Cuisine']].map(([key, label]) => {
      const values = [...new Set(tagged.map(([, t]) => t[key]).filter(Boolean))].sort();
      return el('div', {}, el('h3', { textContent: label }),
        values.length ? el('div', { className: 'chips' }, ...values.map(v => chip(v, filters[key] === v,
          () => { filters[key] = filters[key] === v ? '' : v; fill(); draw(); })))
          : el('p', { className: 'meta', textContent: 'Nothing tagged yet.' }));
    }));
    fill();
    const order = el('div', { className: 'chips' });
    const drawOrder = () => order.replaceChildren(...Object.entries(Recipe.SORTS).map(([key, [label]]) =>
      chip(label, sortKey() === key, () => { Native.setSetting('sort', key); drawOrder(); draw(); })));
    drawOrder();
    const sheet = el('div', { className: 'sheet' }, el('h2', { textContent: 'Sort and filter' }), el('h3', { textContent: 'Sort by' }), order, body,
      button('Show recipes', closeSheet),
      button('Clear filters', () => { filters.type = filters.cuisine = ''; fill(); draw(); }, 'text'));
    main.append(el('div', { className: 'scrim', onclick: e => { if (e.target.className === 'scrim') closeSheet(); } }, sheet));
  }

  const navigation = active => el('nav', {}, ...[['Discover', discover], ['Recipes', home], ['Plan', planner], ['Shop', shopping], ['Freezer', freezer]].map(([name, go]) =>
    el('button', { className: name === active ? 'active' : '', onclick: go }, icon(name.toLowerCase()), el('span', { textContent: name }))));

  // Sites offered from the start. topics holds their own page for a topic; anything else is searched for.
  const BUILT_IN = [
    { name: 'RecipeTin Eats', home: 'https://www.recipetineats.com/', topics: { 'Quick & easy': 'category/quick-and-easy/',
      Chicken: 'category/chicken-recipes/', Pasta: 'category/pasta-recipes/', Vegetarian: 'category/vegetarian-recipes/',
      Asian: 'category/asian-recipes/', Soup: 'category/soup-recipes/', 'One pot': 'category/one-pot-recipes/', 'Slow cooker': 'category/slow-cooker-recipes/' } },
    { name: 'Simple Home Edit', home: 'https://simplehomeedit.com/', topics: { Latest: 'recipes/', Chicken: 'category/chicken/', Pasta: 'category/pasta/' } }
  ];
  const TOPICS = ['Latest', 'Quick & easy', 'Chicken', 'Pasta', 'Vegetarian', 'Asian', 'Soup', 'One pot', 'Slow cooker'];
  const hostName = url => new URL(url).hostname.replace(/^www\./, '');
  // Added sites are shared with the other phone.
  const myHomes = () => shared('sources', []).filter(u => /^https:\/\/[\w.-]+\/$/.test(u));
  const hiddenHomes = () => shared('hiddenSources', []);
  const sources = () => [...BUILT_IN.filter(x => !hiddenHomes().includes(x.home)),
    ...myHomes().map(home => ({ name: hostName(home), home, topics: {} }))];
  const pages = new Map();
  const adding = new Set();
  let topic = 'Latest';
  let searched4 = '';
  const pageOf = site => {
    if (searched4) return site.home + '?s=' + encodeURIComponent(searched4);
    const own = site.topics[topic];
    if (own !== undefined) return site.home + own;
    return topic === 'Latest' ? site.home : site.home + '?s=' + encodeURIComponent(topic);
  };

  const address = url => String(url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/$/, '');
  const savedFrom = url => recipes.find(r => r.url && address(r.url) === address(url));

  function load(url) {
    pages.set(url, { loading: true });
    Native.fetch(url);
  }

  function listed(url, html, error) {
    const items = html ? Recipe.parseCards(html, url) : [];
    log('discover: ' + url + ' → ' + (error || html.length + ' characters, ' + items.length + ' recipes'));
    pages.set(url, { items, failed: !html });
    if (view === 'discover' && sources().some(x => pageOf(x) === url)) discover(true);
  }

  function discover(keepScroll) {
    const at = keepScroll === true ? window.scrollY : 0;
    origin = 'discover';
    const shown = sources().map(site => {
      const url = pageOf(site);
      if (!pages.has(url)) load(url);
      return { site, url, ...pages.get(url) };
    });
    // One from each site in turn, so no site fills the top of the list.
    const found = [];
    const seen = new Set();
    for (let i = 0; shown.some(x => i < (x.items?.length || 0)); i++) {
      for (const { site, items } of shown) {
        const item = items?.[i];
        if (item && !seen.has(address(item.url))) { seen.add(address(item.url)); found.push({ ...item, site: site.name }); }
      }
    }
    const loading = shown.some(x => x.loading);
    const failed = shown.filter(x => x.failed);
    const retry = () => { for (const x of failed) pages.delete(x.url); };
    const open = (name, query) => {
      topic = name; searched4 = query || '';
      for (const x of sources()) if (pages.get(pageOf(x))?.failed) pages.delete(pageOf(x));
      discover();
    };
    const search = el('input', { type: 'search', placeholder: 'Search all websites', value: searched4, enterKeyHint: 'search' });
    const go = () => { const q = search.value.trim(); if (q) { search.blur(); open('', q); } else if (searched4) open('Latest'); };
    search.onkeydown = e => { if (e.key === 'Enter') go(); };

    const card = item => {
      const saved = savedFrom(item.url);
      const add = button(saved ? 'Added ✓' : adding.has(item.url) ? 'Adding…' : 'Add', () => {
        if (saved) return detail(saved);
        if (adding.has(item.url)) return;
        adding.add(item.url);
        discover(true);
        Native.fetch(item.url);
      }, saved ? 'text' : 'tonal');
      return el('div', { className: 'card found' },
        // Opens the recipe on the website, to read before adding.
        el('a', { href: item.url },
          el('div', { className: 'thumb' }, el('span', { textContent: '🍽️' }), item.image && picture(item.image)),
          el('div', { className: 'title', textContent: item.title }),
          el('div', { className: 'meta', textContent: item.site })),
        add);
    };

    const header = tabBar('Discover');
    show('discover', header,
      tokenWarning(),
      !recipes.length && !setting('repo') && button('Join your family with an invite', joinSheet, 'text'),
      ...usedCards(),
      el('div', { className: 'search' }, search, iconButton('search', 'Search', go)),
      el('div', { className: 'chips scroll' }, ...TOPICS.map(name => chip(name, !searched4 && topic === name, () => open(name)))),
      loading && el('div', { className: 'progress' }),
      !shown.length && el('p', { className: 'meta empty', textContent: 'No websites yet.' }),
      !shown.length && button('Add websites', () => { settings(); websiteSheet(); }, 'tonal'),
      failed.length && el('p', { className: 'meta empty', textContent: "Couldn't load " + failed.map(x => x.site.name).join(', ') + ". Check you're online." }),
      failed.length && button('Try again', () => { retry(); discover(); }, 'tonal'),
      shown.length && !loading && !failed.length && !found.length && el('p', { className: 'meta empty', textContent: searched4 ? 'Nothing found. Try another word.' : 'No recipes found.' }),
      found.length && el('div', { className: 'cards' }, ...found.map(card)),
      navigation('Discover'));
    window.scrollTo(0, at);
  }

  function websiteSheet() {
    const chips = el('div', { className: 'chips' });
    const link = el('input', { type: 'url', placeholder: ' ', autocapitalize: 'off' });
    const fill = () => chips.replaceChildren(...sources().map(site => {
      const gone = chip(site.name + '  ✕', false, () => {
        const done = BUILT_IN.some(x => x.home === site.home)
          ? share('hiddenSources', [...hiddenHomes(), site.home])
          : share('sources', myHomes().filter(u => u !== site.home));
        if (done) fill();
      });
      gone.ariaLabel = 'Remove ' + site.name;
      return gone;
    }));
    fill();
    sheetOf('Recipe websites',
      el('p', { className: 'meta', textContent: 'Discover shows recipes from all of these. Tap one to remove it.' }),
      chips,
      field('New website address', link),
      el('p', { className: 'meta', textContent: 'Most recipe blogs work. Some sites lay out their pages in ways Pantry can’t read.' }),
      button('Add website', () => {
        let home = '';
        try {
          const typed = link.value.trim();
          const url = new URL(/^https?:\/\//i.test(typed) ? typed : 'https://' + typed);
          if (url.hostname.includes('.')) home = 'https://' + url.hostname + '/';
        } catch { /* said below */ }
        if (!home) return say('Check the address', 'Enter a website such as recipetineats.com.');
        const usual = BUILT_IN.find(x => hostName(x.home) === hostName(home));
        const done = usual ? share('hiddenSources', hiddenHomes().filter(u => u !== usual.home))
          : sources().some(x => hostName(x.home) === hostName(home)) || share('sources', [...myHomes(), home]);
        if (!done) return;
        link.value = '';
        fill();
      }, 'tonal'));
  }

  // One tap on Add saves the recipe without leaving the list.
  function added(url, html) {
    adding.delete(url);
    const recipe = html && Recipe.parseRecipe(html, url);
    if (!Recipe.complete(recipe)) {
      // Fall back to the usual import, which can try harder or explain.
      if (view === 'discover') importLink(url);
      return;
    }
    if (!savedFrom(url)) persist([...recipes, { ...recipe, id: crypto.randomUUID?.() || String(Date.now() + Math.random()) }]);
    if (view === 'discover' && !document.querySelector('.scrim')) discover(true);
  }

  const leave = () => (origin === 'discover' ? discover() : origin === 'plan' ? planner() : home());

  // Days left before the sync token stops working.
  function tokenDays() {
    const end = Date.parse((setting('tokenExpiry') || '').slice(0, 10));
    return setting('token') && end ? Math.ceil((end - Date.now()) / 86400000) : null;
  }
  const tokenWarning = () => {
    const days = tokenDays();
    return days !== null && days <= 14 && el('button', { className: 'warning', onclick: () => { settings(); syncSheet(); },
      textContent: (days > 0 ? 'Your sync token expires in ' + days + (days === 1 ? ' day' : ' days') : 'Your sync token has expired') + '. Tap to replace it.' });
  };

  function home() {
    origin = 'list';
    const search = el('input', { type: 'search', placeholder: 'Search recipes', value: query });
    const courses = el('div', { className: 'chips scroll' });
    const active = el('div', { className: 'chips' });
    const results = el('div', { className: 'cards' });
    const tagged = recipes.map(r => [r, tagsOf(r)]);
    function draw() {
      query = search.value;
      const q = query.toLowerCase();
      for (const key of ['type', 'cuisine']) if (!tagged.some(([, t]) => t[key] === filters[key])) filters[key] = '';
      courses.replaceChildren(
        chip('All', !filters.course && !favouritesOnly && !quickOnly, () => {
          filters.course = ''; favouritesOnly = quickOnly = false; draw();
        }),
        chip('♥ Favourites', favouritesOnly, () => { favouritesOnly = !favouritesOnly; draw(); }),
        chip('Quick', quickOnly, () => { quickOnly = !quickOnly; draw(); }),
        ...Recipe.COURSE_NAMES.map(c => chip(PLURALS[c], filters.course === c, () => { filters.course = filters.course === c ? '' : c; draw(); })));
      active.replaceChildren(...['type', 'cuisine'].filter(k => filters[k])
        .map(k => chip(filters[k] + '  ✕', true, () => { filters[k] = ''; draw(); })));
      const found = tagged
        .filter(([, t]) => Object.keys(filters).every(k => !filters[k] || t[k] === filters[k]))
        .filter(([r]) => [r.title, ...r.ingredients].join(' ').toLowerCase().includes(q))
        .filter(([r]) => (!favouritesOnly || r.favourite) && (!quickOnly || Recipe.quick(r)))
        .sort(([a], [b]) => Recipe.SORTS[sortKey()][1](withMade(a), withMade(b)));
      results.replaceChildren(...found.map(([r, t]) => el('button', { className: 'card', onclick: () => detail(r) },
        el('div', { className: 'thumb' }, placeholder(r, t),
          photoOf(r) && picture(photoOf(r))),
        el('div', { className: 'title', textContent: r.title }),
        el('div', { className: 'meta', textContent: [r.favourite && '♥', r.rating && '★ ' + r.rating, r.minutes && duration(r.minutes), t.type].filter(Boolean).join(' · ') }))));
      if (!found.length) results.append(el('p', { className: 'meta empty', textContent: recipes.length ? 'No recipes match.' : 'No recipes yet. Tap Add recipe to start.' }));
    }
    search.oninput = draw;
    const header = tabBar('Pantry');
    show('list', header,
      broken && el('p', { textContent: "Your saved recipes couldn't be read. Saving is off so they aren't overwritten." }),
      tokenWarning(),
      ...usedCards(),
      el('div', { className: 'search' }, search, iconButton('filter', 'Filter', () => filterSheet(tagged, draw))),
      courses, active, results,
      !recipes.length && !setting('repo') && button('Join your family with an invite', joinSheet, 'text'),
      el('button', { className: 'fab', onclick: addSheet }, icon('add'), 'Add recipe'),
      navigation('Recipes'));
    draw();
    // With sync on, this waits for the other phone's changes first.
    if (!(setting('repo') && setting('token'))) findPictures();
  }

  function field(label, input, list) {
    const wrap = el('label', { className: 'field' }, input, el('span', { textContent: label }));
    if (list) {
      input.setAttribute('list', 'list-' + label);
      wrap.append(el('datalist', { id: 'list-' + label }, ...list.map(v => el('option', { value: v }))));
    }
    return wrap;
  }

  const section = (title, ...nodes) => el('section', { className: 'panel' }, el('h3', { textContent: title }), ...nodes);
  // Own photos come from the phone; web photos are saved there the first time.
  const photoOf = r => r.photo ? 'https://pantry.invalid/photo/' + r.photo
    : r.image ? 'https://pantry.invalid/web?u=' + encodeURIComponent(r.image) : '';
  // Looks for pictures one recipe at a time. What found nothing is remembered on
  // this phone, so it is only asked again if the recipe is renamed.
  let finding = null;
  const searched = () => { try { return JSON.parse(setting('noPictures3')) || []; } catch { return []; } };
  const searchKey = r => r.id + ' ' + r.title;
  function findPictures() {
    if (finding || broken || !Native.findPicture) return;
    const done = new Set(searched());
    const next = recipes.find(r => !r.photo && !r.image && !r.noPicture && !done.has(searchKey(r)) && Recipe.pictureQuery(r.title));
    if (!next) return;
    finding = next.id;
    Native.findPicture(next.id, Recipe.pictureQuery(next.title).slice(0, 100));
  }

  const picture = (src, className) => el('img', { src, className, alt: '', onerror() { this.remove(); } });
  const duration = m => [m >= 60 && Math.floor(m / 60) + ' hr', m % 60 && (m % 60) + ' min'].filter(Boolean).join(' ');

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

  // A planned dinner counts as made once its day has passed. Worked out rather than saved,
  // so removing the meal undoes it and it never overwrites the other phone's changes.
  function withMade(r) {
    const today = Plan.key(new Date());
    const made = [r.lastMade || '', ...plan.filter(m => !m.of && !m.leftoverOf && !m.freezerId && m.recipeId === r.id && m.date < today)
      .map(m => m.date)].sort().pop();
    return made ? { ...r, lastMade: made } : r;
  }

  function lastMade(r) {
    const label = el('span');
    const draw = () => { const made = withMade(r).lastMade; label.textContent = 'Last made: ' + (made ? date(made) : 'never'); };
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
          const removedComments = [...(current(r).removedComments || []), c.date];
          if (ask('Delete comment?', "This can't be undone.", 'Delete') && update(current(r), { comments: all.filter((_, j) => j !== i), removedComments })) draw();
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

  function heart(r) {
    const make = () => iconButton(current(r).favourite ? 'heart' : 'heartOutline', 'Favourite', event => {
      if (update(current(r), { favourite: !current(r).favourite })) event.currentTarget.replaceWith(make());
    }, 'icon tonal');
    return make();
  }

  const timerButtons = step => Recipe.timers(step).map(t => el('button', {
    className: 'chip timer', textContent: '⏱ ' + t.label,
    onclick: event => { event.stopPropagation(); Native.timer(t.seconds, 'Pantry: ' + t.label); }
  }));

  // An unfolded phone has room for the ingredients beside the method.
  const roomy = window.matchMedia('(min-width: 700px)');
  let relayout = null;
  roomy.addEventListener('change', () => { if (view === 'detail') relayout?.(); });

  function detail(r, wanted) {
    const ticked = new Set();
    const base = parseInt(r.servings, 10) || 0;
    // How many times the written quantities.
    let factor = base && wanted ? wanted / base : 1;
    const ingredients = el('ul', { className: 'ingredients' });
    const size = el('span', { textContent: r.servings });
    const steps = [];
    const number = n => String(Math.round(n * 10) / 10);
    const scaleButton = el('button', { className: 'link scale', onclick: () => scaleSheet() });
    function draw() {
      size.textContent = factor === 1 ? r.servings : number(base * factor);
      scaleButton.replaceChildren(icon('filter'), 'Scale & convert' + (factor === 1 ? '' : ' · ' + number(factor) + '×'));
      steps.forEach((p, i) => { p.textContent = measured(r.steps[i]); });
      ingredients.replaceChildren(...r.ingredients.map((line, i) => {
        const [amount, rest] = Recipe.scale(measured(line), factor);
        const box = el('input', { type: 'checkbox', checked: ticked.has(i),
          onchange: () => (box.checked ? ticked.add(i) : ticked.delete(i)) });
        return el('li', {}, el('label', {}, box, el('span', {}, el('b', { textContent: amount }), rest)));
      }));
    }
    function scaleSheet() {
      const body = el('div');
      const change = next => { factor = next; draw(); fill(); };
      const fill = () => body.replaceChildren(...[
        el('div', { className: 'segments' }, ...[['½', 0.5], ['1', 1], ['1½', 1.5], ['2', 2], ['3', 3], ['4', 4]].map(([label, value]) =>
          el('button', { textContent: label, className: factor === value ? 'selected' : '', ariaPressed: String(factor === value),
            ariaLabel: value + ' times', onclick: () => change(value) }))),
        base && el('div', { className: 'made' }, el('span', { textContent: 'Serves' }),
          button('−', () => change(Math.max(1, Math.ceil(base * factor) - 1) / base), 'step'),
          el('b', { textContent: number(base * factor) }),
          button('+', () => change((Math.floor(base * factor) + 1) / base), 'step')),
        el('h3', { textContent: 'Units' }),
        unitChoice(() => { draw(); fill(); })
      ].filter(Boolean));
      fill();
      sheetOf('Scale ingredients', body, button('Done', closeSheet, 'text'));
    }
    const tags = tagsOf(r);
    const stat = (label, ...value) => el('div', { className: 'stat' }, el('small', { textContent: label }), el('div', {}, ...value));
    const stats = [
      r.prep && stat('Prep', duration(r.prep)),
      r.cook && stat('Cook', duration(r.cook)),
      !r.prep && !r.cook && r.minutes && stat('Time', duration(r.minutes)),
      r.servings && stat('Serves', size)
    ].filter(Boolean);
    let site = '';
    try { if (/^https?:/i.test(r.url)) site = new URL(r.url).hostname.replace(/^www\./, ''); } catch { /* no link shown */ }

    const panels = {
      Ingredients: el('div', {}, ingredients,
        button('Copy ingredients', () => Native.copy([...ingredients.querySelectorAll('li')].map(li => li.textContent).join('\n')), 'text')),
      Method: el('div', {}, el('div', { className: 'heading' }, el('span', { className: 'meta', textContent: 'Tap a step when done' }), cookMode()),
        ...r.steps.map((s, i) => el('section', { className: 'step-card', onclick: e => e.currentTarget.classList.toggle('done') },
          el('b', { textContent: i + 1 }), el('div', {}, (steps[i] = el('p')), ...timerButtons(s))))),
      Notes: el('div', {}, lastMade(r), comments(r),
        r.nutrition?.length && el('section', { className: 'panel' }, el('h3', { textContent: 'Nutrition per serving' }),
          el('dl', {}, ...r.nutrition.flatMap(([label, amount]) => [el('dt', { textContent: label }), el('dd', { textContent: amount })]))),
        button('Delete recipe', () => {
          if (ask('Delete ' + r.title + '?', "It will be removed from every synced phone. This can't be undone.", 'Delete') && persist(recipes.filter(x => x.id !== r.id))) leave();
        }, 'text'))
    };
    // Reads the ingredients, then the method a step at a time.
    let player = null;
    let at = 0;
    const cooking = () => !!panels.Method.querySelector('.chip.selected');
    function say1() {
      const cards = [...panels.Method.querySelectorAll('.step-card')];
      cards.forEach((card, i) => card.classList.toggle('speaking', i === at - 1));
      const lines = at ? [cards[at - 1].querySelector('p').textContent]
        : [...ingredients.querySelectorAll('li')].map(li => li.textContent);
      player.querySelector('b').textContent = at ? 'Step ' + at + ' of ' + cards.length : 'Ingredients';
      player.querySelector('[aria-label=Previous]').disabled = !at;
      player.querySelector('[aria-label=Next]').disabled = at >= cards.length;
      open(at ? 'Method' : 'Ingredients');
      if (at) cards[at - 1].scrollIntoView({ block: 'center' });
      Native.speak(lines.map(Recipe.spoken).join('\n'));
    }
    function stopReading() {
      Native.stopSpeaking();
      Native.keepAwake(cooking());
      player.remove();
      player = null;
      main.classList.remove('reading-aloud');
      for (const card of panels.Method.querySelectorAll('.speaking')) card.classList.remove('speaking');
    }
    function readAloud() {
      if (player) return say1();
      const cards = [...panels.Method.querySelectorAll('.step-card')];
      // From the method, carry on at the first step not yet ticked off.
      const next = Math.max(0, cards.findIndex(c => !c.classList.contains('done')));
      const onMethod = roomy.matches ? next > 0 : !panels.Method.hidden;
      at = onMethod && cards.length ? next + 1 : 0;
      const move = by => () => { at += by; say1(); };
      const control = (label, onclick) => el('button', { textContent: label, ariaLabel: label, onclick });
      player = el('div', { className: 'player' }, el('b'), el('div', {},
        control('Previous', move(-1)), control('Repeat', move(0)), control('Next', move(1)), control('Stop', stopReading)));
      main.append(player);
      main.classList.add('reading-aloud');
      Native.keepAwake(true);
      say1();
    }

    const tabs = el('div', { className: 'tabs', role: 'tablist' });
    let shown = 'Ingredients';
    const open = wantedTab => {
      shown = wantedTab;
      // Side by side, the ingredients are always showing, so the tabs choose between the rest.
      const name = roomy.matches && wantedTab === 'Ingredients' ? 'Method' : wantedTab;
      tabs.replaceChildren(...Object.keys(panels).map(key => el('button', {
        textContent: key, role: 'tab', ariaSelected: String(key === name), onclick: () => open(key) })));
      for (const [key, panel] of Object.entries(panels)) panel.hidden = key !== name && !(roomy.matches && key === 'Ingredients');
    };
    relayout = () => open(shown);

    show('detail',
      el('div', { className: photoOf(r) ? 'hero photo' : 'hero' },
        photoOf(r) && picture(photoOf(r)),
        el('div', { className: 'bar' },
          iconButton('back', 'Back', leave, 'icon tonal'),
          el('span', { className: 'space' }),
          heart(r),
          iconButton('share', 'Share', () => Native.share(shareText(r)), 'icon tonal'),
          iconButton('edit', 'Edit', () => edit(current(r)), 'icon tonal'))),
      el('h2', { textContent: r.title }),
      el('div', { className: 'meta' }, [tags.course, tags.type, tags.cuisine].filter(Boolean).join(' · '),
        site && el('a', { href: r.url, textContent: site })),
      stars(r),
      stats.length && el('div', { className: 'stats' }, ...stats),
      r.description && el('p', { className: 'description', textContent: r.description, onclick: e => e.currentTarget.classList.toggle('open') }),
      button('Add to meal plan', () => daySheet(current(r)), 'tonal'),
      el('div', { className: 'cooking' }, tabs,
        el('div', { className: 'tools' }, scaleButton, el('button', { className: 'link', textContent: 'Read aloud', onclick: readAloud }),
          sizePicker(size => { resize(size); })),
        ...Object.values(panels)));
    function resize(size) {
      for (const [key, panel] of Object.entries(panels)) panel.className = 'reading ' + size + ' for-' + key.toLowerCase();
    }
    resize(textSize());
    open('Ingredients');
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
    const tags = tagsOf(old);
    const inputs = {};
    const add = (key, label, value, list, rows) => {
      const input = el(rows ? 'textarea' : 'input', { value: value || '', placeholder: ' ' });
      if (rows) input.rows = rows;
      inputs[key] = input;
      return field(label, input, list);
    };
    const picked = { type: tags.type, cuisine: tags.cuisine };
    const tagPicker = key => {
      const chips = el('div', { className: 'chips' });
      const draw = () => chips.replaceChildren(...[...new Set([...tagList(key), picked[key]].filter(Boolean))].sort().map(v =>
        chip(v, picked[key] === v, () => { picked[key] = picked[key] === v ? '' : v; draw(); })));
      draw();
      return el('div', {}, el('h3', { textContent: key === 'type' ? 'Type' : 'Cuisine' }), chips);
    };
    // Times are chosen on the clock dial, read as hours and minutes.
    const times = { prep: old.prep || 0, cook: old.cook || 0 };
    const timeInputs = {};
    const timeField = (key, label, value) => {
      const input = el('input', { readOnly: true, placeholder: ' ', value: value ? duration(value) : '',
        onclick: () => Native.pickDuration(key, label, times[key]) });
      timeInputs[key] = input;
      return field(label, input);
    };
    onDuration = (key, minutes) => {
      times[key] = minutes;
      timeInputs[key].value = minutes ? duration(minutes) : '';
    };
    let course = tags.course;
    const coursePicker = el('div', { className: 'chips' });
    const drawCourses = () => coursePicker.replaceChildren(...Recipe.COURSE_NAMES.map(c => chip(c, course === c, () => {
      course = course === c ? '' : c;
      drawCourses();
    })));
    drawCourses();
    let ahead = old.ahead || '';
    const aheadPicker = el('div', { className: 'chips' });
    const drawAhead = () => aheadPicker.replaceChildren(...[['Automatic', ''], ['Yes', 'yes'], ['No', 'no']].map(([label, value]) =>
      chip(label, ahead === value, () => { ahead = value; drawAhead(); })));
    drawAhead();
    let photo = old.photo || '';
    const preview = el('div', { className: 'photo-field' });
    const drawPhoto = () => {
      const src = photoOf({ photo, image: inputs.image?.value.trim() ?? old.image });
      preview.replaceChildren(...[
        src && picture(src, 'preview'),
        button('Take a photo', () => Native.recipeCamera(), 'tonal'),
        button('Choose a photo', () => Native.recipePhoto(), 'tonal'),
        photo && button('Remove my photo', () => { photo = ''; drawPhoto(); }, 'text'),
        !photo && (inputs.image?.value ?? old.image) && button('Remove picture', () => { inputs.image.value = ''; drawPhoto(); }, 'text')
      ].filter(Boolean));
    };
    onPhoto = name => { photo = name; drawPhoto(); };
    drawPhoto();
    const form = [
      preview,
      add('title', 'Name', old.title),
      add('description', 'Description', old.description, null, 3),
      el('div', {}, el('h3', { textContent: 'Course' }), coursePicker),
      tagPicker('type'),
      tagPicker('cuisine'),
      el('div', {}, el('h3', { textContent: 'Marinate the day before' }), aheadPicker),
      add('image', 'Photo link (https)', old.image),
      add('servings', 'Serves', old.servings),
      timeField('prep', 'Prep time', old.prep),
      timeField('cook', 'Cook time', old.cook),
      add('ingredients', 'Ingredients (one per line)', old.ingredients.join('\n'), null, 8),
      // For a scan or paste that put the method in with the ingredients.
      button('Move to method from the cursor down', () => {
        const from = inputs.ingredients.value.lastIndexOf('\n', inputs.ingredients.selectionStart - 1) + 1;
        const moved = inputs.ingredients.value.slice(from).trim();
        if (!from || !moved) return say('Choose where the method starts', 'Tap the first line of the method in the ingredients box, then tap this again.');
        inputs.ingredients.value = inputs.ingredients.value.slice(0, from).trim();
        inputs.steps.value = [moved, inputs.steps.value.trim()].filter(Boolean).join('\n');
      }, 'text'),
      add('steps', 'Method (one step per line)', old.steps.join('\n'), null, 8)
    ];
    const text = key => inputs[key].value.trim();
    const lines = key => inputs[key].value.split('\n').map(s => s.trim()).filter(Boolean);
    const cancel = () => (saved ? detail(saved) : home());
    show('edit', appBar(saved ? 'Edit recipe' : 'New recipe', cancel), ...form,
      button('Save', () => {
        if (!text('title')) return say('Name needed', 'Give the recipe a name before saving.');
        const next = {
          ...old,
          id: old.id || crypto.randomUUID?.() || String(Date.now() + Math.random()),
          title: text('title'),
          description: text('description'),
          image: text('image'),
          photo,
          servings: text('servings'),
          prep: times.prep,
          cook: times.cook,
          minutes: times.prep + times.cook === (old.prep || 0) + (old.cook || 0)
            ? old.minutes : times.prep + times.cook,
          ingredients: lines('ingredients'),
          steps: lines('steps')
        };
        // A picture someone took away isn't looked up again.
        if (next.image || next.photo) delete next.noPicture;
        else if (old.image || old.photo) next.noPicture = true;
        // Store a tag only when it was changed, so automatic ones can still improve.
        for (const key in picked) if (picked[key] !== tags[key]) next[key] = picked[key];
        if (course !== tags.course) next.course = course;
        if (ahead) next.ahead = ahead;
        else delete next.ahead;
        const twin = !saved && Recipe.duplicate(next, recipes);
        if (twin && !ask('Already saved', 'You already have "' + twin.title + '". Save another copy?', 'Save copy')) return;
        if (persist([...recipes.filter(x => x.id !== next.id), next])) detail(next);
      }),
      button('Cancel', cancel, 'text'));
  }

  // Importing a link again updates that recipe instead of adding a copy.
  function review(recipe) {
    const same = recipes.find(x => x.url && x.url === recipe.url);
    edit(same ? { ...same, ...recipe, id: same.id } : recipe);
  }

  function paste(url, text) {
    const box = el('textarea', { rows: 14, value: text || '', placeholder: 'Paste the recipe here, including the "Ingredients" and "Method" headings' });
    show('paste', appBar('Paste recipe', home), box,
      button('Read recipe', () => {
        const recipe = Recipe.parseText(box.value, '', url) || Recipe.parseCaption(box.value, url);
        if (recipe) return edit(recipe);
        say("Couldn't read the recipe", 'Add an "Ingredients" line and a "Method" line above those parts.');
      }),
      button('Cancel', home, 'text'));
  }

  function importLink(text) {
    // An invite shared to the app. Checked first, so it is never logged or fetched.
    if (/PANTRY-[\w-]{20}/.test(text)) return join(text);
    const url = Recipe.firstUrl(text);
    if (!url) return say('Check the link', 'Paste the full web address of the recipe.');
    waiting = url;
    log('import: ' + url.split('?')[0]);
    if (/^https?:\/\/([\w-]+\.)*(tiktok|instagram)\.com[\/?#]/i.test(url)) {
      home();
      return say('Link not supported', "TikTok and Instagram links don't work. Share a screenshot of the recipe instead.");
    }
    show('loading', appBar('Importing', home), el('div', { className: 'progress' }), el('p', { textContent: 'Fetching the recipe…' }));
    Native.fetch(url);
  }

  const dayName = (day, options = { weekday: 'short', day: 'numeric', month: 'short' }) =>
    Plan.parse(day).toLocaleDateString('en-AU', options).replace(',', '');
  const clock = ms => new Date(ms).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });
  const uid = () => 'meal-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  // Older versions expect every record to have a title and two lists.
  const meal = (date, recipe, title) => ({
    id: uid(), kind: 'meal', date, recipeId: recipe?.id || '', title: recipe?.title || title,
    servings: recipe ? household() || parseInt(recipe.servings, 10) || 0 : 0, ingredients: [], steps: []
  });
  const meals = () => plan.filter(m => !m.of);
  const shared = (name, fallback) => plan.find(m => m.id === 'setting-' + name)?.value ?? fallback;
  const record = (id, of, fields) => ({ id, kind: 'meal', of, title: '', ingredients: [], steps: [], ...fields });
  // Replaces any record with the same id.
  const put = (list, next) => [...list.filter(m => m.id !== next.id), next];
  const share = (name, value) => savePlan(put(plan, record('setting-' + name, 'setting', { value })));
  const household = () => shared('household', 0);
  const cookingDays = () => shared('days', [0, 1, 2, 3, 4, 5, 6]);
  const quickWeeknights = () => shared('quickWeeknights', true);
  const recipeOf = m => recipes.find(r => r.id === m.recipeId);

  // Closing a sheet over the plan redraws it, so changes show.
  const redraw = () => {
    if (view === 'plan') planner(true);
    else if (view === 'shop') shopping(true);
    else if (view === 'freezer') freezer(true);
    else if (view === 'list') home();
    else if (view === 'discover' && document.activeElement?.tagName !== 'INPUT') discover(true);
  };
  const dismiss = () => {
    if (view !== 'settings') return ['plan', 'shop', 'freezer'].includes(view) ? redraw() : closeSheet();
    const at = window.scrollY;
    settings();
    window.scrollTo(0, at);
  };

  function setHousehold(value) {
    const today = Plan.key(new Date());
    // Meals from today on change to match.
    const next = plan.map(m => {
      const r = !m.of && m.date >= today && recipeOf(m);
      return r ? { ...m, servings: value || parseInt(r.servings, 10) || 0 } : m;
    });
    return savePlan(put(next, record('setting-household', 'setting', { value })));
  }

  function planSettings() {
    const people = el('b');
    const days = el('div', { className: 'chips' });
    const reminders = el('div', { className: 'chips' });
    const defrost = el('div', { className: 'chips' });
    const marinade = el('div', { className: 'chips' });
    const nudge = el('div', { className: 'chips' });
    const nudgeTime = el('div', { className: 'chips' });
    const planTime = () => Number(setting('planTime') || 18 * 60);
    const weeknights = el('div', { className: 'chips' });
    const calendars = el('div', {});
    let found = null;
    function drawCalendars() {
      if (setting('calendar') !== 'on') {
        return calendars.replaceChildren(button('Use my calendar', () => loadEvents(Plan.week(weekOf), true), 'tonal'),
          calendarNote ? el('p', { className: 'meta', textContent: calendarNote }) : '');
      }
      if (!found) return calendars.replaceChildren(el('p', { className: 'meta', textContent: 'Looking for calendars…' }));
      const saved = setting('calendarIds').split(',').filter(id => found.some(c => c.id === id));
      // Until something is picked, it's whatever the calendar app shows.
      const picked = saved.length ? saved : found.filter(c => c.visible).map(c => c.id);
      const accounts = [...new Set(found.map(c => c.account))];
      calendars.replaceChildren(...accounts.flatMap(account => [
        el('p', { className: 'meta', textContent: account }),
        el('div', { className: 'chips' }, ...found.filter(c => c.account === account).map(c => chip(c.name, picked.includes(c.id), () => {
          const next = picked.includes(c.id) ? picked.filter(id => id !== c.id) : [...picked, c.id];
          // At least one stays on.
          if (!next.length) return;
          Native.setSetting('calendarIds', next.join(','));
          eventsFor = '';
          drawCalendars();
        })))
      ]), found.length ? '' : el('p', { className: 'meta', textContent: 'No calendars on this phone.' }));
    }
    showCalendars = list => {
      if (list) found = list;
      else Native.calendars?.();
      drawCalendars();
    };
    function draw() {
      people.textContent = household() || 'Recipe';
      days.replaceChildren(...[1, 2, 3, 4, 5, 6, 0].map(n => chip(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][n], cookingDays().includes(n), () => {
        share('days', cookingDays().includes(n) ? cookingDays().filter(d => d !== n) : [...cookingDays(), n]);
        draw();
      })));
      weeknights.replaceChildren(...[['Quick meals', true], ['Any recipe', false]].map(([label, value]) =>
        chip(label, quickWeeknights() === value, () => { share('quickWeeknights', value); draw(); })));
      reminders.replaceChildren(...[['Off', ''], ['7 am', '7'], ['12 pm', '12'], ['3 pm', '15']].map(([label, hour]) =>
        chip(label, setting('remind') === hour, () => { Native.remind?.(hour); draw(); })));
      defrost.replaceChildren(...[['Off', ''], ['8 pm', 'on']].map(([label, value]) =>
        chip(label, setting('defrost') === value, () => { Native.defrost?.(value === 'on'); draw(); })));
      marinade.replaceChildren(...[['Off', ''], ['9 am', '9'], ['12 pm', '12'], ['6 pm', '18']].map(([label, hour]) =>
        chip(label, setting('marinate') === hour, () => { Native.marinate?.(hour); draw(); })));
      // Days are numbered from Monday, as Android counts them.
      nudge.replaceChildren(...[['Off', ''], ['Mon', '1'], ['Tue', '2'], ['Wed', '3'], ['Thu', '4'], ['Fri', '5'], ['Sat', '6'], ['Sun', '7']].map(([label, day]) =>
        chip(label, setting('planDay') === day, () => { Native.planReminder?.(day, String(planTime())); draw(); })));
      const at = planTime();
      nudgeTime.replaceChildren(...(setting('planDay') ? [chip('At ' + clock(new Date(2000, 0, 1, Math.floor(at / 60), at % 60).getTime()), false,
        () => Native.pickDuration('planTime', 'Remind me at', at))] : []));
    }
    const step = by => { setHousehold(Math.max(0, Math.min(20, household() + by))); draw(); };
    onDuration = (key, minutes) => { Native.planReminder?.(setting('planDay'), String(minutes)); draw(); };
    draw();
    sheetOf('Plan settings',
      el('div', { className: 'made' }, el('span', { textContent: 'Cooking for' }),
        el('div', { className: 'stepper' }, button('−', () => step(-1), 'step'), people, button('+', () => step(1), 'step'))),
      el('h3', { textContent: 'Plan dinners on' }), days,
      el('h3', { textContent: 'Monday to Thursday' }), weeknights,
      el('p', { className: 'meta', textContent: 'Quick means 30 minutes, or 45 if nothing quicker is left. Recipes with no time don’t count.' }),
      el('h3', { textContent: 'Calendars to check' }), calendars,
      el('h3', { textContent: 'Remind me what’s for dinner' }), reminders,
      el('h3', { textContent: 'Remind me to defrost, the night before' }), defrost,
      el('h3', { textContent: 'Remind me to marinate, the day before' }), marinade,
      el('h3', { textContent: 'Remind me to plan next week' }), nudge, nudgeTime,
      el('p', { className: 'meta', textContent: 'Reminders are for this phone only.' }),
      button('Done', dismiss));
    showCalendars();
  }

  function sheetOf(title, ...nodes) {
    closeSheet();
    const sheet = el('div', { className: 'sheet' }, el('h2', { textContent: title }), ...nodes.filter(Boolean));
    main.append(el('div', { className: 'scrim', onclick: e => { if (e.target.className === 'scrim') dismiss(); } }, sheet));
  }

  function daySheet(r) {
    const start = Plan.key(new Date());
    sheetOf('Add to which day?', el('div', { className: 'chips' }, ...Array.from({ length: 14 }, (_, i) => Plan.addDays(start, i)).map(day =>
      chip(dayName(day), false, () => {
        if (savePlan([...plan, meal(day, r)])) { closeSheet(); weekOf = day; say('Added to your plan', dayName(day)); }
      }))));
  }

  // Removes a meal along with its leftovers. Removing leftovers ends the double batch.
  const without = (list, gone) => list.filter(m => m.id !== gone.id && m.leftoverOf !== gone.id)
    .map(m => (m.id === gone.leftoverOf ? { ...m, double: false } : m));
  const single = m => ({ ...m, double: false, freeze: false, stored: false });

  function freezeDouble(m) {
    const kept = plan.filter(x => x.leftoverOf !== m.id);
    if (savePlan(kept.map(x => (x.id === m.id ? { ...x, double: true, freeze: true } : x)))) planner(true);
  }

  const storeHalf = m => itemSheet({
    target: 'freezer', name: recipeOf(m)?.title || m.title, portions: m.servings || 2, ready: true,
    after: () => savePlan(plan.map(x => (x.id === m.id ? { ...x, stored: true } : x)))
  });

  function cookDouble(m, lunch) {
    const next = Plan.addDays(m.date, 1);
    // Lunch sits alongside whatever's planned. Dinner takes its place.
    const there = lunch ? [] : meals().filter(x => x.date === next && !x.lunch);
    if (there.length && !ask('Replace ' + dayName(next) + '?', 'It already has ' + there.map(x => x.title).join(', ') + '. Put leftovers there instead?', 'Replace', 'Keep')) return;
    const kept = there.reduce(without, plan);
    const leftovers = { ...meal(next, null, 'Leftovers: ' + (recipeOf(m)?.title || m.title)), leftoverOf: m.id, lunch };
    if (savePlan([...kept.map(x => (x.id === m.id ? { ...x, double: true } : x)), leftovers])) planner(true);
  }

  // Choose a recipe for a day, or type something like "Eating out".
  function picker(day, replacing) {
    const search = el('input', { type: 'search', placeholder: 'Search, or type a note' });
    const list = el('div', { className: 'picks' });
    let lunch = !!replacing?.lunch;
    const when = el('div', { className: 'chips' });
    const drawWhen = () => when.replaceChildren(...[['Dinner', false], ['Lunch', true]].map(([name, value]) =>
      chip(name, lunch === value, () => { lunch = value; drawWhen(); })));
    drawWhen();
    const choose = (recipe, title, extra) => {
      if (savePlan([...(replacing ? without(plan, replacing) : plan), { ...meal(day, recipe, title), lunch, ...extra }])) planner();
    };
    function draw() {
      const q = search.value.trim().toLowerCase();
      const found = recipes.filter(r => [r.title, ...r.ingredients].join(' ').toLowerCase().includes(q))
        .sort((a, b) => a.title.localeCompare(b.title));
      list.replaceChildren(
        ...[q && search.value.trim(), !q && 'Leftovers', !q && 'Eating out'].filter(Boolean)
          .map(title => el('button', { className: 'pick note', textContent: '+ ' + title, onclick: () => choose(null, title) })),
        ...food().filter(f => f.title.toLowerCase().includes(q)).map(f => el('button', { className: 'pick', onclick: () => choose(null, 'From freezer: ' + f.title, { freezerId: f.id }) },
          el('span', { textContent: '❄ ' + f.title }), el('small', { textContent: freezerName(f.freezer) }))),
        ...found.map(r => el('button', { className: 'pick', onclick: () => choose(r) },
          el('span', { textContent: r.title }), el('small', { textContent: r.minutes ? duration(r.minutes) : '' }))));
    }
    search.oninput = draw;
    sheetOf(dayName(day), when, el('div', { className: 'search' }, search), list);
    draw();
  }

  function mealSheet(m) {
    const r = recipeOf(m);
    let serves = m.servings;
    const size = el('b', { textContent: serves });
    let entry = m;
    const step = by => {
      const next = { ...entry, servings: Math.max(1, serves + by) };
      if (!savePlan(plan.map(x => (x.id === entry.id ? next : x)))) return;
      entry = plan.find(x => x.id === next.id);
      size.textContent = serves = entry.servings;
    };
    sheetOf(r?.title || m.title,
      r && serves > 0 && el('div', { className: 'made' }, el('span', { textContent: 'Serves' }),
        el('div', { className: 'stepper' }, button('−', () => step(-1), 'step'), size, button('+', () => step(1), 'step'))),
      r && button('View recipe', () => { closeSheet(); detail(r, entry.servings * (entry.double ? 2 : 1)); }),
      r && !m.double && el('h3', { textContent: 'Cook double, and use the extra for' }),
      r && !m.double && el('div', { className: 'chips' },
        chip('Lunch next day', false, () => cookDouble(entry, true)),
        chip('Dinner next day', false, () => cookDouble(entry, false)),
        chip('The freezer', false, () => freezeDouble(entry))),
      r && m.freeze && !m.stored && button('Put half in the freezer', () => storeHalf(entry)),
      r && m.double && button('Stop cooking double', () => {
        if (savePlan(plan.filter(x => x.leftoverOf !== m.id).map(x => (x.id === m.id ? single(x) : x)))) planner(true);
      }, 'tonal'),
      button('Choose something else', () => picker(m.date, entry), 'tonal'),
      button('Remove', () => { if (savePlan(without(plan, m))) planner(true); }, 'text'));
  }

  // Vegetarian two nights running is fine.
  const protein = r => {
    const { type } = Recipe.classify(r);
    return type === 'Vegetarian' ? '' : type;
  };

  const servingsNeeded = () => household() || 1;

  // Ready meals for busy nights, oldest first, counting what's already promised to other days.
  function fromFreezerFor(days) {
    const today = Plan.key(new Date());
    const promised = meals().filter(m => m.freezerId && !m.used && m.date >= today).map(m => m.freezerId);
    const spare = food().filter(f => f.ready && !promised.includes(f.id) && f.portions >= servingsNeeded());
    return days.slice(0, spare.length).map((day, i) => ({
      ...meal(day, null, 'From freezer: ' + spare[i].title), freezerId: spare[i].id
    }));
  }

  // Asks about freezer meals whose time has passed, so the counts stay right.
  function usedCards() {
    const now = new Date();
    const today = Plan.key(now);
    const due = meals().filter(m => m.freezerId && !m.used &&
      (m.date < today || (m.date === today && now.getHours() >= (m.lunch ? 13 : 18))));
    return due.map(m => {
      const f = food().find(x => x.id === m.freezerId);
      if (!f) return false;
      const use = count => {
        const left = f.portions - count;
        let next = plan.map(x => (x.id === m.id ? { ...x, used: true } : x));
        next = left > 0 ? put(next, { ...f, portions: left }) : next.filter(x => x.id !== f.id);
        if (left <= 0 && count && ask('All used up', 'That was the last of the ' + f.title + '. Add it to the shopping list?', 'Add', 'Not now')) next = addItem(next, f.title);
        if (savePlan(next)) redraw();
      };
      const some = Math.min(f.portions, servingsNeeded());
      return el('div', { className: 'panel ask' },
        el('p', { textContent: 'Did you use the ' + f.title + ' from the freezer on ' + dayName(m.date) + '?' }),
        el('div', { className: 'chips' },
          chip('Used ' + portions(some), false, () => use(some)),
          some < f.portions && chip('Used all ' + f.portions, false, () => use(f.portions)),
          chip('Not used', false, () => use(0))));
    }).filter(Boolean);
  }

  // Fills the empty days from today on with dinners.
  function fillWeek(days) {
    const today = Plan.key(new Date());
    const empty = days.filter(d => d >= today && cookingDays().includes(Plan.parse(d).getDay()) && !plan.some(m => m.date === d && !m.lunch));
    if (!empty.length) return say('Week is already planned', 'Remove a meal to get a new suggestion.');
    const mains = recipes.filter(Recipe.isDinner).map(withMade);
    if (!mains.length) return say('No main meals yet', 'Add some recipes marked Main, then plan your week.');
    const chosen = (from, to) => plan.filter(m => m.date >= from && m.date <= to).map(m => m.recipeId);
    const busy = empty.filter(d => Plan.busy(events, d));
    const thawed = fromFreezerFor(busy);
    const rest = empty.filter(d => !thawed.some(m => m.date === d));
    const picks = Plan.suggest(rest, mains, new Set(busy),
      chosen(days[0], days[6]), chosen(Plan.addDays(days[0], -7), Plan.addDays(days[0], -1)), today,
      Math.random, protein, Object.fromEntries(meals().filter(m => !m.lunch).map(m => [m.date, recipeOf(m) || recipeOf(plan.find(x => x.id === m.leftoverOf) || {})])
        .filter(([, r]) => r).map(([date, r]) => [date, protein(r)])),
      // Monday to Thursday, unless turned off in plan settings.
      new Set(quickWeeknights() ? rest.filter(d => [1, 2, 3, 4].includes(Plan.parse(d).getDay())) : []));
    const added = [...thawed, ...Object.entries(picks).map(([day, r]) => meal(day, r))];
    if (!savePlan([...plan, ...added])) return;
    planner();
    if (added.length < empty.length) say('Some days are still empty', 'There are not enough different main meals. Add more recipes, or fill the gaps yourself.');
  }

  function loadEvents(days, ask) {
    Native.calendar?.(String(Plan.parse(days[0]).getTime()), String(Plan.parse(Plan.addDays(days[6], 1)).getTime()), ask);
  }

  // Leftovers and freezer meals are already cooked.
  const marinadeNote = (m, today) => {
    if (m.of || m.freezerId || m.leftoverOf || m.date <= today || !Recipe.marinates(recipeOf(m))) return '';
    return m.date === Plan.addDays(today, 1) ? 'Marinate today' : 'Marinate the day before';
  };

  function planner(keepScroll) {
    const at = keepScroll === true ? window.scrollY : 0;
    origin = 'plan';
    const days = Plan.week(weekOf);
    const today = Plan.key(new Date());
    const from = String(Plan.parse(days[0]).getTime());
    const connected = setting('calendar') === 'on';
    const known = eventsFor === from ? events : [];
    const move = by => () => { weekOf = Plan.addDays(days[0], by); planner(); };
    const short = { day: 'numeric', month: 'short' };
    const header = tabBar('Meal plan');
    header.lastChild.before(iconButton('settings', 'Plan settings', planSettings));
    // Days gone by stay folded away, so today is at the top.
    const earlier = days.includes(today) && !showEarlier ? days.filter(d => d < today).length : 0;
    show('plan', header,
      el('div', { className: 'week' },
        iconButton('back', 'Previous week', move(-7)),
        el('button', { className: 'link', textContent: dayName(days[0], short) + ' – ' + dayName(days[6], short),
          onclick: () => { weekOf = today; planner(); } }),
        iconButton('back', 'Next week', move(7), 'icon flip')),
      ...usedCards(),
      button('Plan my week', () => fillWeek(days)),
      !setting('marinate') && plan.some(m => days.includes(m.date) && m.date > today && marinadeNote(m, today))
        && button('Remind me to marinate', () => { Native.marinate?.('18'); say('Reminder on', 'At 6 pm the day before. Change the time in Plan settings.'); planner(true); }, 'tonal'),
      !connected && button('Use my calendar', () => loadEvents(days, true), 'text'),
      calendarNote && el('p', { className: 'meta', textContent: calendarNote }),
      earlier > 0 && el('button', { className: 'link', textContent: 'Show earlier days (' + earlier + ')', onclick: () => { showEarlier = true; planner(true); } }),
      ...days.slice(earlier).map(day => {
        const on = Plan.eventsOn(known, day);
        return el('section', { className: 'panel day' + (day < today ? ' past' : '') + (day === today ? ' today' : '') },
          el('div', { className: 'daytop' }, el('h3', { textContent: dayName(day) + (day === today ? ' · Today' : '') }),
            Plan.busy(known, day) && el('span', { className: 'badge', textContent: 'Busy evening' })),
          ...on.map(e => el('div', { className: 'event', textContent: (e.allDay ? 'All day' : clock(e.begin)) + '  ' + e.title })),
          ...plan.filter(m => m.date === day).sort((a, b) => !!b.lunch - !!a.lunch).map(m => {
            const r = recipeOf(m);
            return el('button', { className: 'meal', onclick: () => mealSheet(m) },
              el('div', { className: 'thumb' }, r ? placeholder(r) : el('span', { textContent: m.freezerId ? '❄️' : '🍽️' }), r && photoOf(r) && picture(photoOf(r))),
              el('div', {}, el('b', { textContent: (m.lunch ? 'Lunch · ' : '') + (r?.title || m.title) }),
                el('small', { textContent: [r?.minutes && duration(r.minutes), r && m.servings && 'Serves ' + m.servings, m.double && (m.freeze ? (m.stored ? 'Half in the freezer' : 'Double batch, freeze half') : 'Double batch'),
                  marinadeNote(m, today)].filter(Boolean).join(' · ') })));
          }),
          el('button', { className: 'link', textContent: '+ Add', ariaLabel: 'Add to ' + dayName(day), onclick: () => picker(day) }));
      }),
      plan.some(m => !m.of && m.recipeId && days.includes(m.date) && m.date >= today) && button('Shop for this week', () => shopping(), 'tonal'),
      navigation('Plan'));
    window.scrollTo(0, at);
    if (connected && eventsFor !== from) loadEvents(days, false);
  }

  const staples = () => shared('staples', Shopping.STAPLES);

  function shopping(keepScroll) {
    const at = keepScroll === true ? window.scrollY : 0;
    origin = 'shop';
    const days = Plan.week(weekOf);
    const short = { day: 'numeric', month: 'short' };
    const move = by => () => { weekOf = Plan.addDays(days[0], by); shopping(); };
    const list = Shopping.build(meals().filter(m => m.date >= days[0] && m.date <= days[6]),
      recipes.map(r => ({ ...r, ingredients: r.ingredients.map(measured) })));
    const have = list.filter(i => staples().includes(i.key));
    const wanted = list.filter(i => !staples().includes(i.key));
    const extras = plan.filter(m => m.of === 'item').sort((a, b) => a.id.localeCompare(b.id));
    const tickId = item => 'tick-' + days[0] + '-' + item.key;
    // A tick lapses if the amount needed has since changed.
    const ticked = item => plan.some(m => m.id === tickId(item) && m.done && m.amount === item.amount);
    const change = next => { if (savePlan(next)) shopping(true); };
    // Deleted for this week only, and back again if the amount needed changes.
    const deleted = item => plan.some(m => m.id === tickId(item) && m.removed && m.amount === item.amount);
    const need = wanted.filter(i => !deleted(i));
    const gone = wanted.filter(deleted);
    const mark = (i, fields) => {
      // Old weeks' ticks are no longer needed.
      const cut = Plan.addDays(days[0], -56);
      change(put(plan.filter(m => m.of !== 'tick' || m.week >= cut), record(tickId(i), 'tick', { week: days[0], amount: i.amount, ...fields })));
    };
    const bin = (name, onclick) => iconButton('clear', 'Delete ' + name, onclick);

    const row = (label, note, done, toggle, search, action, id) => {
      const box = el('input', { type: 'checkbox', checked: done, onchange: () => toggle(box.checked) });
      return el('div', { className: done ? 'buy done' : 'buy' },
        el('label', {}, box, el('span', {}, ...label, note && el('small', { textContent: note }))),
        ...action, el('button', { className: 'buynow', textContent: 'Buy', ariaLabel: 'Buy ' + search + ' at Coles', onclick: () => shop(id) }));
    };
    const total = need.length + extras.length;
    const got = need.filter(ticked).length + extras.filter(e => e.done).length;
    const small = (text, onclick, label) => el('button', { className: 'link', textContent: text, onclick, ariaLabel: label });

    const input = el('input', { placeholder: 'Add an item, e.g. coffee', enterKeyHint: 'done' });
    const add = () => {
      const title = input.value.trim();
      if (title) change([...plan, record('item-' + uid(), 'item', { title, done: false })]);
    };
    input.onkeydown = e => { if (e.key === 'Enter') add(); };

    const tick = (i, done) => mark(i, { done });
    const tickExtra = (id, done) => change(plan.map(m => (m.id === id ? { ...m, done } : m)));

    // Steps through what's left on the Coles website, starting at the tapped item.
    function shop(startId) {
      const all = [
        ...extras.map(e => ({ id: e.id, key: e.title.toLowerCase(), name: e.title, amount: '', done: e.done, tick: () => tickExtra(e.id, true) })),
        ...need.map(i => ({ id: tickId(i), key: i.key, name: i.name, amount: i.amount, done: ticked(i), tick: () => tick(i, true) }))
      ];
      const queue = all.filter(x => !x.done || x.id === startId);
      if (!queue.length) return say('All done', 'Everything on the list is ticked off.');
      colesTicks = new Map(queue.map(x => [x.id, x]));
      const usual = x => plan.find(m => m.id === 'product-' + x.key)?.value;
      Native.coles(JSON.stringify(queue.map(x => ({ id: x.id, name: x.name, amount: x.amount,
        url: usual(x) || Shopping.colesLink(x.name), search: Shopping.colesLink(x.name) }))),
        Math.max(0, queue.findIndex(x => x.id === startId)));
    }

    const itemRow = i => row([el('b', { textContent: i.amount ? i.amount + ' ' : '' }), i.name], i.recipes.join(', '), ticked(i),
      done => tick(i, done), i.name, [small('Have', () => share('staples', [...staples(), i.key]) && shopping(true), 'Always have ' + i.name),
        bin(i.name, () => mark(i, { done: false, removed: true }))], tickId(i));

    const groups = Shopping.ORDER.map(a => [a, need.filter(i => i.aisle === a)]).filter(([, items]) => items.length);
    const text = () => [...extras.filter(e => !e.done).map(e => e.title),
      ...need.filter(i => !ticked(i)).map(i => [i.amount, i.name].filter(Boolean).join(' '))].join('\n');

    show('shop', tabBar('Shopping list'),
      el('div', { className: 'week' },
        iconButton('back', 'Previous week', move(-7)),
        el('button', { className: 'link', textContent: dayName(days[0], short) + ' – ' + dayName(days[6], short),
          onclick: () => { weekOf = Plan.key(new Date()); shopping(); } }),
        iconButton('back', 'Next week', move(7), 'icon flip')),
      el('div', { className: 'search' }, input,
        iconButton('barcode', 'Scan barcode', () => { capture = { target: 'shop' }; Native.scanBarcode(); }),
        iconButton('camera', 'Photo of item', () => { capture = { target: 'shop' }; Native.itemPhoto(); }),
        iconButton('add', 'Add item', add)),
      total > 0 && el('div', { className: 'basket' }, el('span', { className: 'meta', textContent: got + ' of ' + total + ' ticked off' }),
        el('progress', { value: got, max: total, ariaLabel: 'Shopping progress' })),
      extras.length && section('My items', ...extras.map(e => row([e.title], '', e.done,
        done => tickExtra(e.id, done), e.title,
        [bin(e.title, () => change(plan.filter(m => m.id !== e.id)))], e.id))),
      (need.length > 0 || extras.length > 0) && button('Shop at Coles', () => shop()),
      ...groups.map(([name, items]) => section(name, ...items.map(itemRow))),
      !list.length && el('p', { className: 'meta empty', textContent: 'Plan some meals for this week and their ingredients appear here.' }),
      have.length && el('details', { className: 'panel' }, el('summary', { textContent: 'Already have (' + have.length + ')' }),
        ...have.map(i => el('div', { className: 'buy' }, el('span', { textContent: i.name }),
          small('Need it', () => share('staples', staples().filter(k => k !== i.key)) && shopping(true))))),
      gone.length && el('details', { className: 'panel' }, el('summary', { textContent: 'Deleted this week (' + gone.length + ')' }),
        ...gone.map(i => el('div', { className: 'buy' }, el('span', { textContent: i.name }),
          small('Put back', () => mark(i, { done: false }), 'Put back ' + i.name)))),
      (need.length > 0 || extras.length > 0) && button('Share list', () => Native.share(text()), 'tonal'),
      extras.some(e => e.done) && button('Clear ticked items of mine', () => change(plan.filter(m => m.of !== 'item' || !m.done)), 'text'),
      navigation('Shop'));
    window.scrollTo(0, at);
  }

  // Until one is named or added, there's a single freezer called Freezer.
  const freezers = () => {
    const saved = plan.filter(m => m.of === 'freezer').sort((a, b) => a.added - b.added);
    return saved.length ? saved : [record('freezer-main', 'freezer', { title: 'Freezer', added: 0 })];
  };
  const food = () => plan.filter(m => m.of === 'frozen').sort((a, b) => a.frozen.localeCompare(b.frozen) || a.title.localeCompare(b.title));
  const freezerName = id => (freezers().find(f => f.id === id) || freezers()[0]).title;
  const inFreezer = f => (freezers().find(x => x.id === f.freezer) || freezers()[0]).id;
  const portions = n => n + (n === 1 ? ' portion' : ' portions');
  // Adds to the shopping list, unless it's already there and not yet ticked off.
  const addItem = (list, title) => (list.some(m => m.of === 'item' && !m.done && m.title.toLowerCase() === title.toLowerCase())
    ? list : [...list, record('item-' + uid(), 'item', { title, done: false })]);

  function freezer(keepScroll) {
    const at = keepScroll === true ? window.scrollY : 0;
    origin = 'freezer';
    const all = freezers();
    if (!all.some(f => f.id === freezerShown)) freezerShown = '';
    const results = el('div');
    const search = el('input', { type: 'search', placeholder: 'Search your freezers', value: freezerQuery });
    const old = Plan.addDays(Plan.key(new Date()), -90);
    const useOne = f => {
      if (f.portions > 1) {
        if (savePlan(put(plan, { ...f, portions: f.portions - 1 }))) freezer(true);
        return;
      }
      const finish = add => {
        const rest = plan.filter(m => m.id !== f.id);
        if (savePlan(add ? addItem(rest, f.title) : rest)) freezer(true);
      };
      sheetOf('Last of the ' + f.title, button('Used it up', () => finish(false)),
        button('Used it up, add to shopping list', () => finish(true), 'tonal'));
    };
    function draw() {
      const q = search.value.trim().toLowerCase();
      freezerQuery = search.value;
      const shown = food().filter(f => f.title.toLowerCase().includes(q));
      results.replaceChildren(...all.filter(x => !freezerShown || x.id === freezerShown).map(x => {
        const rows = shown.filter(f => inFreezer(f) === x.id).map(f => el('div', { className: 'buy' },
          el('button', { className: 'food', onclick: () => itemSheet({ target: 'freezer', existing: f }) },
            el('b', { textContent: f.title }),
            el('small', { textContent: (f.ready ? 'Ready meal · ' : '') + portions(f.portions) + ' · frozen ' + dayName(f.frozen, { day: 'numeric', month: 'short', year: 'numeric' }) })),
          f.frozen < old && el('span', { className: 'badge', textContent: 'Use soon' }),
          el('button', { className: 'coles', textContent: 'Use 1', ariaLabel: 'Use one ' + f.title, onclick: () => useOne(f) })));
        return section(x.title, ...(rows.length ? rows : [el('p', { className: 'meta', textContent: q ? 'No match.' : 'Nothing here yet.' })]));
      }));
    }
    search.oninput = draw;
    const pick = (id, name) => chip(name, freezerShown === id, () => { freezerShown = id; freezer(true); });
    show('freezer', tabBar('Freezer'),
      el('div', { className: 'search' }, search),
      el('div', { className: 'chips scroll' }, pick('', 'All'), ...all.map(f => pick(f.id, f.title)),
        chip('Manage freezers', false, manageFreezers)),
      results,
      el('button', { className: 'fab', onclick: () => itemSheet({ target: 'freezer' }) }, icon('add'), 'Add food'),
      navigation('Freezer'));
    draw();
    window.scrollTo(0, at);
  }

  function manageFreezers() {
    const all = freezers();
    // Saves the default freezer too, once there's something to change.
    const withAll = () => all.reduce(put, plan);
    const input = el('input', { placeholder: 'New freezer, e.g. Garage' });
    sheetOf('Your freezers',
      ...all.map(f => {
        const name = el('input', { value: f.title, ariaLabel: 'Freezer name' });
        name.onchange = () => {
          if (name.value.trim()) savePlan(put(withAll(), { ...f, title: name.value.trim() }));
        };
        return el('div', { className: 'manage' }, name, all.length > 1 && el('button', {
          className: 'link', textContent: 'Remove', ariaLabel: 'Remove ' + f.title,
          onclick: () => {
            const to = all.find(x => x.id !== f.id);
            const moving = food().filter(x => inFreezer(x) === f.id);
            if (moving.length && !ask('Move to ' + to.title + '?', moving.length + (moving.length === 1 ? ' item' : ' items') + ' will be moved.', 'Move')) return;
            const next = withAll().filter(m => m.id !== f.id).map(m => (moving.includes(m) ? { ...m, freezer: to.id } : m));
            if (savePlan(next)) manageFreezers();
          }
        }));
      }),
      el('div', { className: 'manage' }, input, button('Add', () => {
        const title = input.value.trim();
        if (title && savePlan([...withAll(), record('freezer-' + uid(), 'freezer', { title, added: Date.now() })])) manageFreezers();
      }, 'tonal')),
      button('Done', dismiss));
  }

  // Checks what's being added to the shopping list or a freezer before saving it.
  function itemSheet({ target, name = '', portions: count = 1, code = '', words = [], existing, freezerId, after, ready: cooked = false }) {
    const toFreezer = target === 'freezer';
    let ready = existing ? !!existing.ready : cooked;
    const kinds = el('div', { className: 'chips' });
    const drawKinds = () => kinds.replaceChildren(...[['Ready meal', true], ['Ingredient', false]].map(([label, value]) =>
      chip(label, ready === value, () => { ready = value; drawKinds(); })));
    drawKinds();
    const title = el('input', { value: existing?.title ?? name, placeholder: 'What is it?' });
    let howMany = existing?.portions ?? count;
    let where = existing ? inFreezer(existing) : freezerId || freezerShown || freezers()[0].id;
    const size = el('b', { textContent: howMany });
    const step = by => { size.textContent = howMany = Math.max(1, Math.min(99, howMany + by)); };
    const places = el('div', { className: 'chips' });
    const drawPlaces = () => places.replaceChildren(...freezers().map(f => chip(f.title, where === f.id, () => { where = f.id; drawPlaces(); })));
    drawPlaces();
    const taken = from => {
      capture = { target, portions: howMany, freezerId: where, after, ready };
      from();
    };
    const save = () => {
      const text = title.value.trim();
      if (!text) return title.focus();
      let next = plan;
      // Remembers the name for this barcode.
      if (code) next = put(next, record('barcode-' + code, 'barcode', { value: text }));
      if (!toFreezer) next = addItem(next, text);
      else {
        const base = existing || record('frozen-' + uid(), 'frozen', { frozen: Plan.key(new Date()) });
        next = put(next, { ...base, title: text, portions: howMany, freezer: where, ready });
      }
      if (!savePlan(next)) return;
      after?.();
      redraw();
    };
    sheetOf(existing ? 'Edit' : toFreezer ? 'Add to the freezer' : 'Add to shopping list',
      el('div', { className: 'manage' }, title),
      words.length && el('p', { className: 'meta', textContent: 'Tap words from the photo to use them:' }),
      words.length && el('div', { className: 'chips' }, ...words.map(w => chip(w, false, () => { title.value = (title.value + ' ' + w).trim(); }))),
      toFreezer && el('div', { className: 'made' }, el('span', { textContent: 'Portions' }),
        el('div', { className: 'stepper' }, button('−', () => step(-1), 'step'), size, button('+', () => step(1), 'step'))),
      toFreezer && places,
      toFreezer && kinds,
      button(existing ? 'Save' : toFreezer ? 'Add to the freezer' : 'Add to list', save),
      !existing && !toFreezer && button('Scan barcode', () => taken(() => Native.scanBarcode()), 'tonal'),
      !existing && button('Take a photo', () => taken(() => Native.itemPhoto()), 'tonal'),
      existing && button('Add to shopping list', () => {
        if (savePlan(addItem(plan, existing.title))) redraw();
      }, 'tonal'),
      existing && button('Delete', () => { if (savePlan(plan.filter(m => m.id !== existing.id))) redraw(); }, 'text'));
  }

  noteMarinades();
  discover();
  if (!(setting('repo') && setting('token'))) findPictures();
  syncSoon();

  return {
    theme,
    resume() {
      syncSoon();
      // The calendar may have changed while the app was away.
      if (view === 'plan') { eventsFor = ''; if (!document.querySelector('.scrim')) planner(true); }
    },
    events(from, json, error) {
      if (from !== String(Plan.parse(Plan.week(weekOf)[0]).getTime())) return;
      eventsFor = from;
      events = [];
      calendarNote = '';
      if (error === 'denied') Native.setSetting('calendar', '');
      else if (error) calendarNote = "Couldn't read the calendar: " + error;
      else {
        try { events = JSON.parse(json); } catch { calendarNote = "Couldn't read the calendar."; }
      }
      if (view === 'plan' && !document.querySelector('.scrim')) planner(true);
    },
    colesAdded(id, product) {
      const item = colesTicks.get(id);
      if (!item) return;
      item.tick();
      const known = 'product-' + item.key;
      if (Shopping.isProduct(product) && plan.find(m => m.id === known)?.value !== product) {
        savePlan(put(plan, record(known, 'product', { value: product })));
      }
    },
    picture(id, json, error) {
      finding = null;
      // Offline or refused: try again the next time the app opens or syncs.
      if (error) return log('picture: ' + error);
      const r = recipes.find(x => x.id === id);
      if (r && !r.photo && !r.image && !r.noPicture) {
        const image = Recipe.choosePicture(r.title, json);
        let names = [];
        try { names = Object.values(JSON.parse(json).query.pages).map(p => p.title + (p.thumbnail ? '' : ' (no picture)')); } catch { /* no results */ }
        log('picture: ' + r.title + ' → ' + (image ? image.split('/').pop() : 'no match in: ' + (names.join(', ') || 'no results')));
        if (!image) Native.setSetting('noPictures3', JSON.stringify([...searched(), searchKey(r)].slice(-500)));
        else if (persist(recipes.map(x => (x === r ? { ...r, image } : x))) && view === 'list' && !document.querySelector('.scrim')) {
          const at = window.scrollY;
          home();
          window.scrollTo(0, at);
        }
      }
      findPictures();
    },
    duration(key, minutes) { onDuration?.(key, Number(minutes) || 0); },
    voiceFailed() { say("Can't read aloud", 'Check that text-to-speech is turned on in your phone settings.'); },
    barcode(code, error) {
      if (error) return say('Something went wrong', error);
      const known = plan.find(m => m.id === 'barcode-' + code)?.value;
      if (known) return itemSheet({ ...capture, name: known, code });
      sheetOf('Looking up the barcode…');
      Native.lookupBarcode(code);
    },
    product(code, name, error) {
      itemSheet({ ...capture, name: name || '', code });
      if (!name) say('Barcode not found', error || 'Type the name once and Pantry will remember it.');
    },
    itemWords(json, error) {
      if (error) { if (error !== 'cancelled') say('Something went wrong', error); return; }
      const words = JSON.parse(json);
      if (!words.length) say('No words found', 'Type the name instead.');
      itemSheet({ ...capture, words });
    },
    tokenChecked(problem) {
      const then = onChecked;
      onChecked = null;
      if (then) then(problem);
    },
    openPlan() {
      closeSheet();
      // The Monday coming, which is the week the reminder is about.
      const today = new Date();
      weekOf = Plan.addDays(Plan.key(today), (8 - today.getDay()) % 7);
      planner();
    },
    reminderSet(problem) {
      if (problem) say('Reminder not set', problem);
      if (document.querySelector('.sheet')) planSettings();
    },
    calendarAllowed(answer) {
      Native.setSetting('calendar', answer === 'yes' ? 'on' : '');
      calendarNote = answer === 'yes' ? '' : 'To use your calendar, allow Calendar for Pantry in Android Settings → Apps → Pantry → Permissions.';
      eventsFor = '';
      // Plan settings stays open and lists the calendars.
      if (document.querySelector('.scrim') && showCalendars) return showCalendars();
      if (view === 'plan') planner(true);
    },
    calendarList(json) {
      try { showCalendars?.(JSON.parse(json)); } catch (e) { log('calendar list: ' + e.message); }
    },
    pulled(content, sha, error) {
      if (error) return syncDone("Couldn't sync: " + error);
      let remote;
      try { remote = content ? JSON.parse(content) : []; } catch { remote = null; }
      if (!Array.isArray(remote)) return syncDone("Couldn't sync: the file in the repo is damaged");
      const local = [...recipes, ...plan, ...tombstones];
      const merged = Sync.merge(remote, local);
      if (!Sync.same(merged, local)) {
        const live = merged.filter(r => !r.deleted);
        if (!write(live.filter(r => !isMeal(r)), merged.filter(r => r.deleted), live.filter(isMeal))) return syncDone("Couldn't save");
        if (!document.querySelector('.scrim')) redraw();
      }
      if (Sync.same(merged, remote)) return synced();
      Native.push(setting('repo'), setting('token'), JSON.stringify(merged), sha);
    },
    pushed(error, conflict) {
      // Another device uploaded first: fetch its copy and combine again.
      if (conflict && conflicts++ < 3) { again = true; return syncDone('Syncing…'); }
      if (error) return syncDone("Couldn't sync: " + error);
      synced();
    },
    scanned(text, error, layout) {
      let page = null;
      // Kept in the log so a page that reads badly can be looked into.
      if (layout) {
        const where = JSON.parse(layout).map(l => [l.x, l.y, l.w, l.h, l.a].join(',') + ' ' + l.t).join(' | ');
        for (let i = 0; i < where.length; i += 3800) log('scan lines: ' + where.slice(i, i + 3800));
      }
      try { page = layout ? Recipe.parseLayout(JSON.parse(layout)) : null; } catch (e) { log('scan layout: ' + e.message); }
      log('scan: ' + (error || (text || '').length + ' characters, ' + (page ? 'read as columns' : 'read as text')));
      if (!(view === 'list' || view === 'detail' || (view === 'loading' && waiting === 'scan'))) return;
      if (error || !text || !text.trim()) {
        home();
        if (error !== 'cancelled') say("Couldn't read the photo", error || 'No text found. Try a sharper, well-lit photo.');
        return;
      }
      const recipe = page || Recipe.parseCaption(text, '');
      if (recipe) {
        edit(recipe);
        say('Check before saving', 'Scanned text can have mistakes.');
        return;
      }
      paste('', text);
      say('One more step', 'Add an "Ingredients" line and a "Method" line above those parts, then tap Read recipe.');
    },
    shared: importLink,
    photoAdded(name, error) {
      if (error) { if (error !== 'cancelled') say('Something went wrong', error); return; }
      if (view === 'edit') onPhoto?.(name);
    },
    photosSynced(downloaded, error) {
      if (error) syncStatus("Recipes synced, but not all photos: " + error);
      if (downloaded !== '0' && view === 'list' && !document.querySelector('.scrim')) home();
    },
    updateStatus(message, available) {
      log('update: ' + message);
      const note = document.getElementById('update');
      if (!note) return;
      note.textContent = message;
      document.getElementById('install')?.remove();
      document.getElementById('progress')?.remove();
      if (!available) return;
      const install = button('Install update', () => {
        install.disabled = true;
        note.textContent = 'Downloading…';
        Native.installUpdate();
      });
      install.id = 'install';
      // Beside the row, not in it: a tap inside the row would check all over again.
      note.closest('.row').after(install);
    },
    updateProgress(percent) {
      const note = document.getElementById('update');
      if (!note) return;
      note.textContent = 'Downloading… ' + percent + '%';
      let bar = document.getElementById('progress');
      if (!bar) {
        document.getElementById('install')?.remove();
        bar = el('progress', { id: 'progress', max: 100 });
        note.closest('.row').after(bar);
      }
      bar.value = Number(percent) || 0;
    },
    fetched(url, html, error) {
      log('page: ' + (html ? html.length + ' characters' : 'failed, ' + error));
      if (pages.get(url)?.loading) return listed(url, html, error);
      if (adding.has(url)) return added(url, html);
      if (view !== 'loading' || url !== waiting) return;
      const recipe = html && Recipe.parseRecipe(html, url);
      if (Recipe.complete(recipe)) return review(recipe);
      partial = recipe || null;
      // Try again in a hidden browser before giving up.
      reason = error || 'No recipe in the page';
      Native.render(url);
    },
    rendered(url, html) {
      log('hidden browser: ' + (html ? html.length + ' characters' : 'nothing'));
      if (view !== 'loading' || url !== waiting) return;
      const recipe = (html && Recipe.parseRecipe(html, url)) || partial;
      if (recipe) {
        review(recipe);
        if (!Recipe.complete(recipe)) say('Part of the recipe is missing', 'Add it from the web page before saving.');
        return;
      }
      paste(url);
      say("Couldn't read the recipe", 'Copy it from your browser and paste it here.\n\nReason: ' + reason);
    },
    restored(json) {
      let incoming;
      try { incoming = JSON.parse(json); } catch { incoming = null; }
      const valid = r => r && typeof r.id === 'string' && typeof r.title === 'string' &&
        Array.isArray(r.ingredients) && Array.isArray(r.steps);
      if (!Array.isArray(incoming) || !incoming.every(valid)) return say('Wrong file', "That isn't a Pantry backup.");
      const ids = new Set(incoming.map(r => r.id));
      const planned = incoming.filter(isMeal);
      if (planned.length && !savePlan([...plan.filter(m => !ids.has(m.id)), ...planned])) return;
      if (persist([...recipes.filter(r => !ids.has(r.id)), ...incoming.filter(r => !isMeal(r))])) home();
    },
    back() {
      if (document.querySelector('.scrim')) { dismiss(); return true; }
      // Discover is where the app opens, so Back there leaves it.
      if (view === 'discover') return false;
      if (view === 'detail') leave();
      else if (['list', 'plan', 'shop', 'freezer'].includes(view)) discover();
      else if (view === 'settings') backToTab();
      else home();
      return true;
    }
  };
})();
