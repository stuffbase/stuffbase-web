import test from 'node:test';
import assert from 'node:assert/strict';
import { imageViewer, textViewer, audioViewer, videoViewer } from '../public/media.js';

const binary = s => Uint8Array.from(s, c => c.charCodeAt(0));
const utf8 = s => new TextEncoder().encode(s);
const el = (tag, cls, textContent) => Object.assign(new EventTarget(), {
  tag, cls, textContent, children:[],
  append(...nodes) { this.children.push(...nodes); },
  removeAttribute(name) { delete this[name]; },
  pause() { this.paused = true; },
  load() { this.reset = !this.src; },
});
async function render(viewer,extension,bytes,controller = new AbortController()) {
  const stage = el('div'), tools = el('div'), errors = [], urls = [];
  await viewer.render({ bytes, extension, title:'sample', signal:controller.signal, el, stage, tools,
    button:(text,click) => ({text,click}),
    objectURL(mime) { urls.push(mime); return 'blob:local'; },
    report(message) { errors.push(message); controller.abort(); },
  });
  return { node:stage.children[0], buttons:tools.children, errors, urls, controller };
}

async function rejects(viewer,ext,bytes) {
  const {node,urls,errors} = await render(viewer,ext,bytes);
  assert.equal(node,undefined,ext);
  assert.deepEqual(urls,[]);
  assert.equal(errors.length,1,ext);
  assert.doesNotMatch(errors[0],/private/);
}

test('UTF-8 text, code and JSON use a single inert pre and never create a URL',async()=>{
  for (const [ext,text] of [['txt',''],['txt','正文\n<img src="https://example.org">'],
    ['md','![sample](https://example.org/image)'],['js','alert("<script>")'],['json','{"data":"<svg onload=alert(1)>"}']]) {
    const {node,urls,errors} = await render(textViewer,ext,utf8('\ufeff'+text));
    assert.deepEqual(errors,[]);
    assert.deepEqual(urls,[]);
    assert.equal(node.tag,'pre');
    assert.equal(node.textContent,text);
    assert.deepEqual(node.children,[]);
  }
});

test('reject unsupported extensions, renamed documents, controls, invalid UTF-8 and oversized text',async()=>{
  for (const ext of ['svg','html','htm','xhtml']) {
    assert.ok(!textViewer.extensions.includes(ext));
    await rejects(textViewer,ext,utf8('private'));
  }
  for (const s of ['private\0','private\x1b','%PDF-1.7','<!-- private -->\n <SVG/>',
    '<?xml version="1.0"?><svg/>','  <!doctype html>','<HTML>','<script>private</script>'])
    await rejects(textViewer,'txt',utf8(s));
  await rejects(textViewer,'txt',binary('\xc0\x80'));
  await rejects(textViewer,'txt',new Uint8Array(textViewer.maxBytes+1).fill(65));
});

// Header fixtures only: the browser, not this plugin, is responsible for decoding.
const gif = binary('GIF89a\x01\0\x01\0\0\0\0');
const png = binary('\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01'+'\0'.repeat(9));
const jpeg = binary('\xff\xd8\xff\xe1\0\x04AB\xff\xff\xc2\0\x0b\x08\0\x01\0\x01\x01\x01\x11\0');
const webp = binary('RIFF\x16\0\0\0WEBPVP8X\x0a\0\0\0'+'\0'.repeat(10));
test('image header checks support each format, padding and nonzero byte offsets',async()=>{
  for (const [ext,bytes] of [['jpg',jpeg],['png',png],['gif',gif],['webp',webp],
    ['webp',binary('RIFF\x12\0\0\0WEBPVP8L\x05\0\0\0\x2f\0\0\0\0\0')],
    ['webp',binary('RIFF\x16\0\0\0WEBPVP8 \x0a\0\0\0\0\0\0\x9d\x01\x2a\x01\0\x01\0')]]) {
    const offset = Uint8Array.of(42,...bytes).subarray(1);
    const {node,urls} = await render(imageViewer,ext,offset);
    assert.deepEqual(urls,[`image/${ext==='jpg'?'jpeg':ext}`]);
    assert.equal(node.tag,'img');
    assert.equal(node.src,'blob:local');
    await rejects(imageViewer,ext,bytes.subarray(0,10));
  }
});

