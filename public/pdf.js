// The optional PDF.js distribution and its matching module worker live beside this file.
const maxPixels = 8 * 1024 * 1024;
const maxSide = 8192;

function sizeCanvas(canvas, page, width) {
  const base = page.getViewport({ scale: 1 });
  const height = width * base.height / base.width;
  if (!(height > 0 && height <= 32768 && width <= 32768)) throw Error('Invalid page size');
  // Bound the backing store independently of CSS zoom and device pixel ratio.
  const density = Math.min(globalThis.devicePixelRatio || 1, 2,
    maxSide / Math.max(width, height), Math.sqrt(maxPixels / (width * height)));
  canvas.width = Math.max(1, Math.floor(width * density));
  canvas.height = Math.max(1, Math.floor(height * density));
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  return page.getViewport({ scale: width * density / base.width });
}

async function release(port, worker, loading) {
  // Give PDF.js time to release fonts and filters, even on an interrupted load.
  // An unresponsive worker cannot acknowledge its own Terminate message.
  let timeout;
  try {
    await Promise.race([loading?.destroy(), new Promise(resolve => { timeout = setTimeout(resolve, 500); })]);
  } catch { /* The worker may already have failed. */ }
  clearTimeout(timeout);
  worker?.destroy();
  port.terminate();
}

export const pdfViewer = {
  extensions: ['pdf'],
  async render({ bytes, signal, el, button, tools, stage, report }) {
    if (signal.aborted) return;
    if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') return report('PDF 文件头无效。');
    const sheet = el('div', 'pdf-sheet', '正在加载 PDF…');
    const canvas = el('canvas');
    canvas.setAttribute('role', 'img');
    stage.append(sheet);
    let port, worker, loading, observer, timer, resizeTimer, painting;

    function watch() {
      clearTimeout(timer);
      timer = setTimeout(() => report('PDF 预览超时。'), 30000);
    }
    const closed = new Promise(resolve => {
      signal.addEventListener('abort', () => {
        resolve();
        clearTimeout(timer);
        clearTimeout(resizeTimer);
        observer?.disconnect();
        try { painting?.cancel(); } catch { /* Continue releasing the worker. */ }
        canvas.width = canvas.height = 0;
        if (port) release(port, worker, loading);
      }, { once: true });
    });

    async function open() {
      const pdf = await import('./pdf.mjs');
      if (signal.aborted) return;
      // Own the dedicated worker: never fall back to parsing on the UI thread.
      port = new Worker(new URL('./pdf.worker.mjs', import.meta.url), { type: 'module' });
      const failed = () => report('PDF 解析组件不可用。');
      port.addEventListener('error', failed, { signal });
      port.addEventListener('messageerror', failed, { signal });
      worker = new pdf.PDFWorker({ port, verbosity: pdf.VerbosityLevel.ERRORS });
      loading = pdf.getDocument({
        data: bytes.slice(), worker, verbosity: pdf.VerbosityLevel.ERRORS,
        disableRange: true, disableStream: true, disableAutoFetch: true, useWorkerFetch: false,
        disableWorkerRendering: true, enableXfa: false, isEvalSupported: false, useWasm: false,
        stopAtErrors: true, maxImageSize: 2 * maxPixels, canvasMaxAreaInBytes: 4 * maxPixels,
      });
      const doc = await loading.promise;
      if (signal.aborted) return;
      if (!Number.isSafeInteger(doc.numPages) || doc.numPages < 1 || doc.numPages > 10000) {
        return report('PDF 页数超出预览范围。');
      }

      let number = 1, zoom = 100, revision = 0, page, width;
      const previous = button('上一页', () => draw(number - 1, zoom));
      const next = button('下一页', () => draw(number + 1, zoom));
      const count = el('span', 'pdf-page');
      count.setAttribute('aria-live', 'polite');
      const smaller = button('缩小', () => draw(number, zoom - 25));
      const bigger = button('放大', () => draw(number, zoom + 25));
      const ratio = el('span', 'pdf-zoom');
      ratio.title = '相对适合宽度的缩放比例';
      const fit = button('适合宽度', () => draw(number, 100));
      tools.append(previous, count, next, smaller, ratio, bigger, fit);
      sheet.replaceChildren(canvas);

      async function draw(target, percent) {
        if (signal.aborted) return;
        const id = ++revision;
        try {
          watch();
          painting?.cancel();
          painting = null;
          number = target;
          zoom = percent;
          width = sheet.clientWidth;
          previous.disabled = number === 1;
          next.disabled = number === doc.numPages;
          smaller.disabled = zoom === 25;
          bigger.disabled = zoom === 400;
          count.textContent = `${number} / ${doc.numPages}`;
          ratio.textContent = `${zoom}%`;
          if (page?.pageNumber !== number) {
            page?.cleanup();
            page = null;
            canvas.style.visibility = 'hidden';
            stage.scrollTop = stage.scrollLeft = 0;
          }
          const current = page || await doc.getPage(number);
          if (signal.aborted || id !== revision) return;
          page = current;
          const viewport = sizeCanvas(canvas, page, Math.max(1, Math.floor(width * zoom / 100)));
          canvas.setAttribute('aria-label', `PDF 第 ${number} 页`);
          // Canvas only: no scripting manager, annotation/form layers or generated links.
          painting = page.render({ canvas, viewport, annotationMode: pdf.AnnotationMode.DISABLE });
          await painting.promise;
          if (signal.aborted || id !== revision) return;
          painting = null;
          clearTimeout(timer);
          canvas.style.visibility = '';
        } catch {
          if (signal.aborted || id !== revision) return;
          painting = null;
          report('无法渲染此 PDF 页面。');
        }
      }

      observer = new ResizeObserver(() => {
        clearTimeout(resizeTimer);
        if (sheet.clientWidth && sheet.clientWidth !== width) {
          resizeTimer = setTimeout(() => draw(number, zoom), 100);
        }
      });
      observer.observe(sheet);
      await draw(number, zoom);
    }

    try {
      watch();
      await Promise.race([open(), closed]);
    } catch (error) {
      if (!signal.aborted) report(error?.name === 'PasswordException' ? '无法预览加密 PDF。' : '无法打开此 PDF。');
    }
  },
};
