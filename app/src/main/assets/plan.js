// Week dates, busy evenings and meal suggestions.
(function (root) {
  const pad = n => String(n).padStart(2, '0');
  // Dates are kept as local calendar days, such as 2026-12-28.
  const key = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (day, n) => { const d = parse(day); d.setDate(d.getDate() + n); return key(d); };
  const monday = day => addDays(day, -((parse(day).getDay() + 6) % 7));
  const week = day => Array.from({ length: 7 }, (_, i) => addDays(monday(day), i));

  function eventsOn(events, day) {
    const start = parse(day).getTime();
    const end = parse(addDays(day, 1)).getTime();
    return events.filter(e => {
      // Android stores all-day events as UTC days.
      if (e.allDay) return new Date(e.begin).toISOString().slice(0, 10) <= day && day < new Date(e.end).toISOString().slice(0, 10);
      return e.begin < end && e.end > start;
    }).sort((a, b) => a.begin - b.begin);
  }

  // Something on between 5:30 and 8:30 pm means there's little time to cook.
  function busy(events, day) {
    const from = parse(day).setHours(17, 30);
    const to = parse(day).setHours(20, 30);
    return events.some(e => !e.allDay && !e.free && e.begin < to && e.end > from);
  }

  // Picks a different dinner for each day: quick ones for busy days,
  // leaning towards favourites, good ratings and things not made lately.
  function suggest(days, recipes, busyDays, taken, recent, today, random = Math.random, typeOf = () => '', planned = {}, quickDays = new Set()) {
    const types = { ...planned };
    const used = new Set(taken);
    const lastWeek = new Set(recent);
    const picks = {};
    const score = r => (r.favourite ? 2 : 0) + (r.rating || 0) / 2 + random() * 4 +
      (r.lastMade ? Math.min(3, (parse(today) - new Date(r.lastMade)) / 86400000 / 14) : 3);
    const quick = r => r.minutes > 0 && r.minutes <= 30;
    // Busy days, then other quick days, choose first so they get the quick recipes.
    const need = d => (busyDays.has(d) ? 2 : quickDays.has(d) ? 1 : 0);
    for (const day of [...days].sort((a, b) => need(b) - need(a))) {
      let pool = recipes.filter(r => !used.has(r.id));
      if (need(day)) {
        let fast = pool.filter(quick);
        // A little longer will do before resorting to the long cooks.
        if (!fast.length) fast = pool.filter(r => r.minutes > 0 && r.minutes <= 45);
        if (fast.length) pool = fast;
        else pool = pool.sort((a, b) => (a.minutes || 999) - (b.minutes || 999)).slice(0, 3);
      }
      // Skip last week's dinners, unless there's nothing else.
      const fresh = pool.filter(r => !lastWeek.has(r.id));
      if (fresh.length) pool = fresh;
      // Try not to have the same protein two nights running.
      const beside = [types[addDays(day, -1)], types[addDays(day, 1)]];
      const varied = pool.filter(r => !typeOf(r) || !beside.includes(typeOf(r)));
      if (varied.length) pool = varied;
      const best = pool.map(r => [score(r), r]).sort((a, b) => b[0] - a[0])[0];
      if (!best) continue;
      picks[day] = best[1];
      used.add(best[1].id);
      types[day] = typeOf(best[1]);
    }
    return picks;
  }

  const api = { key, parse, addDays, week, eventsOn, busy, suggest };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Plan = api;
})(this);
