// Labels also serve chips, breadcrumbs and sort options. Index local steps, not
// whole paths: a collection name can occur at any depth, including in a cycle.
export function fieldLabels(model, names, words) {
  const reverse = new Map();
  for (const type of model.classes) {
    for (const field of type.fields) if (field.reverse) reverse.set(field.key, field.reverse);
  }
  function label(key) {
    if (key.includes('>')) return key.split('>').map(label).join(' › ');
    if (key === 'type') return '类型';
    if (key === model.sizeKey) return '组内记录数';
    const local = key.slice(key.indexOf('.') + 1);
    const relation = reverse.get(key);
    if (relation) {
      const { field, source } = relation;
      return `← ${names[source] || source} · ${label(field)}${key.endsWith('.count') ? ' 数量' : ''}`;
    }
    if (local.endsWith('.count')) return label(key.slice(0, -6)) + '数量';
    return words[key] || words[local] || local;
  }
  return label;
}

function direction(field) {
  return field.reverse ? 'reverse' : field.target ? 'forward' : 'plain';
}

// Only combine variants at the current path level. A source selection changes
// both the link and its count, never the query until a field is actually picked.
export function fieldFamilies(fields, mode, search, describe) {
  const terms = search.toLowerCase().match(/\S+/g);
  const rows = [], families = new Map();
  for (const f of fields) {
    if (mode !== 'all' && mode !== direction(f)) continue;
    if (terms) {
      const text = `${f.key.split('>').at(-1)} ${describe(f)}`.toLowerCase();
      if (!terms.every(term => text.includes(term))) continue;
    }
    if (!f.reverse) {
      rows.push({ fields:[f] });
      continue;
    }
    const { field, source, declared } = f.reverse;
    if (!families.has(field)) {
      const family = { field, declared, sources:new Map() };
      families.set(field, family);
      rows.push(family);
    }
    const { sources } = families.get(field);
    if (!sources.has(source)) sources.set(source, []);
    sources.get(source).push(f);
  }
  return rows;
}

