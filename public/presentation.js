import { descendant, groupFields, groupSelection, resolveField, validAlias, validGroupSelect, validSelect } from './state.js';
import { description, numberText } from './format.js';

// Renderers are trusted, host-installed ES modules. Saved state contains IDs
// and alias bindings only, never module URLs, markup, callbacks or data.
const keyOf = entry => typeof entry === 'string' ? entry : entry.field;
const isScalar = entry => typeof entry === 'string' || entry.valueRenderer != null;
const builtins = [
  { id:'sb.auto', title:'按实际类型', target:'*' },
  ...['stack', 'row'].map((style, i) => ({
    id:`sb.${style}`, title:i ? '横排字段' : '纵排字段', target:'*', group:true,
    render({ el, fields }) {
      const box = el('span', `view-${style}`);
      box.append(...fields());
      return box;
    },
  })),
  { id:'sb.badge', title:'标签', kind:['Token','Text','UInt','Bool','DateTime'],
    render: ({ el, text }) => el('span','view-badge',text) },
  { id:'sb.code', title:'等宽文本', kind:['Text','Token','UInt'],
    render: ({ el, text }) => el('code','view-code',text) },
];

// Resolve by declaration, not caption. Keep existing aliases, order, explicit
// filters and page sizes. Two expansions of one link may target different types.
function binding(select, alias, need) {
  const fits = entry => keyOf(entry) === keyOf(need) && entry.class === need.class &&
    isScalar(entry) === isScalar(need);
  if (Object.hasOwn(select, alias) && fits(select[alias])) return alias;
  return Object.keys(select).find(key => fits(select[key]) && !select[key].filters?.length &&
    !select[key].sort?.length && !select[key].offset);
}

