import test from 'node:test';
import assert from 'node:assert/strict';
import { savedQueries } from '../public/saved.js';
import { hashFor, initial, pageSize } from '../public/state.js';

const model = {
  savedQueries: true, limits: { filters: 2, sort: 2, groups: 2, depth: 2 }, browse: { maxSearch: 10 },
  select: { aliasBytes: 128, nodes: 5, depth: 2, maxLimit: 100 },
  classes: [{ name: 'Note', fields: [
    { key: 'title', kind: 'Token', ops: ['eq'], sortable: true, groupable: true },
    { key: 'author', kind: 'Link', target: 'Note', ops: [] },
  ] }],
};
const base = initial(model);
const saved = { id: 'one', name: '<b>读书</b>', layout: 'list', query: { class: 'Note' } };
const tick = () => new Promise(resolve => setImmediate(resolve));
const event = { preventDefault() {} };

// The public module has no browser/test dependencies. Exercise its injected
// controls without loading the explorer or requiring a live saved-query file.
function mount(t, api, modelOverride = model, icons) {
  function el(tag, className, textContent) {
    return {
      tag, className, textContent, children: [], elements: [],
      setAttribute(k, v) { this[k] = v; }, removeAttribute(k) { delete this[k]; },
      append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } },
      replaceChildren(...nodes) { this.children = []; this.append(...nodes); },
      remove() { this.parent.children = this.parent.children.filter(n => n !== this); },
      showModal() { this.open = true; }, close() { this.open = false; this.onclose(); },
      select() {}, focus() {},
    };
  }
  const body = el('body'), star = el('button'), section = el('details');
  star.id = 'save-query';
  section.id = 'saved-section';
  const heading = el('h1', '', '笔记');
  heading.id = 'heading';
  body.append(section, star, heading);
  const nodes = node => [node, ...node.children.flatMap(nodes)];
  const get = id => nodes(body).find(node => node.id === id);
  globalThis.document = { body, getElementById: get };
  t.after(() => { delete globalThis.document; });
  let state;
  const visits = [], messages = [];
  const ui = savedQueries({ model: modelOverride, el, api, href: state => hashFor(state, modelOverride), getState: () => state,
    icons, icon: name => el('svg', name), navigate: next => visits.push(next), closeMenu() {}, tell: text => messages.push(text),
    button: (text, onclick, cls) => Object.assign(el('button', cls, text), { onclick }) });
  return { get, star, section, visits, messages, clear: ui.clear,
    sync(next, reading) { state = next; ui.sync(state, reading); },
    links: () => nodes(section).filter(node => node.tag === 'a'),
    submit: () => get('saved-dialog').children[0].onsubmit(event),
  };
}

test('requires explicit server capability, including before touching the DOM', () => {
  for (const savedQueriesFlag of [undefined, false, 'true']) {
    const ui = savedQueries({ model: { savedQueries: savedQueriesFlag }, api: assert.fail });
    ui.sync(base);
    ui.clear();
  }
});

test('saved links keep the label first and use only application icons keyed by query class', async t => {
  const schema = { ...model, classes: [...model.classes, { name: 'Other', fields: [] }] };
  const items = [saved, { ...saved, id: 'two', name: 'Renamed' },
    { ...saved, id: 'three', name: 'Note', query: { class: 'Other' } }];
  const ui = mount(t, async () => ({ items }), schema, { Note: 'M1 2h3' });
  await tick();
  assert.deepEqual(ui.links().map(link => link.children.map(n => n.textContent ?? n.className)),
    [[saved.name, 'Note'], ['Renamed', 'Note'], ['Note', 'bookmark']]);
});

