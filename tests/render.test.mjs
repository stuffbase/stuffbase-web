import assert from 'node:assert/strict';
import test from 'node:test';
import { recordCard, groupCard } from '../public/cards.js';
import { createViews } from '../public/render.js';
import { description, numberText } from '../public/format.js';

test('group unsigned integers without rounding or normalizing padded or non-numeric text', () => {
  assert.equal(numberText(1000), '1,000');
  assert.equal(numberText('18446744073709551615'), '18,446,744,073,709,551,615');
  for (const raw of ['0', '0000', '001234', '1234.5', '-1234', '1e30', '1234件', ' 1234'])
    assert.equal(numberText(raw), raw);
});

// Only the DOM operations the renderer needs; no browser globals or app imports.
function el(tag, className, text = '') {
  return {
    tag, className, children: [], dataset: {},
    get childElementCount() { return this.children.length; },
    get textContent() { return text + this.children.map(n => n.textContent).join(''); },
    append(...nodes) { this.children.push(...nodes); },
    setAttribute(name, value) { this[name] = value; },
    addEventListener(name, fn) { this[name] = fn; },
  };
}
function all(node, tag) {
  return [...(node.tag === tag ? [node] : []), ...node.children.flatMap(child => all(child, tag))];
}
const code = { kind: 'named', name: 'Code', base: 'Token' };
const model = { definitions: [
  { name: 'Root', kind: 'abstract', fields: [
    { name: 'code', shape: code },
    { name: 'note', shape: { kind: 'option', inner: { kind: 'atom', name: 'Text' } } },
  ] },
  { name: 'Batch', kind: 'entity', fields: [
    { name: 'base', shape: { kind: 'parent', target: 'Root' } },
    { name: 'tasks', shape: { kind: 'list', inner: { kind: 'object', target: 'Task' } } },
    { name: 'done', shape: { kind: 'atom', name: 'Bool' } },
  ] },
  { name: 'Task', kind: 'value', fields: [
    { name: 'assignees', shape: { kind: 'set', inner: { kind: 'link', target: 'Batch' } } },
    { name: 'code', shape: code },
  ] },
] };
const item = { type: 'Batch', id: '42', data: {
  base: { code: 'a' }, done: false,
  tasks: [{ code: 'b', assignees: ['18446744073709551615'] }],
} };
const views = createViews({
  fields: { 'Root.code': value => `ID:${value}` },
  values: { Code: value => `code:${value}` },
}).bindModel(model);
const ctx = {
  model, views, el, names: {},
  anchor(route, cls, text) { return Object.assign(el('a', cls, text), { route }); },
  link(item, id, key, text) { return { ...el('a', 'entity-link', text), item, id, key }; },
};

test('schema inheritance and overrides stay local to one registry', () => {
  const face = () => el('span'), list = () => el('li');
  const custom = createViews({ types: { Root: { face }, Batch: { list } } }).resolve('Batch', model);
  assert.equal(custom.face, face);
  assert.equal(custom.list, list);
  assert.notEqual(views.resolve('Batch').face, face);
  const filter = { op: 'eq', value: 'a' };
  assert.equal(description({ key: 'Batch.tasks[].code', kind: 'Token' }, filter, views), 'code:a');
  const nested = createViews({ fields: { 'Task.code': value => `task:${value}` } }).bindModel(model);
  assert.equal(description({ key: 'Batch.tasks[].code', kind: 'Token' }, filter, nested), 'task:a');
  assert.equal(description({ key: 'Task.assignees>Root.code', kind: 'Token' }, filter, views), 'ID:a');
  assert.equal(description({ key: 'Root.code', kind: 'Token' }, filter), 'a');
});

test('named DOM renderers work recursively but faces remain visual only', () => {
  const views = createViews({ values: {
    Code: { render: value => el('strong', '', value), format: value => `short:${value}` },
  } }).bindModel(model);
  const view = views.resolve(item.type);
  const detail = view.detail(item, {}, { ...ctx, views });
  const [tasks] = all(detail, 'details');
  tasks.open = true;
  tasks.toggle();
  assert.deepEqual(all(detail, 'strong').map(n => n.textContent), ['a', 'b']);
  const face = view.face(item, { ...ctx, views });
  assert.equal(face.textContent,'Batch #42');
  assert.equal(all(face, 'strong').length, 0);
});

test('a single native link covers the entire list item or grid card', () => {
  for (const layout of ['list','grid']) {
    const node = recordCard(item, {}, item, { ...ctx, state: { layout } });
    assert.equal(node.children.length,1);
    assert.equal(all(node,'a').length,1);
    assert.deepEqual(node.children[0].route,{ id:'42' });
    assert.equal(node.textContent,'Batch #42');
    assert.equal(all(node,'details').length,0);
  }
});

test('detail retains recursive fields, lazy collections and navigation', () => {
    const node = views.resolve('Batch').detail(item, {}, ctx);
    assert.match(node.textContent, /ID:a/);
    assert.match(node.textContent, /未设置/);
    assert.match(node.textContent, /否/);
    const [outer] = all(node, 'details');
    assert.equal(outer.childElementCount, 1);
    outer.open = true;
    outer.toggle();
    outer.toggle();
    assert.equal(all(node, 'ol').length, 1);
    assert.match(node.textContent, /code:b/);
    const inner = all(node, 'details')[1];
    inner.open = true;
    inner.toggle();
    const link = all(inner, 'a')[0];
    assert.equal(link.item, item);
    assert.equal(link.key, 'Batch.tasks[].assignees');
    assert.equal(link.id, '18446744073709551615');
});

test('legacy group samples reuse the type face inside one group link', () => {
  const group = { count: 2, samples: [item, item], parts: [] };
  const row = groupCard(group, { ...ctx, state: { groups: [], class: 'Batch' },
    groupLink: group => Object.assign(el('a', 'bucket'), { group }),
  });
  assert.doesNotMatch(row.textContent,/ID:a/);
  assert.match(row.textContent,/Batch #42/);
  assert.equal(all(row, 'a').length, 1);
  assert.equal(row.children[0].group, group);
  assert.equal(all(row, 'button').length, 0);
  assert.equal(all(row, 'details').length, 0);
  assert.equal(all(row, 'span').filter(n => n.className === 'mosaic-tile').length, 1);
});
