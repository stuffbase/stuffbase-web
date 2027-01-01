const $ = (id) => document.getElementById(id);

export function navigation({ model, names, navigate, getState, closeMenu, home }) {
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

  for (const layout of ['list', 'grid', 'table']) $(layout).onclick = () => {
    const s = getState();
    if (s && (s.layout || 'list') !== layout) go({ ...s, layout: layout === 'list' ? undefined : layout });
  };

  function sync(s) {
    $('search').value = s.search || '';
    $('search').placeholder = `在 ${names[s.class] || s.class} 中搜索`;
    $('clear-search').hidden = !s.search;
    for (const layout of ['list', 'grid', 'table'])
      $(layout).setAttribute('aria-pressed', String((s.layout || 'list') === layout));
  }

  return { sync, clear, tell };
}
