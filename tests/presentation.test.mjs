import test from 'node:test';
import assert from 'node:assert/strict';
import { createPresentation } from '../public/presentation.js';
import { fromHash, hashFor, initial, openCollection, queryBody, pruneView, setGroups } from '../public/state.js';

const scalar = key => ({key, kind:'Text',ops:['eq'],groupable:true});
const link = (key,target) => ({...scalar(key),kind:'Link',target,many:true,scopes:[key],collection:key});
const model = {
  groupProjection:true, sizeKey:'$count', limits:{depth:4,groups:3,sort:4,filters:8},
  select:{ depth:4,nodes:32,maxLimit:100,aliasBytes:128 },
  classes:[
    { name:'Shelf',fields:[scalar('Shelf.label'),link('Shelf.books','Book')] },
    { name:'Book',fields:[scalar('Book.name'),link('Book.others','Book')] },
    { name:'Guide',parent:'Book',fields:[scalar('Book.name'),scalar('Guide.code')] },
  ],
};
const book = { id:'book',title:'Title',target:'Book',auto:true,
  select:{ title:{field:'Book.name',valueRenderer:'sb.badge'} },
  render:({field})=>field('title') };
const shelf = { id:'shelf',title:'Shelf',target:'Shelf',
  select:{ books:{field:'Shelf.books',limit:4,renderer:'book'} },
  render:({field})=>field('books') };
const scope = {type:'Shelf'};
const views = createPresentation(model,[book,shelf]);
const el = (tag,cls,text='')=>({ tag,cls,children:[text],append(...nodes){this.children.push(...nodes);},
  get textContent(){return this.children.map(n=>n.textContent??n).join('');} });
const ctx = ({select,node})=>({ el, label:key=>key,link:(_,id,key,text)=>el('a','entity-link',text),
  state:{...initial(model),select,presentation:{record:node}} });

test('compilation follows nested dependencies, reuses aliases and never mutates or recompiles a saved query',()=>{
  const original = { label:'Shelf.label', items:{field:'Shelf.books',limit:2,select:{ caption:'Book.name' }} };
  const frozen = structuredClone(original);
  const plan = views.compile('shelf',scope,original);
  assert.deepEqual(plan.select,original);
  assert.deepEqual(plan.node,{renderer:'shelf',fields:{items:{renderer:'book',fields:{caption:{renderer:'sb.badge'}}}}});
  plan.select.items.limit = 5;
  assert.deepEqual(original,frozen);
  const {state} = ctx(plan);
  const replay = fromHash(hashFor(state,model),model);
  assert.deepEqual(replay,state);
  assert.deepEqual(queryBody(replay,{model}).select,plan.select);
  assert.ok(!('presentation' in queryBody(replay,{model})));
  assert.ok(views.choices({type:'Guide'}).includes(book));
  assert.ok(!views.choices(scope).includes(book));
});

test('render uses page order and multiplicity, nulls, count and an independent nested layout',()=>{
  const plan = views.compile('shelf',scope);
  plan.node.fields.books.layout = 'grid';
  const context = ctx(plan);
  const item = {id:'9007199254740993',type:'Book',data:{title:'A'}};
  const root = {id:'1',type:'Shelf',data:{books:{items:[item,{...item,id:'2',data:{title:null}},item],total:5,more:true}}};
  const out = views.render(root,context);
  assert.equal(out.cls,'view-grid');
  assert.equal(out.textContent,'A#9007199254740993—#2A#9007199254740993共 5 项 · 显示 3 项');
  assert.deepEqual(fromHash(hashFor(context.state,model),model),context.state);
  assert.deepEqual(pruneView(plan.node,plan.select),plan.node);
  assert.throws(()=>hashFor({...context.state,presentation:{record:{layout:'grid'}}},model));
  assert.throws(()=>hashFor({...context.state,presentation:{record:{fields:{books:{layout:'url'}}}}},model));
  assert.equal(views.render(root,{...context,state:{...context.state,layout:'table'}}),undefined);
});

