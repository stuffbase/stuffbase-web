import { mountShell } from './shell.js';
import { contextTabs, openSelect } from './select.js';
import { savedQueries } from './saved.js';
import { createProjection, projectedSummary, sampleFace } from './table.js';
import { fieldLabels, fieldPicker } from './fields.js';
import {
  queryBody,
  validateModel as validateQueryModel,
  initial as initialQuery,
  choose,
  refine,
  hierarchy,
  pageSize,
  parseResponse,
  setFilters,
  setGroups,
  fieldsAt,
  resolveField,
  filterCount,
  validSuffixes,
  memberContexts,
  removeFilter,
  sortKeys,
  groupSortKeys,
  groupSelection,
  setGroupSort,
  setSort,
  openCollection,
} from './state.js';
import { linkedRoute, parseRoute as parse, routeHash as encode, tokenTarget, withToken } from './browse.js';
import { createViews } from './render.js';
import { createPresentation } from './presentation.js';
import { description as describeFilter, numberText as numeral } from './format.js';
import { navigation } from './navigation.js';
import { groupList } from './buckets.js';
import { recordCard, groupCard, recordHeader } from './cards.js';

async function readObject(ctx) {
  const { api, signal, route, model, views, detail } = ctx;
  const [item] = await api('get', [route.id], signal);
  if (signal.aborted) return;
  if (!item || String(item.id) !== route.id || !model.classes.some(c => c.name === item.type && !c.abstract))
    throw Error('没有找到这条记录。');
  const article = views.resolve(item.type, model).detail(item, {}, ctx);
  const preview = ctx.presentation.detail(item,ctx);
  if (preview) article.prepend(preview);
  article.dataset.id = route.id;
  detail.replaceChildren(article);
  await article.relationsReady;
}

