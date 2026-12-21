import test from 'node:test';
import assert from 'node:assert/strict';
import { openSelect } from '../public/select.js';
import { initial, validGroupSelect } from '../public/state.js';

const field = (key, target = null, many = false) => ({ key, kind: target ? 'Link' : 'Text', target,
  many, collection: many ? key : null, ops: ['eq'], groupable: true });
const asset = [field('title'), field('parts', 'Part', true)];
const model = { groupProjection: true, sizeKey: '$count',
  limits: { depth: 4, groups: 3, filters: 4, sort: 2 },
  select: { depth: 2, nodes: 8, aliasBytes: 128, defaultLimit: 10, maxLimit: 20 },
  classes: [
    { name: 'Box', fields: [field('code'), field('bins', 'Bin', true)] },
    { name: 'Bin', fields: [field('asset', 'Asset')] },
    { name: 'Asset', fields: asset },
    { name: 'Tool', parent: 'Asset', fields: [...asset, field('serial')] },
    { name: 'Part', fields: [field('name')] },
  ] };
const axis = 'bins>asset';
const base = { ...initial(model), groups: [axis] };

function editor(state = base, grouped = true, schema = model) {
  const el = (tag, cls = '', textContent = '') => ({ tag, cls, textContent, children: [],
    setAttribute(key, value) { this[key] = value; },
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    get childElementCount() { return this.children.length; },
    *nodes() {
      yield this;
      for (const item of this.children) if (item.nodes) yield* item.nodes();
    },
    querySelector(selector) {
      return [...this.nodes()].find(node => node.cls.split(' ').includes(selector.slice(1)));
    },
  });
  const container = el('div');
  const calls = [];
  const button = (text, click, cls) => Object.assign(el('button', cls, text), { click });
  openSelect({ container, state, model: schema, grouped, el, button, icon: el, names: {},
    label: key => key, apply: (...args) => calls.push(args) });
  const nodes = () => [...container.nodes()];
  return { calls, byClass: cls => container.querySelector('.' + cls),
    tab: key => nodes().find(node => node['data-context'] === key),
    click: text => nodes().find(node => node.tag === 'button' && node.textContent === text).click(),
    expand: key => nodes().find(node => node.tag === 'button' && node.value === key).click(),
    choices: () => nodes().filter(node => node.type === 'checkbox').map(node => node.value),
    toggle(key) {
      const check = nodes().find(node => node.type === 'checkbox' && node.value === key);
      check.checked = !check.checked;
      check.onchange();
    } };
}

test('group tabs require both capability and axes, and start on the requested context', () => {
  assert.equal(editor(initial(model)).byClass('context-tabs'), undefined);
  assert.equal(editor(base, true, { ...model, groupProjection: false }).byClass('context-tabs'), undefined);
  const ui = editor(base, false);
  assert.equal(ui.tab('record')['aria-pressed'], 'true');
  ui.click('集合');
  assert.equal(ui.tab('record')['aria-pressed'], 'false');
  assert.equal(ui.tab('group')['aria-pressed'], 'true');
  assert.deepEqual(ui.choices(), [axis, '$count']);
  ui.click('应用');
  assert.deepEqual(ui.calls, [[undefined, undefined]]);
});

test('a many-valued path axis expands once, narrows class and resumes its nested draft', () => {
  const state = { ...base, select: { label: 'code' }, groupSelect: { total: '$count', owner: axis } };
  const original = structuredClone(state);
  const ui = editor(state);
  assert.deepEqual(ui.choices(), ['total', 'owner', axis, '$count']);
  ui.expand('owner');
  assert.equal(ui.byClass('select-limit'), undefined);
  const type = ui.byClass('select-class');
  type.value = 'Tool';
  type.onchange();
  ui.toggle('serial');
  ui.expand('parts');
  ui.toggle('name');
  const limit = ui.byClass('select-limit');
  limit.valueAsNumber = 21;
  limit.oninput();
  ui.click('记录');
  ui.toggle('code');
  assert.equal(ui.byClass('select-apply').disabled, true);
  ui.click('集合');
  assert.deepEqual(ui.choices(), ['name']);
  const resumed = ui.byClass('select-limit');
  resumed.valueAsNumber = 4;
  resumed.oninput();
  assert.equal(ui.byClass('select-apply').disabled, false);
  assert.deepEqual(ui.calls, []);
  assert.deepEqual(state, original);
  ui.click('应用');
  const groupSelect = { total: '$count', owner: { field: axis, class: 'Tool', select: {
    serial: 'serial', parts: { field: 'parts', limit: 4, select: { name: 'name' } } } } };
  assert.deepEqual(ui.calls, [[{ label: 'code', code: 'code' }, groupSelect]]);
  assert.deepEqual(Object.keys(ui.calls[0][1]), ['total', 'owner']);
  assert.ok(validGroupSelect({ ...state, groupSelect }, model));
  assert.deepEqual(state, original);
});

test('an empty collection projection differs from resetting; both resets remain drafts', () => {
  const ui = editor(base);
  ui.toggle('$count');
  ui.toggle(axis);
  ui.click('应用');
  assert.deepEqual(ui.calls, [[undefined, {}]]);
  const reset = editor({ ...base, select: { name: 'code' }, groupSelect: {} });
  reset.click('恢复默认集合字段');
  reset.click('记录');
  reset.click('仅类型和 ID');
  assert.deepEqual(reset.calls, []);
  reset.click('应用');
  assert.deepEqual(reset.calls, [[undefined, undefined]]);
});