test('missing, incompatible and failed renderers always allow native projection fallback',()=>{
  const plan = views.compile('shelf',scope);
  const row = {id:'1',type:'Shelf',data:{}};
  assert.equal(createPresentation(model).render(row,ctx(plan)),undefined);
  assert.equal(views.render(row,ctx({...plan,select:{}})),undefined);
  assert.equal(views.render(row,ctx({...plan,node:{renderer:'book'}})),undefined);
  const faulty = createPresentation(model,[{...shelf,render(){throw Error('oops');}}]);
  assert.equal(faulty.render(row,ctx(plan)),undefined);
  assert.equal(views.ready('shelf',{}),false);
  assert.deepEqual(ctx(plan).state.select.books.select,{title:'Book.name'});
});

test('reject duplicate IDs, conflicting aliases, cycles, illegal subtypes, budgets and unknown child renderers',()=>{
  assert.throws(()=>createPresentation(model,[book,book]));
  assert.throws(()=>views.compile('shelf',scope,{books:'Shelf.label'}));
  const cycle = { ...book, select:{loop:{field:'Book.others',renderer:'book'}} };
  assert.throws(()=>createPresentation(model,[cycle,shelf]).compile('shelf',scope),/循环/);
  assert.throws(()=>createPresentation(model,[shelf]).compile('shelf',scope),/兼容/);
  const broken = { ...shelf, select:{books:{field:'Shelf.books',class:'Shelf',renderer:'sb.auto'}} };
  assert.throws(()=>createPresentation(model,[broken]).compile('shelf',scope));
  const small = {...model,select:{...model.select,nodes:1}};
  assert.throws(()=>createPresentation(small,[book,shelf]).compile('shelf',scope));
});

test('group keys compile against their own scope; child links remain inert',()=>{
  const summary = {...shelf,id:'summary',target:undefined,group:true,axis:'Shelf.books',
    select:{books:{field:'Shelf.books',renderer:'book'},total:'$count'}};
  const registry = createPresentation(model,[book,summary]);
  const group = ['Shelf.books'];
  const {select,node} = registry.compile('summary',{...scope,group});
  assert.throws(()=>registry.compile('summary',{...scope,group:['Shelf.label']}));
  const state = {...initial(model),groups:group,groupSelect:select,presentation:{group:node}};
  const row = {data:{books:{id:'2',type:'Book',data:{title:'A'}},total:3}};
  assert.equal(registry.render(row,{el,state},true).textContent,'A#2');
});

test('resource callbacks see the nested owner, not the root, and retain exact IDs in details',()=>{
  const ids = [];
  const original = {id:'resource',kind:['Text'],render({preview,id}) { preview(id); return el('span'); }};
  const volume = {...book,select:{title:{field:'Book.name',valueRenderer:original.id}},
    detail(item,{id,preview}) { preview(id); return el('section'); }};
  const registry = createPresentation(model,[original,volume,shelf]);
  const context = {...ctx(registry.compile('shelf',scope)),preview:id=>ids.push(id)};
  const item = {id:'9007199254740993',type:'Book',data:{title:'Example'}};
  registry.render({id:1,type:'Shelf',data:{books:{items:[item],total:1}}},context);
  registry.detail(item,context);
  assert.deepEqual(ids,[item.id,item.id]);
});

const withPrice = { ...model, classes:[{ name:'Shelf', fields:[...model.classes[0].fields,
  {...scalar('price'),kind:'UInt',ops:['eq','range'],continuous:true,groupSortable:true}] },...model.classes.slice(1)] };
const template = { id:'shelf.summary', title:'Books and prices', group:true,
  tree:{ use:'row', children:[
    {use:'stack',children:[{use:'row',children:[{field:'Shelf.books',as:'who',renderer:'book'}]}]},
    {field:'price',as:'range'},
    {field:'$count',as:'total',valueRenderer:'sb.badge'},
  ]} };

