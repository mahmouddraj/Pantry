// Combines two copies of the library. Newest edit wins, except comments, which are combined.
(function (root) {
  function mergeOne(old, next) {
    const newer = (next.updatedAt || 0) >= (old.updatedAt || 0);
    const winner = newer ? next : old;
    const loser = newer ? old : next;
    if (winner.deleted) return winner;
    const removed = new Set([...(old.removedComments || []), ...(next.removedComments || [])]);
    const comments = new Map([...(loser.comments || []), ...(winner.comments || [])].map(c => [c.date, c]));
    const result = { ...winner };
    if (removed.size) result.removedComments = [...removed].sort();
    if (comments.size) result.comments = [...comments.values()].filter(c => !removed.has(c.date)).sort((a, b) => a.date.localeCompare(b.date));
    return result;
  }

  function merge(remote, local) {
    const records = new Map(remote.map(r => [r.id, r]));
    for (const r of local) records.set(r.id, records.has(r.id) ? mergeOne(records.get(r.id), r) : r);
    return [...records.values()];
  }

  // Ignores record and key order, so identical libraries aren't uploaded again.
  const sorted = v => Array.isArray(v) ? v.map(sorted)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;
  const same = (a, b) => {
    const text = list => JSON.stringify(sorted([...list].sort((x, y) => x.id.localeCompare(y.id))));
    return text(a) === text(b);
  };

  const api = { merge, same };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Sync = api;
})(this);
