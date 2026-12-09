// Text anchors: { page, start, end, text }, where start/end are character offsets into the page's
// text. A page's text is its pdf.js text items joined in order, with a newline after each item
// that ends a line (the same rule as src/main/anchors.js, which resolves the AI's quotes).
// pdf.js's text layer makes one span per text item, in order, so offsets map onto spans exactly.

const pages = new Map(); // page number → { text, spans: [{ el, start, end }], contentEl }

export function clearPages() {
  pages.clear();
}

// Call once a page's text layer has rendered. `items` are the text content items given to the
// text layer; `textDivs` is the layer's spans (one per item with a string).
export function registerPage(pageNumber, items, textDivs, contentEl) {
  pages.set(pageNumber, pageModel(items, textDivs, contentEl));
}

// A drawn page's text and where each part of it is on the page.
export function pageModel(items, textDivs, contentEl) {
  let text = '';
  const spans = [];
  items.filter((item) => typeof item.str === 'string').forEach((item, i) => {
    const start = text.length;
    text += item.str;
    spans.push({ el: textDivs[i], start, end: text.length });
    if (item.hasEOL) text += '\n';
  });
  return { text, spans, contentEl };
}

export const pageTexts = () => [...pages.keys()].sort((a, b) => a - b).map((n) => pages.get(n).text);
export const pageText = (pageNumber) => pages.get(pageNumber)?.text ?? '';
// A page's text from its text items, for a page that isn't drawn.
export const textOfItems = (items) => pageModel(items, [], null).text;

// The current selection as anchors, one per page it touches (empty if nothing is selected).
export function selectionAnchors() {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return [];
  const range = selection.getRangeAt(0);
  const anchors = [];
  for (const [page, { text, spans }] of pages) {
    let start = Infinity;
    let end = -Infinity;
    for (const span of spans) {
      if (!span.el.isConnected || !range.intersectsNode(span.el)) continue;
      const length = span.end - span.start;
      const from = span.el.contains(range.startContainer) ? offsetIn(span.el, range.startContainer, range.startOffset) : 0;
      const to = span.el.contains(range.endContainer) ? offsetIn(span.el, range.endContainer, range.endOffset) : length;
      start = Math.min(start, span.start + from);
      end = Math.max(end, span.start + to);
    }
    if (end > start) anchors.push({ page, start, end, text: text.slice(start, end) });
  }
  return anchors.sort((a, b) => a.page - b.page);
}

// Character offset of (node, offset) within a span.
function offsetIn(span, node, offset) {
  if (node === span) return [...span.childNodes].slice(0, offset).reduce((n, c) => n + (c.textContent?.length ?? 0), 0);
  const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
  let count = 0;
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (t === node) return count + offset;
    count += t.length;
  }
  return count;
}

// Rectangles covering an anchor, in the page's unscaled (drawn) coordinates.
export function anchorRects(anchor) {
  const page = pages.get(anchor.page);
  return page ? rangeRects(page, anchor.start, anchor.end) : [];
}

// Rectangles covering a range of a page's text (a pageModel), in its unscaled coordinates.
export function rangeRects(page, start, end) {
  const box = page.contentEl.getBoundingClientRect();
  const scale = box.width / page.contentEl.offsetWidth || 1;
  const rects = [];
  for (const span of page.spans) {
    if (span.end <= start || span.start >= end || !span.el.firstChild) continue;
    const node = span.el.firstChild;
    const range = document.createRange();
    range.setStart(node, Math.max(0, start - span.start));
    range.setEnd(node, Math.min(node.length, end - span.start));
    for (const r of range.getClientRects()) {
      if (r.width < 0.5) continue;
      rects.push({ x: (r.left - box.left) / scale, y: (r.top - box.top) / scale, width: r.width / scale, height: r.height / scale });
    }
  }
  return rects;
}

// How far the page's text runs across the line at a rectangle (unscaled coordinates): { left,
// right } of every span sharing its line, so wording put there flows in the text's own column.
export function lineExtent(pageNumber, rect) {
  const page = pages.get(pageNumber);
  if (!page) return { left: rect.x, right: rect.x + rect.width };
  const box = page.contentEl.getBoundingClientRect();
  const scale = box.width / page.contentEl.offsetWidth || 1;
  let left = rect.x;
  let right = rect.x + rect.width;
  const middle = rect.y + rect.height / 2;
  for (const span of page.spans) {
    if (!span.el.isConnected || !span.el.firstChild) continue;
    const r = span.el.getBoundingClientRect();
    const top = (r.top - box.top) / scale;
    const bottom = (r.bottom - box.top) / scale;
    if (top > middle || bottom < middle) continue;
    left = Math.min(left, (r.left - box.left) / scale);
    right = Math.max(right, (r.right - box.left) / scale);
  }
  return { left, right };
}

