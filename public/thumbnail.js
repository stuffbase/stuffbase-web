// The host supplies only verified JPEG derivatives. Opening the viewer is a
// separate user action, never a fallback read for a missing thumbnail.
export function createThumbnails({ read, concurrency = 2 }) {
  if (typeof read !== 'function' || !Number.isSafeInteger(concurrency) || concurrency < 1)
    throw Error('无效的缩略图配置');
  const pages = new WeakMap(), pending = new Set();
  let running = 0;

  function pump() {
    while (running < concurrency && pending.size) {
      const job = pending.values().next().value;
      pending.delete(job);
      running++;
      // Even cancelled reads occupy a slot until the provider settles.
      load(job).finally(() => { running--; pump(); });
    }
  }

  async function load(job) {
    const { signal } = job.controller;
    try {
      const blob = await read(job.entry, { signal, deny:() => { if (!signal.aborted) job.deny(); } });
      if (signal.aborted) return;
      if (blob?.type !== 'image/jpeg' || !blob.size) return fail(job);
      job.url = URL.createObjectURL(blob);
      for (const tile of job.tiles) show(tile, job);
    } catch {
      if (!signal.aborted) fail(job);
    }
  }

  function reset(tile, failed = false) {
    const image = tile.image;
    tile.image = null;
    image?.removeAttribute('src');
    image?.remove();
    tile.fallback.hidden = false;
    tile.hint.textContent = failed ? '缩略图不可用，点击预览' : '点击预览';
  }

  function release(job) {
    if (job.url) URL.revokeObjectURL(job.url);
    job.url = null;
  }

  function fail(job) {
    job.failed = true;
    for (const tile of job.tiles) reset(tile, true);
    release(job);
  }

  function show(tile, job) {
    const image = tile.image = tile.el('img', 'sb-thumb-image');
    image.alt = '';
    image.decoding = 'async';
    image.hidden = true;
    image.addEventListener('load', () => {
      if (tile.image !== image) return;
      tile.fallback.hidden = true;
      image.hidden = false;
    }, { once:true });
    image.addEventListener('error', () => {
      if (tile.image === image) fail(job);
    }, { once:true });
    tile.button.append(image);
    image.src = job.url;
  }

  // One observer and one abort listener per page, not per row. Identical keys
  // in different authorization scopes (page signal or owner id) never share.
  function trackPage(signal) {
    const tiles = new Map(), owners = new Map();
    let observer;
    function enter(tile) {
      if (tile.job) return;
      const { entry, deny } = tile;
      let files = owners.get(entry.id);
      if (!files) owners.set(entry.id, files = new Map());
      let job = files.get(entry.key);
      if (!job) {
        job = { entry, deny, tiles:new Set(), controller:new AbortController() };
        files.set(entry.key, job);
        pending.add(job);
      }
      job.tiles.add(tile);
      tile.job = job;
      if (job.url) show(tile, job);
      else if (job.failed) reset(tile, true);
    }

    function leave(tile) {
      const job = tile.job;
      if (!job) return;
      tile.job = null;
      reset(tile);
      job.tiles.delete(tile);
      if (job.tiles.size) return;
      const { id, key } = job.entry;
      const files = owners.get(id);
      files.delete(key);
      if (!files.size) owners.delete(id);
      pending.delete(job);
      job.controller.abort();
      release(job);
    }

    function pause() {
      observer?.disconnect();
      observer = null;
      for (const tile of tiles.values()) leave(tile);
    }

    function resume() {
      if (observer || signal.aborted || document.hidden) return;
      // Edge contact can count as intersecting with zero visible pixels. A
      // positive threshold also notifies us when that contact becomes visible.
      const current = observer = new IntersectionObserver(records => {
        if (current !== observer || signal.aborted || document.hidden) return;
        // A batch can include several crossings or a hand-off between copies.
        const changes = new Map();
        for (const { target, isIntersecting, intersectionRatio } of records)
          changes.set(tiles.get(target), isIntersecting && intersectionRatio !== 0 && target.isConnected !== false);
        for (const [tile, visible] of changes) if (visible) enter(tile);
        for (const [tile, visible] of changes) if (!visible) leave(tile);
        pump();
      }, { threshold:0.000001 });
      for (const button of tiles.keys()) observer.observe(button);
    }

    function visibility() { if (document.hidden) pause(); else resume(); }
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', pause);
    window.addEventListener('pageshow', resume);
    signal.addEventListener('abort', () => {
      pause();
      tiles.clear();
      pages.delete(signal);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', pause);
      window.removeEventListener('pageshow', resume);
    }, { once:true });
    resume();
    return tile => {
      tiles.set(tile.button, tile);
      observer?.observe(tile.button);
    };
  }

  return function thumbnail(entry, { signal, el, deny, preview }) {
    const button = el('button', 'sb-thumbnail');
    button.type = 'button';
    const extension = entry.extension?.toUpperCase() || '文件';
    button.setAttribute('aria-label', `预览 ${entry.title || extension}`);
    button.addEventListener('click', () => { if (!signal.aborted) preview(); });
    const fallback = el('span', 'sb-thumb-fallback');
    const hint = el('small', 'sb-thumb-hint', '点击预览');
    fallback.append(el('strong', '', extension), hint);
    button.append(fallback);
    if (entry.kind === 'video' || entry.kind === 'audio') button.append(el('span', 'sb-thumb-play', '▶'));
    if (entry.kind === 'pdf') button.append(el('span', 'sb-thumb-pdf', 'PDF'));
    const tile = { button, entry, el, deny, fallback, hint };
    if (signal.aborted || typeof IntersectionObserver !== 'function' || entry.id == null || !entry.key) {
      reset(tile, true);
      return button;
    }
    if (!pages.has(signal)) pages.set(signal, trackPage(signal));
    pages.get(signal)(tile);
    return button;
  };
}
