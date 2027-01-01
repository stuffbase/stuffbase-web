import { description, numberText } from './format.js';
import { groupFields, groupSelection, resolveField } from './state.js';

export function checkGroup(group, axes) {
  if (!Array.isArray(group?.parts) || group.parts.length !== axes.length ||
      axes.some((key, i) => group.parts[i]?.field !== key))
    throw Error('资料库返回的分组信息不完整，请重试。');
}

export function cell(part, ctx) {
  const { el, fieldFor, label } = ctx;
  const { field, filter } = part;
  const node = el('span', 'part');
  node.dataset.field = field;
  node.dataset.axis = label(field);
  const value = el('span', 'axis-value');
  node.append(value);
  let text = part.label;
  let id = '';
  if (filter?.field !== field || filter.op === 'missing' || filter.value === '') {
    // The first inaccessible collection may be at any depth in this path.
    if (filter?.field?.endsWith('.count') && filter.field !== field)
      text = `${label(filter.field.slice(0, -6))} · ${text}`;
    node.classList.add('absent');
  } else {
    const f = fieldFor(field);
    const formatted = description(f, filter, ctx.views);
    if (f?.kind === 'Link') {
      // Clamp the name, never the identifier, even when two names coincide.
      id = text.endsWith(formatted) ? formatted : ` · ${formatted}`;
      if (id === formatted) text = text.slice(0, -id.length);
    } else {
      text = formatted;
      node.title = filter.op === 'range' ? `${filter.value} – ${filter.end}` : filter.value;
      if (f?.continuous) node.classList.add('continuous');
    }
  }
  value.append(el('span', 'axis-text', text));
  if (id) value.append(el('span', 'axis-id', id));
  if (!node.title) node.title = value.textContent;
  return node;
}

// Group axes are scalar even when the source path crosses a collection.
// Keep the response alias separate from the field key used for formatting.
export function projection(ctx) {
  const { state, model, label } = ctx;
  const fields = groupFields(state, model);
  const columns = [];
  for (const [alias, entry] of Object.entries(groupSelection(state, model))) {
    const key = typeof entry === 'string' ? entry : entry.field;
    if (key === model.sizeKey) {
      columns.push({ alias, count: true, title: alias === key ? '记录数' : alias });
    } else {
      const index = state.groups.indexOf(key);
      columns.push({ alias, entry, index, field: fields[index], title: alias === key ? label(key) : alias });
    }
  }
  // Reserve the fixed right-hand slot for one count. Additional aliases are
  // ordinary columns and must not be discarded or read from group.count.
  const countIndex = columns.findLastIndex(column => column.count);
  const count = countIndex === -1 ? null : columns.splice(countIndex, 1)[0];
  return { columns, count };
}

// Group rows are themselves buttons. Nested values must remain inert text.
function selectedText(record, selection, ctx) {
  const owner = { class:selection.class ?? record.type };
  const entries = Object.entries(selection.select);
  return entries.map(([alias, entry]) => {
    const key = typeof entry === 'string' ? entry : entry.field;
    const field = resolveField(owner,key,ctx.model);
    const value = record.data[alias];
    const render = item => {
      if (item == null) return '—';
      if (entry.select) return selectedText(item, entry, ctx) || `#${item.id}`;
      return description(field, { op: 'eq', value: item }, ctx.views);
    };
    const items = Array.isArray(value?.items) ? value.items.map(render) : [render(value)];
    if (value?.more) items.push(`另有 ${numberText(value.total - (entry.offset ?? 0) - value.items.length)} 项`);
    const text = items.join('、') || '—';
    return entries.length > 1 ? `${alias}：${text}` : text;
  }).join(' · ');
}