// The text layer's span holding a character of a page's text, for its font.
export function spanAt(pageNumber, offset) {
  return pages.get(pageNumber)?.spans.find((s) => s.start <= offset && offset < s.end)?.el ?? null;
}

// The text position nearest a point (client coordinates) on a page, for starting or extending a
// selection from the space between the text: { node, offset } in a span's text node, or null if
// the page has no text. Text on the same line as the point wins; otherwise the nearest line. Left
// of a line's text is its start, right of it its end.
export function nearestTextPosition(contentEl, x, y) {
  const page = [...pages.values()].find((p) => p.contentEl === contentEl);
  let best = null;
  for (const span of page?.spans ?? []) {
    const node = span.el.firstChild;
    if (!span.el.isConnected || node?.nodeType !== Node.TEXT_NODE || !node.length) continue;
    const r = span.el.getBoundingClientRect();
    const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
    const score = dy * 1000 + dx; // the line matters more than how far along it
    if (!best || score < best.score) best = { score, node, r };
  }
  if (!best) return null;
  const { node, r } = best;
  if (x <= r.left) return { node, offset: 0 };
  if (x >= r.right) return { node, offset: node.length };
  const caret = document.caretRangeFromPoint(x, Math.min(Math.max(y, r.top + 1), r.bottom - 1));
  if (caret?.startContainer === node) return { node, offset: caret.startOffset };
  // Between characters the caret can land outside the span: estimate from the width instead.
  return { node, offset: Math.round(((x - r.left) / r.width) * node.length) };
}

// Where a page's text breaks into blocks: the newlines (offsets into the text) ending a line that
// stops well short of the page's usual line (a title, a list item's last line, a paragraph's last
// line) or followed by a blank one. A PDF's text has a newline after every line, and its bullets are
// often drawn, not text, so this is how a list item is told from the next (the user found a long
// press on one took every bullet in the list).
export function blockBreaks(text) {
  const lines = [];
  let from = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i < text.length && text[i] !== '\n') continue;
    lines.push({ from, to: i, length: text.slice(from, i).trim().length });
    from = i + 1;
  }
  const long = lines.map((l) => l.length).filter((n) => n >= 20).sort((x, y) => x - y);
  const usual = long.length ? long[Math.floor((long.length - 1) * 0.9)] : 0;
  const breaks = new Set();
  lines.forEach((line, i) => {
    if (line.to >= text.length) return;
    const next = lines[i + 1];
    if (line.length < usual * 0.8 || !next?.length || !line.length) breaks.add(line.to);
  });
  return breaks;
}

// The sentence at a point on a page (the text nearest it, to its sentence's ends, within its block:
// see blockBreaks), as an anchor: what a long press on a page with nothing selected is about
// (app-shell.js). Null off the text.
export function sentenceAnchorAt(contentEl, x, y) {
  const entry = [...pages.entries()].find(([, p]) => p.contentEl === contentEl);
  const at = entry && nearestTextPosition(contentEl, x, y);
  if (!at) return null;
  const [page, { text, spans }] = entry;
  const span = spans.find((s) => s.el.firstChild === at.node || s.el.contains(at.node));
  if (!span) return null;
  const offset = span.start + at.offset;
  const breaks = blockBreaks(text);
  // A sentence ends at . ! or ? before a space or the text's end (not 12.5 or e.g.x).
  const endsAt = (i) => /[.!?]/.test(text[i]) && (i + 1 >= text.length || /\s/.test(text[i + 1]));
  // Back to the end of the last sentence or block, on to the end of this one.
  let start = offset;
  while (start > 0 && !breaks.has(start - 1) && !(endsAt(start - 2) && /\s/.test(text[start - 1]))) start--;
  let end = offset;
  while (end < text.length && !breaks.has(end) && !endsAt(end)) end++;
  if (end < text.length && endsAt(end)) end++;
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return end > start ? { page, start, end, text: text.slice(start, end) } : null;
}

export const pageContent = (pageNumber) => pages.get(pageNumber)?.contentEl;
export const pageNumbers = () => [...pages.keys()];
