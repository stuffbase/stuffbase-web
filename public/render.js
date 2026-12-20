import { description, numberText } from './format.js';
import { mountRelations } from './relations.js';

// Shared composite multi-tile cover for group buckets and custom cards.
export function compositeCover(tiles, ctx, { emptyIcon = 'group', list = false } = {}) {
  const cover = ctx.el('span', `cover-mosaic${list ? ' is-thumb' : ''}`);
  const shown = tiles.slice(0, 3);
  if (!shown.length) {
    const fallback = ctx.el('span', 'cover-copy cover-symbol');
    fallback.setAttribute('aria-hidden', 'true');
    fallback.append(ctx.icon(emptyIcon));
    cover.append(fallback);
    return cover;
  }
  cover.dataset.tiles = String(shown.length);
  for (const tile of shown) {
    const cell = ctx.el('span', 'mosaic-tile');
    cell.append(tile);
    cover.append(cell);
  }
  return cover;
}

const columns = ['对象', '类型', '字段'];

// Registries are local to an explorer. A type supplies any subset of
// list/card/detail/face/object; fields and named scalars supply a text formatter
// (value, filter, field) or { format, render(value, ctx, info) } for custom DOM.
export function createViews(options = {}) {
  const { types, defaults, fields, values, model } = options;
  const byType = new Map(Object.entries(types ?? {}));
  const byField = new Map(Object.entries(fields ?? {}));
  const byValue = new Map(Object.entries(values ?? {}));
  const views = {
    columns: options.columns ?? columns,
    unit: options.unit ?? (() => '条'),
    sampleKey: options.sampleKey ?? (item => item.id),
    bindModel: model => createViews({ ...options, model }),
    resolve(type, schema = model) {
      const chain = new Set();
      while (type && !chain.has(type)) {
        chain.add(type);
        const def = schema?.definitions?.find(d => d.name === type);
        type = def?.fields.find(f => f.shape.kind === 'parent')?.shape.target
          ?? schema?.classes?.find(c => c.name === type)?.parent;
      }
      return Object.assign({}, base, defaults, ...[...chain].reverse().map(name => byType.get(name)));
    },
    format(field, filter) {
      const key = field?.key?.split('>').at(-1);
      const leaf = queryLeaf(model, key);
      const name = field?.named ?? leaf?.named ?? field?.kind;
      const override = byField.get(key) ?? byField.get(leaf?.key);
      for (const entry of [override, byValue.get(name)]) {
        const format = typeof entry === 'function' ? entry : entry?.format;
        const result = format?.(filter.value, filter, field);
        if (result != null) return result;
      }
    },
    render(shape, value, ctx, info) {
      const { key, path, item, labels, face } = info;
      const { el } = ctx;
      if (value == null) return el('span', 'schema-empty', '未设置');
      if (shape.kind === 'option') return views.render(shape.inner, value, ctx, info);
      if (!face) {
        const render = byField.get(key)?.render ?? (shape.kind === 'named' && byValue.get(shape.name)?.render);
        if (render) return render(value, ctx, { ...info, shape });
      }
      switch (shape.kind) {
        case 'parent':
        case 'object': {
          const type = shape.target;
          const view = views.resolve(type, ctx.model);
          return view.object(type, value, ctx, { ...info, path: shape.kind === 'parent' ? '' : path });
        }
        case 'list':
        case 'set': {
          const entries = value.positioned ?? value;
          const count = `${numberText(entries.length)} 项`;
          if (face || !entries.length) return el('span', 'schema-count', count);
          const details = el('details', 'schema-collection');
          details.append(el('summary', '', count));
          // Do not construct a large tree until it is actually opened.
          details.addEventListener('toggle', () => {
            if (!details.open || details.childElementCount > 1) return;
            const list = el(shape.kind === 'list' ? 'ol' : 'ul');
            for (const entry of entries) {
              const member = el('li');
              const nested = { ...info, path: `${path}[]` };
              member.append(views.render(shape.inner, value.positioned ? entry.value : entry, ctx, nested));
              list.append(member);
            }
            details.append(list);
          });
          return details;
        }
        case 'link': {
          const id = String(value);
          const name = labels?.[id];
          const text = !name ? `#${id}` : name.endsWith(` #${id}`) ? name : `${name} · #${id}`;
          if (face) return el('span', '', text);
          return ctx.link?.(item, id, path.replace(/\[\]$/, ''), text)
            ?? ctx.anchor({ id, via: '~' }, 'entity-link', text);
        }
        default: {
          const field = { key, kind: shape.base ?? shape.name, named: shape.kind === 'named' ? shape.name : undefined };
          const text = description(field, { op: 'eq', value }, views);
          return el('span', 'schema-atom', text);
        }
      }
    },
  };
  return views;
}

// A query can expose an embedded field as A.parts[].code. Resolve its
// declaration (Part.code) so one override applies to every embedding.
function queryLeaf(model, key) {
  if (!key || !model?.definitions) return;
  const [owner, ...parts] = key.split('.');
  let type = owner, shape, declaration;
  for (const part of parts) {
    const def = model.definitions.find(d => d.name === type);
    const name = part.split('[')[0];
    shape = def?.fields.find(f => f.name === name)?.shape;
    if (!shape) return;
    declaration = `${type}.${name}`;
    while (shape?.inner) shape = shape.inner;
    type = shape?.target;
  }
  return { key: declaration, named: shape?.kind === 'named' ? shape.name : undefined };
}

export const defaultViews = createViews();

