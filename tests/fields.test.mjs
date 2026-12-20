import test from 'node:test';
import assert from 'node:assert/strict';
import { fieldFamilies, fieldLabels } from '../public/fields.js';
import { fieldsAt, fromHash, hashFor, initial, refine, resolveField, setGroups, setSort, sortKeys, validateModel } from '../public/state.js';

const field = (key, target = null) => ({ key, kind:target ? 'Link' : 'UInt', target,
  ops:['eq'], nullable:false, many:false, collection:null, scopes:[], choices:false,
  groupable:true, continuous:false, sortable:true, groupSortable:true });
const relation = source => {
  const key = `<Asset.owner[${source}]`;
  const reverse = { field:'Asset.owner', declared:'Asset', source };
  return [
    { ...field(key,source), reverse, many:true, collection:key, scopes:[key], sortable:false },
    { ...field(key + '.count'), reverse },
  ];
};
const owner = field('Asset.owner','Person');
const tool = '<Asset.owner[Tool]';
const model = validateModel({ sizeKey:'size', limits:{ filters:10, groups:4, sort:3, depth:2 }, classes:[
  { name:'Person', fields:[field('Person.age'), field('Person.parent','Person'), ...['Asset','Tool','Cabinet'].flatMap(relation)] },
  { name:'Asset', fields:[owner] },
  { name:'Tool', parent:'Asset', fields:[owner,field('Tool.price')] },
  { name:'Cabinet', parent:'Asset', fields:[owner] },
] });
const state = initial(model);
const label = fieldLabels(model, { Tool:'工具' }, { 'Asset.owner':'持有人' });

test('reverse labels preserve source and direction without exposing virtual keys', () => {
  assert.equal(label(`Person.parent>${tool}>Asset.owner`), 'parent › ← 工具 · 持有人 › 持有人');
  assert.equal(label(tool + '.count'), '← 工具 · 持有人 数量');
  assert.equal(label('Asset.parts.count'), 'parts数量');
  assert.equal(label('size'), '组内记录数');
});

test('direction and source searches narrow both relationship and count within one family', () => {
  const rows = (mode, search = '') => fieldFamilies(fieldsAt(state,'',model), mode, search, f => label(f.key));
  assert.equal(rows('all').length,3);
  assert.deepEqual(rows('forward').map(r => r.fields[0].key),['Person.parent']);
  assert.deepEqual(rows('plain').map(r => r.fields[0].key),['Person.age']);
  assert.deepEqual([...rows('reverse')[0].sources.keys()],['Asset','Tool','Cabinet']);
  assert.deepEqual([...rows('reverse','工具')[0].sources.keys()],['Tool']);
  assert.deepEqual(rows('all','toOL 数量')[0].sources.get('Tool').map(f => f.key),[tool + '.count']);
  assert.deepEqual(rows('all','absent'),[]);
  const legacy = fieldFamilies([owner], 'all', '', f => label(f.key));
  assert.deepEqual(legacy,[{ fields:[owner] }]);
});

test('qualified reverse fields keep member scopes, path limits and URL round trips', () => {
  const nested = `Person.parent>${tool}`;
  const key = nested + '>Tool.price';
  assert.deepEqual(resolveField(state,key,model).scopes,[nested]);
  assert.deepEqual(fieldsAt(state,nested,model).map(f => f.key),[nested + '>Asset.owner',key]);
  assert.deepEqual(fieldsAt(state,nested + '>Asset.owner',model),[]);
  const leaf = { field:key, op:'eq', value:'12' };
  const grouped = setGroups(refine(state,leaf,model),[key,tool],model);
  assert.deepEqual(grouped.filters,[{ field:nested, member:[leaf] }]);
  assert.deepEqual(fromHash(hashFor(grouped,model),model),grouped);
});

test('record sorting accepts scalar reverse counts but not multi-valued paths', () => {
  const keys = sortKeys(state, model);
  assert.ok(keys.includes(tool + '.count') && keys.includes('Person.age') && !keys.includes(tool));
  const sort = field => setSort(state,[{ field, dir:'desc' }],model);
  const sorted = sort(`Person.parent>${tool}.count`);
  assert.deepEqual(fromHash(hashFor(sorted,model),model),sorted);
  assert.throws(() => sort(`${tool}>Tool.price`));
});
