import { fromHash, pageSize, queryBody } from './state.js';

const $ = id => document.getElementById(id);
const queryKeys = ['class', 'filters', 'groups', 'group', 'sort', 'offset', 'search', 'select'];
const bytes = value => new TextEncoder().encode(JSON.stringify(value)).length;

// Filter and sort object keys can come back in a different order. Arrays and
// select aliases (at every level) are ordered and must never be sorted.
function identity({ class: type, filters, groups, groupSelect, groupSort, sort, offset, search, select = {}, layout = 'list' }) {
  return JSON.stringify({ type, filters, groups, groupSelect, groupSort, sort, offset, search, select, layout }, (key, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    if (key === 'select' || key === 'groupSelect') return Object.entries(value);
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]]));
  });
}

// A hash encoder may omit empty, unknown or ill-typed properties. Never turn
// an obsolete saved query into a broader working link by dropping them.
function replay({ query, layout }, model) {
  if (!query || typeof query !== 'object' || Array.isArray(query) ||
      !['list', 'grid', 'table'].includes(layout) ||
      Object.keys(query).some(key => !queryKeys.includes(key) || query[key] === null)) return;
  try {
    const { class: type, search, offset = 0, ...clauses } = query;
    if (bytes(query) > 65536 || typeof type !== 'string' || !Number.isSafeInteger(offset) ||
        offset < 0 || offset % pageSize || (search !== undefined && typeof search !== 'string')) return;
    const params = new URLSearchParams({ type, page: String(offset / pageSize + 1) });
    if (layout !== 'list') params.set('layout', layout);
    if (search !== undefined) params.set('search', search);
    for (const [key, value] of Object.entries(clauses)) params.set(key, JSON.stringify(value));
    return fromHash('#?' + params, model);
  } catch { /* Keep the entry manageable even after a schema change. */ }
}