export function fieldPicker(id, { $, el, icon, button, names, label, ownerLabel, expandable,
  fieldsAt, fieldFor, pick, enter, groups, limit }) {
  const grouping = id === 'group';
  const list = $(grouping ? 'group-fields' : 'field-list');
  const search = $(id + '-search'), path = $(id + '-path'), mode = $(id + '-direction');
  const typeName = key => names[key] || key;
  const local = f => f.key.split('>').at(-1);
  const owner = f => local(f).split('.')[0];
  const accepts = f => grouping ? f.groupable : f.ops.length;
  const selected = new Map();
  let fields = [];
  function level(prefix, preferred) {
    selected.clear();
    search.value = '';
    fields = fieldsAt(prefix).filter(f => accepts(f) || expandable(f));
    if (grouping) fields.sort((a,b) => a.continuous - b.continuous);
    for (const f of fields) {
      if (f.reverse && (f.key === preferred || (grouping && groups().includes(f.key))))
        selected.set(f.reverse.field, f.reverse.source);
    }
    const directions = new Set(fields.map(direction));
    mode.replaceChildren(new Option('全部方向','all'));
    for (const [value, text] of [['plain','普通字段'],['forward','→ 正向引用'],['reverse','← 反向引用']])
      if (directions.has(value)) mode.append(new Option(text,value));
    mode.hidden = directions.size < 2;
    path.replaceChildren();
    const steps = prefix ? prefix.split('>') : [];
    for (let i = 0; i <= steps.length; i++) {
      const key = steps.slice(0,i).join('>');
      const child = steps.slice(0,i + 1).join('>');
      const crumb = button(i ? label(steps[i - 1]) : '根字段', () => enter(key, child), 'link');
      crumb.value = key;
      if (i) path.append(icon('arrow'));
      if (key === prefix) crumb.setAttribute('aria-current','location');
      path.append(crumb);
    }
    draw();
    search.closest('.flyout').scrollTop = 0;
    // A touch user should see the choices before deciding to type.
    if (!matchMedia('(pointer: coarse)').matches) search.focus({ preventScroll:true });
  }

  function row(f, elsewhere = false) {
    const line = el('div','field-row');
    const active = grouping && groups().includes(f.key);
    const title = elsewhere ? label(f.key) : label(local(f));
    const name = f.target && !f.reverse ? `${title} → ${typeName(f.target)}` : title;
    const option = button(name, () => pick(f), grouping ? 'axis' : 'field-pick');
    option.value = f.key;
    option.title = label(f.key);
    option.disabled = !accepts(f);
    if (grouping) {
      option.setAttribute('aria-pressed', String(active));
      if (!active && groups().length >= limit) {
        option.disabled = true;
        option.title = `最多选择 ${limit} 个字段`;
      }
      if (accepts(f)) option.append(el('small','',active ? '✓ 已选择' : f.continuous ? '自动分段' : '按值'));
    } else if (!f.reverse && !f.target) {
      option.append(el('small','',ownerLabel?.(owner(f)) || typeName(owner(f))));
    }
    line.append(option);
    if (!elsewhere && expandable(f)) {
      const next = button('展开', () => enter(f.key), grouping ? 'expand' : 'reference');
      next.value = grouping ? f.key : f.key + '>';
      next.title = `展开${title}的子字段 · ${typeName(f.target)}`;
      next.setAttribute('aria-label', next.title);
      next.append(icon('arrow'));
      line.append(next);
    }
    return line;
  }

  function draw() {
    list.replaceChildren();
    const families = fieldFamilies(fields, mode.value, search.value, f => {
      const key = f.reverse?.declared || owner(f);
      return [label(local(f)), ownerLabel?.(key) || typeName(key), f.target, f.target && typeName(f.target),
        f.reverse ? '反向引用' : f.target ? '正向引用' : '普通字段'].join(' ');
    });
    const visible = new Set();
    for (const family of families) {
      const { field, sources, declared } = family;
      if (!sources) {
        const [f] = family.fields;
        list.append(row(f));
        visible.add(f.key);
        continue;
      }
      const section = el('div','reverse-family');
      const header = el('div','reverse-head',`反向 · ${typeName(declared)}.${label(field)}`);
      const source = sources.has(selected.get(field)) ? selected.get(field)
        : sources.has(declared) ? declared : sources.keys().next().value;
      if (sources.size > 1) {
        const select = el('select','field-source');
        select.setAttribute('aria-label', `${typeName(declared)}.${label(field)} 的来源类型`);
        for (const key of sources.keys())
          select.append(new Option(`${key === declared ? '全部' : '限定'} ${typeName(key)}`, key));
        select.value = source;
        select.onchange = () => {
          selected.set(field, select.value);
          draw();
          [...list.querySelectorAll('.field-source')].find(node => node.dataset.field === field)?.focus();
        };
        select.dataset.field = field;
        header.append(select);
      }
      section.append(header);
      for (const f of sources.get(source)) {
        section.append(row(f));
        visible.add(f.key);
      }
      list.append(section);
    }
    if (!families.length) {
      const message = el('p','field-empty', search.value.trim() ? '没有匹配的字段，请换个关键词。'
        : `这里没有可${grouping ? '分组' : '筛选'}的字段。`);
      message.setAttribute('role','status');
      list.append(message);
    }
    if (grouping && !search.value.trim() && mode.value === 'all') {
      const elsewhere = groups().filter(key => !visible.has(key));
      if (elsewhere.length) list.append(el('small', '', '其他已选分组'));
      for (const key of elsewhere) list.append(row(fieldFor(key),true));
    }
  }
  search.oninput = mode.onchange = draw;
  search.onkeydown = e => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    list.querySelector('button:enabled')?.click();
  };
  return { level, draw };
}
