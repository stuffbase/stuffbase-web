import test from 'node:test';
import assert from 'node:assert/strict';
import { fromHash, hashFor, initial, queryBody, refine, resolveField } from '../public/state.js';
import { tokenTarget, withToken } from '../public/browse.js';
import { description } from '../public/format.js';

const model = {
  limits: { filters: 8, groups: 4, sort: 2, depth: 3 },
  select: { depth: 3, nodes: 6, aliasBytes: 128, maxLimit: 20 },
  classes: [{ name: 'Entry', fields: [
    { key: 'name', kind: 'Text', ops: ['contains', 'suffixAny'] },
    { key: 'code', kind: 'Token', ops: ['eq', 'suffixAny'], choices: true },
    { key: 'legacy', kind: 'Token', ops: ['eq'], choices: true },
    { key: 'count', kind: 'UInt', ops: ['eq', 'suffixAny'] },
    { key: 'parent', kind: 'Link', target: 'Entry', ops: ['eq'] },
    { key: 'parts.name', kind: 'Text', ops: ['suffixAny'], collection: 'parts' },
    { key: 'parts.code', kind: 'Token', ops: ['eq'], collection: 'parts' },
  ] }],
};
const base = initial(model);
const suffix = (field, value) => ({ field, op: 'suffixAny', value });
const replay = state => fromHash(hashFor(state, model), model);
const nested = filter => ({ ...base, select: { owner: { field: 'parent', filters: [filter], select: {} } } });
const sixteen = Array.from({ length: 16 }, (_, i) => String(i)).join(',');

test('declared Text and Token suffixes round-trip as a single literal, case-sensitive value', () => {
  for (const field of ['name', 'code', 'parent>name']) {
    for (const value of ['.abc,.ABC', '汉 字,_%*,a&b+z', '😀'.repeat(32), sixteen]) {
      const filter = suffix(field, value);
      const state = refine(base, filter, model);
      assert.deepEqual(replay(state), state);
      assert.deepEqual(replay(nested(filter)), nested(filter));
      assert.deepEqual(queryBody(state, { model }).filters, [filter]);
      assert.equal(description(resolveField(base, field, model), filter, { format: assert.fail }), value);
    }
  }
});

test('invalid suffixes fail before query creation and on root, member and select replay', () => {
  const invalid = ['', null, 1, ['.abc'], ',a', 'a,', 'a,,b', 'a,a', ' a', 'a, b', 'a ,b', 'a,b\u3000',
    'a\nb', 'a\u0000b', 'a\u0085b', '\ud800', 'a'.repeat(129), '😀'.repeat(32) + 'a', sixteen + ',16'];
  const filters = invalid.map(value => suffix('name', value));
  filters.push({ field: 'name', op: 'suffixAny' }, { ...suffix('code', 'x'), end: '' },
    { ...suffix('name', 'a'), end: null });
  for (const filter of filters) {
    assert.throws(() => refine(base, filter, model));
    assert.throws(() => replay({ ...base, filters: [filter] }));
    assert.throws(() => replay(nested(filter)));
    assert.throws(() => replay({ ...base, filters: [{ field: 'parts', member: [{ ...filter, field: 'parts.name' }] }] }));
  }
});

test('unsupported fields never gain suffixAny and old Token equality remains available', () => {
  for (const key of ['legacy', 'parent>legacy', 'count']) {
    assert.deepEqual(resolveField(base, key, model).ops, ['eq']);
    const filter = suffix(key, '1');
    assert.throws(() => refine(base, filter, model));
    assert.throws(() => replay({ ...base, filters: [filter] }));
    assert.throws(() => replay(nested(filter)));
  }
  const target = tokenTarget(base, null, 'Entry', 'legacy', model);
  assert.equal(target.field.choices, true);
  assert.deepEqual(withToken(target, 'A', model).filters, [{ field: 'legacy', op: 'eq', value: 'A' }]);
});

test('Token clicks reuse a member block only for matching literal suffixes', () => {
  const leaf = suffix('parts.name', '.abc,%_');
  const state = replay(refine(base, leaf, model));
  const target = tokenTarget(state, null, 'Entry', 'parts.code', model);
  const click = name => withToken(target, 'A', model, { name }).filters;
  assert.equal(click('test.abc')[0].member.length, 2);
  assert.equal(click('test%_')[0].member.length, 2);
  assert.equal(click('test.ABC').length, 2);
  assert.equal(click('test.abc.more').length, 2);
});
