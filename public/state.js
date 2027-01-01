// The API, not the client, decides which fields a class inherits and what
// intervals and membership predicates define a group.
export const pageSize = 40;

// Called after the class hierarchy and basic field shape have been checked.
export function validateModel(model) {
  const flags = [
    'many',
    'nullable',
    'groupable',
    'continuous',
    'sortable',
    'groupSortable',
    'choices',
  ];
  const names = new Set(model.classes.map((c) => c.name));
  const { browse, select } = model;
  if (
    !names.size || names.size !== model.classes.length ||
    (browse !== undefined && (!Number.isSafeInteger(browse?.maxSearch) || browse.maxSearch < 1)) ||
    (select !== undefined && (!['depth', 'nodes', 'aliasBytes', 'defaultLimit', 'maxLimit'].every(
      key => Number.isSafeInteger(select?.[key]) && select[key] > 0,
    ) || select.defaultLimit > select.maxLimit)) ||
    !['filters', 'groups', 'sort', 'depth'].every(
      (k) => Number.isSafeInteger(model.limits?.[k]) && model.limits[k] > 0,
    ) ||
    (model.limits.memberDepth !== undefined &&
      (!Number.isSafeInteger(model.limits.memberDepth) || model.limits.memberDepth < 1)) ||
    typeof model.sizeKey !== 'string' ||
    !model.sizeKey ||
    model.classes.some(
      ({ fields }) =>
        fields.some((f) => typeof f?.key !== 'string' || !Array.isArray(f.ops)) ||
        new Set(fields.map((f) => f.key)).size !== fields.length ||
        fields.some(
          (f) =>
            !f.key ||
            f.key.includes('>') ||
            f.key === model.sizeKey ||
            flags.some((key) => typeof f[key] !== 'boolean') ||
            (f.kind === 'Link' ? !names.has(f.target) : f.target !== null) ||
            (f.scopes !== undefined &&
              (!Array.isArray(f.scopes) ||
                (f.scopes.at(-1) ?? null) !== f.collection ||
                new Set(f.scopes).size !== f.scopes.length ||
                f.scopes.some(key => typeof key !== 'string' || !key || key.includes('>')))) ||
            (f.many ? typeof f.collection !== 'string' || !f.collection : f.collection !== null),
        ),
    )
  )
    throw Error('资料库返回的查询模型无效。');
  return model;
}

export function initial({ classes }, name = classes.find(c => c.parent == null)?.name) {
  if (!name || !classes.some(c => c.name === name)) throw Error('服务未返回指定类别。');
  return { class: name, filters: [], groups: [], sort: [], offset: 0 };
}

export function validId(value) {
  return /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
}

function grouping({ groups: by, groupSelect: select, groupSort: sort = [] }) {
  return { by, ...(select === undefined ? {} : { select }), sort };
}

// Choice searches are independent of the root search and pagination.
export function queryBody(state, { choices, limit = pageSize, offset, model } = {}) {
  const { filters, groups, sort, search, select } = state;
  const body = { class: state.class, filters, limit, offset: offset ?? (choices ? 0 : state.offset) };
  if (search) body.search = search;
  if (choices) return { ...body, choices };
  // Omission means full records in the Rust API, but identity only in Web.
  const result = { ...body, sort, select: select ?? {} };
  if (model ? model.groupProjection === true : state.groupSort !== undefined || state.groupSelect !== undefined) {
    if (groups.length) result.group = grouping(state);
  } else result.groups = groups;
  return result;
}

const utf8 = new TextEncoder();