// Mount once on the shared HTML shell. All mutable query, history, and
// request state belongs to this instance, not to the imported module.
export function createExplorer(options = {}) {
  const {
    brand = '数据浏览器',
    initial = initialQuery, home = initial, validateModel = validateQueryModel,
    routeHash = encode, parseRoute = parse, readItem = readObject,
  } = options;
  mountShell(brand, options.brandIcon);
  const names = Object.assign(Object.create(null), options.names);
  const words = Object.assign(Object.create(null), options.words);
  let views, presentation;
  const description = (field, filter) => describeFilter(field, filter, views);
  const $ = (id) => document.getElementById(id);
  const operators = {
    eq: '等于',
    contains: '包含',
    prefix: '开头是',
    suffixAny: '后缀为任一',
    gte: '大于等于',
    lte: '小于等于',
    range: '介于',
    missing: '为空',
    present: '有值',
  };
  let label, filterPicker, groupPicker;
  const paths = {
    star:'M12 3l2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9z',
    table:'M3 4h18v16H3zM3 9h18M3 14h18M9 9v11M15 9v11',
    select:'M3 4h18v16H3zM9 4v16M15 4v16',
    list:'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
    grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    theme:'M20.7 14.3A9 9 0 0 1 9.7 3.3a9 9 0 1 0 11 11z',
    sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5m11-11L19 5',
    calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18M7 14h2m3 0h2m-7 3h2',
    tag:'M3 4a1 1 0 0 1 1-1h8l9 9-9 9-9-9zM9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
    link:'M10 13a4.5 4.5 0 0 0 6.5 0l3-3a4.6 4.6 0 0 0-6.5-6.5l-2 2M14 11a4.5 4.5 0 0 0-6.5 0l-3 3a4.6 4.6 0 0 0 6.5 6.5l2-2',
    hash:'M10 3 6 21m12-18-4 18M4 9h17M3 15h17',
    bookmark:'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z',
    flatten:'M4 7V4h16v3M12 4v6m-3-3 3 3 3-3M4 15h16M4 20h16',
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
    filter: 'M3 5h18M6 12h12M9 19h6',
    group: 'M3 7 12 3l9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4',
    sort: 'M7 20V4m-4 4 4-4 4 4m6-4v16m-4-4 4 4 4-4',
    up: 'M12 19V5m-6 6 6-6 6 6',
    down: 'M12 5v14m-6-6 6 6 6-6',
    plus: 'M5 12h14M12 5v14',
    arrow: 'm9 6 6 6-6 6',
    back:'M15 5l-7 7 7 7',
    more:'M5 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2M12 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2M19 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2',
    close: 'm6 6 12 12M18 6 6 18',
    menu: 'M3 5h18M3 12h18M3 19h18',
    refresh: 'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
    object: 'M4 4h16v16H4zM8 9h8m-8 5h5',
    ...options.icons,
  };

  function el(tag, cls = '', text = '') {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    node.textContent = text;
    return node;
  }
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', Object.hasOwn(paths, name) ? paths[name] : paths.object);
    svg.append(path);
    return svg;
  }
  function button(text, action, cls = '') {
    const node = el('button', cls, text);
    node.type = 'button';
    node.onclick = action;
    return node;
  }
  const panels = ['type', 'filter', 'group', 'sort', 'select'];
  if (!options.brandIcon) {
    const mark = el('span','brand-mark');
    mark.append(icon('group'));
    $('sidebar').querySelector('[data-brand]').before(mark);
  }
  for (const id of ['filter','group']) $(id+'-section').querySelector('.rail-label').prepend(icon(id));
  for (const id of [...panels, 'menu', 'refresh', 'close-menu'])
    $(id).append(icon(id === 'close-menu' ? 'back' : id === 'type' ? 'arrow' : ['group','filter'].includes(id) ? 'plus' : id));
  $('more-actions').append(icon('more'));
  $('sort-add').prepend(icon('plus'));
  for (const [id,name] of Object.entries({ grid:'grid', list:'list', table:'table', 'search-go':'search',
    'clear-search':'close', 'prev-item':'arrow', 'next-item':'arrow', 'to-top':'up' }))
    $(id).append(icon(name));
  const dark = matchMedia('(prefers-color-scheme: dark)');
  function setTheme(night) {
    document.documentElement.classList.toggle('night', night);
    $('theme').setAttribute('aria-pressed',String(night));
    $('theme').replaceChildren(icon(night ? 'sun' : 'theme'));
    $('theme').title = night ? '切换到浅色模式' : '切换到深色模式';
  }
  setTheme(dark.matches);
  dark.onchange = () => setTheme(dark.matches);
  $('theme').onclick = () => {
    dark.onchange = null;
    setTheme(!document.documentElement.classList.contains('night'));
  };
  $('to-top').onclick = () => window.scrollTo(0,0);
  window.addEventListener('scroll', () => { $('to-top').hidden = scrollY < innerHeight; }, {passive:true});
  for (const id of ['choice-prev', 'choice-next']) $(id).append(icon('arrow'));

  let model,
    classes,
    state,
    request,
    suggestions;
  const collapsed = new Set();
  let currentHash, workspace, feed, savedQueriesUI;
  let route, migrationNotices = [];
  let page;
  history.scrollRestoration = 'manual';
  let denied = false;
  const selected = () => classes.find((c) => c.name === state.class);
  const fieldFor = (key) => resolveField(state, key, model);
  const currentField = () => fieldFor($('field').value);

  function deny() {
      denied = true;
      workspace?.clear();
      savedQueriesUI?.clear();
      page?.leave();
      feed = null;
      request?.abort();
      panel(null);
      closeMenu();
      $('shell').hidden = true;
      $('connect').hidden = false;
      document.title = `${brand} · 浏览`;
      for (const id of [
        'detail',
        'peer-list',
        'peers-head',
        'detail-notice',
        'notice-bar',
        'result',
        'chips',
        'active-groups',
        'select-editor',
        'member-scopes',
        'member-hint',
        'sort-rows',
        'count',
        'dimension',
        'paginator',
      ])
        $(id).replaceChildren();
      $('notice-bar').hidden = true;
      $('filter-form').reset();
      chosenValue = undefined;
      $('connection-status').textContent = '访问已失效或被拒绝，请重新加载页面。';
      $('retry').hidden = false;
  }

  async function api(action, body, signal) {
    const response = await fetch(`/api/${action}`, {
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
      headers: body ? { 'Content-Type': 'application/json',
        ...(action === 'saved' ? {'X-Stuffbase-Action':'saved'} : {}) } : {},
      signal,
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
    });
    if (response.status === 401 || response.status === 403) {
      deny();
      throw Error($('connection-status').textContent);
    }
    if (action === 'get' && [404, 422].includes(response.status))
      throw Error('找不到这条记录，可能已移除。');
    if (response.status >= 500) throw Error('暂时无法连接资料库，请稍后重试。');
    const result = parseResponse(await response.text());
    if (response.status === 409) throw Error('资料库正忙，请稍后重试。');
    if (action === 'saved' && !response.ok) throw Error('查询保存失败，请核对条件或重新加载。');
    if (response.status === 422) {
      const hint = {
        'too many combinations': '组合数量过多，请先缩小范围或减少分组字段。',
        'filter argument too long': '筛选值过长，请缩短至每个值不超过 65,536 字节（UTF-8）。',
        'invalid choice request': '候选查询已失效，请重新加载页面。',
        'too many sort fields': '排序字段过多，请移除部分排序。',
        'invalid sort': '排序已失效，请清空排序后重新选择。',
        'group value too long': '该字段的值过长，请缩小范围或换一个字段。',
        'too many filters': '筛选条件过多，请移除部分筛选或分组。',
        'invalid DateTime': '请检查日期格式，例如 2025-10 或 2025-10-01。',
        'invalid Token': '精确值不能为空，也不能以空白字符开头或结尾。',
        'invalid range': '区间上限不能小于下限。',
      };
      throw Error(hint[result.error] || '查询未通过校验。请核对字段、条件、分组和排序。');
    }
    if (!response.ok) throw Error(result.error || `请求失败 (${response.status})`);
    return result;
  }

  async function connect() {
    try {
      model = await api('model');
      classes = model?.classes;
      if (
        !Array.isArray(classes) ||
        classes.some(
          (c) =>
            typeof c?.name !== 'string' ||
            !Array.isArray(c.fields) ||
            c.fields.some((f) => typeof f?.key !== 'string' || !Array.isArray(f.ops)),
        )
      )
        throw Error('资料库返回的类别或字段信息不完整，请重新加载页面。');
      const parents = new Map(classes.map((c) => [c.name, c.parent]));
      if (parents.size !== classes.length) throw Error('资料库返回的类别名称重复，请重新加载页面。');
      for (const c of classes) {
        const seen = new Set();
        for (let name = c.name; name != null; name = parents.get(name)) {
          if (!parents.has(name) || seen.has(name))
            throw Error('资料库返回的类别层级无效，请重新加载页面。');
          seen.add(name);
        }
      }
      validateModel(model);
      label = fieldLabels(model, names, words);
      const controls = { $, el, icon, button, names, label, ownerLabel:options.ownerLabel, expandable,
        fieldsAt: prefix => fieldsAt(state, prefix, model), fieldFor,
        groups: () => state.groups, limit:model.limits.groups };
      filterPicker = fieldPicker('field', { ...controls, enter:showFields, pick(f) {
        $('field').value = f.key;
        showCondition();
      } });
      groupPicker = fieldPicker('group', { ...controls,
        enter:(prefix, child) => groupPicker.level(prefix, child), pick:toggleGroup });
      initial(model);
      views = (options.views ?? createViews()).bindModel(model);
      presentation = createPresentation(model,options.renderers);
      page = options.page?.({ model, el, icon, button, api, navigate, deny, remember, enterPage });
      workspace = navigation({ model, names, navigate, closeMenu, home, getState: () => state });
      $('table').hidden = $('select').hidden = !model.select;
      savedQueriesUI = savedQueries({ model, el, button, icon, icons: options.icons, api, navigate, closeMenu,
        onMatch(name) {
          if (!state || route || page?.active || denied) return;
          const type = names[state.class] || state.class;
          $('heading').textContent = name || type;
          $('query-class').hidden = !name || name === type;
          $('query-class').textContent = type;
          document.title = `${brand} · ${$('heading').textContent}`;
        },
        href: s => routeHash(s,null,model), tell:workspace.tell, getState:() => state });
      $('connect').hidden = true;
      $('shell').hidden = false;
      restore();
      window.addEventListener('popstate', restore);
      window.addEventListener('hashchange', restore);
    } catch (error) {
      $('connection-status').textContent = error.message;
      $('retry').hidden = false;
    }
  }
  $('retry').onclick = () => location.reload();
  const narrow = matchMedia('(max-width: 860px)');
  const touch = matchMedia('(pointer: coarse)');
  $('menu').setAttribute('aria-expanded',String(!narrow.matches));
  // Native modal dialogs own their close requests. Only watch the sidebar
  // while it is the foreground layer.
  let watcher;
  function watchDismiss() {
    watcher?.destroy();
    if (!window.CloseWatcher || activePanel || !$('shell').classList.contains('open')) return;
    watcher = new CloseWatcher();
    watcher.onclose = closeMenu;
  }
  const actions = $('view-actions');
  const actionsDialog = $('actions-dialog');
  function viewOptions(open) {
    if (actionsDialog.open === open) return;
    // Keep a regular inline toolbar on desktop, using the same buttons in
    // a modal menu on compact screens.
    if (open) {
      actionsDialog.append(actions);
      actionsDialog.showModal();
    } else {
      actionsDialog.close();
      actionsDialog.before(actions);
    }
    $('more-actions').setAttribute('aria-expanded',String(open));
  }
  $('more-actions').onclick = () => viewOptions(true);
  actions.addEventListener('keydown', e => {
    if (!actionsDialog.open || !['ArrowUp','ArrowDown','Home','End'].includes(e.key)) return;
    e.preventDefault();
    const buttons = [...actions.querySelectorAll('button:enabled:not([hidden])')];
    const index = buttons.indexOf(e.target) + (e.key === 'ArrowUp' ? -1 : 1);
    buttons[e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length-1 : (index+buttons.length)%buttons.length]?.focus();
  });
  actions.addEventListener('click', e => {
    if (actionsDialog.open && e.target.closest('#layouts button')) viewOptions(false);
  });
  function dismiss() {
    if (activePanel) panel(null);
    else if (actionsDialog.open) viewOptions(false);
    else if ($('shell').classList.contains('open')) closeMenu();
    else return false;
    return true;
  }
  $('menu').onclick = () => {
    if (route) return goBack();
    if (!narrow.matches) {
      const folded = $('shell').classList.toggle('folded');
      $('menu').setAttribute('aria-expanded', String(!folded));
      return;
    }
    $('shell').classList.add('open');
    $('menu').setAttribute('aria-expanded', 'true');
    page?.menu?.setAttribute('aria-expanded', 'true');
    $('content').inert = true;
    $('close-menu').focus({preventScroll:true});
    $('rail').scrollTop = 0;
    watchDismiss();
  };
  function closeMenu() {
    if (!$('shell').classList.contains('open')) return;
    if (activePanel) panel(null);
    $('shell').classList.remove('open');
    $('menu').setAttribute('aria-expanded', 'false');
    $('content').inert = false;
    page?.menu?.setAttribute('aria-expanded', 'false');
    (page?.menu || $('menu')).focus({ preventScroll: true });
    watchDismiss();
  }
  narrow.addEventListener('change', () => {
    panel(null);
    if (!narrow.matches) closeMenu();
    if (!route) $('menu').setAttribute('aria-expanded', String(!narrow.matches && !$('shell').classList.contains('folded')));
  });
  $('show-results').onclick = $('close-menu').onclick = $('scrim').onclick = closeMenu;

  function drawTree(focusToggle) {
    let restoreFocus;
    function branch(nodes) {
      const list = el('ul');
      for (const node of nodes) {
        const row = el('li');
        const bar = el('div', 'node');
        const title = names[node.name] || node.name;
        const pick = button(
          '',
          () => {
            panel(null);
            if (page?.active || route || !state || state.class !== node.name) {
              const next = choose(state || initial(model), node, model);
              const removed = Object.keys(state?.select ?? {}).length - Object.keys(next.select ?? {}).length;
              navigate(next, { keepMenu:true });
              if (removed > 0) workspace.tell(Object.keys(next.select ?? {}).length
                ? `已移除 ${removed} 个不兼容的显示字段` : '所选字段不适用于此类型，目前仅显示编号');
            }
            $('type').focus();
          },
          'pick',
        );
        pick.title = title;
        pick.dataset.class = node.name;
        pick.append(icon(node.name), el('span', '', title));
        if (!page?.active && node.name === state?.class) {
          pick.setAttribute('aria-current', 'true');
          bar.classList.add('active');
        }
        row.append(bar);
        if (node.children.length) {
          const closed = collapsed.has(node.name);
          const toggle = button(
            '',
            () => {
              if (closed) collapsed.delete(node.name);
              else collapsed.add(node.name);
              drawTree(node.name);
            },
            'twist',
          );
          toggle.setAttribute('aria-label', `${closed ? '展开' : '收起'}${title}`);
          toggle.setAttribute('aria-expanded', String(!closed));
          if (node.name === focusToggle) restoreFocus = toggle;
          toggle.append(icon('arrow'));
          bar.append(toggle);
          if (!closed) row.append(branch(node.children));
        } else bar.append(el('span', 'spacer'));
        bar.append(pick);
        list.append(row);
      }
      return list;
    }
    $('tree').replaceChildren(branch(hierarchy(classes)));
    restoreFocus?.focus();
  }

  // The URL alone can reopen the record and reconstruct its list query.
  function remember() {
    if (denied || location.hash !== currentHash) return;
    history.replaceState({ ...history.state, y: scrollY,
      loaded: route ? 0 : feed?.loaded || 0,
      pages: Number($('detail').querySelector('[data-pages]')?.dataset.pages || 0) }, '');
  }
  function bindRoute(a, next, item) {
    a.href = routeHash(next, item, model);
    a.onclick = (e) => {
      if (e.button || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      navigate(next, { item });
    };
    return a;
  }
  function anchor(target, cls, text) {
    const a = el('a', cls, text);
    a.dataset.id = target.id;
    return bindRoute(a, state, target);
  }
  function reading(open) {
    $('reader').hidden = $('detail-actions').hidden = !open;
    const leading = $('menu');
    leading.replaceChildren(icon(open ? 'back' : 'menu'));
    leading.setAttribute('aria-label',open ? '后退' : '搜索、已保存的查询与筛选');
    if (open) {
      leading.removeAttribute('aria-controls');
      leading.removeAttribute('aria-expanded');
    } else {
      leading.setAttribute('aria-controls','sidebar');
      leading.setAttribute('aria-expanded',String(narrow.matches ? $('shell').classList.contains('open') : !$('shell').classList.contains('folded')));
    }
    $('context-line').hidden = $('more-actions').hidden = open;
    $('shell').classList.toggle('is-reading',open);
    $('topbar').hidden = false;
    $('group-section').hidden = $('filter-section').hidden = false;
    if (!open) clearPeers();
    $('show-results').textContent = '查看结果';
    if (!state || open) savedQueriesUI.sync(state, open);
    document.querySelector('.actions').hidden = open;
    for (const id of ['panels','summary','result','paginator']) $(id).hidden = open;
    if (open) {
      $('notice-bar').hidden = true;
      $('notice-bar').replaceChildren();
    }
    for (const id of ['detail-notice','detail']) $(id).replaceChildren();
  }
  function leavePage() {
    if (!page?.active) return;
    request?.abort();
    page.leave();
    $('content').querySelector('header').hidden = false;
  }
  function enterPage() {
    if (denied) throw Error('访问已失效');
    request?.abort();
    const ctl = (request = new AbortController());
    currentHash = location.hash;
    route = undefined;
    state = initial(model);
    panel(null);
    closeMenu();
    reading(false);
    $('filter-section').hidden = $('group-section').hidden = true;
    for (const key of ['panels','summary','result','paginator']) $(key).hidden = true;
    for (const key of ['chips','active-groups','result','paginator']) $(key).replaceChildren();
    $('content').querySelector('header').hidden = true;
    $('topbar').hidden = true;
    drawTree();
    return ctl.signal;
  }
  // The query is the destination. The browser history is the only trail.
  function navigate(next, { replace = false, keepPanel = false, keepMenu = false, fromHistory = false, item, notices = [] } = {}) {
    if (denied) return;
    viewOptions(false);
    const hash = routeHash(next, item, model);
    if (!fromHistory && !replace && currentHash === hash) return;
    if (!fromHistory) remember();
    if (location.hash !== hash) {
      const prev = history.state;
      const info = item && !fromHistory
        ? { depth: route ? (prev?.depth || 0) + 1 : 1, fromList: !page?.active && (!route || !!prev?.fromList),
            ...page?.origin(prev) }
        : null;
      const entry = replace && item && route ? { ...prev, y: 0 } : info;
      history[replace ? 'replaceState' : 'pushState'](entry, '', hash);
    }
    const returning = options.continuous && fromHistory && !item && route && !route.via && feed?.hash === routeHash(state,null,model)
      && feed.cursorId && state.offset !== next.offset;
    if (returning && hash === feed.origin) {
      // The reader can step backwards past the first item of a page bookmark.
      next = { ...next, offset:state.offset };
      history.replaceState({ ...history.state, y:0 }, '', routeHash(next,null,model));
    }
    currentHash = location.hash;
    const changed = state?.class !== next.class || !!route || !!page?.active;
    if (item && !route && !state?.select && feed?.loaded > pageSize && !feed.grouped &&
        feed.hash === routeHash(state, null, model)) {
      // Retain only the most recent deep list, detached. Abort removes its
      // object URLs. Never restore it until a fresh, authenticated query passes.
      feed.list = $('result').querySelector('.library-cards');
      feed.at = Math.max(0, feed.ids.indexOf(item.id));
    }
    const layoutOnly = !item && !route && state && state.layout !== next.layout &&
      routeHash({...state,layout:next.layout},null,model) === hash;
    leavePage();
    route = item;
    state = next;
    migrationNotices = notices;
    if (!keepPanel) panel(null);
    if (!keepMenu) closeMenu();
    reading(!!route);
    if (changed || fromHistory) showClass(selected());
    if (route) chips();
    const saved = fromHistory ? history.state : null;
    workspace.sync(state);
    if (!route) savedQueriesUI.sync(state,false);
    const resume = !item && fromHistory && feed?.cursorId && feed.hash === routeHash(state,null,model) ? feed : null;
    const resumeId = resume?.cursorId;
    const restoreCount = options.continuous ? Math.max(saved?.loaded || 0, resume ? resume.start - state.offset + resume.ids.indexOf(resumeId) + 1 : 0) : 0;
    const done = route ? showItem(saved) : query(layoutOnly ? feed?.loaded : restoreCount, fromHistory && feed?.list ? feed : null);
    const expected = currentHash;
    if (fromHistory) done.then(() => {
      if (denied || currentHash !== expected) return;
      window.scrollTo(0, saved?.y || 0);
      if (resumeId) {
        const node = $('result').querySelector(`.record[data-id="${resumeId}"]`);
        if (!node) return;
        const rect = node.getBoundingClientRect();
        if (rect.top < $('topbar').getBoundingClientRect().bottom || rect.bottom > innerHeight) node.scrollIntoView({block:'center'});
      }
    });
    if (!fromHistory && !keepPanel) window.scrollTo(0, 0);
  }
  function goBack() {
    if (history.state?.depth > 1) return history.back();
    if (page?.back()) return;
    if (!options.continuous && feed && feed.origin !== feed.hash && !route.via)
      return navigate(state, {replace:true,fromHistory:true});
    if (history.state?.depth) history.back();
    else navigate(state, {replace:true});
  }
  async function showItem(saved) {
    request?.abort();
    const ctl = (request = new AbortController());
    for (const id of ['result','paginator','count','dimension']) $(id).replaceChildren();
    const detail = $('detail');
    $('heading').textContent = `#${route.id}`;
    document.title = `${brand} · #${route.id}`;
    $('item-position').textContent = '';
    $('prev-item').hidden = $('next-item').hidden = true;
    if (feed?.hash !== routeHash(state,null,model)) clearPeers();
    detail.textContent = '正在读取…';
    if (!route.via && feed?.hash !== routeHash(state,null,model) &&
      ((Number.isSafeInteger(saved?.cursor) && saved.cursor >= state.offset) || wide.matches)) {
      // Refresh has no in-memory feed. Rebuild only the containing page and
      // check its ID at the old rank rather than trusting a stale index.
      try {
        const start = Number.isSafeInteger(saved?.cursor) && saved.cursor >= state.offset
          ? Math.floor(saved.cursor / pageSize) * pageSize : state.offset;
        const data = await fetchPage(state,start,ctl.signal);
        if (ctl.signal.aborted) return;
        if (!data.grouped && data.items.some(item=>String(item.id) === route.id)) {
          const hash = routeHash(state,null,model);
          feed = { hash, origin:hash, start, total:data.total, metadata:new Set(),
            ids:data.items.map((row) => String(row.id)), peers:pageEntries(data.items), loaded:0 };
          for (const row of data.items) options.track?.(feed.metadata,row,data);
        }
      } catch { if (ctl.signal.aborted) return; }
    }
    readerNav();
    try {
      await readItem({ ...cardContext(), route, api, navigate, deny,
        metadata: feed?.hash === routeHash(state,null,model) ? feed.metadata : undefined,
        turn: (dir) => $(dir < 0 ? 'prev-item' : 'next-item').click(),
        signal: ctl.signal, detail, notice: $('detail-notice'), restorePages: saved?.pages,
        restoreRelations: route.relations,
        rememberRelations: () => {
          if (ctl.signal.aborted || !route || location.hash !== currentHash) return;
          const relations = [...detail.querySelectorAll('.schema-relations details[open][data-key]')]
            .map(n => [n.dataset.key, { offset:n.dataset.offset, preview:n.dataset.preview,
              explicitPreview:n.dataset.explicitPreview, order:n.dataset.order }]);
          route = { ...route, relations };
          currentHash = routeHash(state,route,model);
          history.replaceState({ ...history.state, y:scrollY }, '', currentHash);
        },
        heading(title) {
          if (options.readItem && !ctl.signal.aborted) $('heading').textContent = title;
        } });
      if (!ctl.signal.aborted && !saved && document.activeElement === document.body) $('menu').focus({ preventScroll:true });
    } catch (error) {
      if (ctl.signal.aborted) return;
      const failure = el('div', 'empty error', error.message);
      failure.setAttribute('role','alert');
      failure.append(button('重试', () => showItem(), 'link'));
      detail.replaceChildren(failure);
    }
  }
  function restore() {
    if (denied || location.hash === currentHash) return;
    try {
      if (page?.restore(location.hash)) return;
      const next = location.hash ? parseRoute(location.hash, model) : { state: home(model) };
      navigate(next.state, { replace: true, fromHistory: true, item: next.route });
    } catch {
      const migrated = options.migrateRoute?.(location.hash, model);
      if (migrated) {
        navigate(migrated.state, {
          replace: true,
          fromHistory: true,
          item: migrated.route,
          notices: migrated.notices,
        });
        return;
      }
      currentHash = location.hash;
      request?.abort();
      leavePage();
      panel(null);
      closeMenu();
      state = undefined;
      route = undefined;
      reading(false);
      $('filter-section').hidden = $('group-section').hidden = true;
      syncControls();
      $('heading').textContent = '链接无效';
      for (const id of ['tree', 'chips', 'active-groups', 'result', 'dimension', 'paginator']) $(id).replaceChildren();
      for (const id of [...panels, 'refresh']) $(id).disabled = true;
      $('count').textContent = '无法恢复地址中的类型、筛选、分组、显示字段、排序或详情。';
      $('result').append(button('返回记录', () => navigate(home(model)), 'link'));
    }
  }
  function showClass(target) {
    document.title = `${brand} · 浏览`;
    $('type-name').textContent = $('heading').textContent = names[target.name] || target.name;
    $('type').disabled = false;
    let ancestor = target.parent;
    while (ancestor) {
      collapsed.delete(ancestor);
      ancestor = classes.find((c) => c.name === ancestor)?.parent;
    }
    drawTree();
    filterFields('');
    $('refresh').disabled = false;
    $('select').disabled = !model.select;
    $('group').disabled = !target.fields.some((f) => f.groupable || expandable(f));
  }

  // A trailing separator is a navigation action, never a query field. Only the
  // current level is requested from the model, even for self-referential links.
  const parentPath = (key) => key.split('>').slice(0, -1).join('>');
  const expandable = (f) => f.target && f.key.split('>').length <= model.limits.depth;
  const dual = () => model.groupProjection === true && state.groups.length > 0;
  const editingCollection = () => dual() && groupOrder;
  const canExpandSort = () => (!state.groups.length || dual()) && selected().fields.some((f) => expandable(f) && !f.many);
  let groupOrder = false;
  function pathOptions(prefix, accept, sorting = false) {
    const fields = fieldsAt(state, prefix, model);
    const options = [], counts = new Map();
    for (const f of fields.filter(accept)) {
      if (!sorting || !f.reverse) options.push(fieldOption(f.key));
      else {
        const { field, declared } = f.reverse;
        if (!counts.has(field)) {
          const group = el('optgroup');
          group.label = `反向数量 · ${names[declared] || declared}.${label(field)}`;
          counts.set(field, group);
          options.push(group);
        }
        counts.get(field).append(fieldOption(f.key));
      }
    }
    if (prefix) {
      const parent = parentPath(prefix);
      options.push(new Option('↩ 返回根字段', '>'));
      if (parent) options.push(new Option(`↩ 返回 ${label(parent)}`, parent + '>'));
    }
    const deeper = el('optgroup');
    deeper.label = '展开引用字段';
    for (const f of fields) {
      if (!expandable(f) || (sorting && f.many)) continue;
      deeper.append(new Option(`查看 ${label(f.key)} › ${names[f.target] || f.target}`, f.key + '>'));
    }
    if (deeper.children.length) options.push(deeper);
    return options;
  }
  function filterFields(prefix, value) {
    $('field').replaceChildren(...pathOptions(prefix, (f) => f.ops.length));
    if (value) $('field').value = value;
    configureField();
  }

  function toggleGroup(f) {
    const active = state.groups.includes(f.key);
    const groups = active ? state.groups.filter(k => k !== f.key) : [...state.groups, f.key];
    // Keep direct fields in model order, recursive paths in stable key order.
    const root = selected().fields.map(item => item.key);
    const rank = key => key.includes('>') ? root.length : root.indexOf(key);
    groups.sort((a,b) => fieldFor(a).continuous - fieldFor(b).continuous ||
      rank(a) - rank(b) || a.localeCompare(b, 'en'));
    navigate(setGroups(state, groups, model), { keepPanel:true, keepMenu:true });
    const buttons = [...$('group-fields').querySelectorAll('button:enabled')];
    (buttons.find(b => b.value === f.key) ?? buttons[0] ?? $('group-search')).focus();
  }
  const fieldIcon = field => ({ DateTime:'calendar', Link:'link', UInt:'hash', Token:'tag' })[field?.kind] || 'object';
  function drawActiveGroups() {
    const box = $('active-groups');
    box.replaceChildren();
    const axes = state?.groups ?? [];
    for (const key of axes) {
      const chip = button('', () => navigate(setGroups(state, state.groups.filter((k) => k !== key), model), { keepMenu: true }), 'chip group-chip');
      chip.title = `移除分组：${label(key)}`;
      chip.setAttribute('aria-label', `移除分组：${label(key)}`);
      chip.append(icon(fieldIcon(fieldFor(key))),el('span', '', label(key)), icon('close'));
      box.append(chip);
    }
  }
  function syncControls() {
    const axes = state?.groups ?? [];
    const fCount = state ? filterCount(state.filters) : 0;
    $('ungroup').hidden = !axes.length;
    $('ungroup').disabled = !axes.length;
    if (!$('sort-panel').open) $('sort-rows').replaceChildren();
    drawActiveGroups();
    if (!state) return;
    syncShape();
    $('filter').disabled = !selected().fields.some(f => f.ops.length || expandable(f)) || fCount >= model.limits.filters;
    $('sort').disabled = !dual() && !sortKeys(state, model).length && !canExpandSort();
    if ($('sort-panel').open) drawSort();
    if ($('group-panel').open) groupPicker.draw();
  }
  function syncShape() {
    const collection = dual() && !!feed?.grouped;
    const rules = collection ? state.groupSort ?? [] : state.sort;
    $('sort').classList.toggle('used',rules.length > 0);
    $('sort').title = rules.map(({field,dir}) => `${label(field)} ${dir === 'desc' ? '↓' : '↑'}`).join('，') || '排序';
    const select = collection ? groupSelection(state, model) : state.select;
    const selectedKeys = Object.values(select ?? {}).map(entry => label(entry.field ?? entry));
    $('select').classList.toggle('used', selectedKeys.length > 0);
    $('select').title = `显示字段：${selectedKeys.join('、') || (collection ? '仅分组序号' : '仅类型和 ID')}`;
  }
  $('ungroup').onclick = () => {
    navigate(setGroups(state, [], model), { keepPanel: true, keepMenu: true });
    $('group-fields').querySelector('button:not(:disabled)')?.focus();
  };

  function fieldOption(key) {
    return new Option(label(key), key);
  }
  function focusSort(index = 0, control = 'field') {
    const row = $('sort-rows').children[index];
    const target = row?.querySelector(`.sort-${control}:enabled`) ?? row?.querySelector('.sort-field');
    (target ?? $('sort-add')).focus();
  }
  function changeSort(sort, index, control) {
    const update = editingCollection() ? setGroupSort : setSort;
    navigate(update(state, sort, model), { keepPanel: true });
    focusSort(index, control);
  }
  function drawSort(draft = false) {
    const grouped = dual() ? groupOrder : state.groups.length > 0;
    const sort = editingCollection() ? state.groupSort ?? [] : state.sort;
    const keys = grouped ? groupSortKeys(state,model) : sortKeys(state, model);
    const available = keys.filter((key) => !sort.some((rule) => rule.field === key));
    $('sort-heading').textContent = dual() ? '排序' : grouped ? '分组排序' : '记录排序';
    $('sort-hint').textContent = `从上到下依次比较，缺失值排在最后。最多 ${model.limits.sort} 项。`;
    $('unsort').disabled = !sort.length;
    $('sort-add').disabled =
      draft || (!available.length && (grouped || !canExpandSort())) || sort.length >= model.limits.sort;
    $('sort-add').onclick = () => {
      if (available.length) changeSort([...sort, { field: available[0], dir: 'asc' }], sort.length);
      else {
        drawSort(true);
        focusSort(sort.length);
      }
    };
    $('sort-rows').replaceChildren();
    const rows = draft ? [...sort, { field: '', dir: 'asc' }] : sort;
    rows.forEach((rule, i) => {
      const row = el('div', 'sort-row');
      row.append(el('span', 'priority', String(i + 1)));
      function select(key, title, options) {
        const picker = el('select', 'sort-' + key);
        picker.setAttribute('aria-label', `第 ${i + 1} 项${title}`);
        picker.append(...options);
        picker.value = rule[key];
        picker.onchange = () => {
          if (key === 'field' && picker.value.endsWith('>')) {
            showLevel(picker.value.slice(0, -1));
            return;
          }
          changeSort((rule.field ? sort : rows).with(i, { ...rule, [key]: picker.value }), i, key);
        };
        row.append(picker);
        return picker;
      }
      const options = keys.filter((k) => k === rule.field || available.includes(k));
      const picker = select('field', '排序字段', options.map(fieldOption));
      function showLevel(prefix) {
        const choices = pathOptions(
          prefix,
          (f) => f.sortable && !sort.some((s, j) => j !== i && s.field === f.key),
          true,
        );
        picker.replaceChildren(...choices);
        if (!rule.field || parentPath(rule.field) !== prefix) {
          const here = prefix ? label(prefix) : '根字段';
          const prompt = new Option(`${here} › 请选择字段`, '');
          prompt.disabled = true;
          picker.prepend(prompt);
          picker.value = '';
        } else picker.value = rule.field;
        picker.title = rule.field
          ? `当前排序：${label(rule.field)}`
          : '请选择排序字段';
      }
      if (!grouped) showLevel(parentPath(rule.field));
      const dir = select('dir', '排序方向', [new Option('升序', 'asc'), new Option('降序', 'desc')]);
      dir.disabled = !rule.field;
      const controls = el('div', 'sort-controls');
      function action(name, title, iconName, onClick, disabled = false) {
        const btn = button('', onClick, `icon-only sort-${name}`);
        btn.title = title;
        btn.setAttribute('aria-label', `${title}第 ${i + 1} 项排序`);
        btn.disabled = disabled;
        btn.append(icon(iconName));
        controls.append(btn);
      }
      function move(to, control) {
        changeSort(sort.with(i, sort[to]).with(to, rule), to, control);
      }
      action('up', '上移', 'up', () => move(i - 1, 'up'), !i || !rule.field);
      action('down', '下移', 'down', () => move(i + 1, 'down'), i >= sort.length - 1);
      action('remove', '删除', 'close', () => {
        if (!rule.field) {
          drawSort();
          $('sort-add').focus();
          return;
        }
        const next = sort.toSpliced(i, 1);
        changeSort(next, Math.min(i, next.length - 1));
      });
      row.append(controls);
      $('sort-rows').append(row);
    });
  }
  $('unsort').onclick = () => changeSort([]);

  let activePanel, editing;
  $('type-search').oninput = () => {
    const term = $('type-search').value.trim().toLowerCase();
    if (term) collapsed.clear();
    drawTree();
    for (const row of [...$('tree').querySelectorAll('li')].reverse())
      row.hidden = !row.textContent.toLowerCase().includes(term);
  };
  function showFields(prefix = '', preferred) {
    resetChoices();
    $('field-picker').hidden = false;
    $('condition').hidden = $('field-back').hidden = true;
    $('filter-caption').textContent = '添加筛选';
    $('field').replaceChildren(...pathOptions(prefix, f => f.ops.length));
    filterPicker.level(prefix, preferred);
  }
  $('field-back').onclick = () => showFields(parentPath($('field').value), $('field').value);
  function showCondition() {
    $('condition').hidden = false;
    $('field-picker').hidden = true;
    $('field-back').hidden = !!editing;
    $('filter-caption').textContent = label($('field').value);
    $('apply-filter').textContent = editing ? '更新筛选' : '添加筛选';
    configureField();
    if (touch.matches) {
      $('filter-form').focus({preventScroll:true});
      $('filter-panel').scrollTop = 0;
    } else ($('choice-panel').hidden ? $('operator') : $('choice-search')).focus();
  }
  function panel(id, memberPath, edit) {
    viewOptions(false);
    if (activePanel) {
      $(activePanel + '-panel').close();
      $(activePanel).setAttribute('aria-expanded', 'false');
      $('shell').append($('feedback'));
    }
    activePanel = id;
    watchDismiss();
    editing = edit;
    preferredMember = memberPath;
    resetChoices();
    $('member-scopes').replaceChildren();
    $('member-hint').replaceChildren();
    if (!id) return;
    const sheet = $(id + '-panel');
    $(id).setAttribute('aria-expanded', 'true');
    $('feedback').hidden = true;
    if (narrow.matches) {
      // Validation messages outside a modal would be covered and inert.
      sheet.append($('feedback'));
      sheet.showModal();
    } else sheet.show();
    if (id === 'filter') {
      if (edit) {
        const { filter:f } = edit;
        filterFields(parentPath(f.field), f.field);
        showCondition();
        chosenValue = f.value;
        $('value').value = f.value ?? '';
        $('end').value = f.end ?? '';
        if (currentField().kind === 'Bool') $('bool').value = String(f.value);
      } else if (memberPath) showCondition();
      else showFields();
    } else if (id === 'group') {
      groupPicker.level('');
    } else if (id === 'type') {
      $('type-search').value = '';
      drawTree();
      if (!touch.matches) $('type-search').focus();
    } else if (id === 'sort') {
      groupOrder = dual() && (feed?.grouped ?? true);
      $('sort-tabs').replaceChildren(...(dual() ? [contextTabs({el,button,grouped:groupOrder,switchTo(group) {
        groupOrder = group;
        drawSort();
      }})] : []));
      drawSort();
      focusSort();
    } else if (id === 'select') {
      const close = () => dismiss();
      openSelect({ container:$('select-editor'), state, model, el, button, icon, label, names, close, presentation,
        grouped:dual() && (feed?.grouped ?? true),
        apply(select, groupSelect, binding) {
          close();
          const next = { ...state, select, offset:0 };
          if (binding) next.presentation = binding;
          else delete next.presentation;
          if (groupSelect === undefined) delete next.groupSelect;
          else next.groupSelect = groupSelect;
          navigate(next);
        } });
      if (!touch.matches) $('select-editor').querySelector('input[type=search]')?.focus();
    }
    sheet.scrollTop = 0;
  }
  for (const name of panels) {
    $(name).onclick = () => panel(activePanel === name ? null : name);
    const close = button('', dismiss, 'icon-only');
    close.setAttribute('aria-label', '关闭面板');
    close.append(icon('close'));
    $(name + '-panel').querySelector('.editor-head').append(close);
  }
  for (const dialog of [actionsDialog, ...panels.map(name => $(name + '-panel'))]) {
    dialog.oncancel = e => {
      e.preventDefault();
      dismiss();
    };
    // closedby="any" can dismiss on pointerup before the synthetic touch
    // click, activating an underlying record. Keep ::backdrop until click.
    dialog.onclick = e => {
      if (e.target !== dialog || !dialog.matches(':modal')) return;
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX >= r.right || e.clientY < r.top || e.clientY >= r.bottom) dismiss();
    };
  }
  document.addEventListener('pointerdown', e => {
    if (!narrow.matches && activePanel && !$(activePanel + '-panel').contains(e.target) && !$(activePanel).contains(e.target)) panel(null);
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    // A search input otherwise consumes Escape to clear text before cancel.
    if (document.querySelector('dialog:modal') && !e.target.matches('.flyout input[type=search]')) return;
    if (dismiss()) e.preventDefault();
  });

  function configureField() {
    const f = currentField();
    if (!f) return;
    $('field').title = label(f.key);
    const units = options.units?.(f) || {};
    $('unit').replaceChildren(...Object.keys(units).map(name => new Option(name, name)));
    $('operator').replaceChildren(...f.ops.map((op) => new Option(operators[op] || op, op)));
    if (editing) $('operator').value = editing.filter.op;
    else if (f.kind === 'Token' && f.ops.includes('eq')) $('operator').value = 'eq';
    else if (f.ops.includes('prefix')) $('operator').value = 'prefix';
    chosenValue = undefined;
    $('bool').value = 'true';
    for (const id of ['value', 'end']) {
      $(id).value = '';
      $(id).inputMode = ['UInt', 'Link'].includes(f.kind) ? 'numeric' : 'text';
    }
    configureOperator();
  }
  function configureOperator() {
    const op = $('operator').value;
    const { kind, choices } = currentField();
    if ($('filter-panel').open) configureMembers();
    const needsValue = !['missing', 'present'].includes(op);
    $('bool-row').hidden = !needsValue || kind !== 'Bool';
    $('bool').disabled = $('bool-row').hidden;
    $('value-row').hidden = !needsValue || kind === 'Bool';
    $('value-label').textContent = op === 'suffixAny' ? '后缀（半角逗号分隔，区分大小写）'
      : choices && op === 'eq' ? '精确值' : op === 'range' ? '下限' : '值';
    $('unit-row').hidden = !needsValue || op === 'suffixAny' || !$('unit').options.length;
    $('value').disabled = $('value-row').hidden;
    $('end-row').hidden = op !== 'range';
    $('end').disabled = $('end-row').hidden;
    $('end').required = op === 'range';
    for (const id of ['value', 'end']) {
      const field = $(id);
      field.placeholder = op === 'suffixAny' ? '.abc,.xyz'
        : { DateTime: '如 2024-03', Link: '对象 ID', UInt: '非负整数' }[kind] || '输入条件值';
      const rule = { UInt: '[0-9]+', Link: '0*[1-9][0-9]*' }[kind];
      if (rule) field.pattern = rule;
      else field.removeAttribute('pattern');
      field.title = field.placeholder;
    }
    resetChoices();
    $('choice-panel').hidden = !choices || op !== 'eq';
    $('manual').hidden = $('choice-panel').hidden;
    $('condition').classList.toggle('choosing', !$('choice-panel').hidden);
    $('choice-search').placeholder = kind === 'Link' ? '搜索名称或编号…' : '搜索候选…';
    if (activePanel === 'filter' && !$('condition').hidden && !$('choice-panel').hidden) searchChoices();
  }

  let context, preferredMember;
  function memberName(siblings, index) {
    const key = siblings[index].field;
    const number = siblings.slice(0, index + 1).filter((f) => f.member && f.field === key).length;
    return `${label(key.split('>').at(-1))} ${number}`;
  }
  function configureMembers() {
    const f = currentField();
    const op = $('operator').value;
    const contexts = memberContexts(state, f.key, model, op);
    // Keep the chosen ancestors even when switching to another child collection.
    // An explicit new member pins its collection key instead of an existing index.
    let compatible = contexts;
    for (const [i, choice] of (preferredMember ?? []).entries()) {
      const matches = compatible.filter(({ path, scopes }) =>
        typeof choice === 'string' ? scopes[i] === choice && path.length === i : path[i] === choice,
      );
      if (!matches.length) break;
      compatible = matches;
    }
    context = compatible[0];
    const { scopes, path } = context;
    const holder = $('member-scopes');
    holder.replaceChildren();
    let siblings = state.filters;
    for (const [depth, key] of scopes.entries()) {
      const picker = el('select');
      picker.dataset.field = key;
      const ancestors = path.slice(0, depth);
      const available = new Set(contexts
        .filter((c) => ancestors.every((p, j) => c.path[j] === p))
        .map((c) => c.path[depth]));
      siblings.forEach((_, i) => {
        if (available.has(i))
          picker.append(new Option(`同一成员 · ${memberName(siblings, i)}`, String(i)));
      });
      if (!picker.options.length) break;
      picker.append(new Option('另开独立成员', 'new'));
      picker.value = String(path[depth] ?? 'new');
      picker.onchange = () => {
        preferredMember = [...ancestors, picker.value === 'new' ? key : Number(picker.value)];
        configureOperator();
        holder.querySelectorAll('select')[depth].focus();
      };
      const row = el('label', '', label(key.split('>').at(-1)));
      row.append(picker);
      holder.append(row);
      if (path[depth] == null) break;
      siblings = siblings[path[depth]].member;
    }
    let hint = '';
    if (scopes.length) {
      if (path.length === scopes.length) hint = '与所选成员的条件同时满足。';
      else if (path.length) hint = '在所选成员内另找匹配项。';
      else if (holder.childElementCount) hint = '独立匹配，不要求与其他条件命中同一成员。';
      if (f.nullable && op === 'missing') hint += '仅匹配已有成员的空值；空集合请筛选数量等于 0。';
    } else if (f.many && ['missing', 'present'].includes(op)) {
      hint = '独立判断整条路径是否有成员，不限定同一成员。';
    }
    $('member-hint').textContent = hint;
  }
  const choiceLimit = 8;
  let choiceTimer, chosenValue;
  function resetChoices() {
    clearTimeout(choiceTimer);
    suggestions?.abort();
    $('choices').replaceChildren();
    $('choice-search').value = '';
    $('choice-status').textContent = '';
    $('choice-pages').hidden = true;
  }
  function searchChoices() {
    clearTimeout(choiceTimer);
    suggestions?.abort();
    $('choices').replaceChildren();
    $('choice-pages').hidden = true;
    $('choice-status').textContent = '正在查找…';
    choiceTimer = setTimeout(() => loadChoices(0), 200);
  }
  async function loadChoices(offset) {
    if (denied || !$('filter-panel').open || $('choice-panel').hidden) return;
    clearTimeout(choiceTimer);
    suggestions?.abort();
    const ctl = (suggestions = new AbortController());
    const choices = { field: $('field').value, search: $('choice-search').value };
    const within = context.within.filter(f => f !== editing?.filter);
    if (within.length) choices.within = within;
    const body = queryBody(editing ? removeFilter(state, editing.path) : state, {choices,limit:choiceLimit,offset});
    const status = $('choice-status');
    const prev = $('choice-prev');
    const next = $('choice-next');
    status.textContent = '正在查找…';
    try {
      const reply = await api('query', body, ctl.signal);
      if (ctl.signal.aborted) return;
      if (offset && !reply.choices.length) return loadChoices(0);
      const isLink = currentField().kind === 'Link';
      const items = reply.choices.map(({ value, label, count }) => {
        const item = button('', () => {
          // A single-line input strips CR/LF. Keep the original token until the user edits it.
          chosenValue = value;
          $('value').value = /[\r\n]/.test(value) ? JSON.stringify(value) : value;
          $('filter-form').requestSubmit();
        }, 'choice');
        item.value = value;
        const shown = views.format(currentField(), { op:'eq', value:label }) ?? label;
        const title = /[\r\n]/.test(shown) ? JSON.stringify(shown) : shown;
        item.title = title;
        item.setAttribute('aria-label', `${title}，${numeral(count)} 条记录`);
        // Keep the ID readable even when a long name must be abbreviated.
        const id = `#${value}`;
        if (isLink && label.endsWith(id)) {
          const name = label.slice(0, -id.length).replace(/ · $/, '');
          if (name) item.append(el('span', 'choice-name', name));
          item.append(el('span', 'choice-id', id));
        } else item.append(el('span', 'choice-name', title));
        item.append(el('span', 'number', `${numeral(count)} 条`));
        return item;
      });
      $('choices').replaceChildren(...items);
      const paged = offset > 0 || reply.more;
      status.textContent = !items.length
        ? '没有匹配的候选'
        : paged ? `第 ${1 + offset / choiceLimit} 页` : '点选即可筛选';
      $('choice-pages').hidden = !paged;
      const focused = document.activeElement;
      prev.disabled = !offset;
      next.disabled = !reply.more;
      prev.onclick = () => loadChoices(offset - choiceLimit);
      next.onclick = () => loadChoices(offset + choiceLimit);
      if (focused === prev && prev.disabled) next.focus();
      if (focused === next && next.disabled) prev.focus();
    } catch {
      if (ctl.signal.aborted) return;
      $('choices').replaceChildren();
      $('choice-pages').hidden = true;
      status.textContent = '候选加载失败，可直接填写精确值。';
      status.append(button('重试', () => loadChoices(offset), 'link'));
    }
  }
  $('manual').onclick = () => {
    $('condition').classList.remove('choosing');
    $('manual').hidden = true;
    $('value').focus();
  };
  $('choice-search').oninput = searchChoices;
  $('choice-search').onkeydown = (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    loadChoices(0);
  };
  $('value').oninput = () => { chosenValue = undefined; };
  $('field').onchange = () => {
    const key = $('field').value;
    if (key.endsWith('>')) showFields(key.slice(0, -1));
    else showCondition();
  };
  $('operator').onchange = configureOperator;
  $('filter-form').onsubmit = (event) => {
    event.preventDefault();
    if (!$('field-picker').hidden) return;
    const f = { field: $('field').value, op: $('operator').value };
    if (!$('value-row').hidden) f.value = chosenValue ?? $('value').value;
    if (!$('bool-row').hidden) f.value = $('bool').value;
    if (f.op === 'range') f.end = $('end').value;
    if (f.op === 'suffixAny' && !validSuffixes(f.value)) {
      $('value').focus();
      return workspace.tell('请用半角逗号分隔 1–16 个不重复的非空后缀，每项最多 128 字节（UTF-8），不能有控制字符或首尾空白。');
    }
    if (!$('unit-row').hidden) {
      const scale = BigInt(options.units(currentField())[$('unit').value]);
      for (const key of ['value', 'end']) if (f[key] != null) f[key] = String(BigInt(f[key]) * scale);
    }
    let next;
    try {
      if (!editing) next = refine(state, f, model, context.path);
      else {
        // Replace the leaf in place; never merge independent member blocks.
        const path = editing.path;
        const parent = path.slice(0, -1);
        if (parent.length !== context.path.length || parent.some((n,i) => n !== context.path[i])) {
          const base = removeFilter(state, path);
          // Deleting the final leaf can prune its ancestors. Only follow
          // shared ancestors while they survive, then match by identity.
          let before = state.filters, after = base.filters;
          let shared = true;
          const destination = context.path.map((i, depth) => {
            shared = shared && i === parent[depth];
            if (shared && before.length !== after.length) throw Error('成员已移除');
            const index = shared ? i : after.indexOf(before[i]);
            if (!after[index]?.member) throw Error('成员已移除');
            before = before[i].member;
            after = after[index].member;
            return index;
          });
          next = refine(base, f, model, destination);
        } else {
          const filters = structuredClone(state.filters);
          let siblings = filters;
          for (const i of parent) siblings = siblings[i].member;
          siblings[path.at(-1)] = f;
          next = setFilters(state, filters);
          parseRoute(routeHash(next,null,model),model);
        }
      }
    } catch { return workspace.tell('请检查条件值和成员范围。'); }
    panel(null);
    configureField();
    navigate(next, { keepMenu: true });
    ($('filter').disabled ? $('chips').querySelector('.edit') : $('filter')).focus();
  };
  function clearFilters() {
    navigate(setFilters(state, []), { keepMenu: true });
  }
  $('unfilter').onclick = clearFilters;
  function chips() {
    const holder = $('chips');
    holder.replaceChildren();
    syncControls();
    const count = filterCount(state.filters);
    $('menu').classList.toggle('has-filters',count > 0);
    if (!route) $('menu').setAttribute('aria-label',`搜索、已保存的查询与筛选${count ? `，当前 ${count} 项筛选` : ''}`);
    $('unfilter').hidden = !count;
    $('unfilter').disabled = !count;
    function draw(parent, siblings, prefix, ancestors) {
      siblings.forEach((f, i) => {
        const path = [...prefix, i];
        function remove() {
          navigate(removeFilter(state, path), { keepMenu: true });
          $('filter').focus();
        }
        if (f.member) {
          const block = el('div', 'member');
          block.dataset.field = f.field;
          const name = memberName(siblings, i);
          const trail = [...ancestors, name];
          block.setAttribute('role', 'group');
          block.setAttribute('aria-label', `同一${trail.join(' › ')}`);
          const head = el('div', 'member-head');
          head.append(el('strong', '', `同一${name}`));
          head.title = label(f.field);
          let leaf = f;
          while (leaf.member) leaf = leaf.member[0];
          const add = button('', () => {
            filterFields(parentPath(leaf.field), leaf.field);
            panel('filter', path);
          }, 'icon-only');
          add.append(icon('plus'));
          add.title = `继续筛选：${trail.join(' › ')}`;
          add.setAttribute('aria-label', add.title);
          add.disabled = $('filter').disabled;
          add.hidden = !memberContexts(state, leaf.field, model).some((c) =>
            path.every((index, depth) => c.path[depth] === index),
          );
          const clear = button('', remove, 'icon-only');
          clear.title = `移除整块：${trail.join(' › ')}`;
          clear.setAttribute('aria-label', clear.title);
          clear.append(icon('close'));
          head.append(add, clear);
          block.append(head);
          draw(block, f.member, path, trail);
          parent.append(block);
          return;
        }
        const field = fieldFor(f.field);
        const value = description(field,f);
        const desc = [operators[f.op], value]
          .filter(Boolean)
          .join(' ');
        const text = `${label(f.field)} · ${desc}`;
        const chip = el('div', 'chip');
        chip.title = [text, [f.value, f.end].filter(x => x != null).join(' – ')].filter(Boolean).join('\n');
        const edit = button('', () => panel('filter', path.slice(0,-1), { path, filter:f }), 'edit');
        const copy = el('span','filter-copy');
        copy.append(el('span','filter-key',`${label(f.field)} · ${operators[f.op]}`));
        if (value) copy.append(el('span','filter-value',value));
        edit.append(icon(fieldIcon(field)),copy);
        edit.setAttribute('aria-label', `编辑筛选：${text}`);
        const del = button('', remove, 'remove');
        del.setAttribute('aria-label', '移除筛选：' + [...ancestors, text].join(' › '));
        del.append(icon('close'));
        chip.append(edit, del);
        parent.append(chip);
      });
    }
    draw(holder, state.filters, [], []);
  }

  function renderNotices() {
    const bar = $('notice-bar');
    bar.replaceChildren();
    const parts = [];
    for (const text of migrationNotices) {
      const item = el('div', 'notice-item');
      item.append(el('span', '', text));
      const close = button('', () => {
        migrationNotices = migrationNotices.filter((m) => m !== text);
        renderNotices();
      }, 'icon-only');
      close.setAttribute('aria-label', '关闭提示');
      close.append(icon('close'));
      item.append(close);
      parts.push(item);
    }
    bar.hidden = !parts.length;
    if (parts.length) bar.append(...parts);
  }

  // Only keep short display strings from the explicitly projected page. Never
  // fetch extra objects, inspect detail data or persist row text in history.
  function pageEntries(items) {
    const summary = projectedSummary(cardContext(),3);
    return items.map(item => {
      const id = String(item.id);
      const title = `${names[item.type] || item.type} #${id}`;
      return {id,title,values:summary(item)};
    });
  }
  const wide = matchMedia('(min-width: 1180px)');
  let visiblePeers;
  function clearPeers() {
    visiblePeers = undefined;
    $('peers').hidden = true;
    $('peer-list').replaceChildren();
    $('shell').classList.remove('has-peers');
  }
  function syncPeers() {
    if (denied || !route || !wide.matches || !feed?.peers?.length ||
        feed.hash !== routeHash(state,null,model) || !feed.cursorId) return clearPeers();
    const list = $('peer-list');
    if (visiblePeers !== feed.peers) {
      visiblePeers = feed.peers;
      $('peers-head').textContent = `${names[state.class] || state.class} · ${numeral(feed.total)} 条`;
      list.replaceChildren(...visiblePeers.map(({id,title,values}) => {
        const a = anchor({id},'peer','');
        a.append(el('span','peer-title',values[0] || title));
        if (values.length) a.append(el('span','peer-id',title));
        if (values.length > 1) a.append(el('span','peer-copy',values.slice(1).join(' · ')));
        a.onclick = event => {
          if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
          event.preventDefault();
          // Like previous/next, switching siblings should not make a long
          // history trail. A followed link still has its own Back destination.
          if (id !== route.id || route.via) navigate(state,{item:{id},replace:true});
        };
        return a;
      }));
    }
    $('peers').hidden = false;
    $('shell').classList.add('has-peers');
    for (const a of list.children) {
      if (a.dataset.id !== feed.cursorId) a.removeAttribute('aria-current');
      else {
        a.setAttribute('aria-current',route.via ? 'location' : 'page');
        const y = a.offsetTop - list.scrollTop;
        if (y < 0 || y + a.offsetHeight > list.clientHeight)
          list.scrollTop = a.offsetTop - (list.clientHeight - a.offsetHeight)/2;
      }
    }
  }
  wide.addEventListener('change',syncPeers);

  function readerNav() {
    const index = !route.via && feed?.hash === routeHash(state,null,model) ? feed.ids.indexOf(route.id) : -1;
    if (index >= 0) {
      feed.cursorId = route.id;
      history.replaceState({ ...history.state, cursor:feed.start + index },'');
    }
    syncPeers();
    $('item-position').textContent = index < 0 ? '' : `${numeral(feed.start + index + 1)} / ${numeral(feed.total)}`;
    for (const [name, direction] of [['prev-item',-1],['next-item',1]]) {
      const btn = $(name);
      btn.hidden = index < 0;
      if (index < 0) continue;
      const cursor = index + direction;
      const absolute = feed.start + cursor;
      btn.disabled = absolute < 0 || absolute >= feed.total;
      btn.onclick = async () => {
        const current = request;
        const destination = feed.ids[cursor];
        if (destination) return navigate(state, { item:{ id:destination }, replace:true });
        btn.disabled = true;
        try {
          const start = direction < 0 ? Math.max(0,absolute - pageSize + 1) : absolute;
          const res = await fetchPage(state, start, current.signal);
          if (current.signal.aborted) return;
          const item = res.items[absolute - start];
          if (!item) throw Error('范围已变化，请返回列表刷新。');
          if (!options.continuous) {
            const next = { ...state, offset:start };
            feed.start = start;
            feed.list = null;
            feed.hash = routeHash(next,null,model);
            feed.ids = res.items.map(o => String(o.id));
            feed.peers = pageEntries(res.items);
            feed.total = res.total;
            feed.metadata = new Set();
            for (const row of res.items) options.track?.(feed.metadata,row,res);
            return navigate(next,{ item:{id:String(item.id)},replace:true });
          }
          if (direction < 0) {
            // A deep link starting on a later page can also move backwards.
            const next = { ...state, offset:start };
            feed.start = start;
            feed.list = null;
            feed.hash = routeHash(next,null,model);
            feed.ids.unshift(...res.items.map((o) => String(o.id)));
            for (const row of res.items) options.track?.(feed.metadata,row,res);
            navigate(next,{ item:{id:String(item.id)},replace:true });
          } else {
            feed.ids.push(...res.items.map((o) => String(o.id)));
            for (const row of res.items) options.track?.(feed.metadata,row,res);
            navigate(state,{ item:{id:String(item.id)},replace:true });
          }
        } catch (error) {
          if (!current.signal.aborted) { btn.disabled = false; workspace.tell(error.message); }
        }
      };
    }
  }

  document.addEventListener('keydown', (event) => {
    if (denied || !state || page?.active || activePanel || event.defaultPrevented || event.isComposing ||
        event.ctrlKey || event.metaKey || event.altKey || $('shell').classList.contains('open') ||
        document.querySelector('dialog[open]') || event.target.closest('input,select,textarea,[contenteditable]')) return;
    if (event.key === '/' && model.browse && (!route || $('sidebar').getClientRects().length)) {
      event.preventDefault();
      if (!route && (narrow.matches || $('shell').classList.contains('folded'))) $('menu').click();
      $('search').focus();
      $('search').select();
      return;
    }
    if (!route) return;
    if (options.readerKey?.(event, $('detail'))) return;
    const id = { ArrowLeft:'prev-item', ArrowRight:'next-item', Escape:'menu' }[event.key];
    if (id && !$(id).hidden && !$(id).disabled) { event.preventDefault(); $(id).click(); }
  });

  function fetchPage(s, offset, signal) {
    const body = queryBody(s, { model, offset });
    // Older hosts lack projections. They may send full data, but the default
    // identity renderer never examines those fields. Do not request cards.
    if (!model.select) delete body.select;
    return api('query',body,signal);
  }

  function cardContext(extras) {
    // Keep the lifetime of a resource tied to its originating query/detail.
    // A stale control cannot start a preview after navigation or denial.
    const signal = request?.signal;
    const preview = options.preview && ((entries,index = 0) => {
      if (!denied && signal && !signal.aborted) options.preview(entries,index,{ signal, el, button, deny });
    });
    const thumbnail = options.thumbnail && ((entry,open) => {
      if (!denied && signal && !signal.aborted)
        return options.thumbnail(entry,{ signal, el, deny, preview:open ?? (()=>preview?.([entry])) });
    });
    return { state, model, fieldFor, label, names, numeral, el, icon, button, anchor, views, presentation, preview, thumbnail, ...extras,
      sampleFace: Object.keys(state.select ?? {}).length ? sampleFace : undefined,
      sortBy(key) {
        const current = state.sort.find(rule=>rule.field===key);
        const sort = state.sort.filter(rule=>rule.field!==key);
        if (current?.dir !== 'desc') sort.unshift({field:key,dir:current ? 'desc':'asc'});
        try { navigate(setSort(state, sort, model)); }
        catch { workspace.tell('当前分组或排序不支持此字段。'); }
      },
      filterBy(key,value) {
        const field = fieldFor(key);
        const op = field?.ops.includes('eq') ? 'eq' : 'contains';
        if (!field?.ops.includes(op) || new TextEncoder().encode(value).length > 65536)
          return workspace.tell('该值不支持快捷筛选。');
        try { navigate(refine(state, {field:key,op,value}, model, [])); }
        catch { workspace.tell('筛选条件无效或过多。'); }
      },
      bindRoute,
      groupLink(group) {
        try { return bindRoute(el('a', 'bucket'), openCollection(state, group, model)); }
        catch (error) {
          return button('', () => { $('dimension').textContent = error.message; }, 'bucket');
        }
      },
      link(item,id,key,text) {
        return anchor(linkedRoute(state,route,item.type,id,key,model),'entity-link',text);
      },
      tag(item,field,tag) {
        const target = tokenTarget(state,null,item.type,field,model);
        if (!target || target.separate) return null;
        const node = button(tag, () => {
          try { navigate(withToken(target,tag,model)); }
          catch (error) { workspace.tell(error.message); }
        }, 'row-token');
        node.title = `追加筛选：${label(field)} = ${tag}`;
        return node;
      },
    };
  }

  function pagination(current, load) {
    const nav = $('paginator');
    nav.replaceChildren();
    if (!current.more && !state.offset && current.loaded <= pageSize) return;
    function step(delta, disabled, name, label) {
      const node = disabled ? button('', null, 'icon-only')
        : bindRoute(el('a', 'icon-only'), { ...state, offset:state.offset + delta * pageSize });
      if (disabled) node.disabled = true;
      node.setAttribute('aria-label', label);
      node.append(icon(name));
      return node;
    }
    if (current.loaded <= pageSize) {
      const page = numeral(state.offset / pageSize + 1);
      const text = current.grouped ? `第 ${page} 页` : `${page} / ${numeral(Math.ceil(current.total / pageSize))}`;
      nav.append(step(-1, !state.offset, 'back', '上一页'), el('span','',text), step(1, !current.more, 'arrow', '下一页'));
    } else nav.append(el('span','',`已显示 ${numeral(current.loaded)} 项`));
    if (current.more && options.continuous) {
      const more = button('显示更多',load);
      more.id = 'more';
      nav.append(more);
    }
  }

  function addPage(current, data) {
    const first = !current.loaded;
    const rows = data.grouped ? data.groups : data.items;
    if (!first && (data.grouped !== current.grouped || data.total !== current.total || !rows.length))
      throw Error('资料范围已改变，请刷新后继续。');
    const ctx = cardContext(current.extras);
    if (first && !data.grouped && !options.continuous) current.peers = pageEntries(rows);
    const root = $('result');
    const isTable = data.grouped && state.layout !== 'grid';
    const listClass = options.listClass?.(state);
    if (first) {
      $('flat')?.remove();
      current.grouped = data.grouped;
      syncShape();
      current.total = data.total;
      const inactive = !data.grouped && state.sort.some(({field}) => !fieldFor(field)?.sortable);
      $('count').textContent = `共 ${numeral(data.total)} 条记录${state.search ? ' · ' + state.search : ''}`;
      $('dimension').replaceChildren();
      if (data.grouped) {
        const axes = state.groups.map(label).join('、');
        $('dimension').append(icon('group'),el('strong','',`按${axes}分组`),el('span','group-volume'));
      } else if (inactive || dual()) {
        $('dimension').append(icon('list'),el('span','',inactive ? '当前显示记录，分组专用排序已暂停' : '当前范围已展开为记录'));
      }
      $('show-results').textContent = `查看 ${numeral(data.total)} 条结果`;
      if (data.grouped || dual()) {
        const flat = button('完全展开',
          () => navigate(setGroups(state, [], model)));
        flat.id = 'flat';
        flat.prepend(icon('flatten'));
        flat.title = '保留筛选，平铺当前范围';
        $('summary').append(flat);
      }
      if (!rows.length) {
        const restricted = state.search || state.filters.length;
        const msg = restricted ? '没有符合条件的记录' : '暂无记录';
        const empty = el('div','empty',msg);
        if (restricted) empty.append(button('清除筛选',() => navigate({ ...state,search:undefined,filters:[],offset:0 }),'link'));
        options.emptyActions?.({ state, model, empty, button, navigate });
        root.replaceChildren(empty);
        return;
      }
      if (!data.grouped && (state.layout === 'table' || state.presentation?.record || Object.keys(state.select ?? {}).length)) {
        current.projection = createProjection(ctx);
        root.append(current.projection.element);
      } else if (!isTable) root.append(el('ul',`library-cards is-${state.layout || 'list'}${data.grouped ? ' covers' : listClass ? ` ${listClass}` : ''}`));
    }
    if (current.projection) {
      current.ids.push(...rows.map(row=>String(row.id)));
      current.projection.append(rows);
    } else if (isTable) {
      current.groups.push(...rows);
      root.replaceChildren(groupList({groups:current.groups},ctx));
    } else {
      const list = root.querySelector('.library-cards');
      const fragment = document.createDocumentFragment();
      if (first && !data.grouped && state.layout !== 'grid') fragment.append(recordHeader(ctx));
      for (const [index,row] of rows.entries()) {
        if (!data.grouped) { current.ids.push(String(row.id)); options.track?.(current.metadata,row,data); }
        fragment.append(data.grouped ? groupCard(row,ctx,state.offset + current.loaded + index) : recordCard(row,data.labels || {},data.cards?.[row.id],ctx));
      }
      list.append(fragment);
    }
    current.loaded += rows.length;
    current.more = data.more;
    if (data.grouped) {
      const volume = $('dimension').querySelector('.group-volume');
      if (volume) volume.textContent = `${state.offset || data.more ? '已显示 ' : ''}${numeral(current.loaded)} 组`;
    }

  }

  async function query(restoreCount = 0, previous = null) {
    if (denied || !state || route || page?.active) return;
    request?.abort();
    if (activePanel === 'filter' && !$('condition').hidden && !$('choice-panel').hidden) searchChoices();
    const ctl = (request = new AbortController());
    const { signal } = ctl;
    const current = feed = {
      hash:routeHash(state,null,model), origin:routeHash(state,null,model), start:state.offset,
      ids:[], metadata:new Set(), total:0, loaded:0, groups:[], more:false,
      extras:options.cardExtras?.({ signal,deny,el,button,icon }),
    };
    chips();
    renderNotices();
    $('flat')?.remove();
    $('count').textContent = '正在查询…';
    $('show-results').textContent = '正在查询…';
    for (const id of ['dimension','result','paginator']) $(id).replaceChildren();
    let busy = false;
    const observer = new IntersectionObserver((entries) => {
      if (!busy && entries.some((entry) => entry.isIntersecting && entry.target.isConnected)) load();
    }, { rootMargin:'0px 0px 240px' });
    signal.addEventListener('abort',() => observer.disconnect(), {once:true});
    async function load() {
      if (busy || signal.aborted) return;
      busy = true;
      observer.disconnect();
      if ($('more')) { $('more').textContent='正在读取…'; $('more').disabled=true; }
      try {
        if (!current.loaded && previous && previous.hash === current.hash && previous.loaded === restoreCount) {
          const snapshot = previous;
          previous = null;
          const start = Math.floor(snapshot.at / pageSize) * pageSize;
          const page = await fetchPage(state, state.offset + start, signal);
          if (signal.aborted) return;
          if (!page.grouped && page.total === snapshot.total && page.items.length &&
              page.items.every((row, i) => String(row.id) === snapshot.ids[start + i])) {
            current.total = page.total;
            current.grouped = false;
            current.loaded = snapshot.loaded;
            current.ids = snapshot.ids.slice(0, snapshot.loaded);
            current.metadata = snapshot.metadata;
            current.more = snapshot.more;
            $('count').textContent = `共 ${numeral(page.total)} 条记录${state.search ? ' · ' + state.search : ''}`;
            $('show-results').textContent = `查看 ${numeral(page.total)} 条结果`;
            $('result').replaceChildren(snapshot.list);
            window.scrollTo(0, history.state?.y || 0);
            options.remount?.(snapshot.list, current.extras);
            pagination(current,load);
            if ($('more')) observer.observe($('more'));
            return;
          }
        }
        do {
          const data = await fetchPage(state, state.offset + current.loaded, signal);
          if (signal.aborted) return;
          if (state.offset && !current.loaded && !data.items?.length && !data.groups?.length)
            return navigate({ ...state,offset:0 }, {replace:true,notices:['该页已无数据，已回到第一页。']});
          addPage(current,data);
          if (signal.aborted) return;
        } while (current.more && current.loaded < restoreCount);
        pagination(current,load);
        if ($('more')) observer.observe($('more'));
      } catch (error) {
        if (signal.aborted) return;
        const failure = el('div','empty error',error.message);
        failure.setAttribute('role','alert');
        if (current.loaded) {
          failure.append(button('重试',load,'link'));
          $('paginator').replaceChildren(failure);
        } else {
          $('count').textContent = '查询未完成';
          $('show-results').textContent = '查看查询错误';
          $('dimension').replaceChildren();
          failure.append(button('重试',() => query(),'link'));
          $('result').replaceChildren(failure);
        }
      } finally { busy = false; }
    }
    await load();
  }
  $('refresh').onclick = () => {
    viewOptions(false);
    query();
  };

  return connect();
}
