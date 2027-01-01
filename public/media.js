// Sniff bytes before giving the browser a typed blob. The host owns its URL.
const at = (bytes, offset, signature) => {
  for (let i = 0; i < signature.length; i++)
    if (bytes[offset + i] !== signature.charCodeAt(i)) return false;
  return true;
};
const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

// JPEG dimensions follow the first start-of-frame marker, not necessarily JFIF.
function jpegSize(bytes, data) {
  if (!at(bytes,0,'\xff\xd8')) return;
  let pos = 2;
  while (bytes[pos] === 0xff) {
    while (bytes[pos] === 0xff) pos++;
    const marker = bytes[pos++];
    if (marker === 0xda || marker === 0xd9 || pos + 2 > bytes.length) return;
    const size = data.getUint16(pos);
    if (size < 2 || pos + size > bytes.length) return;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4,0xc8,0xcc].includes(marker)) {
      if (size < 8) return;
      return [data.getUint16(pos+5), data.getUint16(pos+3)];
    }
    pos += size;
  }
}

function imageSize(bytes, mime) {
  const data = view(bytes);
  if (mime === 'image/jpeg') return jpegSize(bytes,data);
  if (mime === 'image/png' && bytes.length >= 33 && at(bytes,0,'\x89PNG\r\n\x1a\n\0\0\0\rIHDR'))
    return [data.getUint32(16), data.getUint32(20)];
  if (mime === 'image/gif' && bytes.length >= 13 && (at(bytes,0,'GIF89a') || at(bytes,0,'GIF87a')))
    return [data.getUint16(6,true), data.getUint16(8,true)];
  if (mime !== 'image/webp' || !at(bytes,0,'RIFF') || !at(bytes,8,'WEBP')) return;
  // Extended canvas, lossless and lossy WebP have different dimension fields.
  if (at(bytes,12,'VP8X') && bytes.length >= 30)
    return [(data.getUint32(24,true) & 0xffffff)+1, (data.getUint32(26,true) >>> 8)+1];
  if (at(bytes,12,'VP8L') && bytes.length >= 25 && bytes[20] === 0x2f) {
    const bits = data.getUint32(21,true);
    return [(bits & 0x3fff)+1, ((bits >>> 14) & 0x3fff)+1];
  }
  if (at(bytes,12,'VP8 ') && bytes.length >= 30 && at(bytes,23,'\x9d\x01\x2a'))
    return [data.getUint16(26,true) & 0x3fff, data.getUint16(28,true) & 0x3fff];
}

const images = { jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', gif:'image/gif', webp:'image/webp' };
const tooLarge = (w,h) => w > 32768 || h > 32768 || w*h > 40_000_000;
export const imageViewer = {
  native:true,
  extensions:Object.keys(images),
  async render({ bytes, src, extension, title, signal, el, button, objectURL, tools, stage, report }) {
    if (signal.aborted) return;
    const mime = images[extension];
    if (!src) {
      const [w,h] = imageSize(bytes,mime) || [];
      if (!w || !h) return report('图片格式不匹配或已损坏');
      if (tooLarge(w,h)) return report('图片尺寸过大');
    }
    const img = el('img','preview-image');
    img.alt = title;
    img.addEventListener('error', () => report('图片解码失败'), { signal });
    img.addEventListener('load', () => {
      if (tooLarge(img.naturalWidth,img.naturalHeight)) return report('图片尺寸过大');
      const zoom = factor => {
        const round = factor > 1 ? Math.ceil : Math.floor;
        img.width = Math.min(65536, Math.max(1, round(img.width * factor)));
      };
      tools.append(button('缩小', () => zoom(0.8)), button('放大', () => zoom(1.25)),
        button('适应', () => img.removeAttribute('width')), button('原图', () => { img.width = img.naturalWidth; }));
    }, { signal, once:true });
    signal.addEventListener('abort', () => img.removeAttribute('src'), { once:true });
    img.src = src || objectURL(mime);
    stage.append(img);
  },
};

const textExtensions = [
  'txt','md','markdown','log','csv','tsv','json','jsonl','ndjson','yaml','yml','toml','ini','conf',
  'js','mjs','cjs','jsx','ts','tsx','css','py','rb','php','java','kt','swift','go','rs','c','h','cpp',
  'hpp','cs','sql','sh','bash','zsh','lua','r','diff','patch','srt','vtt',
];
const textLimit = 1024 * 1024;
export const textViewer = {
  extensions:textExtensions, maxBytes:textLimit,
  async render({ bytes, extension, signal, el, stage, report }) {
    if (signal.aborted) return;
    if (!textExtensions.includes(extension)) return report('不支持此文本格式');
    if (bytes.length > textLimit) return report('文本过大');
    let text;
    try { text = new TextDecoder('utf-8',{ fatal:true }).decode(bytes); }
    catch { return report('文本不是有效的 UTF-8'); }
    if (/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f-\x9f]/.test(text) || text.startsWith('%PDF-'))
      return report('二进制文件无法按文本预览');
    // Reject documents renamed as text. Markup embedded in code remains inert.
    let start = text.trimStart();
    while (start.startsWith('<!--')) {
      const end = start.indexOf('-->',4);
      if (end === -1) break;
      start = start.slice(end+3).trimStart();
    }
    if (/^<(?:!doctype\b|\?xml\b|[a-z][\w:-]*[\s/>])/i.test(start)) return report('不支持网页或矢量图预览');
    stage.append(el('pre','preview-text',text));
  },
};