// Qualify only the current level. A real member starts a fresh nullability
// context: a missing owner affects the collection count, not its members.
function qualify(parent, field) {
  const prefix = parent ? parent.key + '>' : '';
  const collection = field.collection ? prefix + field.collection : null;
  // Older models expose only a single local collection. Newer ones supply
  // every enclosing collection; the server omits the counted collection itself.
  const local = field.scopes ?? (field.collection ? [field.collection] : []);
  const scopes = [...(parent?.scopes ?? []), ...local.map(key => prefix + key)];
  const many = scopes.length > 0;
  const nullable = field.nullable || (!collection && !!parent?.nullable);
  const ops = field.ops.filter(op => op !== 'suffixAny' || field.kind === 'Text' || field.kind === 'Token');
  if (parent && (many || nullable)) {
    for (const op of ['present', 'missing']) if (!ops.includes(op)) ops.push(op);
  }
  return {
    ...field,
    key: prefix + field.key,
    collection,
    scopes,
    many,
    nullable,
    ops,
    sortable: !many && field.sortable,
  };
}

export function resolveField(state, key, model) {
  if (typeof key !== 'string' || !key || utf8.encode(key).length > 512) return;
  const steps = key.split('>');
  if (steps.length > model.limits.depth + 1) return;
  let parent;
  for (const step of steps) {
    if (parent && (parent.kind !== 'Link' || step === 'type')) return;
    const owner = model.classes.find((c) => c.name === (parent ? parent.target : state.class));
    const field = owner?.fields.find((f) => f.key === step);
    if (!field || (parent && !field.ops.length)) return;
    parent = qualify(parent, field);
  }
  return parent;
}

export function fieldsAt(state, prefix, model) {
  const parent = prefix === '' ? null : resolveField(state, prefix, model);
  if (prefix !== '' && (parent?.kind !== 'Link' || prefix.split('>').length > model.limits.depth))
    return [];
  const owner = model.classes.find((c) => c.name === (parent ? parent.target : state.class));
  return (owner?.fields ?? [])
    .filter((f) => !parent || f.key !== 'type')
    .map((f) => qualify(parent, f));
}

function validGroups(state, model) {
  const { groups } = state;
  return (
    Array.isArray(groups) &&
    groups.length <= model.limits.groups &&
    new Set(groups).size === groups.length &&
    groups.every((key) => resolveField(state, key, model)?.groupable)
  );
}

export function groupFields(state, model) {
  const fields = state.groups.map(key => ({
    ...resolveField(state, key, model), many: false, scopes: [], nullable: true, collection: null,
  }));
  return [...fields, { key: model.sizeKey, kind: 'UInt', target: null, many: false,
    nullable: false, collection: null, scopes: [], ops: [], groupSortable: true }];
}

export function groupSelection(state, model) {
  return state.groupSelect ?? Object.fromEntries(groupFields(state, model).map(({ key }) => [key, key]));
}

export function groupSortKeys(state, model) {
  return [model.sizeKey, ...state.groups.filter(key => resolveField(state, key, model)?.groupSortable)];
}

export function sortKeys(state, model) {
  if (model.groupProjection !== true && state.groups.length) return groupSortKeys(state, model);
  const keys = fieldsAt(state, '', model)
    .filter((f) => f.sortable)
    .map((f) => f.key);
  // Don't enumerate a recursive schema. Include the selected paths on replay.
  for (const entry of state.sort) {
    if (resolveField(state, entry?.field, model)?.sortable && !keys.includes(entry.field))
      keys.push(entry.field);
  }
  return keys;
}

function validSort(state, model, grouped = false) {
  const sort = grouped ? state.groupSort : state.sort;
  if (!Array.isArray(sort) || sort.length > model.limits.sort) return false;
  const keys = new Set(grouped ? groupSortKeys(state, model) : sortKeys(state, model));
  return sort.every(
    (entry) =>
      entry &&
      Object.keys(entry).length === 2 &&
      ['asc', 'desc'].includes(entry.dir) &&
      keys.delete(entry.field),
  );
}

export function setSort(state, sort, model) {
  const next = { ...state, sort, offset: 0 };
  if (!validSort(next, model)) throw Error('排序条件无效。');
  return next;
}

export function setGroupSort(state, sort, model) {
  const next = { ...state, groupSort: sort, offset: 0 };
  if (model.groupProjection !== true || !state.groups.length || !validSort(next, model, true))
    throw Error('分组排序条件无效。');
  return next;
}

