import assert from 'node:assert/strict';
import test from 'node:test';
import { createViews } from '../public/render.js';
import { fromHash, hashFor } from '../public/state.js';

const reverse = source => ({ key: `<Asset.owner[${source}]`, kind: 'Link', target: source,
  reverse: { field: 'Asset.owner', source, declared: 'Asset' } });
const fields = [{ key: 'Asset.owner', kind: 'Link', target: 'Person', ops: ['eq'] },
  { key: 'Asset.tags', many: true, kind: 'Token', ops: [] }, { key: 'Asset.serial', kind: 'Token', sortable: true, ops: ['eq'] }];
const model = { definitions: [], limits: { depth: 3, filters: 3, groups: 3, sort: 3 }, classes: [
  { name: 'Person', fields: ['Tool', 'Asset'].flatMap(source => {
    const f = reverse(source);
    return [f, { ...f, key: `${f.key}.count`, kind: 'UInt' }];
  }) },
  { name: 'Asset', fields }, { name: 'Tool', parent: 'Asset', fields },
] };
const item = { id: '9007199254740993', type: 'Person', data: {} };
const result = (ids, total = ids.length, more = false) => ({ items: [{ data: { related: {
  items: ids.map(id => ({ id, type: 'Tool', data: { summary: `T-${id}` } })), total, more,
} } }] });

function el(tag, cls, text = '') {
  return { tag, cls, dataset: {}, children: [],
    append(...nodes) { this.children.push(...nodes); },
    setAttribute(key, value) { this[key] = value; },
    removeAttribute(key) { delete this[key]; },
    replaceChildren(...nodes) { this.children = nodes; },
    get textContent() { return text + this.children.map(n => n.textContent).join(''); },
    set textContent(value) { text = value; this.replaceChildren(); },
  };
}
function render(api, restoreRelations, schema = model) {
  const controller = new AbortController();
  const calls = [];
  const ctx = { el, model: schema, signal: controller.signal, restoreRelations,
    api(action, body, signal) { calls.push({ action, body, signal }); return api(); },
    button: (text, click) => ({ ...el('button', '', text), click }),
    link: (parent, id, key, text) => Object.assign(el('a', '', text), { parent, id, key }),
    bindRoute(a, state) { a.href = hashFor(state, schema); },
  };
  const article = createViews().resolve('Person').detail(item, {}, ctx);
  function find(tag, node = article) {
    return [node, ...node.children.flatMap(child => find(tag, child))].filter(n => n.tag === tag);
  }
  const [group] = find('details');
  const toggle = open => { group.open = open; return group.ontoggle(); };
  const click = text => find('button').find(b => b.textContent === text).click();
  const rows = () => find('a', find('ul')[0]);
  return { calls, rows, controller, article, group, toggle, click, find };
}

test('one lazy group for all source types, paged projection and typed navigation', async () => {
  const pages = [result([1,2,3,4,5], 6, true), result([6], 6), result([]), result([])];
  const { calls, group, toggle, find, click, rows } = render(() => pages.shift());
  assert.equal(calls.length, 0);
  assert.equal(find('details').length, 1);
  const [picker,, order] = find('select');
  const [all] = find('a');
  assert.equal(all.textContent, '查看全部');
  assert.equal(fromHash(all.href, model).class, 'Asset');
  assert.equal(picker.value, 'Asset');
  await toggle(true);
  assert.equal(calls[0].action, 'query');
  assert.deepEqual(calls[0].body, { class: 'Person', ids: [item.id], select: { related: {
    field: '<Asset.owner[Asset]', limit: 5, offset: 0, select: {},
  } } });
  await click('下一页');
  assert.equal(calls[1].body.select.related.offset, 5);
  assert.match(group.textContent, /共 6 条/);
  assert.match(group.textContent, /第 2 页/);
  const [link] = rows();
  assert.equal(link.id, '6');
  assert.equal(link.key, '<Asset.owner[Asset]');
  assert.doesNotMatch(link.textContent, /T-6/);
  picker.value = 'Tool';
  await picker.onchange();
  assert.equal(calls[2].body.select.related.offset, 0);
  assert.equal(group.dataset.key, '<Asset.owner[Tool]');
  assert.match(group.textContent, /暂无引用/);
  const state = fromHash(all.href, model);
  assert.equal(state.class, 'Tool');
  assert.deepEqual(state.filters, [{ field: 'Asset.owner', op: 'eq', value: item.id }]);
  order.value = 'desc:Asset.serial';
  await order.onchange();
  assert.deepEqual(fromHash(all.href, model), { ...state, sort: [{ field: 'Asset.serial', dir: 'desc' }] });
});

test('a source without a replayable forward filter keeps its preview but not a stale link', async () => {
  const schema = structuredClone(model);
  schema.classes.find(c => c.name === 'Tool').fields = [{ ...fields[0], ops: [] }];
  const { find, toggle, rows } = render(() => result([1]), undefined, schema);
  await toggle(true);
  const [picker] = find('select');
  const [all] = find('a');
  assert.ok(all.href);
  picker.value = 'Tool';
  await picker.onchange();
  assert.equal(rows().length, 1);
  assert.ok(all.hidden);
  assert.equal(all.href, undefined);
  assert.equal(all.onclick, null);
});

test('history reopens only saved sources and refetches the page once', async () => {
  const { article, group, calls, toggle, click } = render(() => result([9], 6), [['<Asset.owner[Tool]', '5']]);
  await article.relationsReady;
  assert.ok(group.open);
  await toggle(true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.select.related.field, '<Asset.owner[Tool]');
  assert.equal(calls[0].body.select.related.offset, 5);
  await click('上一页');
  assert.equal(calls[1].body.select.related.offset, 0);
});

test('a vanished page falls back to the first page; obsolete history fields stay closed', async () => {
  const pages = [result([]), result([1])];
  const saved = [['<Asset.owner[Tool]', '5'], ['obsolete', '0']];
  const { article, calls, rows } = render(() => pages.shift(), saved);
  await article.relationsReady;
  assert.deepEqual(calls.map(c => c.body.select.related.offset), [5, 0]);
  assert.deepEqual(rows().map(a => a.id), ['1']);
});

test('superseded replies, collapse and navigation cannot repopulate stale rows', async () => {
  const pending = [];
  const { calls, find, rows, toggle, controller } = render(() => new Promise(resolve => pending.push(resolve)));
  const first = toggle(true);
  const [picker] = find('select');
  picker.value = 'Tool';
  const second = picker.onchange();
  assert.ok(calls[0].signal.aborted);
  pending[1](result([2]));
  await second;
  pending[0](result([1]));
  await first;
  assert.deepEqual(rows().map(a => a.id), ['2']);
  await toggle(false);
  const third = toggle(true);
  await toggle(false);
  assert.ok(calls[2].signal.aborted);
  pending[2](result([3]));
  await third;
  const fourth = toggle(true);
  controller.abort();
  assert.ok(calls[3].signal.aborted);
  pending[3](result([4]));
  await fourth;
  assert.equal(rows().length, 0);
});

test('query failure stays local and can be retried', async () => {
  let fail = true;
  const { toggle, group, click } = render(() => {
    if (fail) throw Error('query failed');
    return result([]);
  });
  await toggle(true);
  assert.match(group.textContent, /无法读取引用/);
  fail = false;
  await click('重试');
  assert.match(group.textContent, /暂无引用/);
});
