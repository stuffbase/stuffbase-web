import { bucketRow, cell, checkGroup, projection } from './buckets.js';
import { numberText } from './format.js';
import { compositeCover, defaultViews } from './render.js';

export function recordHeader({ el, views = defaultViews }) {
  const head = el('li', 'list-label');
  head.setAttribute('role', 'presentation');
  if (views.columns === defaultViews.columns) head.classList.add('schema-header');
  for (const name of views.columns) head.append(el('span', '', name));
  return head;
}

export function recordCard(item, labels, card, ctx) {
  const view = (ctx.views ?? defaultViews).resolve(item.type, ctx.model);
  return ctx.state.layout === 'grid'
    ? view.card(item, labels, card, ctx, view)
    : view.list(item, labels, card, ctx, view);
}

export function groupCard(group, ctx, index) {
  const { el, state, names, model, views = defaultViews } = ctx;
  checkGroup(group, state.groups);
  if (model?.groupProjection === true && group.data) {
    const cover = el('span', 'schema-face group-cover');
    cover.setAttribute('aria-hidden', 'true');
    cover.append(ctx.icon('group'));
    return bucketRow(group, projection(ctx), ctx, index, cover);
  }
  // Older hosts supply real samples instead of projected group fields.
  const row = el('li');
  const pick = ctx.button('', () => ctx.open(group), 'bucket');
  const parts = group.parts.map((part) => cell(part, ctx));
  const axes = el('span', 'bucket-name');
  axes.append(...parts);
  const unit = views.unit(state);
  const count = el('span', 'number', `${numberText(group.count)} ${unit}`);
  pick.title = parts.map((p) => `${p.dataset.axis}：${p.title}`).join(' · ');
  pick.setAttribute('aria-label', `${pick.title}，${names[state.class] || '资料'}数：${count.textContent}`);

  const seen = new Set();
  const tiles = [];
  for (const sample of group.samples || []) {
    if (tiles.length === 3) break;
    const key = views.sampleKey(sample);
    if (key != null && seen.has(key)) continue;
    if (key != null) seen.add(key);
    const view = views.resolve(sample.type, model);
    tiles.push(ctx.sampleFace ? ctx.sampleFace(sample,ctx) : view.face(sample, ctx, { compact: true }));
  }

  pick.append(compositeCover(tiles, ctx, { emptyIcon: 'group' }), axes, count);
  row.append(pick);
  return row;
}