// Only explicit transitions prune the current order. History must replay exactly.
export function setGroups(state, groups, model) {
  const next = { ...state, groups, offset: 0 };
  if (!validGroups(next, model)) throw Error('分组条件无效。');
  const allowed = sortKeys(next, model);
  next.sort = state.sort.filter((s) => allowed.includes(s.field));
  if (model.groupProjection === true) {
    if (!groups.length) {
      delete next.groupSelect;
      delete next.groupSort;
    } else {
      const keys = groupSortKeys(next, model);
      next.groupSort = (state.groupSort ?? []).filter(s => keys.includes(s.field));
      // Dropping the last explicit field must not reveal a different axis.
      if (state.groupSelect !== undefined) next.groupSelect = selection(next, model, true, true) ?? {};
    }
  }
  if (state.presentation?.group) {
    const group = groups.length ? pruneView(state.presentation.group, groupSelection(next, model)) : undefined;
    if (group) next.presentation = { ...state.presentation, group };
    else if (state.presentation.record) next.presentation = { record: state.presentation.record };
    else delete next.presentation;
  }
  return next;
}

export function lineage(name, model) {
  const names = [];
  while (name) {
    names.push(name);
    name = model.classes.find((c) => c.name === name)?.parent;
  }
  return names;
}

export function descendant(type, parent, model) {
  return lineage(type, model).includes(parent);
}

export function choose(state, target, model) {
  const next = { ...state, class: target.name };
  if (state.class !== target.name) delete next.presentation;
  if (state.select !== undefined) next.select = selection(next, model, true);
  next.filters = state.filters.filter((f) => validFilters(next, [f], model));
  const groups = state.groups.filter((key) => resolveField(next, key, model)?.groupable);
  return setGroups(next, groups, model);
}

export function selectableScalar(field) {
  return !!field && !field.many &&
    ['UInt', 'Bool', 'Blob', 'Link', 'Text', 'Token', 'DateTime'].includes(field.kind);
}

export function expandableLink(field) {
  return field?.kind === 'Link' && !field.key.includes('>') &&
    (!field.many || (!field.nullable && field.scopes.length <= 1));
}

// Integer property names would silently move ahead of the user's first column.
export function validAlias(key, model) {
  return !!key.trim() && !/^(0|[1-9]\d*)$|\p{Cc}|\p{Cs}/u.test(key) &&
    !['__proto__', 'prototype', 'constructor', '$serde_json::private::RawValue'].includes(key) &&
    utf8.encode(key).length <= model.select.aliasBytes;
}

