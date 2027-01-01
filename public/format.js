// Display only: filters and titles keep the original strings. In particular,
// Date would fill in missing components and convert offsets to local time.
export function byteText(value) {
  const raw = String(value ?? '');
  if (!/^\d+$/.test(raw)) return raw;
  const n = BigInt(raw);
  if (n < 1024n) return `${numberText(raw)} B`;
  let divisor = 1024n;
  let unit = 'KiB';
  for (const next of ['MiB', 'GiB', 'TiB', 'PiB', 'EiB']) {
    if (n < divisor * 1024n) break;
    divisor *= 1024n;
    unit = next;
  }
  const tenths = (n * 10n + divisor / 2n) / divisor;
  return `${tenths / 10n}.${tenths % 10n} ${unit}`;
}

function calendar(value) {
  const match = /^(\d{4}|-)(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value);
  if (!match) return null;
  const [, prefix, month, day] = match;
  const year = prefix === '-' ? '' : prefix;
  if (!year && !day) return null;
  return {
    year: year ? `${year}年` : '',
    month: month ? `${Number(month)}月` : '',
    day: day ? `${Number(day)}日` : '',
  };
}

function dateParts(value) {
  const raw = String(value ?? '');
  const match = /^(?:(\d{4}-\d{2}-\d{2})T)?(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:\d{2})?$/.exec(raw);
  if (!match) return calendar(raw);
  const [, date, clock, offset] = match;
  const zone = offset === 'Z' ? 'UTC' : offset ? `UTC${offset}` : '';
  return { ...(date ? calendar(date) : {}), clock, zone };
}

function renderDate({ year = '', month = '', day = '', clock, zone }) {
  return [year + month + day, clock, zone].filter(Boolean).join(' ');
}

export function dateText(value) {
  const parts = dateParts(value);
  return parts ? renderDate(parts) : String(value ?? '');
}

export function dateRange(start, end) {
  if (start === end) return dateText(start);
  const a = dateParts(start);
  const b = dateParts(end);
  if (!a || !b) return `${dateText(start)} – ${dateText(end)}`;
  if (a.zone !== b.zone) {
    if (a.clock && !a.zone && b.zone) a.zone = '（未标时区）';
    if (b.clock && !b.zone && a.zone) b.zone = '（未标时区）';
    return `${renderDate(a)} – ${renderDate(b)}`;
  }

  // Shorten only shared components, never a boundary with coarser precision.
  if (a.year === b.year && b.month) {
    b.year = '';
    if (a.month === b.month && b.day) {
      b.month = '';
      if (a.day === b.day && b.clock) b.day = '';
    }
  }
  return `${renderDate({ ...a, zone: '' })} – ${renderDate(b)}`;
}

export function numberText(value) {
  const raw = String(value ?? '');
  if (!/^\d{4,}$/.test(raw)) return raw;
  const first = raw.length % 3 || 3;
  return raw.slice(0, first) + raw.slice(first).replace(/\d{3}/g, ',$&');
}

export function numberRange(start, end) {
  if (start === end) return numberText(start);
  return `${numberText(start)} – ${numberText(end)}`;
}

export function byteRange(start, end) {
  if (start === end) return byteText(start);
  return `${byteText(start)} – ${byteText(end)}`;
}

export function description(field, filter, views) {
  const { op, value, end } = filter;
  if (value == null) return '';
  if (value === '') return '空串';
  const raw = String(value);
  if (op === 'prefix' || op === 'suffixAny') return raw;
  const formatted = views?.format(field, filter);
  if (formatted != null) return formatted;
  switch (field?.kind) {
    case 'Bool':
      return raw === 'true' ? '是' : raw === 'false' ? '否' : raw;
    case 'Link':
      return `#${raw}`;
    case 'UInt':
      return op === 'range' ? numberRange(value, end) : numberText(value);
    case 'DateTime':
      return op === 'range' ? dateRange(value, end) : dateText(value);
    default:
      return raw;
  }
}