export function savedQueries({ model, el, button, icon, api, href, navigate, closeMenu, tell, getState, onMatch }) {
  if (model.savedQueries !== true) return { sync() {}, clear() {} };
  const section = $('saved-section'), star = $('save-query');
  const head = el('div', 'rail-head'), list = el('ul');
  const toggle = button('已保存的查询', () => {
    list.hidden = !list.hidden;
    toggle.setAttribute('aria-expanded',String(!list.hidden));
  }, 'saved-toggle');
  toggle.setAttribute('aria-expanded','true');
  toggle.setAttribute('aria-controls','saved-list');
  const size = el('span','saved-size');
  toggle.append(size, icon('arrow'));
  head.append(toggle);
  list.id = 'saved-list';
  section.replaceChildren(head, list);
  section.hidden = false;
  star.append(icon('star'));
  star.setAttribute('aria-haspopup', 'dialog');

  let entries = [], current, active, dialog, inspecting = false;
  let cleared = false, busy = false, ready = false;

  function update() {
    active = undefined;
    for (const entry of entries) {
      if (current && entry.key === current) {
        entry.link.setAttribute('aria-current', inspecting ? 'location' : 'page');
        active ??= entry.item;
      } else entry.link?.removeAttribute('aria-current');
      entry.edit.disabled = busy;
    }
    star.hidden = inspecting || !current;
    star.disabled = busy || !ready;
    star.title = active ? `管理已保存的查询：${active.name}` : '保存当前查询';
    star.setAttribute('aria-label', star.title);
    star.setAttribute('aria-pressed', String(!!active));
    onMatch?.(active?.name);
  }

  function sync(state, reading) {
    if (cleared) return;
    const key = state ? identity(state) : undefined;
    if (key !== current || reading !== inspecting) dialog?.close();
    inspecting = reading;
    current = key;
    update();
  }

  function row(item) {
    const li = el('li');
    const state = replay(item, model);
    let link;
    if (state) {
      link = el('a', 'rail-link');
      link.href = href(state);
      link.title = item.name;
      link.append(el('span', '', item.name));
      link.onclick = event => {
        if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (cleared) return;
        closeMenu();
        navigate(state);
      };
      li.append(link);
    } else {
      const invalid = el('span', 'saved-invalid', item.name);
      invalid.title = item.name;
      li.append(invalid, el('small', '', '已失效'));
    }
    const edit = button('…', () => open(item), 'saved-edit icon-only');
    edit.title = `管理查询：${item.name}`;
    edit.setAttribute('aria-label', edit.title);
    edit.setAttribute('aria-haspopup', 'dialog');
    li.append(edit);
    return { item, li, link, edit, key: state && identity(state) };
  }

  function message(text) {
    const note = el('li', 'saved-note', text);
    list.replaceChildren(note);
    return note;
  }

  // Serialize reads and writes. The user may navigate away while a response
  // is in flight; match the returned list against the latest sync, not a snapshot.
  async function request(body, error) {
    if (busy || cleared) return;
    busy = true;
    update();
    if (!body) message('正在读取…');
    try {
      const { items } = await api('saved', body);
      if (cleared) return;
      if (!Array.isArray(items) || items.length > 100 ||
          items.some(item => typeof item?.id !== 'string' || !item.id || typeof item.name !== 'string') ||
          new Set(items.map(item => item.id)).size !== items.length)
        throw Error('保存列表无效，请重新加载。');
      entries = items.map(row);
      size.textContent = String(items.length);
      if (body?.action === 'save') {
        list.hidden = false;
        list.scrollTop = 0;
        toggle.setAttribute('aria-expanded','true');
      }
      ready = true;
      dialog?.close();
      list.replaceChildren(...entries.map(entry => entry.li));
      if (!entries.length) message('点标题旁的星标保存查询');
      if (body) tell({ save:'查询已保存', rename:'查询已重命名', delete:'查询已移除' }[body.action]);
    } catch (e) {
      if (cleared) return;
      if (!body) message('读取失败').append(button('重试', () => request(), 'link'));
      else if (dialog?.open) error.textContent = e.message;
      else tell(e.message);
    } finally {
      busy = false;
      if (!cleared) update();
    }
  }

  function open(item) {
    if (busy || cleared || !ready || dialog?.open) return;
    let saved;
    if (!item) {
      if (entries.length >= 100) return tell('最多保存 100 条查询，请先移除部分查询。');
      const state = getState();
      if (!state || identity(state) !== current) return;
      const { limit, ...query } = queryBody(state, { model });
      saved = { query, layout: state.layout ?? 'list' };
      const next = replay(saved, model);
      if (!next || identity(next) !== current) return tell('查询已失效或超出限制，无法保存。');
    }
    let removing = false;
    const box = dialog = el('dialog');
    box.id = 'saved-dialog';
    box.setAttribute('aria-labelledby', 'saved-title');
    box.onclose = () => box.remove();
    box.onkeydown = event => event.stopPropagation();
    const title = el('strong', '', item ? '管理已保存的查询' : '保存当前查询');
    title.id = 'saved-title';
    const form = el('form'), input = el('input'), actions = el('div', 'saved-actions');
    input.id = 'saved-name';
    input.setAttribute('aria-label', '查询名称');
    input.placeholder = '查询名称';
    input.autocomplete = 'off';
    input.required = true;
    input.value = item?.name ?? [...($('heading').textContent || saved.query.class)].slice(0, 100).join('');
    const hint = el('p', '', '保存查询条件和视图，不保存数据副本。再次打开时会重新查询。');
    const error = el('p', 'saved-error');
    error.setAttribute('role', 'alert');
    const cancel = button('取消', () => box.close());
    cancel.id = 'saved-cancel';
    const submit = el('button', 'primary', item ? '重命名' : '保存');
    submit.type = 'submit';
    submit.id = 'saved-submit';
    if (item) {
      const remove = button('移除查询', () => {
        removing = true;
        title.textContent = '移除已保存的查询？';
        hint.textContent = `将从列表移除查询「${item.name}」，不会删除任何对象。`;
        error.textContent = '';
        input.remove();
        remove.remove();
        submit.id = 'saved-confirm';
        submit.textContent = '确认移除';
        cancel.focus();
      }, 'link');
      remove.id = 'saved-remove';
      actions.append(remove);
    }
    actions.append(cancel, submit);
    form.append(title, hint, input, error, actions);
    form.onsubmit = async event => {
      event.preventDefault();
      if (busy || cleared || !box.open) return;
      const name = input.value.trim();
      if (!removing && (!name || [...name].length > 100 || /\p{Cc}/u.test(name))) {
        error.textContent = '请输入 1–100 个字符的名称，不含控制字符。';
        return input.focus();
      }
      const body = removing ? { action:'delete', id:item.id }
        : item ? { action:'rename', id:item.id, name } : { action:'save', name, ...saved };
      if (bytes(body) > 65536) {
        error.textContent = '查询超过 64 KiB，请减少条件或字段。';
        return;
      }
      error.textContent = '';
      for (const control of form.elements) control.disabled = true;
      await request(body, error);
      for (const control of form.elements) control.disabled = false;
    };
    box.append(form);
    document.body.append(box);
    box.showModal();
    input.select();
  }

  function clear() {
    cleared = true;
    entries = [];
    current = active = undefined;
    dialog?.close();
    dialog?.remove();
    dialog = undefined;
    list.replaceChildren();
    section.replaceChildren();
    star.onclick = null;
    star.removeAttribute('aria-label');
    star.removeAttribute('aria-pressed');
    star.title = '';
    star.replaceChildren();
    section.hidden = star.hidden = true;
  }

  star.onclick = () => open(active);
  request();
  return { sync, clear };
}