test('full link, defaults, ordered nested columns and exact query match, never a detail', async t => {
  const select = { title: 'title', by: { field: 'author', select: { a: 'title', b: 'author' } } };
  const query = { ...base, offset: pageSize, search: '书', select,
    filters: [{ field: 'title', op: 'eq', value: '书' }], sort: [{ field: 'title', dir: 'asc' }] };
  const state = { ...query, layout: 'table' };
  const ui = mount(t, async () => ({ items: [saved, { ...saved, id: 'two', layout: 'table', query }] }));
  ui.sync(base);
  await tick();
  const [first, second] = ui.links();
  assert.equal(first['aria-current'], 'page');
  assert.equal(first.children[0].textContent, saved.name);
  assert.equal(first.children[1].className, 'bookmark');
  assert.equal(second.href, hashFor(state, model));
  second.onclick({ ctrlKey: true });
  assert.deepEqual(ui.visits, []);
  second.onclick(event);
  assert.deepEqual(ui.visits, [state]);
  ui.sync({ ...state, filters: [{ value: '书', op: 'eq', field: 'title' }] });
  assert.equal(second['aria-current'], 'page');
  assert.equal(ui.star['aria-pressed'], 'true');
  for (const diff of [{ offset: 0 }, { layout: 'grid' }, { search: '报' }, { filters: [] }, { sort: [] },
    { groups: ['title'] }, { select: { by: select.by, title: 'title' } },
    { select: { ...select, by: { field: 'author', select: { b: 'author', a: 'title' } } } }]) {
    ui.sync({ ...state, ...diff });
    assert.equal(ui.star['aria-pressed'], 'false');
    assert.equal(second['aria-current'], undefined);
  }
  ui.sync(state, true);
  assert.equal(ui.star.hidden, true);
  assert.equal(second['aria-current'], 'location');
});

test('suffixAny saves the exact string; stale or malformed saved filters stay unlinked', async t => {
  const schema = { ...model, classes: [{ name: 'Note', fields: [
    { key: 'title', kind: 'Token', ops: ['eq', 'suffixAny'] }, ...model.classes[0].fields.slice(1),
  ] }] };
  const filter = { field: 'title', op: 'suffixAny', value: '.abc,.ABC' };
  const state = { ...base, filters: [filter] };
  const invalid = { ...saved, query: { ...base, filters: [{ ...filter, value: '.abc,.abc' }] } };
  let request;
  const ui = mount(t, async (_, body) => {
    if (!body) return { items: [invalid] };
    request = body;
    return { items: [invalid, { ...body, id: 'two' }] };
  }, schema);
  ui.sync(state);
  await tick();
  assert.equal(ui.links().length, 0);
  ui.star.onclick();
  await ui.submit();
  assert.deepEqual(request.query, { ...state, select: {} });
  assert.equal(ui.links().length, 1);
  assert.equal(ui.links()[0]['aria-current'], 'page');
  ui.links()[0].onclick(event);
  assert.deepEqual(ui.visits[0].filters, [filter]);
  const old = mount(t, async () => ({ items: [{ ...saved, query: request.query }] }));
  await tick();
  assert.equal(old.links().length, 0);
  assert.equal(old.get('saved-list').children.length, 1);
});

test('invalid entries stay manageable but cannot navigate or match a default query', async t => {
  const stale = [{ class: 'Gone' }, { filters: {} }, { sort: null }, { offset: 5 }, { offset: '0' },
    { search: 'x'.repeat(11) }, { select: { missing: 'gone' } }, { filters: [{ field: 'gone' }] }, { item: '1' },
    { filters: [{ field: 'title', op: 'eq', value: '书'.repeat(22000) }] }];
  const items = stale.map((diff, i) => ({ ...saved, id: String(i), query: { ...base, ...diff } }));
  const ui = mount(t, async () => ({ items }));
  ui.sync(base);
  await tick();
  assert.equal(ui.get('saved-list').children.length, items.length);
  assert.deepEqual(ui.links(), []);
  assert.equal(ui.star['aria-pressed'], 'false');
  ui.get('saved-list').children[0].children.at(-1).onclick();
  assert.equal(ui.get('saved-name').value, saved.name);
});

test('named save, late reply after navigation, rename and explicit delete confirmation', async t => {
  const posts = [];
  const deferred = Promise.withResolvers();
  const ui = mount(t, async (path, body) => {
    assert.equal(path, 'saved');
    if (!body) return { items: [] };
    posts.push(body);
    if (body.action === 'save') return deferred.promise;
    return { items: body.action === 'delete' ? [] : [{ ...saved, name: body.name }] };
  });
  ui.sync(base);
  await tick();
  ui.star.onclick();
  ui.get('saved-name').value = '  读书  ';
  const saving = ui.submit();
  await ui.submit();
  assert.deepEqual(posts, [{ action: 'save', name: '读书', layout: 'list', query: { ...base,select:{} } }]);
  ui.sync({ ...base, layout: 'grid' });
  deferred.resolve({ items: [saved] });
  await saving;
  assert.equal(ui.section.open, true);
  assert.equal(ui.star['aria-pressed'], 'false');
  ui.sync(base);
  ui.section.open = false;
  ui.star.onclick();
  ui.get('saved-name').value = '新名称';
  await ui.submit();
  assert.deepEqual(posts[1], { action: 'rename', id: 'one', name: '新名称' });
  assert.equal(ui.section.open, false);
  ui.star.onclick();
  ui.get('saved-remove').onclick();
  ui.get('saved-cancel').onclick();
  assert.equal(posts.length, 2);
  ui.star.onclick();
  ui.get('saved-remove').onclick();
  assert.ok(ui.get('saved-confirm'));
  await ui.submit();
  assert.deepEqual(posts[2], { action: 'delete', id: 'one' });
  assert.equal(ui.star['aria-pressed'], 'false');
});

