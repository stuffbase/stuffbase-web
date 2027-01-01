import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { createThumbnails } from '../public/thumbnail.js';

const jpeg = new Blob(['fixture'], { type:'image/jpeg' });
const flush = () => new Promise(resolve => setImmediate(resolve));
const emit = (node, type) => node.dispatchEvent(new Event(type));
const child = (node, cls) => node.children.find(item => item.className === cls);
const image = node => child(node, 'sb-thumb-image');
const fallback = node => child(node, 'sb-thumb-fallback');
const hint = node => child(fallback(node), 'sb-thumb-hint').textContent;
const el = (tag, className, textContent) => Object.assign(new EventTarget(), {
  tag, className, textContent, children:[],
  append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } },
  remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); },
  setAttribute(key, value) { this[key] = value; },
  removeAttribute(key) { delete this[key]; },
});

function setup(t, concurrency) {
  const observers = [], reads = [], created = [], revoked = [], clicks = [], denied = [];
  const page = new AbortController();
  globalThis.document = Object.assign(new EventTarget(), { hidden:false });
  globalThis.window = new EventTarget();
  globalThis.IntersectionObserver = class {
    targets = new Set();
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(node) { this.targets.add(node); }
    disconnect() { this.targets.clear(); }
    batch(...pairs) {
      this.callback(pairs.map(([target, ratio]) => ({ target, isIntersecting:ratio >= 0, intersectionRatio:Math.max(0,ratio) })));
    }
    enter(...nodes) { this.batch(...nodes.map(node => [node, 1])); }
    leave(...nodes) { this.batch(...nodes.map(node => [node, -1])); }
  };
  t.after(() => {
    page.abort();
    delete globalThis.IntersectionObserver;
    delete globalThis.window;
    delete globalThis.document;
  });
  t.mock.method(URL, 'createObjectURL', blob => `blob:${created.push(blob)}`);
  t.mock.method(URL, 'revokeObjectURL', url => revoked.push(url));
  // Ignore cancellation deliberately: late success/failure must still be inert.
  const thumbnail = createThumbnails({ concurrency, read(entry, options) {
    return new Promise((resolve, reject) => reads.push({ entry, ...options, resolve, reject }));
  } });
  function tile(key, attrs = {}, signal = page.signal) {
    return thumbnail({ id:'owner', key, kind:'image', title:'示例', extension:'jpg', ...attrs },
      { signal, el, deny:() => denied.push(key), preview:() => clicks.push(key) });
  }
  return { observers, reads, created, revoked, clicks, denied, page, tile };
}

test('invalid configuration fails; without observation only an explicit click opens the viewer', t => {
  for (const concurrency of [0, -1, 1.5, Infinity])
    assert.throws(() => createThumbnails({ read() {}, concurrency }));
  assert.throws(() => createThumbnails({}));
  const { tile, reads, clicks, page, observers } = setup(t);
  const Observer = globalThis.IntersectionObserver;
  delete globalThis.IntersectionObserver;
  const video = tile('v', { kind:'video', extension:'mp4' });
  assert.equal(video.tag, 'button');
  assert.equal(video.type, 'button');
  assert.equal(video.className, 'sb-thumbnail');
  assert.match(video['aria-label'], /示例/);
  assert.equal(fallback(video).children[0].textContent, 'MP4');
  assert.match(hint(video), /不可用/);
  assert.equal(child(video, 'sb-thumb-play').textContent, '▶');
  assert.ok(child(tile('a', { kind:'audio' }), 'sb-thumb-play'));
  assert.equal(child(tile('p', { kind:'pdf' }), 'sb-thumb-pdf').textContent, 'PDF');
  emit(video, 'click');
  page.abort();
  globalThis.IntersectionObserver = Observer;
  emit(tile('stale'), 'click');
  emit(video, 'click');
  assert.deepEqual(clicks, ['v']);
  assert.deepEqual(observers, []);
  assert.deepEqual(reads, []);
});

test('only visible rows queue; cancellation removes waiting rows and bounds even late reads', async t => {
  const { tile, observers, page, reads, created, revoked, denied } = setup(t);
  const [a,b,c,d,e] = Array.from({ length:100 }, (_,i) => tile(`file-${i}`));
  assert.equal(observers.length, 1);
  const [io] = observers;
  assert.equal(io.targets.size, 100);
  assert.equal(getEventListeners(page.signal, 'abort').length, 1);
  io.batch([a,0], [b,-1], [c,1], [c,-1]);
  assert.equal(reads.length, 0);
  io.enter(a,b,c,d,e);
  io.leave(a,c);
  io.enter(a);
  assert.equal(reads.length, 2);
  assert.ok(reads[0].signal.aborted);
  reads[0].deny();
  reads[0].resolve(jpeg);
  await flush();
  assert.deepEqual(denied, []);
  assert.deepEqual(created, []);
  assert.equal(reads[2].entry.key, 'file-3');
  reads[1].resolve(jpeg);
  await flush();
  assert.equal(reads[3].entry.key, 'file-4');
  assert.equal(image(b).src, 'blob:1');
  reads[2].deny();
  assert.deepEqual(denied, ['file-3']);
  page.abort();
  assert.ok(reads[2].signal.aborted && reads[3].signal.aborted);
  assert.equal(io.targets.size, 0);
  assert.equal(image(b), undefined);
  assert.deepEqual(revoked, ['blob:1']);
  reads[2].resolve(jpeg);
  reads[3].reject(Error('late'));
  io.enter(a);
  await flush();
  assert.deepEqual(created, [jpeg]);
  assert.equal(reads.length, 4);
});