test('drill prunes only inactive slots, their nested dependencies and empty wrappers; replay stays flat',()=>{
  const registry = createPresentation(withPrice,[book,shelf,template]);
  const group = ['Shelf.books','price'];
  // A surviving alias shadows a removed slot name. Bind by path, not spelling.
  const {select,node} = registry.compile(template.id,{type:'Shelf',group},{who:'price',author:{field:'Shelf.books',select:{}}});
  assert.deepEqual(select.author,{field:'Shelf.books',select:{title:'Book.name'}});
  const record = registry.compile('shelf',scope);
  const start = {...initial(withPrice),groups:group,groupSelect:select,groupSort:[{field:'price',dir:'asc'}],
    select:record.select,presentation:{group:node,record:record.node}};
  const snapshot = structuredClone(start);
  const draw = (state,data) => registry.render({data},{state,el},true);
  const values = {who:{lower:10,upper:30},total:2};
  const full = draw(start,{...values,author:{type:'Book',id:3,data:{title:'Alex'}}});
  assert.equal(full.children[1].cls,'view-stack');
  assert.match(full.textContent,/Alex#310 – 302/);
  assert.equal(draw(start,{...values,author:null}).textContent,'—10 – 302');
  const filters = [{field:'Shelf.books',op:'eq',value:'3'},{field:'price',op:'range',value:'10',end:'30'}];
  const next = openCollection(start,{parts:group.map(field=>({field})),filters},withPrice);
  assert.deepEqual(next.filters,filters);
  assert.deepEqual(next.groups,['price']);
  assert.deepEqual(next.groupSelect,{who:'price',total:'$count'});
  assert.deepEqual(next.presentation.group,{renderer:template.id,fields:{total:{renderer:'sb.badge'}}});
  assert.deepEqual(next.presentation.record,start.presentation.record);
  assert.deepEqual(queryBody(next,{model:withPrice}).select,record.select);
  assert.deepEqual(queryBody(next,{model:withPrice}).group,{by:['price'],select:next.groupSelect,sort:start.groupSort});
  const replay = fromHash(hashFor(next,withPrice),withPrice);
  assert.deepEqual(replay,next);
  const row = draw(replay,values);
  assert.deepEqual(row.children.slice(1).map(n=>n.cls),['view-text','view-badge']);
  assert.equal(row.textContent,'10 – 302');
  assert.equal(draw(replay,{who:null,total:0}).textContent,'—0');
  assert.equal(registry.ready(template.id,next.groupSelect,{type:'Shelf',group:next.groups}),true);
  assert.deepEqual(start,snapshot);
  const flat = setGroups(next,[],withPrice);
  assert.deepEqual(flat.presentation,{record:record.node});
  assert.equal(queryBody(flat,{model:withPrice}).group,undefined);
});

test('a range-only compile skips removed link plugins, not bad paths or deselected active keys',()=>{
  const registry = createPresentation(withPrice,[template]);
  const scope = {type:'Shelf',group:['price']};
  const plan = registry.compile(template.id,scope);
  assert.deepEqual(plan.select,{range:'price',total:'$count'});
  assert.deepEqual(plan.node.fields,{total:{renderer:'sb.badge'}});
  assert.equal(registry.ready(template.id,{total:'$count'},scope),false);
  assert.throws(()=>registry.compile(template.id,{...scope,group:['Shelf.books','price']}),/book/);
  const broken = {...template,tree:{use:'row',children:[{field:'typo'},{field:'price'}]}};
  assert.throws(()=>createPresentation(withPrice,[broken]).compile(template.id,scope));
  const both = createPresentation(withPrice,[book,template]);
  const defaults = {'Shelf.books':'Shelf.books',price:'price',$count:'$count'};
  const current = {...scope,group:['Shelf.books','price']};
  const {select} = both.compile(template.id,current,defaults,{implicit:true});
  assert.deepEqual(Object.keys(select),['price','$count','who']);
  assert.ok(Object.hasOwn(both.compile(template.id,current,defaults).select,'Shelf.books'));
});

test('existing JS group renderers keep their own formatting after their discrete axis disappears',()=>{
  const r = {id:'summary',axis:'Shelf.books',group:true,select:{book:'Shelf.books',count:'$count'},
    render({el,field,has}) {
      const line = el('span','summary');
      if (has('book')) line.append(field('book'));
      line.append(field('count'),' items');
      return line;
    }};
  const registry = createPresentation(withPrice,[r]);
  const scope = {type:'Shelf',group:['price']};
  const state = {...initial(withPrice),groups:scope.group,groupSelect:{count:'$count'},presentation:{group:{renderer:r.id}}};
  assert.ok(registry.choices(scope,r.id).includes(r));
  assert.equal(registry.render({data:{count:3}},{state,el},true).textContent,'3 items');
  assert.equal(registry.ready(r.id,{},scope),false);
});
