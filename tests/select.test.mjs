import test from 'node:test';
import assert from 'node:assert/strict';
import { choose, fromHash, hashFor, initial, queryBody, validateModel } from '../public/state.js';
import { openSelect } from '../public/select.js';

const field = (key, extra = {}) => ({ key, kind: 'Token', ops: ['eq'], target: null,
  nullable: false, many: false, collection: null, scopes: [], choices: false, groupable: true,
  continuous: false, sortable: true, groupSortable: true, ...extra });
const link = (key, target, many = false) => field(key, { kind: 'Link', target,
  many, sortable: !many, collection: many ? key : null, scopes: many ? [key] : [] });
const back = '<Asset.owner[Asset]';
const asset = [field('Asset.serial'), link('Asset.owner', 'Person')];
const model = validateModel({ sizeKey: '$count', limits: { depth: 4, groups: 4, filters: 4, sort: 2 },
  select: { depth: 4, nodes: 128, aliasBytes: 128, defaultLimit: 40, maxLimit: 100 },
  classes: [
    { name: 'Asset', fields: asset },
    { name: 'Tool', parent: 'Asset', fields: [...asset, link('Tool.partner', 'Asset'),
      field('Tool.on', { kind: 'Bool' }), link('Tool.parts', 'Tool', true),
      { ...link('Tool.optional', 'Tool', true), nullable: true },
      { ...link('Tool.deep', 'Tool', true), scopes: ['Tool.a', 'Tool.deep'] },
      field('Tool.tags', { many: true, collection: 'Tool.tags', scopes: ['Tool.tags'] })] },
    { name: 'Person', fields: [field('Person.serial'), link(back, 'Asset', true),
      field(back + '.count', { kind: 'UInt' })] },
  ],
});
const tool = initial(model, 'Tool');
const person = initial(model, 'Person');
const edge = { field: back, class: 'Tool', limit: 3, offset: 0,
  filters: [{ field: 'Tool.on', op: 'eq', value: 'true' }],
  sort: [{ field: 'Asset.serial', dir: 'desc' }],
  select: { 'Tool.partner': { field: 'Tool.partner', select: { 'Asset.serial': 'Asset.serial' } },
    'Asset.serial': 'Asset.serial', owner: 'Asset.owner', flat: 'Asset.owner>Person.serial' } };
const replay = (state, m = model) => fromHash(hashFor(state, m), m);

test('default, ID-only, table and grid layouts have independent projection semantics', () => {
  assert.ok(!('select' in tool));
  assert.equal(queryBody(tool).cards, true);
  for (const state of [tool, { ...tool, layout: 'grid' }, { ...tool, layout: 'table' },
    { ...tool, select: {} }, { ...tool, layout: 'table', select: {} }]) {
    assert.deepEqual(replay(state), state);
  }
  assert.deepEqual(queryBody({ ...tool, select: {} }), { ...tool, limit: 40, select: {} });
  const old = { ...model, select: undefined };
  assert.deepEqual(replay(tool, old), tool);
  assert.throws(() => replay({ ...tool, select: {} }, old));
  assert.throws(() => replay({ ...tool, layout: 'table' }, old));
});

test('nested selection keeps field order, reverse count, scalar paths and independent pages', () => {
  const select = { z: edge, a: back + '.count', 'Person.serial': 'Person.serial' };
  const state = { ...person, layout: 'table', groups: ['Person.serial'], offset: 40, select };
  assert.equal(JSON.stringify(replay(state).select), JSON.stringify(select));
  assert.deepEqual(queryBody(state), { class: 'Person', filters: [], groups: state.groups,
    sort: [], offset: 40, limit: 40, select });
  const choices = { field: 'Person.serial' };
  assert.deepEqual(queryBody(state, { choices }), { class: 'Person', filters: [], limit: 40, offset: 0, choices });
});

test('explicit class changes intersect declared identities; stale URLs never broaden', () => {
  const state = { ...tool, offset: 80, select: { serial: 'Asset.serial', on: 'Tool.on',
    owner: { field: 'Asset.owner', select: { tools: edge } }, other: 'Tool.partner>Asset.serial' } };
  const next = choose(state, model.classes[0], model);
  assert.deepEqual(next.select, { serial: 'Asset.serial', owner: state.select.owner });
  assert.equal(next.offset, 0);
  assert.deepEqual(choose(state, model.classes[2], model).select, {});
  assert.throws(() => replay({ ...state, class: 'Asset' }));
  assert.equal(state.select.on, 'Tool.on');
});