const relationKeys = ['field', 'class', 'filters', 'sort', 'offset', 'limit', 'select'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// Validate the wire format, not the local renderer registry or the projection.
// A missing plugin or an unselected alias must never change a query on replay.
export function validPresentation(presentation, model) {
  let nodes = 0;
  const nonempty = value => object(value) && Object.keys(value).length > 0;
  function validNode(node, depth) {
    if (++nodes > 256 || depth > 8 || !nonempty(node)) return false;
    for (const [key, value] of Object.entries(node)) {
      if (key === 'renderer') {
        if (typeof value !== 'string' || !/^[a-z][a-z0-9._-]{0,63}$/.test(value)) return false;
      } else if (key === 'layout') {
        if (depth === 0 || value !== 'grid') return false;
      } else if (key === 'fields') {
        if (!model?.select || !nonempty(value)) return false;
        for (const [alias, child] of Object.entries(value)) {
          if (!validAlias(alias, model) || !validNode(child, depth + 1)) return false;
        }
      } else return false;
    }
    return true;
  }
  return nonempty(presentation) && Object.entries(presentation).every(([key, node]) =>
    (key === 'record' || key === 'group') && validNode(node, 0));
}

// Only explicit projection edits discard fields. Scalar aliases still own a
// renderer, but have no nested projection to which child overrides can bind.
export function pruneView(node, select) {
  if (!node) return;
  const result = {};
  if (node.renderer) result.renderer = node.renderer;
  if (node.layout && select) result.layout = node.layout;
  if (node.fields && select) {
    const fields = {};
    for (const [alias, child] of Object.entries(node.fields)) {
      if (!Object.hasOwn(select, alias)) continue;
      const kept = pruneView(child, select[alias].select);
      if (kept) fields[alias] = kept;
    }
    if (Object.keys(fields).length) result.fields = fields;
  }
  if (Object.keys(result).length) return result;
}

// Resolve values, never captions or aliases. Only explicit changes of class or
// grouping axes can discard branches; a replay must preserve every predicate.
function selection(state, model, prune = false, grouped = false) {
  const limits = model.select;
  const axes = grouped && new Map(groupFields(state, model).map(field => [field.key, field]));
  let nodes = 0;
  function visit(owner, select, depth) {
    if (!limits || !object(select) || depth > limits.depth) return;
    const result = {};
    for (const [alias, entry] of Object.entries(select)) {
      if (++nodes > limits.nodes || !validAlias(alias, model)) return;
      const scalar = typeof entry === 'string';
      const key = scalar ? entry : entry?.field;
      const root = grouped && depth === 0;
      const field = root ? axes.get(key) : resolveField(owner, key, model);
      if (!field) {
        if (prune) continue;
        return;
      }
      if (scalar) {
        if (!root && (!selectableScalar(field) || depth + key.split('>').length - 1 > limits.depth)) return;
        result[alias] = key;
        continue;
      }
      const allowed = root ? ['field', 'class', 'select'] : relationKeys;
      if (!object(entry) || (root ? field.kind !== 'Link' : !expandableLink(field)) ||
          Object.keys(entry).some(k => !allowed.includes(k))) return;
      const { class: type = field.target, filters = [], sort = [], limit, offset } = entry;
      const child = { class: type, filters, sort, groups: [] };
      if (typeof type !== 'string' || !descendant(type, field.target, model) ||
          (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || limit > limits.maxLimit)) ||
          (offset !== undefined && (!Number.isSafeInteger(offset) || offset < 0)) ||
          !validFilters(child, filters, model, true) || !validSort(child, model) ||
          (!field.many && (limit !== undefined || offset !== undefined || sort.length))) return;
      const nested = visit(child, entry.select, depth + 1);
      if (!nested) return;
      result[alias] = { ...entry, select: nested };
    }
    return result;
  }
  return visit(state, grouped ? state.groupSelect : state.select, 0);
}

export function validSelect(state, model) {
  return !!selection(state, model);
}

export function validGroupSelect(state, model) {
  return model.groupProjection === true && validGroups(state, model) && !!state.groups.length &&
    (state.groupSelect === undefined || !!selection(state, model, false, true));
}

const presence = (op) => op === 'missing' || op === 'present';
const samePath = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// Literals must survive editing, sharing and saving exactly as entered.
export function validSuffixes(value) {
  if (typeof value !== 'string') return false;
  const parts = value.split(',', 17);
  return parts.length <= 16 && new Set(parts).size === parts.length && parts.every(part =>
    part.length > 0 && !/[\p{Cc}\p{Cs}]|^\p{White_Space}|\p{White_Space}$/u.test(part) &&
    utf8.encode(part).length <= 128);
}

function validDateTime(text) {
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/;
  if (clock.test(text)) return true;
  const [date, time, ...rest] = text.split('T');
  if (rest.length || (time !== undefined && (date.length !== 10 || !clock.test(time)))) return false;
  const full = date.startsWith('--') ? '2000-' + date.slice(2)
    : date + (date.length === 4 ? '-01-01' : date.length === 7 ? '-01' : '');
  if (!/^\d{4}-\d\d-\d\d$/.test(full)) return false;
  const value = new Date(full);
  return !Number.isNaN(value.getTime()) && value.toISOString().startsWith(full);
}