function body(item, labels, ctx, face = false) {
  const views = ctx.views ?? defaultViews;
  const view = views.resolve(item.type, ctx.model);
  return view.object(item.type, item.data, ctx, { item, labels, face, path: '' });
}

function row(item, labels, card, ctx, view, grid) {
  const { el } = ctx;
  const id = String(item.id);
  const type = ctx.names?.[item.type] || item.type;
  const node = el('li', 'record schema-row');
  node.dataset.id = id;
  node.dataset.type = item.type;
  // A single native link owns the whole hit area. The preview is visual
  // content, not another interactive copy of the detail tree.
  const open = ctx.anchor({ id }, 'record-open record-tile', '', item);
  const title = `${type} #${id}`;
  open.setAttribute('aria-label', title);
  if (grid || view.face !== base.face) open.append(view.face(card ?? item, ctx, { list: !grid, labels }));
  if (!grid) {
    const info = el('span','record-info');
    const head = el('span','record-heading');
    head.append(el('strong','row-title',title));
    const fields = previewFields(item, labels, ctx);
    const date = fields.find(f => f.kind === 'DateTime');
    if (date) {
      const time = el('span','record-time',date.text.replace(/日 .+$/, '日'));
      time.title = date.text;
      head.append(time);
    }
    const copy = fields.filter(f => f !== date).slice(0,3).map(f=>f.summary).join(' · ');
    info.append(head);
    if (copy) {
      info.append(el('span','record-description',copy));
      open.setAttribute('aria-label', `${title}，${copy}`);
    }
    open.append(info);
  }
  node.append(open);
  return node;
}

// Prefer readable scalars over collection sizes and opaque IDs. Never open a
// collection while constructing the list or use an app-specific title field.
function previewFields(item, labels, ctx) {
  const fields = [];
  const views = ctx.views ?? defaultViews;
  function visit(owner, data) {
    const def = ctx.model.definitions.find(d => d.name === owner);
    for (const {name,shape} of def?.fields ?? []) {
      const value = data?.[name];
      if (value == null || value === '') continue;
      const inner = shape.kind === 'option' ? shape.inner : shape;
      if (inner.kind === 'parent' || inner.kind === 'object') {
        visit(inner.target,value);
        continue;
      }
      const kind = inner.base ?? inner.name ?? inner.kind;
      const key = `${owner}.${name}`;
      if (['list','set'].includes(inner.kind) && !(value.positioned ?? value).length) continue;
      const formatted = views.render(shape,value,ctx,{item,labels,key,path:key,face:true});
      const text = formatted.textContent.trim().replace(/\s+/g,' ');
      if (!text) continue;
      const rank = ['Text','Token'].includes(kind) ? 0 : kind === 'DateTime' ? 1 : inner.kind === 'link' ? 2 : kind === 'Blob' ? 4 : 3;
      const short = text.length > 120 ? text.slice(0,119).replace(/[\uD800-\uDBFF]$/,'')+'…' : text;
      fields.push({kind, rank, key, text:short, summary:rank === 3 ? `${ctx.label?.(key) ?? name} ${short}` : short});
    }
  }
  visit(item.type,item.data);
  return fields.sort((a,b) => a.rank-b.rank);
}

const base = {
  object(type, data, ctx, info) {
    const { el, model, views = defaultViews } = ctx;
    const def = model.definitions.find(d => d.name === type);
    const content = el(info.face ? 'span' : 'dl', 'schema-fields');
    for (const { name, shape } of def?.fields ?? []) {
      const key = `${type}.${name}`;
      const path = info.path ? `${info.path}.${name}` : key;
      const value = data?.[name];
      if (info.face && value == null) continue;
      const label = shape.kind === 'parent' ? (ctx.names?.[shape.target] ?? shape.target) : (ctx.label?.(key) ?? name);
      const parent = shape.kind === 'parent' ? ' inherited' : '';
      const title = el(info.face ? 'span' : 'dt', 'schema-key'+parent, label);
      title.title = key;
      const field = el(info.face ? 'span' : 'dd', 'schema-value'+parent);
      field.append(views.render(shape, value, ctx, { ...info, key, path }));
      content.append(title, field);
      if (info.face && content.childElementCount >= 6) break;
    }
    return content;
  },
  face(item, ctx, { labels, list } = {}) {
    const face = ctx.el('span', 'cover-copy schema-face');
    face.dataset.type = item.type;
    face.setAttribute('aria-hidden', 'true');
    const type = ctx.names?.[item.type] || item.type;
    if (list) face.append(ctx.el('span', '', Array.from(type)[0]));
    else {
      // Flatten the leading values instead of squeezing nested definition
      // lists inside a small preview. Use the same named/field formatters.
      face.append(ctx.el('span', 'cover-kind', `${type} #${item.id}`));
      for (const {key,text} of previewFields(item,labels,ctx).slice(0,3)) {
        const line = ctx.el('span', 'schema-preview');
        line.append(ctx.el('span', 'schema-key', ctx.label?.(key) ?? key.split('.').at(-1)),
          ctx.el('span','schema-atom',text));
        face.append(line);
      }
    }
    return face;
  },
  list(item, labels, card, ctx, view) { return row(item, labels, card, ctx, view, false); },
  card(item, labels, card, ctx, view) { return row(item, labels, card, ctx, view, true); },
  detail(item, labels, ctx) {
    const article = ctx.el('article', 'schema-detail');
    article.append(body(item, labels, ctx));
    mountRelations(article, item, ctx);
    return article;
  },
};
