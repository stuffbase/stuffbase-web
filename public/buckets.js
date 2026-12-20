import { description } from './format.js';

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

export function groupList(data, ctx) {
  const { state, names, label, el, button, icon, numeral } = ctx;
  const axes = state.groups;
  const countLabel = `${names[state.class] || state.class}数`;
  const list = el('div', 'bucket-list');
  list.dataset.axes = axes.length;
  const head = el('div', 'bucket-head');
  const columns = el('div', 'bucket-columns');
  for (const field of axes) columns.append(el('span', 'axis-name', label(field)));
  head.append(columns, el('span', 'bucket-summary', '分组'),
    el('span', 'bucket-count', countLabel));
  const rows = el('ul');
  for (const group of data.groups) {
    if (!Array.isArray(group?.parts) || group.parts.length !== axes.length ||
        axes.some((key, i) => group.parts[i]?.field !== key))
      throw Error('资料库返回的分组信息不完整，请重试。');
    const pick = button('', () => ctx.open(group), 'bucket');
    const caption = el('span', 'bucket-name');
    const parts = group.parts.map((part) => cell(part, ctx));
    caption.append(...parts);
    const count = el('span', 'number', numeral(group.count));
    pick.title = parts.map((p) => `${p.dataset.axis}：${p.title}`).join(' · ');
    pick.setAttribute('aria-label', [
      ...parts.map((p) => `${p.dataset.axis}：${p.textContent}`), `${countLabel}：${count.textContent}`,
    ].join('，'));
    pick.append(caption, count, icon('arrow'));
    const row = el('li');
    row.append(pick);
    rows.append(row);
  }
  list.append(head, rows);
  return list;
}
