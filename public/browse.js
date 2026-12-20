// A detail fragment retains the list query and, for typed links, the path
// from that query to the selected object.
import { choose, descendant, fromHash, hashFor, initial, memberContexts, refine, resolveField, validId } from './state.js';

export { validId };

export function routeHash(state, route, model, encode = hashFor) {
  const list = encode(state, model);
  if (!route) return list;
  const params = new URLSearchParams({ item: route.id });
  if (route.root && route.root !== state.class) params.set('root', route.root);
  if (route.via) params.set('via', route.via);
  return list + '&' + params;
}

export function parseRoute(hash, model, decode = fromHash) {
  if (!hash.startsWith('#?')) return { state: decode(hash, model) };
  const params = new URLSearchParams(hash.slice(2));
  if (!params.has('item')) return { state: decode(hash, model) };
  const fail = () => { throw Error('详情链接无效。'); };
  const id = params.get('item'), via = params.get('via'), root = params.get('root');
  for (const key of ['item', 'root', 'via']) {
    if (params.getAll(key).length > 1 || params.get(key) === '') fail();
    params.delete(key);
  }
  const state = decode('#?' + params, model);
  if (!validId(id) || (root && (!via || via === '~' || !descendant(root, state.class, model)))) fail();
  if (via && via !== '~') {
    const field = resolveField({ class: root || state.class }, via, model);
    if (field?.kind !== 'Link' || via.split('>').length > model.limits.depth) fail();
  }
  return { state, route: { id, root, via } };
}

// Paths beyond the query depth still navigate as standalone links.
export function linkedRoute(state, current, type, id, field, model) {
  const root = current?.root || state.class;
  const via = current?.via;
  const standalone = { id: String(id), via: '~' };
  if (!field || via === '~') return standalone;
  const path = via ? `${via}>${field}` : field;
  if (path.split('>').length > model.limits.depth) return standalone;
  for (const owner of via ? [root] : [root, type]) {
    if (!descendant(owner, state.class, model)) continue;
    if (resolveField({ class: owner }, path, model)?.kind === 'Link')
      return { id: String(id), root: owner, via: path };
  }
  return standalone;
}

export function tokenTarget(state, route, type, key, model) {
  const local = resolveField({ class: type }, key, model);
  if (local?.kind !== 'Token' || !local.ops.includes('eq')) return null;
  const via = route?.via;
  const path = via ? `${via}>${key}` : key;
  const root = route?.root || state.class;
  const owner = via && via !== '~' ? resolveField({ class: root }, via, model)?.target : root;
  if (via !== '~' && descendant(type, owner, model)) {
    for (const name of via ? [root] : [state.class, type]) {
      const candidate = name === state.class ? state : choose(state, model.classes.find((c) => c.name === name), model);
      const field = resolveField(candidate, path, model);
      if (field?.kind === 'Token' && field.ops.includes('eq') && candidate.filters.length === state.filters.length)
        return { state: candidate, field, separate: false };
    }
  }
  const fresh = choose(initial(model), model.classes.find((c) => c.name === type), model);
  return { state: fresh, field: local, separate: true };
}

export function withToken(target, value, model, memberData) {
  const { state, field } = target;
  const condition = { field: field.key, op: 'eq', value };
  if (new TextEncoder().encode(value).length > 65536) throw Error('这个值超过筛选长度上限。');
  // Reuse a member block only if the clicked member satisfies its predicates.
  const contexts = memberContexts(state, field.key, model);
  const match = memberData && field.scopes.length === 1 && contexts.find(({ path, within }) =>
    path.length === 1 && within.every((leaf) => {
      const v = memberData[leaf.field.split('.').at(-1)];
      if (leaf.op === 'eq') return v === leaf.value;
      if (leaf.op === 'contains') return v?.includes(leaf.value);
      if (leaf.op === 'present') return v != null;
      return leaf.op === 'missing' && v == null;
    }));
  const equal = (node) => node.field === condition.field && node.op === 'eq' && node.value === value;
  const single = (node) => node.member ? node.member.length === 1 && single(node.member[0]) : equal(node);
  if (!match && state.filters.some(single))
    return { ...state, offset: 0 };
  const next = refine(state, condition, model, match?.path || []);
  return { ...next, offset: 0 };
}
