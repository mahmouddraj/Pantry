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

  // A family invite holds the repo and token, so joining needs no typing. It is
  // only encoded, not encrypted: anyone who has it can read and change the data.
  const valid = (repo, token) => typeof repo === 'string' && typeof token === 'string'
    && /^[\w.-]+\/[\w.-]+$/.test(repo) && !repo.includes('..') && /^\w{20,255}$/.test(token);

  function invite(repo, token) {
    if (!valid(repo, token)) return '';
    return 'PANTRY-' + btoa(JSON.stringify([repo, token])).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // Finds an invite anywhere in a message.
  function readInvite(text) {
    const found = /PANTRY-([A-Za-z0-9_-]+)/.exec(String(text || ''));
    if (!found) return null;
    try {
      const [repo, token] = JSON.parse(atob(found[1].replace(/-/g, '+').replace(/_/g, '/')));
      return valid(repo, token) ? { repo, token } : null;
    } catch { return null; }
  }

  const api = { merge, same, invite, readInvite };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Sync = api;
})(this);