// Nested predicates from shared links have no value editor to catch malformed
// arguments. Validate them before the browser sends the selection to the API.
function validArguments({ kind }, { op, value, end }) {
  if (presence(op)) return true;
  if ((op === 'prefix' || op === 'contains') && !value) return false;
  const numeric = kind === 'UInt' || kind === 'Link';
  for (const text of end === undefined ? [value] : [value, end]) {
    if (utf8.encode(text).length > 65536 || /\p{Cs}/u.test(text)) return false;
    if (numeric && (!/^\d+$/.test(text) || BigInt(text) > 9223372036854775807n ||
        (kind === 'Link' && !BigInt(text)))) return false;
    if (kind === 'Bool' && !['true', 'false'].includes(text)) return false;
    if (kind === 'Blob' && !/^(?:[\da-f]{2})*$/.test(text)) return false;
    if (kind === 'Token' && (!text || /^\p{White_Space}|\p{White_Space}$/u.test(text))) return false;
    if (kind === 'DateTime' && op !== 'prefix' && !validDateTime(text)) return false;
  }
  return end === undefined || (numeric ? BigInt(value) <= BigInt(end) : value <= end);
}

// A top-level leaf is an independent predicate. Inside a block, its entire
// collection chain must be bound, with exactly one block per scope.
function validFilters(state, filters, model, strict = false) {
  let count = 0;
  function valid(node, scopes) {
    if (!node || typeof node.field !== 'string' || Array.isArray(node)) return false;
    if ('member' in node) {
      return (
        scopes.length < (model.limits.memberDepth ?? model.limits.depth + 1) &&
        Object.keys(node).length === 2 &&
        Array.isArray(node.member) &&
        node.member.length > 0 &&
        node.member.every((child) => valid(child, [...scopes, node.field]))
      );
    }
    const field = resolveField(state, node.field, model);
    return (
      ++count <= model.limits.filters &&
      field?.ops.includes(node.op) &&
      (!scopes.length ||
        (samePath(scopes, field.scopes) && (field.nullable || !presence(node.op)))) &&
      Object.keys(node).every((k) => ['field', 'op', 'value', 'end'].includes(k)) &&
      (presence(node.op) ? !('value' in node) : typeof node.value === 'string') &&
      (node.op === 'range' ? typeof node.end === 'string' : !('end' in node)) &&
      (node.op === 'suffixAny' ? validSuffixes(node.value) : !strict || validArguments(field, node))
    );
  }
  return Array.isArray(filters) && filters.every((node) => valid(node, []));
}

export function filterCount(filters) {
  return filters.reduce((n, f) => n + (f.member ? filterCount(f.member) : 1), 0);
}

// Index paths distinguish independent EXISTS blocks for the same collection.
// A shorter path opens a fresh member below the selected ancestor. Keep all
// predicates on bound members, unpacking only the block we descend into.
// Root predicates already apply to the entity through the regular filters.
export function memberContexts(state, key, model, op = 'eq') {
  const field = resolveField(state, key, model);
  if (!field) throw Error('筛选字段无效。');
  const simple = field.key === field.collection && field.kind !== 'Link';
  const scopes =
    (!field.nullable && presence(op)) || (simple && field.scopes.length === 1) ? [] : field.scopes;
  const result = [];
  function visit(filters, path, ancestors) {
    if (path.length < scopes.length - Number(simple)) {
      for (let i = filters.length - 1; i >= 0; i--) {
        const { field, member } = filters[i];
        if (member && field === scopes[path.length]) {
          const siblings = path.length ? filters.toSpliced(i, 1) : [];
          visit(member, [...path, i], [...ancestors, ...siblings]);
        }
      }
    }
    const within = path.length ? [...ancestors, ...filters] : [];
    result.push({ path, within, scopes });
  }
  visit(state.filters, [], []);
  return result.sort((a, b) => b.path.length - a.path.length);
}

function sameFilter(a, b) {
  if (a.field !== b.field) return false;
  if (a.member || b.member)
    return (
      a.member?.length === b.member?.length && a.member.every((f, i) => sameFilter(f, b.member[i]))
    );
  return a.op === b.op && a.value === b.value && a.end === b.end;
}

