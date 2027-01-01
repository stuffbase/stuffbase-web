const $ = (id) => document.getElementById(id);

export function navigation({ model, names, navigate, getState, closeMenu, home }) {
  const form = $('search-form'), input = $('search');
  let timer;
  function tell(text) {
    clearTimeout(timer);
    $('feedback').textContent = text;
    $('feedback').hidden = false;
    timer = setTimeout(() => { $('feedback').hidden = true; }, 3200);
  }
  function clear() {
    clearTimeout(timer);
    input.value = $('feedback').textContent = '';
    form.classList.remove('searched');
    $('feedback').hidden = true;
  }
  function go(next) {
    closeMenu();
    navigate(next);
  }

  input.maxLength = 2 * (model.browse?.maxSearch || 256);
  form.hidden = !model.browse;
  form.onsubmit = (event) => {
    event.preventDefault();
    const s = getState() || home(model);
    const search = input.value.trim();
    if ([...search].length > model.browse.maxSearch) return tell(`最多搜索 ${model.browse.maxSearch} 个字符`);
    input.blur();
    go({ ...s, search: search || undefined, offset: 0 });
  };
  // WebKit's native clear sends a trusted Event but no search event. Text
  // editing (including deleting the last character or IME) sends InputEvent.
  if ('onsearch' in input) input.onsearch = () => { if (!input.value) form.reset(); };
  else input.oninput = event => {
    if (!input.value && event.isTrusted && !(event instanceof InputEvent)) form.reset();
  };
  form.onreset = () => {
    const s = getState();
    if (s?.search) go({ ...s, search: undefined, offset: 0 });
  };

  for (const layout of ['list', 'grid', 'table']) $(layout).onclick = () => {
    const s = getState();
    if (s && (s.layout || 'list') !== layout) go({ ...s, layout: layout === 'list' ? undefined : layout });
  };

  function sync(s) {
    input.value = s.search || '';
    input.placeholder = `在 ${names[s.class] || s.class} 中搜索`;
    form.classList.toggle('searched', !!s.search);
    for (const layout of ['list', 'grid', 'table'])
      $(layout).setAttribute('aria-pressed', String((s.layout || 'list') === layout));
  }

  return { sync, clear, tell };
}