test('duplicates share only within a page and owner, until the last visible copy leaves', async t => {
  const { tile, observers, reads, revoked, page, clicks } = setup(t, 3);
  const other = new AbortController();
  const a = tile('same'), b = tile('same'), c = tile('same', { id:'other' });
  const d = tile('same', {}, other.signal);
  const [io, next] = observers;
  io.enter(a,b,c);
  next.enter(d);
  assert.deepEqual(reads.map(r => r.entry.id), ['owner','other','owner']);
  io.leave(a);
  assert.ok(!reads[0].signal.aborted);
  for (const read of reads) read.resolve(jpeg);
  await flush();
  assert.equal(image(a), undefined);
  assert.deepEqual([b,c,d].map(node => image(node).src), ['blob:1','blob:2','blob:3']);
  const old = image(b);
  io.batch([b,-1], [a,1]);
  assert.equal(old.src, undefined);
  assert.equal(image(a).src, 'blob:1');
  io.enter(b);
  emit(old, 'error');
  emit(old, 'load');
  assert.equal(image(b).src, 'blob:1');
  assert.ok(image(b).hidden);
  emit(image(b), 'load');
  assert.ok(!image(b).hidden && fallback(b).hidden);
  emit(b, 'click');
  assert.deepEqual(clicks, ['same']);
  assert.equal(reads.length, 3);
  io.leave(a,b);
  assert.deepEqual(revoked, ['blob:1']);
  page.abort();
  assert.deepEqual(revoked, ['blob:1','blob:2']);
  assert.equal(image(d).src, 'blob:3');
  other.abort();
  assert.deepEqual(revoked, ['blob:1','blob:2','blob:3']);
});

test('read and decode failures stay clickable, do not spin, and can retry on re-entry', async t => {
  const { tile, observers, reads, created, revoked, clicks } = setup(t, 1);
  const a = tile('a'), b = tile('b');
  const [io] = observers;
  io.enter(a,b);
  reads[0].reject(Error('private'));
  await flush();
  assert.match(hint(a), /不可用/);
  assert.doesNotMatch(hint(a), /private/);
  reads[1].resolve(new Blob(['invalid'], { type:'text/plain' }));
  await flush();
  assert.deepEqual(created, []);
  assert.match(hint(b), /不可用/);
  io.enter(a,b);
  assert.equal(reads.length, 2);
  io.leave(a);
  const copy = tile('a');
  io.enter(a,copy);
  reads[2].resolve(jpeg);
  await flush();
  emit(image(copy), 'error');
  io.enter(a);
  assert.equal(reads.length, 3);
  assert.deepEqual(revoked, ['blob:1']);
  for (const node of [a,copy]) {
    assert.equal(image(node), undefined);
    assert.match(hint(node), /不可用/);
    emit(node, 'click');
  }
  assert.deepEqual(clicks, ['a','a']);
});

test('hidden pages discard images and work; restoration requires a fresh intersection', async t => {
  const { tile, observers, reads, created, revoked, page } = setup(t);
  document.hidden = true;
  const a = tile('a'), b = tile('b');
  assert.equal(observers.length, 0);
  document.hidden = false;
  emit(document, 'visibilitychange');
  observers[0].enter(a,b);
  reads[0].resolve(jpeg);
  await flush();
  document.hidden = true;
  emit(document, 'visibilitychange');
  assert.deepEqual(revoked, ['blob:1']);
  assert.ok(reads[1].signal.aborted);
  document.hidden = false;
  emit(document, 'visibilitychange');
  observers[0].enter(a,b);
  assert.equal(reads.length, 2);
  observers[1].enter(b);
  reads[2].resolve(jpeg);
  reads[1].resolve(jpeg);
  await flush();
  assert.equal(created.length, 2);
  assert.equal(image(b).src, 'blob:2');
  emit(window, 'pagehide');
  assert.deepEqual(revoked, ['blob:1','blob:2']);
  emit(window, 'pageshow');
  assert.equal(observers[2].targets.size, 2);
  assert.equal(reads.length, 3);
  page.abort();
  assert.equal(getEventListeners(document, 'visibilitychange').length, 0);
  assert.equal(getEventListeners(window, 'pageshow').length, 0);
  assert.equal(getEventListeners(window, 'pagehide').length, 0);
});