// Clone only the edited branch. Deleting its final child removes the block.
function editAt(filters, path, edit) {
  if (!path.length) return edit(filters);
  const [index, ...rest] = path;
  const block = filters[index];
  if (!Number.isInteger(index) || !block?.member) throw Error('成员条件无效。');
  const member = editAt(block.member, rest, edit);
  if (member === block.member) return filters;
  return filters.toSpliced(index, 1, ...(member.length ? [{ ...block, member }] : []));
}

export function removeFilter(state, path) {
  const index = path.at(-1);
  return setFilters(
    state,
    editAt(state.filters, path.slice(0, -1), (filters) => {
      if (!Number.isInteger(index) || !filters[index]) throw Error('筛选条件无效。');
      return filters.toSpliced(index, 1);
    }),
  );
}

export function refine(state, condition, model, path) {
  let independent = false;
  if (model) {
    const contexts = memberContexts(state, condition.field, model, condition.op);
    path ??= contexts[0].path;
    const context = contexts.find((c) => samePath(c.path, path));
    if (!context) throw Error('成员条件无效。');
    // Choosing a new sibling is deliberate. Two blocks may start with the
    // same condition and acquire different additional constraints later.
    independent = contexts.some(
      (c) => c.path.length > path.length && path.every((index, i) => index === c.path[i]),
    );
    for (const field of context.scopes.slice(path.length).reverse())
      condition = { field, member: [condition] };
  }
  const filters = editAt(state.filters, path ?? [], (items) =>
    !independent && items.some((f) => sameFilter(f, condition)) ? items : [...items, condition],
  );
  if (filters === state.filters) return state;
  if (model && !validFilters(state, filters, model)) throw Error('筛选条件无效或过多。');
  return setFilters(state, filters);
}

export function setFilters(state, filters) {
  return { ...state, filters, offset: 0 };
}

export function openCollection(state, bucket, model) {
  const parts = new Map(bucket.parts.map((part) => [part.field, part]));
  if (
    parts.size !== bucket.parts.length ||
    parts.size !== state.groups.length ||
    !state.groups.every((key) => parts.has(key))
  )
    throw Error('无效的分组结果。');
  let next = { ...state, offset: 0 };
  // Never merge a replay tree into a previous membership condition. The server
  // can replace several empty dimensions by one count predicate.
  if (!validFilters(next, bucket.filters, model) || !bucket.filters.length)
    throw Error('分组条件不完整。');
  for (const filter of bucket.filters) next = refine(next, filter);
  if (filterCount(next.filters) > model.limits.filters)
    throw Error('筛选条件过多，请移除部分筛选或分组。');
  return setGroups(
    next,
    state.groups.filter((key) => resolveField(next, key, model).continuous),
    model,
  );
}

const browseKeys = ['search', 'layout'];

// JSON.parse silently overwrites duplicate aliases, even when the two keys
// differ only in their escape spelling. Check the keys of each parsed object.
function parseSelection(text, fail) {
  const select = JSON.parse(text);
  const stack = [];
  for (const [token, key] of text.matchAll(/[{}]|("(?:[^"\\]|\\.)*")(?:\s*:)?/g)) {
    if (token === '{') stack.push(new Set());
    else if (token === '}') stack.pop();
    else if (token.endsWith(':')) {
      const name = JSON.parse(key);
      if (stack.at(-1).has(name)) fail();
      stack.at(-1).add(name);
    }
  }
  return select;
}

export function hashFor(state, model) {
  const params = new URLSearchParams({ type: state.class });
  for (const key of browseKeys) if (state[key]) params.set(key, state[key]);
  if (state.filters.length) params.set('filters', JSON.stringify(state.filters));
  if (state.groups.length) {
    if (model?.groupProjection === true) params.set('group', JSON.stringify(grouping(state)));
    else params.set('groups', JSON.stringify(state.groups));
  }
  if (state.sort.length) params.set('sort', JSON.stringify(state.sort));
  if (state.select !== undefined) params.set('select', JSON.stringify(state.select));
  if (state.presentation !== undefined) {
    if (!validPresentation(state.presentation, model)) throw Error('视图设置无效。');
    params.set('view', JSON.stringify(state.presentation));
  }
  if (state.offset) params.set('page', String(state.offset / pageSize + 1));
  return '#?' + params;
}

