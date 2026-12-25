const test = require('node:test');
const assert = require('node:assert');
const { merge, same } = require('../app/src/main/assets/sync.js');

test('newest edit wins and comments combine', () => {
  const a = { id: '1', title: 'old', updatedAt: 1, comments: [{ date: 'a' }] };
  const b = { id: '1', title: 'new', updatedAt: 2, comments: [{ date: 'b' }] };
  for (const [x, y] of [[a, b], [b, a]]) {
    const [r] = merge([x], [y]);
    assert.deepStrictEqual([r.title, r.comments.map(c => c.date)], ['new', ['a', 'b']]);
  }
});

test('deleted recipes and comments stay deleted', () => {
  const a = { id: '1', updatedAt: 1, comments: [{ date: 'a' }] };
  assert.deepStrictEqual(merge([{ id: '1', updatedAt: 2, comments: [], removedComments: ['a'] }], [a])[0].comments, []);
  assert.ok(merge([{ id: '1', updatedAt: 3, deleted: true }], [a])[0].deleted);
});

test('ignores order when comparing', () => {
  assert.ok(same([{ id: '1', a: 1, b: 2 }, { id: '2' }], [{ id: '2' }, { b: 2, a: 1, id: '1' }]));
});

test('a family invite is found inside a message and checked', () => {
  const { invite, readInvite } = require('../app/src/main/assets/sync.js');
  const token = 'github_pat_' + 'a1B2'.repeat(15);
  const code = invite('someone/pantry-data', token);
  assert.deepStrictEqual(readInvite('Join us!\n\n' + code + '\n'), { repo: 'someone/pantry-data', token });
  assert.strictEqual(readInvite('PANTRY-nonsense'), null);
  assert.strictEqual(readInvite(code.slice(0, 30)), null);
  assert.strictEqual(invite('a/..', token), '');
  assert.strictEqual(invite('someone/pantry-data', 'short'), '');
});