test('failed load is retryable; invalid names and oversized queries never reach the server', async t => {
  let calls = 0;
  const ui = mount(t, async () => {
    if (++calls === 1) throw Error('读取失败');
    return { items: [] };
  });
  ui.sync(base);
  await tick();
  assert.equal(ui.star.disabled, true);
  await ui.get('saved-list').children[0].children[0].onclick();
  assert.equal(ui.star.disabled, false);
  ui.star.onclick();
  for (const name of [' ', 'x'.repeat(101), 'a\u0001b']) {
    ui.get('saved-name').value = name;
    await ui.submit();
    assert.equal(ui.get('saved-dialog').open, true);
  }
  ui.sync({ ...base, filters: [{ field: 'title', op: 'eq', value: '书'.repeat(22000) }] });
  ui.star.onclick();
  assert.match(ui.messages.at(-1), /限制/);
  assert.equal(calls, 2);
});

test('denial clears dialog and metadata; a pending response cannot restore them', async t => {
  const deferred = Promise.withResolvers();
  const ui = mount(t, (_, body) => body ? deferred.promise : { items: [saved] });
  ui.sync(base);
  await tick();
  ui.star.onclick();
  const pending = ui.submit();
  ui.clear();
  deferred.resolve({ items: [saved] });
  await pending;
  ui.sync(base);
  assert.equal(ui.get('saved-dialog'), undefined);
  assert.equal(ui.section.children.length, 0);
  assert.equal(ui.star.title, '');
  assert.equal(ui.star.hidden, true);
  assert.deepEqual(ui.messages, []);
});

const modern = { ...model, groupProjection: true, sizeKey: '$count', classes: [{ name: 'Note',
  fields: model.classes[0].fields.map(f => ({ ...f, groupable: true, groupSortable: true })) }] };
const order = [{ field: '$count', dir: 'desc' }, { field: 'title', dir: 'asc' }];

test('legacy saves migrate once; mixed and stale group shapes never become links', async t => {
  const legacy = { ...base, groups: ['title'], sort: order };
  const queries = [legacy, { ...legacy, group: { by: ['title'] } }, { group: { by: [] } },
    { group: { by: ['title'], select: { hidden: 'author' } } }, { group: { by: ['title'], sort: null } },
    { group: { by: ['title'], filters: [] } }, { groupSort: [] }, { groups: {} }, { search: false }];
  const items = queries.map((query, i) => ({ ...saved, id: String(i), query: { class: 'Note', ...query } }));
  const ui = mount(t, async () => ({ items }), modern);
  const state = { ...legacy, groupSort: order, sort: order.slice(1) };
  ui.sync(state);
  await tick();
  assert.equal(ui.links().length, 1);
  assert.equal(ui.links()[0].href, hashFor(state, modern));
  assert.equal(ui.star['aria-pressed'], 'true');
  ui.links()[0].onclick(event);
  assert.deepEqual(ui.visits, [state]);
});

