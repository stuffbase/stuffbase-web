import { byteText } from './format.js';

// Only the trusted host resolves references. Byte-based viewers never need
// a URL. Native media elements can use a host-verified same-origin resource.
const ceiling = 32 * 1024 * 1024;
class PreviewError extends Error {}

export function createPreview({ read, viewers, maxBytes = ceiling, nativeMedia }) {
  if (typeof read !== 'function' || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > ceiling)
    throw Error('无效的预览配置');
  const formats = new Map();
  for (const viewer of viewers) {
    if (viewer.maxBytes != null && (!Number.isSafeInteger(viewer.maxBytes) || viewer.maxBytes < 1))
      throw Error('无效的查看器大小上限');
    for (const ext of viewer.extensions) {
      if (typeof ext !== 'string' || !/^[a-z0-9_-]+$/.test(ext) || formats.has(ext) || typeof viewer.render !== 'function')
        throw Error(`预览格式无效或重复：${ext}`);
      formats.set(ext,viewer);
    }
  }
  let dismiss;
  return function open(entries,index,{ signal:page, el, button, deny }) {
    if (page.aborted || !Array.isArray(entries) || !Number.isInteger(index) || !entries[index]) return;
    dismiss?.();
    const dialog = el('dialog','sb-preview');
    dialog.setAttribute('aria-label','文件预览');
    const head = el('div','preview-head');
    const info = el('div','preview-info');
    const title = el('strong');
    const meta = el('small');
    info.append(title,meta);
    const close = button('关闭',finish,'preview-close');
    close.autofocus = true;
    head.append(info,close);
    const main = el('div','preview-main');
    const nav = el('div','preview-nav');
    const prev = button('上一项',()=>load(index-1));
    const next = button('下一项',()=>load(index+1));
    const ordinal = el('span');
    nav.hidden = entries.length === 1;
    nav.append(prev,ordinal,next);
    dialog.append(head,main,nav);
    let current;
    function finish() {
      if (dismiss !== finish) return;
      dismiss = undefined;
      page.removeEventListener('abort',finish);
      window.removeEventListener('pagehide',finish);
      current?.abort();
      dialog.close();
      dialog.remove();
    }
    dismiss = finish;
    page.addEventListener('abort',finish,{once:true});
    window.addEventListener('pagehide',finish,{once:true});
    dialog.addEventListener('cancel',event=>{event.preventDefault(); finish();});
    dialog.addEventListener('close',finish);
    dialog.addEventListener('keydown',event=>{
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.isComposing ||
          event.target.closest('audio,video,input,select,textarea,[contenteditable]')) return;
      const action = event.key === 'ArrowLeft' ? prev : event.key === 'ArrowRight' ? next : null;
      if (action && !action.disabled) { event.preventDefault(); action.click(); }
    });

    async function load(at) {
      if (dismiss !== finish || !entries[at]) return;
      current?.abort();
      current = new AbortController();
      const controller = current, { signal } = controller;
      index = at;
      prev.disabled = at === 0;
      next.disabled = at === entries.length-1;
      ordinal.textContent = `${at+1} / ${entries.length}`;
      const entry = entries[at];
      const { extension = '', position } = entry;
      const viewer = formats.get(extension);
      // Let Content-Disposition: attachment initiate the download. With the
      // download attribute WebKit can omit the gateway's same-origin metadata.
      head.querySelector('.preview-download')?.remove();
      const attachment = nativeMedia?.url(entry,'download');
      if (attachment) {
        const download = el('a','preview-download','下载');
        download.href = attachment;
        close.before(download);
      }
      const name = entry.title || '未命名文件';
      title.textContent = title.title = name;
      const labels = [extension.toUpperCase()];
      if (position != null) labels.push(`位置 ${position}`);
      meta.textContent = labels.join(' · ');
      // Give each attempt its own detached subtree and cancellation scope.
      const tools = el('div','preview-tools');
      const stage = el('div','preview-stage');
      const status = el('div','preview-status','正在读取…');
      status.setAttribute('role','status');
      stage.append(status);
      main.replaceChildren(tools,stage);
      // Replacing the focused image toolbar (or disabling the last Next
      // button) must not strand keyboard focus outside the modal.
      if (!dialog.contains(document.activeElement) || document.activeElement.disabled) close.focus();
      function report(message,retry = true) {
        if (signal.aborted) return;
        controller.abort();
        const note = el('div','preview-status',message);
        note.setAttribute('role','status');
        if (retry) note.append(button('重试',()=>load(at)));
        tools.replaceChildren();
        stage.replaceChildren(note);
      }
      if (!viewer) return report('当前没有此格式的查看器，未读取文件。',false);
      const limit = Math.min(viewer.maxBytes ?? maxBytes,maxBytes);
      const fail = message => { throw new PreviewError(message); };
      // An offline provider may ask for one local file. Never enumerate a
      // directory, persist the selection, or accept a path from saved state.
      function chooseFile(prompt) {
        signal.throwIfAborted();
        status.textContent = prompt;
        const input = el('input');
        input.type = 'file';
        input.accept = `.${extension}`;
        input.setAttribute('aria-label','选择本地原件');
        status.append(input);
        return new Promise((resolve,reject)=>{
          signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
          input.onchange = () => {
            const file = input.files[0];
            if (!file) return;
            status.textContent = '正在核验…';
            resolve(file);
          };
        });
      }
      try {
        // A URL is not a fallback for failed verification. Opt in only for
        // native viewers under the gateway's full size budget.
        const src = viewer.native && limit === ceiling && nativeMedia?.url(entry,'view');
        if (src) {
          stage.replaceChildren();
          return await viewer.render({ src, extension, title:name, signal, el, button, tools, stage,
            report(message) {
              if (signal.aborted) return;
              nativeMedia.checkAccess?.({signal:page,deny});
              report(message);
            } });
        }
        const bytes = await read(entry,{ signal, maxBytes:limit, chooseFile, fail, deny });
        if (signal.aborted) return;
        if (!(bytes instanceof Uint8Array) || bytes.byteLength > limit) fail('原件不可用或超过预览上限。');
        meta.textContent = [...labels,byteText(bytes.byteLength)].join(' · ');
        stage.replaceChildren();
        if (!dialog.contains(document.activeElement)) close.focus();
        const objectURL = mime => {
          signal.throwIfAborted();
          const url = URL.createObjectURL(new Blob([bytes],{type:mime}));
          signal.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true});
          return url;
        };
        await viewer.render({ bytes, extension, title:name, signal, el, button, objectURL, tools, stage, report });
      } catch (error) {
        if (!signal.aborted) report(error instanceof PreviewError ? error.message : '无法读取或显示此文件，请检查原件和访问权限。');
      }
    }
    document.body.append(dialog);
    dialog.showModal();
    load(index);
  };
}