function projectedCell(group, { field, entry, alias, index, title, count }, ctx) {
  let value = group.data[alias];
  if (count) {
    const number = ctx.el('span', 'part number', (ctx.numeral ?? numberText)(value));
    number.dataset.axis = title;
    return number;
  }
  const part = group.parts[index];
  // A class-restricted expansion may have no match for a present key.
  // Do not fall back to its unselected legacy display name in that case.
  if (value == null && entry.select && part.filter?.field === field.key && part.filter.op === 'eq')
    value = part.filter.value || null;
  if (value == null) {
    const missing = cell(part, ctx);
    missing.dataset.axis = title;
    return missing;
  }
  const { el } = ctx;
  const node = el('span', 'part');
  node.dataset.field = field.key;
  node.dataset.axis = title;
  const body = el('span', 'axis-value');
  if (field.kind === 'Link') {
    if (entry.select && value.data) {
      const text = selectedText(value, entry, ctx);
      if (text) body.append(el('span', 'axis-text', text));
    }
    const id = value.id ?? value;
    body.append(el('span', 'axis-id', `${body.textContent ? ' · ' : ''}#${id}`));
  } else {
    const range = field.kind === 'UInt' || field.kind === 'DateTime';
    const filter = range ? { op: 'range', value: value.lower, end: value.upper } : { op: 'eq', value };
    if (range) node.classList.add('continuous');
    body.append(el('span', 'axis-text', description(field, filter, ctx.views)));
  }
  node.append(body);
  return node;
}

export function bucketRow(group, plan, ctx, index, cover) {
  const { el, button, numeral = numberText, icon } = ctx;
  const row = el('li');
  const pick = button('', () => ctx.open(group), 'bucket');
  const content = plan && ctx.presentation?.render(group,ctx,true);
  if (content) {
    pick.classList.add('view-group');
    const symbol = el('span','bucket-symbol');
    const timed = plan.columns.some(c=>c.field?.kind === 'DateTime');
    symbol.append(icon(timed ? 'calendar' : 'group'));
    pick.append(symbol,content,icon('arrow'));
    row.append(pick);
    return row;
  }
  const caption = el('span', 'bucket-name');
  const parts = plan ? plan.columns.map(column => projectedCell(group, column, ctx))
    : group.parts.map(part => cell(part, ctx));
  if (plan?.columns.every(column => column.count)) {
    const placeholder = el('span', 'part', index == null ? '分组 ' : `分组 ${index + 1}`);
    if (index == null) placeholder.classList.add('group-position');
    placeholder.dataset.axis = '分组';
    parts.unshift(placeholder);
  }
  caption.append(...parts);
  if (cover) pick.append(cover);
  pick.append(caption);
  const labels = parts.map(p => `${p.dataset.axis}：${p.textContent}`);
  if (!plan || plan.count) {
    const count = el('span', 'number', numeral(plan ? group.data[plan.count.alias] : group.count));
    pick.append(count);
    labels.push(`${plan?.count.title ?? '记录数'}：${count.textContent}`);
  }
  if (!cover) pick.append(icon('arrow'));
  pick.title = plan ? labels.join(' · ') : parts.map(p => `${p.dataset.axis}：${p.title}`).join(' · ');
  pick.setAttribute('aria-label', labels.join('，'));
  row.append(pick);
  return row;
}

export function groupList(data, ctx) {
  const { state, label, el } = ctx;
  const axes = state.groups;
  const plan = ctx.model?.groupProjection === true && data.groups.every(g => g?.data)
    ? projection(ctx) : null;
  const countLabel = plan ? plan.count?.title : '记录数';
  const headers = plan ? [...plan.columns] : axes.map(key => ({ title: label(key) }));
  if (headers.every(column => column.count)) headers.unshift({ title: '分组' });
  const list = el('div', 'bucket-list');
  list.dataset.axes = headers.length;
  if (!countLabel) list.classList.add('no-count');
  if (headers.length > 6) list.classList.add('many-columns');
  const head = el('div', 'bucket-head');
  const columns = el('div', 'bucket-columns');
  for (const { title, count } of headers) columns.append(el('span', count ? 'bucket-count' : 'axis-name', title));
  head.append(columns, el('span', 'bucket-summary', '分组'));
  if (countLabel) head.append(el('span', 'bucket-count', countLabel));
  const rows = el('ul');
  for (const [index, group] of data.groups.entries()) {
    checkGroup(group, axes);
    rows.append(bucketRow(group, plan, ctx, (state.offset ?? 0) + index));
  }
  list.append(head, rows);
  return list;
}