test('save uses group wire format without limit/cards; identity respects both ordered projections', async t => {
  const posts = [];
  const ui = mount(t, async (_, body) => {
    if (!body) return { items: [] };
    posts.push(body);
    return { items: [{ ...saved, ...body }] };
  }, modern);
  const author = { field: 'author', select: { z: 'author', a: 'title' } };
  const state = { ...base, groups: ['title', 'author'], groupSort: order, groupSelect: { z: author, n: '$count' },
    select: { z: 'title' }, sort: order.slice(1), layout: 'grid', offset: pageSize };
  ui.sync(state);
  await tick();
  ui.star.onclick();
  await ui.submit();
  assert.deepEqual(posts[0].query, { class: 'Note', filters: [], select: state.select, sort: state.sort,
    offset: pageSize, group: { by: state.groups, sort: order, select: state.groupSelect } });
  assert.equal(ui.star['aria-pressed'], 'true');
  for (const diff of [{ groupSort: [] }, { sort: [] }, { select: {} }, { groupSelect: undefined },
    { groupSelect: { n: '$count', z: author } },
    { groupSelect: { z: { ...author, select: { a: 'title', z: 'author' } }, n: '$count' } }]) {
    ui.sync({ ...state, ...diff });
    assert.equal(ui.star['aria-pressed'], 'false');
  }
  ui.sync(base);
  ui.star.onclick();
  await ui.submit();
  assert.deepEqual(posts[1].query, { class: 'Note', filters: [], sort: [], select: {}, offset: 0 });
});

test('saved presentation is a sibling of query and layout, and part of exact replay identity', async t => {
  const capable = { ...modern, savedPresentation: true };
  const posts = [];
  const ui = mount(t, async (_, body) => {
    if (!body) return { items: [saved] };
    posts.push(body);
    return { items: [saved, { ...saved, id: 'new', ...body }] };
  }, capable);
  const leaf = { renderer: 'not.installed' };
  const child = { renderer: 'link', fields: { name: leaf } };
  const presentation = { record: { fields: { select: child, other: leaf } }, group: leaf };
  const state = { ...base, presentation };
  ui.sync(state);
  await tick();
  assert.equal(ui.star['aria-pressed'], 'false');
  ui.star.onclick();
  await ui.submit();
  assert.deepEqual(posts, [{ action: 'save', name: '笔记', layout: 'list', presentation,
    query: { class: 'Note', filters: [], sort: [], select: {}, offset: 0 } }]);
  const [legacy, current] = ui.links();
  assert.equal(current.href, hashFor({ ...state, select: {} }, capable));
  current.onclick(event);
  assert.deepEqual(ui.visits, [{ ...state, select: {} }]);
  ui.sync({ ...base, presentation: { group: leaf, record: { fields: { other: leaf,
    select: { fields: child.fields, renderer: 'link' } } } } });
  assert.equal(current['aria-current'], 'page');
  ui.sync({ ...state, presentation: { record: presentation.record } });
  assert.equal(ui.star['aria-pressed'], 'false');
  ui.sync(base);
  assert.equal(legacy['aria-current'], 'page');
});

test('invalid saved views are never silently downgraded to plain queries', async t => {
  const items = [null, {}, { record: {} }, { group: { renderer: '!' } }]
    .map((presentation, i) => ({ ...saved, id: String(i), presentation }));
  items.push({ ...saved, query: { ...base, presentation: { record: { renderer: 'card' } } } });
  const ui = mount(t, async () => ({ items }), { ...model, savedPresentation: true });
  ui.sync(base);
  await tick();
  assert.deepEqual(ui.links(), []);
  assert.equal(ui.star['aria-pressed'], 'false');
  assert.equal(ui.get('saved-list').children.length, items.length);
});

for (const savedPresentation of [undefined, false, 'true']) {
  test(`savedPresentation=${JSON.stringify(savedPresentation)} warns before saving only query and layout`, async t => {
    const posts = [];
    const ui = mount(t, async (_, body) => {
      if (!body) return { items: [] };
      posts.push(body);
      return { items: [{ ...saved, ...body }] };
    }, { ...model, savedPresentation });
    const state = { ...base, layout: 'grid', presentation: { record: { renderer: 'card' } } };
    ui.sync(state);
    await tick();
    ui.star.onclick();
    const hint = ui.get('saved-dialog').children[0].children.find(node => node.tag === 'p');
    assert.match(hint.textContent, /仅保存查询和布局.*URL.*完整视图/);
    assert.equal(ui.get('saved-submit').textContent, '仅保存查询和布局');
    assert.equal(posts.length, 0);
    await ui.submit();
    assert.deepEqual(posts, [{ action: 'save', name: '笔记', query: { ...base, select: {} }, layout: 'grid' }]);
    assert.match(ui.messages.at(-1), /URL/);
    assert.equal(ui.star['aria-pressed'], 'false');
    assert.equal(state.presentation.record.renderer, 'card');
  });
}
