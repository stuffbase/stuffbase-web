import { description, numberText } from './format.js';
import { resolveField, selectableScalar, validAlias } from './state.js';

export function defaultSelect(state, model) {
  const fields = model.classes.find(type => type.name === state.class)?.fields ?? [];
  const count = Math.min(5, model.select?.nodes ?? 5);
  return Object.fromEntries(fields.filter(f => !f.reverse && f.key !== 'type' && selectableScalar(f)
    && (!model.select || validAlias(f.key, model))).slice(0, count).map(f => [f.key, f.key]));
}

// Aliases address the payload only. Labels, navigation and query operations use
// schema paths. A narrowed class can expose values unavailable to the root query.
function* columns(ctx, select, path = [], owner = ctx.state.class) {
  for (const [alias, entry] of Object.entries(select)) {
    const local = typeof entry === 'string' ? entry : entry.field;
    const key = path.length ? `${path.at(-1).key}>${local}` : local;
    const field = ctx.fieldFor(key);
    const meta = field ?? resolveField({ class:owner }, local, ctx.model);
    const name = alias === local ? ctx.label(local) : alias;
    const caption = entry.class && entry.class !== meta?.target ? `${name} [${ctx.names[entry.class] || entry.class}]` : name;
    const steps = [...path, { alias, key, meta, caption }];
    if (entry.select && Object.keys(entry.select).length) {
      yield* columns(ctx, entry.select, steps, entry.class ?? meta?.target);
    } else {
      yield { steps, key, field, label:steps.map(s => s.caption).join(' › ') };
    }
  }
}

function preview(text) {
  return text.length <= 160 ? text : text.slice(0, 159).replace(/[\uD800-\uDBFF]$/, '') + '…';
}

function display(value, meta, ctx) {
  return preview(String(description(meta, { op:'eq', value }, ctx.views)));
}

// Mosaic tiles live inside a button: no nested anchors or filter controls.
export function sampleFace(item, ctx) {
  const face = ctx.el('span', 'cover-copy schema-face');
  const select = ctx.state.select ?? defaultSelect(ctx.state, ctx.model);
  let shown = 0;
  for (const { steps } of columns(ctx, select)) {
    let value = item;
    for (const { alias } of steps) {
      value = value?.data?.[alias];
      if (value?.items) value = value.items[0];
    }
    if (value == null) continue;
    const text = value.id != null ? `#${value.id}` : display(value, steps.at(-1).meta, ctx);
    face.append(ctx.el('span', shown ? 'cover-mini-body' : 'cover-mini-title', text));
    if (++shown === 2) break;
  }
  if (!shown) face.append(ctx.el('span', 'cover-mini-title', `#${item.id}`));
  return face;
}

function header({ key, field, label }, { el, button, icon, sortBy, state }) {
  const th = el('th');
  th.scope = 'col';
  th.dataset.field = key;
  th.title = key;
  if (field?.sortable && !field.many) {
    const index = state.sort.findIndex(rule => rule.field === key);
    const desc = state.sort[index]?.dir === 'desc';
    const sort = button(label, () => sortBy(key), 'projection-sort');
    sort.title = `按${label}排序`;
    sort.append(icon(index < 0 ? 'sort' : desc ? 'down' : 'up'));
    if (index === 0) th.setAttribute('aria-sort', desc ? 'descending' : 'ascending');
    if (index >= 0 && state.sort.length > 1) sort.append(el('small', '', index + 1));
    th.append(sort);
  } else th.append(el('span', '', label));
  return th;
}

function cell(root, column, ctx) {
  const { el, button, link, names, filterBy } = ctx;
  const { steps, field, key, label } = column;
  const box = el('div', 'projection-values');
  // Bound the whole cell, not just each branch of a nested collection.
  let remaining = 3;
  function lineFor(refs) {
    const line = el('div', 'projection-line');
    for (const ref of refs) {
      const id = String(ref.item.id);
      const target = link(root, id, ref.key, `#${id}`);
      target.title = `${names[ref.item.type] || ref.item.type} #${id}`;
      line.append(target);
    }
    return line;
  }
  function visit(parent, index, refs) {
    const step = steps[index];
    const value = parent.data?.[step.alias];
    const page = Array.isArray(value?.items);
    if (page) {
      const summary = lineFor(refs);
      summary.append(el('small', 'projection-total', `共 ${numberText(value.total)} 项`));
      box.append(summary);
      if (!value.items.length) remaining--;
    }
    for (const part of page ? value.items : [value]) {
      if (!remaining) break;
      const object = part?.id != null;
      const refsHere = object ? [...(page ? [] : refs), { item:part, key:step.key }] : refs;
      if (object && index + 1 < steps.length) {
        visit(part, index + 1, refsHere);
        continue;
      }
      remaining--;
      const line = lineFor(refsHere);
      if (part == null) {
        line.append(el('span', 'projection-null', '—'));
      } else {
        const raw = String(object ? part.id : part);
        const text = object ? `#${raw}` : display(part, step.meta, ctx);
        const relation = object || step.meta?.kind === 'Link';
        if (!object && relation) line.append(link(root, raw, key, text));
        const op = field?.ops?.includes('eq') ? '等于' : field?.ops?.includes('contains') && raw ? '包含' : null;
        if (op && ctx.state.layout === 'table') {
          const action = button(relation ? '' : text, () => filterBy(key, raw), 'projection-filter');
          action.title = `追加筛选：${label} ${op} ${text}`;
          action.setAttribute('aria-label', action.title);
          if (relation) action.append(ctx.icon('filter'));
          line.append(action);
        } else if (!relation) line.append(el('span', 'projection-text', text));
      }
      box.append(line);
    }
  }
  visit(root, 0, []);
  return box;
}

export function createProjection(ctx) {
  const { state, model, el, names, anchor } = ctx;
  const fields = [...columns(ctx, state.select ?? defaultSelect(state, model))];
  const table = state.layout === 'table';
  const element = el(table ? 'div' : 'ul', `library-cards projection projection-${state.layout || 'list'}`);
  const body = table ? el('tbody') : element;
  if (table) {
    element.tabIndex = 0;
    element.setAttribute('aria-label', '记录表格，可横向滚动');
    const grid = el('table');
    const head = el('thead');
    const row = el('tr');
    row.append(el('th', '', '记录'), ...fields.map(column => header(column, ctx)));
    head.append(row);
    grid.append(head, body);
    element.append(grid);
  }

  function append(items) {
    for (const item of items) {
      const id = String(item.id);
      const row = el(table ? 'tr' : 'li', 'record');
      row.dataset.id = id;
      const title = anchor({ id }, 'record-open', `${names[item.type] || item.type} #${id}`);
      if (table) {
        const th = el('th');
        th.scope = 'row';
        th.append(title);
        row.append(th);
      } else row.append(title);
      const values = table ? row : el('dl');
      for (const field of fields) {
        if (!table) values.append(el('dt', '', field.label));
        const value = el(table ? 'td' : 'dd');
        value.append(cell(item, field, ctx));
        values.append(value);
      }
      if (!table && fields.length) row.append(values);
      body.append(row);
    }
  }
  return { element, append };
}
