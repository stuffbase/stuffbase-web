const $ = (id) => document.getElementById(id);

// Default navigation offers a clean query per class, including unrelated roots.
export function navigation(ctx, entries, matches, title) {
  const { model, el, icon, names, navigate, getState, href, closeMenu, home, initial } = ctx;
  entries ??= model.classes.map(({ name }, i) => [
    `class-${i}`, names[name] || name, name, { ...initial(model), class: name },
  ]);
  matches ??= (s, preset) => s.class === preset.class;
  let timer;
  function tell(text) {
    clearTimeout(timer);
    $('feedback').textContent = text;
    $('feedback').hidden = false;
    timer = setTimeout(() => { $('feedback').hidden = true; }, 3200);
  }
  function clear() {
    clearTimeout(timer);
    $('search').value = $('feedback').textContent = '';
    $('clear-search').hidden = $('feedback').hidden = true;
  }
  function go(next) {
    closeMenu();
    navigate(next);
  }

  const links = entries.map(([id, title, glyph, next], index) => {
    const link = el('a', 'rail-link');
    link.id = id;
    link.href = href(next);
    link.append(icon(glyph), el('span', '', title));
    link.onclick = (event) => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      go({ ...next });
    };
    $(index ? 'presets' : 'main-links').append(link);
    return { link, title, preset: next };
  });

  $('search').maxLength = 2 * (model.browse?.maxSearch || 256);
  $('search-form').hidden = !model.browse;
  $('search-form').onsubmit = (event) => {
    event.preventDefault();
    const s = getState() || home(model);
    const search = $('search').value.trim();
    if ([...search].length > model.browse.maxSearch) return tell(`最多搜索 ${model.browse.maxSearch} 个字符`);
    $('search').blur();
    go({ ...s, search: search || undefined, offset: 0 });
  };
  $('search').oninput = () => { $('clear-search').hidden = !$('search').value && !getState()?.search; };
  $('clear-search').onclick = () => {
    $('search').value = '';
    $('clear-search').hidden = true;
    if (getState()?.search) go({ ...getState(), search: undefined, offset: 0 });
  };
  $('search').onsearch = () => { if (!$('search').value && getState()?.search) $('clear-search').click(); };

  for (const layout of ['list', 'grid']) $(layout).onclick = () => {
    const s = getState();
    if ((s.layout || 'list') !== layout) go({ ...s, layout: layout === 'grid' ? 'grid' : undefined });
  };

  function titleFor(s) {
    const match = links.find(({ preset }) => matches(s, preset));
    return match?.title || title?.(s) || names[s.class] || s.class;
  }

  function sync(s, reading) {
    $('search').value = s.search || '';
    $('search').placeholder = `在${names[s.class] || s.class}中搜索`;
    $('clear-search').hidden = !s.search;
    for (const layout of ['list', 'grid'])
      $(layout).setAttribute('aria-pressed', String((s.layout || 'list') === layout));
    for (const { link, preset } of links) {
      if (matches(s, preset)) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    if (!reading) $('heading').textContent = titleFor(s);
  }

  return { sync, clear, tell, titleFor };
}