export function fromHash(hash, model) {
  if (!hash || hash === '#') return initial(model);
  const fail = () => {
    throw Error('链接中的类别、筛选、分组、排序、字段选择或视图无效。');
  };
  if (!hash.startsWith('#?')) fail();
  const params = new URLSearchParams(hash.slice(2));
  for (const key of params.keys()) {
    if (
      !['type', 'filters', 'groups', 'group', 'sort', 'page', 'select', 'view', ...browseKeys].includes(key) ||
      params.getAll(key).length !== 1
    )
      fail();
  }
  const target = model.classes.find((c) => c.name === params.get('type'));
  const page = Number(params.get('page') ?? 1);
  if (
    !target ||
    page < 1 ||
    !Number.isSafeInteger(page * pageSize) ||
    (params.has('page') && String(page) !== params.get('page')) ||
    !Number.isInteger(page)
  )
    fail();
  const filters = parseSelection(params.get('filters') ?? '[]', fail);
  const sort = parseSelection(params.get('sort') ?? '[]', fail);
  const state = { class: target.name, filters, groups: [], sort, offset: (page - 1) * pageSize };
  if (params.has('group')) {
    const group = parseSelection(params.get('group'), fail);
    if (model.groupProjection !== true || params.has('groups') || !object(group) ||
        Object.keys(group).some(key => !['by', 'select', 'sort'].includes(key))) fail();
    state.groups = group.by;
    state.groupSort = 'sort' in group ? group.sort : [];
    if ('select' in group) state.groupSelect = group.select;
    if (!validGroupSelect(state, model) || !validSort(state, model, true)) fail();
  } else if (params.has('groups')) {
    state.groups = parseSelection(params.get('groups'), fail);
    if (!validGroups(state, model)) fail();
    // Old grouped links had a single ordering. Preserve its grouped meaning,
    // and only keep entries that were also valid after expanding to records.
    if (model.groupProjection === true && state.groups.length) {
      state.groupSort = sort;
      if (!validSort(state, model, true)) fail();
      state.sort = sort.filter(({ field }) => resolveField(state, field, model)?.sortable);
    }
  }
  if (params.has('select')) {
    state.select = parseSelection(params.get('select'), fail);
    if (!validSelect(state, model)) fail();
  }
  if (params.has('view')) {
    state.presentation = parseSelection(params.get('view'), fail);
    if (!validPresentation(state.presentation, model)) fail();
  }
  for (const key of browseKeys) {
    if (!params.has(key)) continue;
    const value = params.get(key);
    if (!value || (!model.browse && key !== 'layout')) fail();
    state[key] = value;
  }
  if (
    (state.layout && state.layout !== 'grid' && !(state.layout === 'table' && model.select)) ||
    (state.search &&
      (!/\P{White_Space}/u.test(state.search) || [...state.search].length > model.browse.maxSearch)) ||
    !validSort(state, model) ||
    !validFilters(state, filters, model)
  )
    fail();
  return state;
}

export function hierarchy(classes) {
  const nodes = new Map(classes.map((c) => [c.name, { ...c, children: [] }]));
  const roots = [];
  for (const item of nodes.values()) {
    if (item.parent == null) roots.push(item);
    else nodes.get(item.parent).children.push(item);
  }
  return roots;
}

export function parseResponse(text) {
  return JSON.parse(text, (_, v, ctx) => {
    if (typeof v !== 'number' || Number.isSafeInteger(v)) return v;
    if (!ctx?.source) throw Error('浏览器无法无损读取大整数，请升级浏览器。');
    return ctx.source;
  });
}
