import test from 'node:test';
import assert from 'node:assert/strict';
import {
  choose, fromHash, hashFor, initial, openCollection, pruneView, queryBody, setGroups, validPresentation,
} from '../public/state.js';

const fields = [
  { key: 'title', kind: 'Token', groupable: true, ops: ['eq'] },
  { key: 'price', kind: 'UInt', groupable: true, continuous: true, ops: ['eq'] },
  { key: 'author', kind: 'Link', target: 'Book', groupable: true, ops: ['eq'] },
];
const model = { groupProjection: true, sizeKey: '$count',
  limits: { depth: 2, groups: 3, filters: 4, sort: 2 },
  select: { aliasBytes: 128, depth: 2, nodes: 5 },
  classes: [{ name: 'Book', fields }, { name: 'Manual', parent: 'Book', fields }] };
const base = initial(model);
const leaf = { renderer: 'uninstalled.custom_2-v1' };
const record = { renderer: 'card', fields: { by: { fields: { name: leaf } } } };
const presentation = { record, group: { fields: { label: leaf, value: leaf } } };
const url = view => '#?' + new URLSearchParams({ type: 'Book', view });

test('view replays verbatim, including unknown renderers, without affecting any query fields', () => {
  assert.equal(hashFor(base, model), '#?type=Book');
  const group = setGroups({ ...base, select: { by: { field: 'author', select: { name: 'title' } } } },
    ['title', 'price'], model);
  for (const state of [base, { ...group, groupSelect: { label: 'title', value: 'price' }, layout: 'grid' }]) {
    const next = { ...state, presentation };
    const hash = hashFor(next, model);
    assert.equal(new URLSearchParams(hash.slice(2)).get('view'), JSON.stringify(presentation));
    assert.deepEqual(fromHash(hash, model), next);
    for (const choices of [undefined, { field: 'title' }])
      assert.deepEqual(queryBody(next, { model, choices }), queryBody(state, { model, choices }));
  }
});

test('encoder and decoder reject invalid view shapes, aliases and renderer IDs', () => {
  const aliases = ['', ' ', '0', '42', 'a\0', '\ud800', '名'.repeat(43), '__proto__', 'prototype',
    'constructor', '$serde_json::private::RawValue'];
  const renderers = ['', null, 1, ['a'], 'Upper', '0a', 'a/b', 'a\n', 'a'.repeat(65)];
  const nodes = [null, {}, [], 'card', { ...leaf, option: true }, { fields: {} }, { fields: [] },
    { fields: null }, { fields: { name: null } }, { fields: { name: { ...leaf, extra: 'x' } } },
    ...renderers.map(renderer => ({ renderer })), ...aliases.map(key => ({ fields: { [key]: leaf } }))];
  const invalid = [null, false, [], {}, 'list', { unknown: leaf }, { group: leaf, extra: leaf },
    ...nodes.map(group => ({ record, group }))];
  for (const value of invalid) {
    assert.equal(validPresentation(value, model), false, JSON.stringify(value));
    assert.throws(() => hashFor({ ...base, presentation: value }, model));
    assert.throws(() => fromHash(url(JSON.stringify(value)), model));
  }
  assert.equal(validPresentation({ record: { renderer: 'a'.repeat(64) } }, model), true);
  assert.equal(validPresentation({ group: { fields: { '01': leaf, ['b'.repeat(128)]: leaf } } }, model), true);
  assert.equal(validPresentation({ record }, { ...model, select: { aliasBytes: 3 } }), false);
});

test('view rejects duplicate URL parameters and escaped duplicate JSON keys at every level', () => {
  for (const text of ['', '{', '{"record":{"renderer":"a"},"rec\\u006frd":{"renderer":"b"}}',
    '{"group":{"renderer":"a","renderer":"b"}}',
    '{"record":{"fields":{"x":{"renderer":"a"},"\\u0078":{"renderer":"b"}}}}'])
    assert.throws(() => fromHash(url(text), model));
  assert.throws(() => fromHash(url(JSON.stringify(presentation)) + '&view={}', model));
});

test('view limits count both roots, not fields maps, independently of query limits', () => {
  const wide = n => ({ group: leaf, record: { fields: Object.fromEntries(
    Array.from({ length: n }, (_, i) => ['f' + i, leaf])) } });
  const deep = n => n ? { fields: { name: deep(n - 1) } } : leaf;
  for (const value of [wide(254), { group: deep(8) }])
    assert.deepEqual(fromHash(hashFor({ ...base, presentation: value }, model), model).presentation, value);
  for (const value of [wide(255), { record: deep(9) }]) {
    assert.equal(validPresentation(value, model), false);
    assert.throws(() => fromHash(url(JSON.stringify(value)), model));
  }
});

test('projection edits keep scalar renderers and prune nested overrides by alias, not source path', () => {
  const node = { ...leaf, fields: { title: leaf, by: { ...leaf, fields: { name: leaf, old: leaf } } } };
  assert.deepEqual(pruneView(node, { by: { field: 'author', select: { name: 'title' } } }),
    { ...leaf, fields: { by: { ...leaf, fields: { name: leaf } } } });
  assert.deepEqual(pruneView(node, { by: 'title' }), { ...leaf, fields: { by: leaf } });
  assert.deepEqual(pruneView(node), leaf);
  assert.equal(pruneView(record.fields.by, { title: 'name' }), undefined);
  assert.equal(pruneView(undefined, {}), undefined);
  assert.equal(node.fields.by.fields.old, leaf);
});

test('changing class resets views; drill-down prunes only removed group fields and retains records', () => {
  const state = { ...setGroups(base, ['title', 'price'], model),
    groupSelect: { label: 'title', value: 'price' }, presentation };
  assert.deepEqual(choose(state, model.classes[0], model).presentation, presentation);
  assert.ok(!('presentation' in choose(state, model.classes[1], model)));
  const bucket = { parts: state.groups.map(field => ({ field })), filters: [{ field: 'title', op: 'eq', value: 'A' }] };
  const next = openCollection(state, bucket, model);
  assert.deepEqual(next.presentation, { record, group: { fields: { value: leaf } } });
  assert.deepEqual(setGroups(next, [], model).presentation, { record });
  const defaults = { ...state, groupSelect: undefined, presentation: { group: { ...leaf,
    fields: { price: leaf, title: leaf, $count: leaf } } } };
  for (const m of [model, { ...model, groupProjection: false }]) {
    assert.deepEqual(setGroups(defaults, ['price'], m).presentation,
      { group: { ...leaf, fields: { price: leaf, $count: leaf } } });
    assert.ok(!('presentation' in setGroups(defaults, [], m)));
  }
  assert.equal(state.presentation.group.fields.label, leaf);
});