test('reject forged aliases, duplicated names, invalid scalar and relation paths', () => {
  for (const alias of ['', ' ', '\u0000', '__proto__', 'prototype', 'constructor', '2', '名'.repeat(43)])
    assert.throws(() => replay({ ...tool, select: { [alias]: 'Asset.serial' } }));
  const text = '{"x":"Tool.on","\\u0078":"Asset.serial"}';
  assert.throws(() => fromHash('#?' + new URLSearchParams({ type: 'Tool', select: text }), model));
  assert.throws(() => fromHash('#?type=Tool&select={}&select={}', model));
  for (const entry of ['Tool.tags', 'Tool.parts', 'Tool.parts>Asset.serial', 'Asset.serial>Tool.on',
    'Tool.partner>Tool.on', null, [], {}, { field: 'Tool.partner' }, { field: 'Tool.partner', select: [] },
    ...['Tool.optional', 'Tool.deep', 'Asset.serial', 'Tool.partner>Asset.owner'].map(field => ({ field, select: {} })),
    ...[{ limit: 1 }, { offset: 0 }, { sort: edge.sort }, { class: 'Person' }, { extra: 1 }]
      .map(extra => ({ field: 'Tool.partner', select: {}, ...extra }))])
    assert.throws(() => replay({ ...tool, select: { bad: entry } }), JSON.stringify(entry));
});

test('every nested clause is checked against its narrowed target', () => {
  for (const extra of [{ class: null }, { class: 'Asset' }, { sort: null }, { filters: null },
    { offset: -1 }, { offset: 1.5 }, { offset: 2 ** 53 }, { limit: 0 }, { limit: 101 }, { limit: '1' },
    { sort: [...edge.sort, ...edge.sort] }, { sort: [{ field: 'Tool.parts', dir: 'asc' }] },
    { sort: [{ field: 'Asset.serial', dir: 'ASC' }] }, { filters: [{ field: 'Tool.on', op: 'eq', value: '1' }] },
    { filters: [{ field: 'Person.serial', op: 'eq', value: 'x' }] },
    { filters: [{ field: 'Tool.parts', member: edge.filters }] }, { filters: [{ ...edge.filters[0], extra: 1 }] }])
    assert.throws(() => replay({ ...person, select: { bad: { ...edge, ...extra } } }), JSON.stringify(extra));
});

test('selection depth includes flat hops and nodes count across siblings', () => {
  const m = { ...model, select: { ...model.select, depth: 1, nodes: 2 } };
  const state = { ...tool, select: { owner: { field: 'Asset.owner', select: { name: 'Person.serial' } } } };
  assert.deepEqual(replay(state, m), state);
  assert.throws(() => replay({ ...state, select: { ...state.select, extra: 'Tool.on' } }, m));
  assert.throws(() => replay({ ...tool, select: { asset: { field: 'Tool.partner',
    select: { name: 'Asset.owner>Person.serial' } } } }, m));
});

test('editing a nested draft never changes the original and applies fields in click order', () => {
  const el = (tag, cls = '', text = '') => ({ tag, cls, text, children: [],
    setAttribute() {}, append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    get childElementCount() { return this.children.length; },
    find(match) {
      if (match(this)) return this;
      for (const child of this.children) {
        const found = child.find?.(match);
        if (found) return found;
      }
    },
    querySelector(selector) { return this.find(node => node.cls.split(' ').includes(selector.slice(1))); },
  });
  const button = (text, click, cls) => Object.assign(el('button', cls, text), { click });
  const container = el('div');
  let result;
  const state = { ...tool, select: { 'Tool.parts': { field: 'Tool.parts', limit: 3, select: {} } } };
  openSelect({ container, state, model, el, button, icon: el, label: key => key, names: {},
    apply: value => { result = value; } });
  container.find(node => node.tag === 'button' && node.value === 'Tool.parts').click();
  const limit = container.querySelector('.select-limit');
  limit.valueAsNumber = 101;
  limit.oninput();
  const commit = container.querySelector('.select-apply');
  assert.equal(commit.disabled, true);
  limit.valueAsNumber = 2;
  limit.oninput();
  for (const key of ['Tool.on', 'Asset.serial']) {
    const check = container.find(node => node.type === 'checkbox' && node.value === key);
    check.checked = true;
    check.onchange();
  }
  assert.equal(commit.disabled, false);
  commit.click();
  assert.deepEqual(Object.keys(result['Tool.parts'].select), ['Tool.on', 'Asset.serial']);
  assert.equal(result['Tool.parts'].limit, 2);
  assert.deepEqual(state.select['Tool.parts'], { field: 'Tool.parts', limit: 3, select: {} });
  container.find(node => node.text === '仅 ID').click();
  assert.deepEqual(result, {});
  container.find(node => node.text === '恢复默认').click();
  assert.equal(result, undefined);
});
