import test from 'node:test';
import assert from 'node:assert/strict';
import { groupList } from '../public/buckets.js';
import { groupCard } from '../public/cards.js';

function el(tag, cls = '', text = '') {
  const classes = new Set(cls.split(' '));
  return {
    tag, children: [], dataset: {}, classList: classes,
    setAttribute(key, value) { this[key] = value; },
    append(...nodes) { this.children.push(...nodes); },
    get textContent() { return text + this.children.map(n => n.textContent ?? n).join(''); },
  };
}

function nodes(root) {
  return [root, ...(root.children || []).flatMap(nodes)];
}

function byClass(root, cls) {
  return nodes(root).filter(n => n.classList?.has(cls));
}

const field = (key, kind, target) => ({ key, kind, target, ops: [] });
const model = {
  groupProjection: true, limits: { depth: 4 }, sizeKey: '$count',
  classes: [
    { name: 'Entry', fields: [field('owner', 'Link', 'Person'), field('size', 'UInt'), field('active', 'Bool'),
      field('time', 'DateTime'), field('tag', 'Token')] },
    { name: 'Person', fields: [{ ...field('names', 'Text'), many: true },
      { ...field('related', 'Link', 'Person'), many: true }, field('active', 'Bool')] },
  ],
};

function context(state) {
  return {
    state: { class: 'Entry', groups: ['owner'], ...state }, model, el,
    label: key => key, numeral: String, names: {}, icon: name => el('svg', name),
    fieldFor: key => model.classes[0].fields.find(f => f.key === key),
    button: (text, click, cls) => Object.assign(el('button', cls, text), { click }),
  };
}

const part = { field: 'owner', label: '未选择的旧标题', filter: { field: 'owner', op: 'eq', value: '42' } };
const group = {
  parts: [part], count: 999,
  data: { who: { id: 42, type: 'Person', data: {
    aliases: { items: ['甲', '乙'], total: 5, more: true }, secret: '隐藏的子字段',
  } }, amount: 37, extra: '隐藏的根字段' },
};

for (const layout of ['list', 'table', 'grid']) {
  test(`${layout}: render only selected aliases and drill down from a single button`, () => {
    const ctx = context({ layout, groupSelect: {
      who: { field: 'owner', select: { aliases: 'names' } }, amount: '$count',
    } });
    let opened;
    ctx.open = value => { opened = value; };
    const result = layout === 'grid' ? groupCard(group, ctx) : groupList({ groups: [group] }, ctx);
    const [button] = byClass(result, 'bucket');
    assert.deepEqual(nodes(result).filter(n => ['a', 'button'].includes(n.tag)), [button]);
    assert.match(button.textContent, /甲.*乙.*3 项/);
    assert.doesNotMatch(button.textContent, /隐藏|旧标题|999|\[object/);
    assert.match(byClass(button, 'number')[0].textContent, /37/);
    assert.equal(byClass(result, layout === 'grid' ? 'schema-face' : 'bucket-count').length, 1);
    button.click();
    assert.equal(opened, group);
  });
}

test('default projection uses returned scalars, ranges and missing part labels', () => {
  const groups = ['owner', 'size', 'active', 'time', 'tag'];
  const ctx = context({ groups });
  const parts = groups.map(field => ({ field, label: '未设置', filter: { field, op: 'missing' } }));
  const data = { owner: '23', active: false, size: { lower: 12, upper: 15 }, tag: null,
    time: { lower: '2025-01-01T00:00:00Z', upper: '2025-01-02T00:00:00Z' }, $count: 47 };
  const result = groupList({ groups: [{ parts, data }] }, ctx);
  const [button] = byClass(result, 'bucket');
  assert.match(button.textContent, /#23.*12.*15.*否.*2025.*未设置.*47/);
  assert.equal(byClass(button, 'absent').length, 1);
  assert.equal(byClass(button, 'continuous').length, 2);
});

test('empty and count-only projections distinguish rows without implicit fields', () => {
  for (const groupSelect of [{}, { amount: '$count' }]) {
    const ctx = context({ groupSelect });
    const result = groupList({ groups: [group, group] }, ctx);
    const [first, second] = byClass(result, 'bucket');
    assert.notEqual(first.textContent, second.textContent);
    assert.doesNotMatch(result.textContent, /甲|乙|旧标题|999/);
    assert.equal(byClass(result, 'bucket-count').length, Object.keys(groupSelect).length);
    assert.equal(byClass(first, 'number').length, Object.keys(groupSelect).length);
    const card = groupCard(group, ctx, 1);
    assert.match(card.textContent, /分组 2/);
    assert.doesNotMatch(card.textContent, /甲|乙|旧标题|999/);
  }
});

test('nested link collections honor the requested child aliases and preserve false', () => {
  const ctx = context({ groupSelect: { who: { field: 'owner', class: 'Person', select: {
    children: { field: 'related', select: { status: 'active', display: 'names' } },
  } } } });
  const children = { items: [{ id: 8, type: 'Person', data: {
    status: false, display: { items: ['丙'], total: 1, more: false }, names: '不应展示',
  } }], total: 3, more: true };
  const data = { who: { id: 42, type: 'Person', data: { children } } };
  const result = groupList({ groups: [{ ...group, data }] }, ctx);
  assert.match(result.textContent, /否.*丙.*2 项.*#42/);
  assert.doesNotMatch(result.textContent, /不应展示|旧标题|999/);
  assert.equal(byClass(result, 'number').length, 0);
});

test('multiple aliases of one key each keep their own data', () => {
  const ctx = context({ groupSelect: {
    who: { field: 'owner', select: { aliases: 'names' } }, raw: 'owner', amount: '$count', copy: '$count',
  } });
  const data = { ...group.data, raw: '42', copy: 37 };
  const result = groupList({ groups: [{ ...group, data }] }, ctx);
  assert.deepEqual(byClass(result, 'number').map(n => n.textContent), ['37', '37']);
  assert.equal(byClass(result, 'bucket-count').length, 2);
  assert.equal(byClass(result, 'axis-id').length, 2);
});

test('an unmatched narrowed link uses its ID and not the legacy name', () => {
  const ctx = context({ groupSelect: { who: { field: 'owner', class: 'Person', select: {} } } });
  const result = groupList({ groups: [{ ...group, data: { who: null } }] }, ctx);
  assert.match(result.textContent, /#42/);
  assert.doesNotMatch(result.textContent, /旧标题|999/);
});

test('legacy hosts and responses without data retain part labels and counts', () => {
  for (const supported of [false, true]) {
    const ctx = context({});
    ctx.model = { ...model, groupProjection: supported };
    const legacy = supported ? { ...group, data: undefined } : group;
    const result = groupList({ groups: [legacy] }, ctx);
    assert.match(result.textContent, /未选择的旧标题.*42.*999/);
    assert.throws(() => groupList({ groups: [{ ...legacy, parts: [] }] }, ctx), /分组信息不完整/);
  }
});