function mp3(bytes) {
  let pos = 0;
  if (at(bytes,0,'ID3')) {
    // ID3v2 length is stored as four 7-bit bytes, excluding header and footer.
    if (bytes.length < 10 || bytes[3] < 2 || bytes[3] > 4) return false;
    for (const n of bytes.subarray(6,10)) {
      if (n > 127) return false;
      pos = pos * 128 + n;
    }
    pos += bytes[3] === 4 && (bytes[5] & 16) ? 20 : 10;
  }
  return pos + 4 <= bytes.length && bytes[pos] === 255 && (bytes[pos+1] & 0xe6) === 0xe2 &&
    (bytes[pos+1] & 24) !== 8 && (bytes[pos+2] & 0xf0) !== 0xf0 && (bytes[pos+2] & 12) !== 12;
}
const ogg = b => b.length >= 27 && at(b,0,'OggS\0');
function mp4(bytes) {
  if (bytes.length < 16 || !at(bytes,4,'ftyp')) return false;
  const size = view(bytes).getUint32(0);
  const brand = String.fromCharCode(...bytes.subarray(8,12));
  return size >= 16 && size <= bytes.length && /^(?:iso[2-9m]|mp4[12]|M4[AVB] |avc1|dash|MSNV|qt  )$/.test(brand);
}

function player(tag, formats) {
  return {
    native:true,
    extensions:Object.keys(formats),
    async render({ bytes, src, extension, signal, el, objectURL, stage, report }) {
      if (signal.aborted) return;
      if (!Object.hasOwn(formats,extension)) return report('不支持此媒体格式');
      const [mime, matches] = formats[extension];
      if (!src && !matches(bytes)) return report('媒体格式不匹配或已损坏');
      const media = el(tag,`preview-${tag}`);
      media.controls = true;
      media.preload = 'metadata';
      if (tag === 'video') media.playsInline = true;
      media.addEventListener('error', () => report('浏览器无法播放此媒体'), { signal });
      signal.addEventListener('abort', () => {
        media.pause();
        media.removeAttribute('src');
        media.load();
      }, { once:true });
      media.src = src || objectURL(mime);
      stage.append(media);
    },
  };
}

// No script queue, object URLs or original reads. The browser chooses when
// to load the small derivative. The button still works if the image fails.
export function nativeThumbnails(provider) {
  return (entry,{el,signal,deny,preview}) => {
    const button = el('button','sb-thumbnail');
    button.type = 'button';
    button.setAttribute('aria-label',`预览 ${entry.title || entry.extension}`);
    button.addEventListener('click',preview,{signal});
    const image = el('img','sb-thumb-image');
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    const src = !signal.aborted && provider.url(entry,'thumbnail');
    function fallback() {
      image.replaceWith(el('span','sb-thumb-fallback','缩略图不可用，点击预览'));
    }
    button.append(image);
    if (entry.kind === 'video' || entry.kind === 'audio') button.append(el('span','sb-thumb-play','▶'));
    if (entry.kind === 'pdf') button.append(el('span','sb-thumb-pdf','PDF'));
    if (src) {
      image.addEventListener('error',()=>{ fallback(); provider.checkAccess?.({signal,deny}); },{once:true,signal});
      signal.addEventListener('abort',()=>image.removeAttribute('src'),{once:true});
      image.src = src;
    } else fallback();
    return button;
  };
}

export const audioViewer = player('audio',{
  mp3:['audio/mpeg',mp3],
  wav:['audio/wav',b => at(b,0,'RIFF') && at(b,8,'WAVE')],
  flac:['audio/flac',b => at(b,0,'fLaC') && b.length >= 42],
  ogg:['audio/ogg',ogg], oga:['audio/ogg',ogg], opus:['audio/ogg',ogg],
  m4a:['audio/mp4',mp4],
});
export const videoViewer = player('video',{
  mp4:['video/mp4',mp4], m4v:['video/mp4',mp4], mov:['video/quicktime',mp4],
  webm:['video/webm',b => at(b,0,'\x1a\x45\xdf\xa3') &&
    String.fromCharCode(...b.subarray(4,128)).includes('\x42\x82\x84webm')],
  ogv:['video/ogg',ogg],
});
