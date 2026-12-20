import {
  choose, descendant, expandableLink, fieldsAt, resolveField, selectableScalar, validAlias, validSelect,
} from './state.js';

// The draft belongs to this opening of the flyout. Only Apply changes the query.
export function openSelect({ container, state, model, el, button, icon, label, names, apply }) {
  const draft = structuredClone(state.select ?? {});
  const typeName = name => names[name] || name;
  const levels = [{ class: state.class, select: draft, title: typeName(state.class) }];
  const path = el('div', 'select-path');
  const options = el('div', 'select-options');
  const search = el('input', 'select-search');
  search.type = 'search';
  search.placeholder = '查找字段';
  search.setAttribute('aria-label', search.placeholder);
  const fields = el('div', 'select-fields');
  const status = el('small');
  status.setAttribute('role', 'status');
  const actions = el('div', 'select-actions');
  const commit = button('应用', () => apply(draft), 'primary select-apply');
  actions.append(button('恢复默认', () => apply(undefined), 'link'),
    button('仅 ID', () => apply({}), 'link'), commit);
  container.replaceChildren(path, options, search, fields, status, actions);

  function update() {
    const valid = validSelect({ ...state, select: draft }, model);
    commit.disabled = !valid;
    const types = options.querySelector('.select-class');
    if (types) types.disabled = !valid;
    const count = Object.keys(draft).length;
    status.textContent = !valid ? `请检查预览条数与字段数量（最多 ${model.select.nodes} 项）`
      : count ? `已选 ${count} 个根字段 · 按勾选顺序显示` : '未选字段时仅显示 ID';
  }

  function relationOptions(level) {
    const { entry, field } = level;
    const classes = model.classes.filter(c => descendant(c.name, field.target, model));
    if (classes.length > 1) {
      const types = el('select', 'select-class');
      types.setAttribute('aria-label', '限定关联类型');
      for (const c of classes) types.append(new Option(typeName(c.name), c.name));
      types.value = level.class;
      types.onchange = () => {
        const next = choose({ ...entry, class: level.class, groups: [], filters: entry.filters ?? [],
          sort: entry.sort ?? [] }, { name: types.value }, model);
        if (types.value === field.target) delete entry.class;
        else entry.class = types.value;
        if (entry.filters) entry.filters = next.filters;
        if (entry.sort) entry.sort = next.sort;
        level.class = next.class;
        level.select = entry.select = next.select;
        draw();
      };
      options.append(types);
    }
    if (field.many) {
      const limit = el('input', 'select-limit');
      limit.type = 'number';
      limit.min = 1;
      limit.max = model.select.maxLimit;
      limit.required = true;
      limit.value = entry.limit ?? model.select.defaultLimit;
      limit.oninput = () => {
        entry.limit = limit.valueAsNumber;
        update();
      };
      const caption = el('label', '', '每项预览');
      caption.append(limit, '条');
      options.append(caption);
    } else {
      options.append(button('改为仅引用 ID', () => {
        levels.at(-2).select[level.alias] = field.key;
        levels.pop();
        draw();
      }, 'link'));
    }
    if (entry.filters?.length || entry.sort?.length || entry.offset) {
      options.append(el('small', '', `筛选 ${entry.filters?.length || 0} · 排序 ${entry.sort?.length || 0} · 跳过 ${entry.offset || 0} 条`));
    }
  }

  function drawFields() {
    const level = levels.at(-1);
    const { select, prefix = '' } = level;
    const remaining = model.select.depth - levels.filter(level => level.entry).length;
    const terms = search.value.toLowerCase().match(/\S+/g);
    fields.replaceChildren();
    function row(alias, field) {
      const key = field.key;
      const scalar = selectableScalar(field);
      const edge = remaining > 0 && expandableLink(field);
      const follow = scalar && field.target && key.split('>').length <= remaining;
      if (!scalar && !edge) return;
      const title = label(key) + (field.target && !field.reverse ? ` → ${typeName(field.target)}` : '');
      if (terms && !terms.every(t => `${alias} ${key} ${title}`.toLowerCase().includes(t))) return;
      const line = el('div', 'select-row');
      const check = el('input');
      check.type = 'checkbox';
      check.value = alias;
      check.checked = Object.hasOwn(select, alias);
      const caption = el('label');
      caption.title = key;
      caption.append(check, alias === key ? title : `${alias} · ${title}`);
      const hint = el('small');
      line.append(caption, hint);
      function describe() {
        const value = select[alias];
        hint.textContent = value?.select ? `${Object.keys(value.select).length} 个字段`
          : check.checked && field.target ? 'ID' : '';
      }
      const expand = () => field.many
        ? { field: key, limit: Math.min(3, model.select.maxLimit), select: {} }
        : { field: key, select: {} };
      check.onchange = () => {
        if (check.checked) select[alias] = scalar ? key : expand();
        else delete select[alias];
        describe();
        update();
      };
      if (follow) {
        const flat = button('路径', () => {
          levels.push({ class: level.class, prefix: key, select, title: label(key) });
          draw();
        }, 'link');
        flat.title = '把引用中的标量直接作为列';
        line.append(flat);
      }
      if (edge) {
        const enter = button('展开', () => {
          if (!select[alias]?.select) select[alias] = expand();
          const entry = select[alias];
          levels.push({ alias, field, entry, class: entry.class ?? field.target,
            select: entry.select, title: label(key) });
          draw();
        }, 'link select-expand');
        enter.value = alias;
        enter.setAttribute('aria-label', `展开${title}的子字段`);
        enter.append(icon('arrow'));
        line.append(enter);
      }
      describe();
      fields.append(line);
    }
    // Also display user-supplied aliases and flat paths from a shared query.
    if (!prefix) for (const [alias, value] of Object.entries(select)) {
      const key = typeof value === 'string' ? value : value.field;
      if (key !== alias || key.includes('>')) row(alias, resolveField(level, key, model));
    }
    for (const field of fieldsAt(level, prefix, model)) {
      const existing = select[field.key];
      if (existing && (existing.field ?? existing) !== field.key) continue;
      if (validAlias(field.key, model) && (!prefix || resolveField(level, field.key, model))) row(field.key, field);
    }
    if (!fields.childElementCount) fields.append(el('p', 'field-empty', '没有可选字段'));
  }

  function draw() {
    path.replaceChildren();
    levels.forEach(({ title }, index) => {
      if (index) path.append(icon('arrow'));
      const crumb = button(title, () => {
        levels.length = index + 1;
        draw();
      }, 'link');
      if (index === levels.length - 1) crumb.setAttribute('aria-current', 'location');
      path.append(crumb);
    });
    options.replaceChildren();
    const level = levels.at(-1);
    if (level.entry) relationOptions(level);
    if (level.prefix) options.append(el('small', '', '直接显示引用中的字段，不展开关联对象。'));
    search.value = '';
    drawFields();
    fields.scrollTop = 0;
    update();
  }
  search.oninput = drawFields;
  draw();
}
