import test from 'node:test';
import assert from 'node:assert/strict';
import {
  choose, fromHash, groupFields, groupSelection, groupSortKeys, hashFor, initial,
  openCollection, queryBody, setGroups, setGroupSort, setSort, sortKeys, validGroupSelect,
} from '../public/state.js';

const field = (key, extra = {}) => ({ key, kind: 'Token', ops: ['eq'], groupable: true,
  sortable: true, groupSortable: true, ...extra });
const common = [field('label'), field('price', { kind: 'UInt', continuous: true }),
  field('owner', { kind: 'Link', target: 'Item' }),
  field('parts', { kind: 'Link', target: 'Item', collection: 'parts', many: true })];
const model = { groupProjection: true, sizeKey: '$count',
  limits: { depth: 4, sort: 3, groups: 4, filters: 8 },
  select: { depth: 2, nodes: 6, aliasBytes: 128, maxLimit: 100 },
  classes: [{ name: 'Item', fields: common },
    { name: 'Tool', parent: 'Item', fields: [...common, field('serial')] }] };
const old = { ...model, groupProjection: undefined };
const asc = field => ({ field, dir: 'asc' });
const base = { ...initial(model, 'Tool'), select: { title: 'label', item: 'serial' }, sort: [asc('label')] };
const path = 'parts>owner';
const grouped = setGroups(base, [path, 'price'], model);
const link = { field: path, class: 'Tool', select: { num: 'serial', children: { field: 'parts',
  sort: [asc('price')], filters: [{ field: 'label', op: 'eq', value: 'gear' }],
  offset: 1, limit: 3, select: { name: 'label' } } } };
const state = { ...grouped, groupSelect: { who: link, n: '$count', value: 'price' },
  groupSort: [asc(path), asc('price'), asc('$count')], offset: 40 };
const url = group => '#?' + new URLSearchParams({ type: 'Tool', group: JSON.stringify(group) });

test('group axes are single nullable keys; defaults never guess link fields', () => {
  const [axis, price, count] = groupFields(grouped, model);
  assert.equal(axis.key, path);
  assert.equal(axis.target, 'Item');
  assert.equal(axis.many, false);
  assert.equal(axis.collection, null);
  assert.deepEqual(axis.scopes, []);
  assert.equal(axis.nullable, true);
  assert.equal(price.key, 'price');
  assert.equal(count.kind, 'UInt');
  assert.deepEqual(groupSelection(grouped, model), { [path]: path, price: 'price', $count: '$count' });
  assert.deepEqual(groupSelection(state, model), state.groupSelect);
  assert.equal(validGroupSelect(state, model), true);
  assert.equal(validGroupSelect({ ...state, groupSelect: {} }, model), true);
});

test('query and URL use independent projections, sort orders and pagination', () => {
  const body = queryBody(state, { model });
  assert.deepEqual(body, { class: 'Tool', filters: [], sort: base.sort, select: base.select,
    offset: 40, limit: 40, group: { by: state.groups, select: state.groupSelect, sort: state.groupSort } });
  assert.deepEqual(queryBody(grouped).group, { by: grouped.groups, sort: [] });
  assert.deepEqual(queryBody(state, { choices: { field: 'price' }, model }),
    { class: 'Tool', filters: [], choices: { field: 'price' }, limit: 40, offset: 0 });
  const hash = hashFor(state, model);
  assert.match(hash, /&group=/);
  assert.doesNotMatch(hash, /&groups=/);
  assert.deepEqual(fromHash(hash, model), state);
  assert.throws(() => fromHash(hash, old));
  assert.ok(sortKeys(state, model).includes('label'));
  assert.deepEqual(groupSortKeys(state, model), ['$count', path, 'price']);
  assert.throws(() => setSort(state, [asc('$count')], model));
  assert.throws(() => setGroupSort(state, [asc('label')], model));
  assert.deepEqual(setSort(state, [asc('serial')], model).groupSort, state.groupSort);
  assert.deepEqual(setGroupSort(state, [], model), { ...state, groupSort: [], offset: 0 });
});

test('old links preserve group order and the compatible expanded record order', () => {
  const legacy = { ...base, groups: state.groups, sort: state.groupSort };
  const hash = hashFor(legacy, old);
  assert.deepEqual(fromHash(hash, old), legacy);
  assert.deepEqual(fromHash(hash, model), { ...grouped, groupSort: legacy.sort, sort: [asc('price')] });
  assert.throws(() => fromHash(hashFor({ ...legacy, sort: base.sort }, old), model));
  assert.deepEqual(fromHash(hashFor(base, old), model), base);
});

test('explicit transitions prune by the underlying key, never by alias', () => {
  const bucket = { parts: state.groups.map(field => ({ field })),
    filters: [{ field: 'price', op: 'eq', value: '12' }] };
  const next = openCollection(state, bucket, model);
  assert.deepEqual(next, { ...base, filters: bucket.filters, groups: ['price'],
    groupSelect: { n: '$count', value: 'price' }, groupSort: [asc('price'), asc('$count')] });
  const reset = setGroups({ ...state, groupSelect: { price: link } }, ['price'], model);
  assert.deepEqual(reset.groupSelect, {});
  assert.deepEqual(groupSelection(reset, model), {});
  const changed = choose({ ...state, groups: [...state.groups, 'serial'],
    groupSelect: { serial: link, hidden: 'serial' }, groupSort: [asc('serial')],
    sort: [asc('serial'), ...base.sort] }, model.classes[0], model);
  assert.deepEqual(changed, { ...grouped, class: 'Item', select: { title: 'label' }, groupSelect: { serial: link } });
  const flat = openCollection(setGroups(state, [path], model), { ...bucket, parts: [{ field: path }] }, model);
  assert.deepEqual(flat, { ...base, filters: bucket.filters });
  assert.ok(!('groups' in queryBody(flat, { model })) && !('group' in queryBody(flat, { model })));
});

test('replay refuses mixed formats, non-axis paths, hidden edge clauses and stale nested projections', () => {
  const group = { by: state.groups };
  for (const bad of [null, {}, [], { by: [] }, { by: [path, path] }, { by: ['missing'] },
    { ...group, unknown: 1 }, { ...group, sort: null }, { ...group, sort: [asc('label')] },
    { ...group, sort: [asc(path), asc(path)] }, { ...group, select: null }, { ...group, select: [] }])
    assert.throws(() => fromHash(url(bad), model));
  for (const bad of ['owner', path + '>label', 'label', { field: 'price', select: {} },
    ...[{ filters: [] }, { sort: [] }, { limit: 1 }, { offset: 0 }, { class: 'Other' },
      { select: { stale: 'missing' } }, { select: { nested: 'owner>owner>label' } },
      { select: { children: { ...link.select.children, limit: 101 } } }].map(diff => ({ ...link, ...diff }))])
    assert.throws(() => fromHash(url({ ...group, select: { bad } }), model));
  assert.throws(() => fromHash(url(group) + '&groups=[]', model));
  assert.throws(() => fromHash(url(group) + '&group={}', model));
  assert.throws(() => fromHash('#?type=Tool&group={"by":["label"],"select":{"x":"label","\\u0078":"$count"}}', model));
  assert.throws(() => fromHash(hashFor(state, model), { ...model, select: { ...model.select, nodes: 5 } }));
});