test('reject mismatched signatures and excessive image dimensions before creating a blob',async()=>{
  await rejects(imageViewer,'png',gif);
  await rejects(imageViewer,'jpg',binary('\xff\xd8\xff\xe1\xff\xff'));
  for (const [ext,bytes,offset] of [['jpeg',jpeg,14],['gif',gif,6],['webp',webp,24],['png',png,16]]) {
    const oversized = bytes.slice();
    oversized.fill(255,offset,offset+2);
    await rejects(imageViewer,ext,oversized);
  }
  const large = png.slice();
  for (const offset of [16,20]) new DataView(large.buffer).setUint32(offset,7000);
  await rejects(imageViewer,'png',large);
});

test('image zoom starts from rendered size, can restore fit, and cancels stale loads',async()=>{
  const {node,buttons,controller,errors} = await render(imageViewer,'png',png);
  Object.assign(node,{width:100,naturalWidth:500,naturalHeight:500});
  node.dispatchEvent(new Event('load'));
  const click = label => buttons.find(b=>b.text===label).click();
  click('放大'); assert.equal(node.width,125);
  click('缩小'); assert.equal(node.width,100);
  click('原图'); assert.equal(node.width,500);
  click('适应'); assert.equal(node.width,undefined);
  controller.abort();
  assert.equal(node.src,undefined);
  node.dispatchEvent(new Event('error'));
  assert.deepEqual(errors,[]);
  const stale = await render(imageViewer,'gif',gif);
  stale.controller.abort();
  stale.node.dispatchEvent(new Event('load'));
  assert.deepEqual(stale.buttons,[]);
});

const mp4 = binary('\0\0\0\x10ftypisom\0\0\0\0');
const mp3 = binary('ID3\x04\0\0\0\0\0\x01A\xff\xfb\x90\0');
test('an already closed preview never appends nodes, creates URLs or reports errors',async()=>{
  const controller = new AbortController();
  controller.abort();
  for (const [viewer,ext,bytes] of [[imageViewer,'png',png],[textViewer,'txt',utf8('text')],
    [audioViewer,'mp3',mp3],[videoViewer,'mp4',mp4]]) {
    const {node,urls,errors} = await render(viewer,ext,bytes,controller);
    assert.equal(node,undefined);
    assert.deepEqual(urls,[]);
    assert.deepEqual(errors,[]);
  }
});

test('native media players have controls, no autoplay and release sources on abort',async()=>{
  for (const [ext,bytes,mime] of [['mp3',mp3,'audio/mpeg'],['mp3',mp3.subarray(11),'audio/mpeg'],
    ['wav',binary('RIFF\0\0\0\0WAVE'),'audio/wav'],['m4a',mp4,'audio/mp4'],['mp4',mp4,'video/mp4'],
    ['webm',binary('\x1a\x45\xdf\xa3\x87\x42\x82\x84webm'),'video/webm']]) {
    const tag = mime.split('/')[0];
    const {node,controller,urls,errors} = await render(tag==='audio'?audioViewer:videoViewer,ext,bytes);
    assert.deepEqual(urls,[mime]);
    assert.equal(node.tag,tag);
    assert.equal(node.controls,true);
    assert.ok(!node.autoplay);
    controller.abort();
    assert.ok(node.paused && node.reset);
    node.dispatchEvent(new Event('error'));
    assert.deepEqual(errors,[]);
  }
});

test('native media uses its assigned resource and detaches it on close without a blob',async()=>{
  for (const [viewer,extension] of [[imageViewer,'jpg'],[audioViewer,'wav'],[videoViewer,'mp4']]) {
    const stage = el('div'), ctl = new AbortController();
    assert.equal(viewer.native,true);
    await viewer.render({extension,src:'/fixture/view',signal:ctl.signal,el,stage,report:assert.fail});
    const node = stage.children[0];
    assert.equal(node.src,'/fixture/view');
    if (node.tag !== 'img') assert.equal(node.preload,'metadata');
    ctl.abort();
    assert.equal(node.src,undefined);
  }
  assert.ok(!textViewer.native);
});

test('invalid headers fail closed; native decode errors report once and stop playback',async()=>{
  for (const viewer of [imageViewer,audioViewer,videoViewer])
    for (const ext of viewer.extensions) await rejects(viewer,ext,utf8('private'));
  await rejects(audioViewer,'mp3',mp3.subarray(0,11));
  await rejects(videoViewer,'mp4',binary('\0\0\0\x10ftypavif\0\0\0\0'));
  const {node,errors} = await render(videoViewer,'mp4',mp4);
  node.dispatchEvent(new Event('error'));
  node.dispatchEvent(new Event('error'));
  assert.equal(errors.length,1);
  assert.ok(node.paused && node.reset);
});
