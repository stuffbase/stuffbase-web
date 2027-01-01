import { description, numberText } from './format.js';
import { initial, refine } from './state.js';

const limit = 5;

// One disclosure per forward field, not per subtype or synthetic count.
export function mountRelations(article, item, ctx) {
  const { model, el } = ctx;
  const groups = new Map();
  const owner = model.classes?.find(c => c.name === item.type);
  for (const field of owner?.fields ?? []) {
    if (field.kind !== 'Link' || !field.reverse) continue;
    const key = field.reverse.field;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(field);
  }
  if (!groups.size) return;
  const section = el('section', 'schema-relations');
  section.append(el('h3', '', '反向引用'));
  article.append(section);
  const saved = new Map(ctx.restoreRelations);
  article.relationsReady = Promise.all([...groups.values()].map(fields =>
    mountGroup(section, item, fields, saved, ctx)));
}

function mountGroup(section, item, fields, saved, ctx) {
  const { el, button, model, names, label } = ctx;
  const { declared, field } = fields[0].reverse;
  const name = type => names?.[type] || type;
  const details = el('details');
  details.append(el('summary', '', `${name(declared)} · ${label?.(field) ?? field.slice(field.indexOf('.') + 1)}`));
  section.append(details);

  const controls = el('div', 'relation-controls');
  const picker = el('select');
  picker.setAttribute('aria-label', '来源类型');
  for (const { reverse: { source } } of fields) {
    const option = el('option', '', name(source));
    option.value = source;
    picker.append(option);
  }
  const restored = fields.find(f => saved.has(f.key));
  let current = restored ?? fields.find(f => f.reverse.source === declared) ?? fields[0];
  picker.value = current.reverse.source;
  const preview = el('select');
  preview.setAttribute('aria-label', '摘要字段');
  const order = el('select');
  order.setAttribute('aria-label', '引用排序');
  const option = (value, text) => {
    const node = el('option', '', text);
    node.value = value;
    return node;
  };
  const caption = f => `${name(f.key.split('.')[0])} · ${label?.(f.key) ?? f.key}`;
  let summaries, orders;
  const all = el('a', 'link', '查看全部');
  function updateLink() {
    const state = initial(model, current.reverse.source);
    const sort = orders.get(order.value);
    let next;
    try {
      next = refine({ ...state, sort: sort ? [sort] : [] }, { field, op: 'eq', value: String(item.id) }, model);
    } catch {
      // An unavailable forward filter must not break the detail or broaden the query.
      all.hidden = true;
      all.removeAttribute('href');
      all.onclick = null;
      return;
    }
    all.hidden = false;
    ctx.bindRoute(all, next);
  }
  function configure(previous = {}) {
    const source = model.classes.find(c => c.name === current.reverse.source);
    const scalars = source.fields.filter(f => !f.many && !f.reverse && f.key !== 'type');
    summaries = scalars.filter(f => ['Text','Token','UInt','DateTime','Bool'].includes(f.kind));
    preview.replaceChildren(option('', '仅编号'), ...summaries.map(f => option(f.key, caption(f))));
    preview.value = summaries.some(f => f.key === previous.preview) ? previous.preview : '';
    orders = new Map();
    order.replaceChildren(option('', '按编号'));
    for (const f of scalars.filter(f => f.sortable)) {
      for (const dir of ['desc','asc']) {
        const key = `${dir}:${f.key}`;
        orders.set(key, { field: f.key, dir });
        order.append(option(key, `${caption(f)} ${dir === 'desc' ? '↓' : '↑'}`));
      }
    }
    order.value = orders.has(previous.order) ? previous.order : '';
    preview.hidden = !summaries.length;
    order.hidden = !orders.size;
    updateLink();
  }
  const prior = saved.get(current.key);
  let explicitPreview = prior?.explicitPreview === 'true';
  // Older links also recorded the previously auto-picked preview. Only
  // restore an explicit choice, never promote an old guess to a selection.
  configure({preview:explicitPreview ? prior.preview : undefined, order:prior?.order});
  preview.onchange = () => { explicitPreview = true; return load(0); };
  order.onchange = () => { updateLink(); return load(0); };
  picker.onchange = () => {
    current = fields.find(f => f.reverse.source === picker.value);
    const selected = preview.value;
    configure({ preview:explicitPreview ? selected : undefined, order:order.value });
    if (preview.value !== selected) explicitPreview = false;
    return load(0);
  };
  controls.append(el('span', '', '来源类型'), picker, all);
  const preferences = el('div', 'relation-controls preferences');
  for (const [text, control] of [['摘要',preview],['排序',order]]) {
    const fieldLabel = el('label','',text);
    fieldLabel.append(control);
    preferences.append(fieldLabel);
  }
  const status = el('div', 'relation-status');
  status.setAttribute('role', 'status');
  const list = el('ul');
  const pages = el('div', 'relation-controls');
  pages.hidden = true;
  const prev = button('上一页', () => load(offset - limit));
  const next = button('下一页', () => load(offset + limit));
  const pageNumber = el('span', 'relation-page');
  pages.append(prev, pageNumber, next);
  details.append(controls, preferences, status, list, pages);

  const savedOffset = Number(prior?.offset ?? prior);
  let offset = Number.isSafeInteger(savedOffset) && savedOffset > 0 && savedOffset % limit === 0 ? savedOffset : 0;
  let request;
  async function load(start) {
    request?.abort();
    request = new AbortController();
    const signal = ctx.signal ? AbortSignal.any([ctx.signal, request.signal]) : request.signal;
    if (signal.aborted) return;
    offset = start;
    const summary = summaries.find(f => f.key === preview.value);
    const related = { field: current.key, limit, offset: start, select: summary ? { summary: summary.key } : {} };
    if (orders.has(order.value)) related.sort = [orders.get(order.value)];
    details.dataset.key = current.key;
    details.dataset.offset = String(start);
    details.dataset.preview = preview.value;
    details.dataset.explicitPreview = String(explicitPreview);
    details.dataset.order = order.value;
    if (details.isConnected) ctx.rememberRelations?.();
    status.textContent = '正在读取…';
    list.replaceChildren();
    prev.disabled = next.disabled = true;
    try {
      const reply = await ctx.api('query', { class: item.type, ids: [String(item.id)], select: { related } }, signal);
      if (signal.aborted || !details.open) return;
      const { items, total, more } = reply.items[0].data.related;
      if (!items.length && start) return load(0);
      for (const row of items) {
        const entry = el('li');
        const title = `${name(row.type)} #${row.id}`;
        const link = ctx.link(item, String(row.id), current.key, title);
        if (summary && row.data.summary != null) {
          const text = description(summary, { op: 'eq', value: row.data.summary }, ctx.views);
          link.append(el('span', '', text));
        }
        entry.append(link);
        list.append(entry);
      }
      pages.hidden = !start && !more;
      prev.disabled = !start;
      next.disabled = !more;
      pageNumber.textContent = pages.hidden ? '' : `第 ${1 + start / limit} 页`;
      status.textContent = items.length ? `共 ${numberText(total)} 条` : '暂无引用';
    } catch {
      if (signal.aborted || !details.open) return;
      list.replaceChildren();
      pages.hidden = true;
      status.textContent = '无法读取引用。';
      status.append(button('重试', () => load(start), 'link'));
    }
  }
  details.ontoggle = () => {
    if (!details.open) {
      request?.abort();
      request = undefined;
      list.replaceChildren();
      status.textContent = '';
      pages.hidden = true;
      ctx.rememberRelations?.();
    } else if (!request) return load(offset);
  };
  if (restored) {
    details.open = true;
    return load(offset);
  }
}
