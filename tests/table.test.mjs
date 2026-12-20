import assert from 'node:assert/strict';
import test from 'node:test';
import { createProjection, defaultSelect, sampleFace } from '../public/table.js';
import { resolveField } from '../public/state.js';

function el(tag, className = '', text = '') {
  return {
    tag, className, dataset:{}, children:[],
    append(...nodes) { this.children.push(...nodes); },
    setAttribute(key, value) { this[key] = value; },
    get textContent() { return text + this.children.map(node => node.textContent).join(''); },
  };
}
function all(node, selector) {
  const match = selector === node.tag || node.className.split(' ').includes(selector);
  return [...(match ? [node] : []), ...node.children.flatMap(child => all(child, selector))];
}
const field = (key, kind, extra) => ({ key, kind, ops:['eq'], sortable:true, ...extra });
const back = '<Part.parent[Part]';
const model = { limits:{ depth:4 }, select:{ nodes:128, aliasBytes:128 }, classes:[
  { name:'Box', fields:[
    field('type','Type'), field('Box.tags','Token',{ many:true, collection:'Box.tags' }),
    field(back,'Link',{ many:true, collection:back, reverse:{}, target:'Part' }),
    field(back + '.count','UInt',{ reverse:{} }), field('Box.tags.count','UInt'),
    field('Box.name','Text',{ ops:['contains'] }), field('Box.on','Bool'),
    field('Box.part','Link',{ target:'Part' }), field('Box.a','Token'), field('Box.b','Token'),
  ] },
  { name:'Part', fields:[field('Part.code','Token'), field('Part.parent','Link',{target:'Box'})] },
  { name:'Custom', parent:'Part', fields:[field('Custom.on','Bool')] },
] };
const select = {
  enabled:'Box.on',
  parts:{ field:back, select:{ code:'Part.code', parent:{ field:'Part.parent', select:{ n:'Box.name' } } } },
  name:'Box.name', count:'Box.tags.count',
};
const part = id => ({ type:'Part', id, data:{ code:`P${id}`, parent:{ type:'Box', id:10, data:{ n:'test' } } } });
const item = { id:'9223372036854775807', type:'Box', data:{
  name:'x'.repeat(512), enabled:false, count:0, parts:{ total:7, items:[1,2,3,4].map(part), more:true },
} };
function context(layout, shape = select) {
  const calls = [];
  const state = { class:'Box', select:shape, layout, sort:[{field:'Box.on',dir:'desc'}] };
  return {
    state, model, el, names:{}, calls, fieldFor:key => resolveField(state, key, model), label:key => key,
    icon:name => el('svg', name), button:(text, click, cls) => Object.assign(el('button',cls,text), {click}),
    anchor:(route, cls, text) => Object.assign(el('a',cls,text), {route}),
    link:(root, id, key, text) => Object.assign(el('a','entity-link',text), {root,id,key}),
    sortBy:key => calls.push([key]), filterBy:(key,value) => calls.push([key,value]),
  };
}

test('table defaults follow declared scalar order and omit reverse fields, collections and unsupported kinds', () => {
  const keys = ['Box.tags.count','Box.name','Box.on','Box.part','Box.a'];
  assert.deepEqual(Object.entries(defaultSelect({class:'Box'}, model)), keys.map(k => [k,k]));
  const ctx = context('table');
  delete ctx.state.select;
  assert.deepEqual(all(createProjection(ctx).element,'th').slice(1).map(n => n.dataset.field), keys);
  assert.equal(all(createProjection(context('table',{})).element,'th').length, 1);
});

test('headers use ordered leaf paths, pagination appends and callbacks use unformatted values', () => {
  const ctx = context('table');
  const { element, append } = createProjection(ctx);
  append([item]);
  append([{ type:'Box', id:2, data:{ parts:{ total:0, items:[] }, name:'' } }]);
  assert.deepEqual(all(element,'record').map(row => row.dataset.id), [item.id,'2']);
  assert.deepEqual(all(element,'record-open')[0].route, { id:item.id });
  const [head] = all(element,'thead');
  const headers = all(head,'th').slice(1);
  assert.deepEqual(headers.map(h => h.dataset.field), ['Box.on',`${back}>Part.code`,`${back}>Part.parent>Box.name`,'Box.name','Box.tags.count']);
  assert.equal(headers[0]['aria-sort'], 'descending');
  assert.equal(all(head,'button').length, 3);
  all(headers[0],'button')[0].click();
  const [on, codes, parents, text, count] = all(element,'td');
  assert.equal(on.textContent, '否');
  assert.equal(count.textContent, '0');
  assert.match(codes.textContent, /共 7 项/);
  assert.equal(all(codes,'entity-link').length, 3);
  assert.equal(all(parents,'entity-link')[1].key, `${back}>Part.parent`);
  assert.equal(all(parents,'entity-link')[1].root, item);
  assert.ok(text.textContent.length < 200);
  for (const cell of [on,codes,text]) all(cell,'button')[0].click();
  assert.deepEqual(ctx.calls, [['Box.on'],['Box.on','false'],[`${back}>Part.code`,'P1'],['Box.name',item.data.name]]);
  assert.match(element.textContent, /共 0 项/);
  assert.match(element.textContent, /空串/);
  assert.match(element.textContent, /—/);
});

test('projected list and cards preserve typed links, custom formatting and restricted subtype fields', () => {
  for (const layout of [undefined,'grid']) {
    const ctx = context(layout, { id:'Box.part', target:{ field:'Box.part', class:'Custom', select:{ on:'Custom.on' } },
      related:{ field:back, select:{} } });
    ctx.views = { format:f => f.kind === 'Bool' ? 'active' : null };
    const { element, append } = createProjection(ctx);
    append([{ ...item, data:{ id:item.id, target:{ id:4,type:'Custom',data:{on:true} }, related:item.data.parts } }]);
    assert.equal(element.tag,'ul');
    const [id, target, related] = all(element,'dd');
    assert.equal(all(id,'entity-link')[0].id, item.id);
    assert.match(target.textContent, /active/);
    assert.equal(all(target,'button').length,0);
    assert.equal(all(related,'entity-link').length,3);
    assert.equal(all(element,'button').length,0);
    assert.deepEqual(ctx.calls,[]);
  }
});

test('empty nested pages retain parent navigation and show a zero total', () => {
  const ctx = context('table', { primary:{ field:'Box.part', select:{ parent:{ field:'Part.parent',
    select:{ children:{ field:back, select:{ code:'Part.code' } } } } } } });
  const primary = part(3);
  primary.data.parent.data.children = { total:0, items:[] };
  const { element, append } = createProjection(ctx);
  append([{ ...item, data:{ primary } }]);
  assert.deepEqual(all(element,'entity-link').map(link => link.id), ['3','10']);
  assert.match(element.textContent, /共 0 项/);
});

test('sample faces show at most two selected values with no nested controls', () => {
  const face = sampleFace(item, context('grid'));
  assert.equal(face.textContent, '否P1');
  assert.equal(all(face,'a').length + all(face,'button').length, 0);
  assert.equal(sampleFace(item,context('grid',{})).textContent, `#${item.id}`);
});