export function createPresentation(model, plugins = []) {
  const all = [...builtins, ...plugins];
  const registry = new Map();
  for (const renderer of all) {
    const { id } = renderer;
    if (typeof id !== 'string' || !/^[a-z][a-z0-9._-]{0,63}$/.test(id) || registry.has(id))
      throw Error(`展示组件标识无效或重复：${id}`);
    registry.set(id, renderer);
  }

  function matches(r, scope) {
    if (!r) return false;
    if (scope.field) return !!r.kind?.includes(scope.field.kind) && (!r.field || r.field === scope.field.key);
    if (scope.group) return !!r.group && (!r.axis || scope.group.includes(r.axis));
    return r.target === '*' || !!r.target && descendant(scope.type, r.target, model);
  }
  const choices = scope => all.filter(r => matches(r, scope));
  const meta = (scope, key) => scope.group
    ? groupFields({ class:scope.type, groups:scope.group }, model).find(f => f.key === key)
    : resolveField({ class:scope.type }, key, model);

  // Only invoked by an explicit user choice (or creation of a preset). Never
  // compile on URL replay, list/grid switches or rendering a returned row.
  function compile(id, scope, existing = {}) {
    const select = structuredClone(existing);
    const stack = new Set();
    function expand(view, owner, into, depth) {
      const r = registry.get(view);
      if (!matches(r,owner)) throw Error(`缺少兼容的展示组件：${view}`);
      if (stack.has(view) || depth > model.select.depth) throw Error('组件循环引用或展开层级过深');
      stack.add(view);
      const fields = {};
      for (const [alias, need] of Object.entries(r.select ?? {})) {
        const key = keyOf(need);
        const field = meta(owner,key);
        if (!field || !validAlias(alias,model)) throw Error(`当前范围不支持字段 ${key}`);
        const bound = binding(into,alias,need);
        const name = bound ?? alias;
        if (bound == null && Object.hasOwn(into,name)) throw Error(`字段名冲突：${alias}，请先取消同名字段`);
        if (isScalar(need)) {
          if (need.valueRenderer) {
            if (!matches(registry.get(need.valueRenderer),{ field })) throw Error(`字段 ${key} 缺少兼容的展示组件`);
            fields[name] = { renderer:need.valueRenderer };
          }
          into[name] = key;
          continue;
        }
        const { renderer, ...edge } = need;
        if (!field.target) throw Error(`${key} 不是可展开的引用`);
        if (bound == null) into[name] = { ...edge, select:{} };
        const entry = into[name];
        fields[name] = expand(renderer,{ type:entry.class ?? field.target },entry.select,depth+1);
      }
      stack.delete(view);
      return { renderer:view, ...(Object.keys(fields).length ? { fields } : {}) };
    }
    const node = expand(id,scope,select,0);
    const valid = scope.group
      ? validGroupSelect({ class:scope.type, groups:scope.group, groupSelect:select },model)
      : validSelect({ class:scope.type, select },model);
    if (!valid) throw Error('组件需要的字段或预览范围不适用于当前模型');
    return { select, node };
  }

  function bindings(r, select) {
    const map = new Map();
    for (const [alias, need] of Object.entries(r.select ?? {})) {
      const name = binding(select,alias,need);
      if (!name) return;
      map.set(alias,name);
    }
    return map;
  }

  function render(root, ctx, grouped = false) {
    const { state, el } = ctx;
    const view = grouped ? state.presentation?.group : state.presentation?.record;
    if (!view || state.layout === 'table' || !model.select) return;
    const select = grouped ? groupSelection(state,model) : state.select ?? {};
    const scope = { type:state.class, group:grouped ? state.groups : undefined };
    const preview = grouped ? undefined : ctx.preview;
    const entity = (id,label) => grouped ? el('span','',label) : ctx.anchor({ id:String(id), via:'~' },'entity-link',label);

    function draw(item, owner, columns, node, path) {
      let renderer = registry.get(node?.renderer);
      if (node?.renderer && !matches(renderer,owner)) {
        if (!path) return;
        renderer = undefined;
      }
      if (renderer?.id === 'sb.auto') {
        renderer = all.find(r => r.auto && r.target === item.type && bindings(r,columns));
      }
      let aliases = bindings(renderer ?? {},columns);
      if (!aliases) {
        if (!path) return;
        renderer = undefined;
        aliases = new Map();
      }
      const resolve = name => aliases.get(name) ?? name;
      const data = item.data;
      const raw = name => data[resolve(name)];
      const children = node?.fields;
      const link = (id,key,label) => grouped ? el('span','',label) : ctx.link(root,String(id),key,label);
      const field = (name, supplements) => renderAlias(resolve(name),supplements);
      function renderAlias(alias, supplements = []) {
        const entry = columns[alias];
        const key = keyOf(entry);
        const full = path ? `${path}>${key}` : key;
        const value = data[alias];
        const child = children && Object.hasOwn(children,alias) ? children[alias] : undefined;
        const f = meta(owner,key);
        if (value == null) return el('span','projection-null','—');
        if (!entry.select) {
          const text = v => String(description(f,{ op:'eq',value:v },ctx.views));
          if (f.kind === 'Link') return link(value,full,`#${value}`);
          if (grouped && typeof value === 'object') return el('span','',`${text(value.lower)} – ${text(value.upper)}`);
          const defaultValue = node?.renderer === 'sb.auto' && renderer &&
            Object.entries(renderer.select ?? {}).find(([name]) => resolve(name) === alias)?.[1].valueRenderer;
          const plugin = registry.get(child?.renderer || defaultValue);
          if (matches(plugin,{ field:f })) return plugin.render({ el, entity, preview, id:item.id, value, text:text(value) });
          return el('span','view-text',text(value));
        }
        // An optional typed projection may supply richer data for a particular
        // target. Always iterate the original page, not a union of subtype pages.
        const enrichment = new Map();
        for (const extra of supplements) {
          const other = resolve(extra), rule = columns[other];
          if (!rule?.select || rule.field !== key || !rule.class) continue;
          for (const target of data[other]?.items ?? []) enrichment.set(String(target.id),{ target, rule, view:children?.[other] });
        }
        const block = el('span',child?.layout === 'grid' && value.items ? 'view-grid' : 'view-stack');
        for (const part of value.items ?? [value]) {
          const extra = child?.renderer === 'sb.auto' && enrichment.get(String(part.id));
          const obj = extra?.target ?? part;
          const rule = extra?.rule ?? entry;
          const inner = draw(obj,{ type:rule.class ?? f.target },rule.select,extra ? extra.view : child,full);
          const line = el('span','view-related');
          if (inner) line.append(inner);
          line.append(link(part.id,full,`${inner ? '' : part.type+' '}#${part.id}`));
          block.append(line);
        }
        if (value.items && (!value.items.length || value.total > value.items.length))
          block.append(el('small','projection-total',`共 ${numberText(value.total)} 项 · 显示 ${value.items.length} 项`));
        return block;
      }
      const fields = () => Object.keys(columns).map(key => renderAlias(key));
      if (renderer) {
        const body = renderer.render({ el, entity, preview, id:item.id, type:item.type, raw, field, fields });
        if (!body || !renderer.select) return body;
        // Explicitly chosen columns beyond a template's slots stay visible.
        const used = new Set(aliases.values());
        for (const alias of Object.keys(columns)) if (!used.has(alias)) {
          const line = el('span','view-row');
          line.append(el('small','view-label',alias),renderAlias(alias));
          body.append(line);
        }
        return body;
      }
      if (!Object.keys(columns).length) return;
      const box = el('span','view-stack');
      for (const [alias,entry] of Object.entries(columns)) {
        const row = el('span','view-row');
        row.append(el('small','view-label',alias === keyOf(entry) ? ctx.label(alias) : alias), renderAlias(alias));
        box.append(row);
      }
      return box;
    }
    try {
      const result = draw(root,scope,select,view,'');
      if (!result || (grouped && (!result.textContent.trim() || result.matches?.('a,button,input,select,textarea,[tabindex]') ||
        result.querySelector?.('a,button,input,select,textarea,[tabindex]')))) return;
      return result;
    } catch {
      // One faulty plugin must not replace the page with a query error.
      return undefined;
    }
  }

  function detail(item, ctx) {
    const plugin = all.find(r => r.detail && r.target === item.type);
    if (!plugin) return;
    const entity = (id,label) => ctx.anchor({ id:String(id), via:'~' },'entity-link',label);
    try { return plugin.detail(item,{ el:ctx.el, entity, id:item.id, preview:ctx.preview }); } catch { return undefined; }
  }
  function ready(id,select) {
    const r = registry.get(id);
    return !!r && !!bindings(r,select);
  }
  return { choices, compile, render, detail, ready };
}
