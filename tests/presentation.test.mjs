import test from 'node:test';
import assert from 'node:assert/strict';
import { createPresentation } from '../public/presentation.js';
import { fromHash, hashFor, initial, queryBody, pruneView } from '../public/state.js';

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
