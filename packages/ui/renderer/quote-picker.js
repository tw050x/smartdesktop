// What a thread on words is about, while its first message is written: the text round them, the
// words chosen strong and the rest faded, with a handle at each end to drag (taken from SmartDoc's
// quoteCard, margin-review.js, the user's choice there, 2026-12-02; SmartSpec's written pages since
// 2026-12-10). The handles snap to whole words, never crossing (a word at least stays chosen).
// `text` is textOf's (comments.js), `blocks` where its blocks start (each on a line of its own here),
// `start` and `end` what's chosen; `onChange(start, end)` as they're dragged. Its styles are the
// app's (`.quote-card`, `.quote-word`, `.quote-chosen`, `.quote-handle`).

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

export function quotePicker({ text, blocks = new Set(), start, end, onChange = () => {} }) {
  const card = el('div', 'quote-card');
  const words = (from, to, into) => {
    for (const m of text.slice(from, to).matchAll(/\s+|\S+/g)) {
      const at = from + m.index;
      if (/\s/.test(m[0])) into.append(blocks.has(at + m[0].length) ? document.createElement('br') : m[0]);
      else {
        const word = el('span', 'quote-word', m[0]);
        word.dataset.s = at;
        word.dataset.e = at + m[0].length;
        into.append(word);
      }
    }
  };
  const handle = (edge) => {
    const one = el('span', `quote-handle ${edge}`);
    one.dataset.edge = edge;
    return one;
  };
  const paint = () => {
    const scroll = card.scrollTop;
    card.replaceChildren();
    words(0, start, card);
    const chosen = el('span', 'quote-chosen');
    words(start, end, chosen);
    // Each handle inside the word it's at, so it wraps with that word.
    const inChosen = chosen.querySelectorAll('.quote-word');
    inChosen[0]?.prepend(handle('start'));
    inChosen[inChosen.length - 1]?.append(handle('end'));
    card.append(chosen);
    words(end, text.length, card);
    card.scrollTop = scroll;
  };
  paint();
  // Opened with what's chosen a third of the way down.
  requestAnimationFrame(() => {
    const chosen = card.querySelector('.quote-chosen');
    if (chosen) card.scrollTop = Math.max(0, chosen.offsetTop - card.clientHeight / 3);
  });

  // Dragging a handle: the word nearest the pointer, its start for the start handle, its end for
  // the end one.
  let dragging = null;
  let point = null;
  let frame = 0;
  const nearestWord = (x, y) => {
    const hit = card.ownerDocument.elementFromPoint(x, y)?.closest?.('.quote-word');
    if (hit && card.contains(hit)) return hit;
    let best = null;
    let bestD = Infinity;
    for (const word of card.querySelectorAll('.quote-word')) {
      const r = word.getBoundingClientRect();
      const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      const d = dy * 4 + dx; // a line's words before the next line's
      if (d < bestD) {
        bestD = d;
        best = word;
      }
    }
    return best;
  };
  const follow = () => {
    if (!dragging || !point) return;
    const word = nearestWord(point.x, point.y);
    if (!word) return;
    const s = Number(word.dataset.s);
    const e = Number(word.dataset.e);
    let next = null;
    if (dragging === 'start' && s < end && s !== start) next = { start: s, end };
    if (dragging === 'end' && e > start && e !== end) next = { start, end: e };
    if (!next) return;
    ({ start, end } = next);
    paint();
    onChange(start, end);
  };
  // Near the card's top or bottom while dragging, it scrolls, faster the nearer.
  const edgeScroll = () => {
    frame = 0;
    if (!dragging || !point) return;
    const r = card.getBoundingClientRect();
    const by = point.y < r.top + 28 ? -Math.min(14, (r.top + 28 - point.y) / 2) : point.y > r.bottom - 28 ? Math.min(14, (point.y - r.bottom + 28) / 2) : 0;
    if (by) {
      const was = card.scrollTop;
      card.scrollTop += by;
      if (card.scrollTop !== was) follow();
    }
    frame = requestAnimationFrame(edgeScroll);
  };
  card.addEventListener('pointerdown', (event) => {
    const one = event.target.closest?.('.quote-handle');
    if (!one || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    dragging = one.dataset.edge;
    point = { x: event.clientX, y: event.clientY };
    card.setPointerCapture(event.pointerId);
    card.classList.add('dragging', `dragging-${dragging}`);
    frame ||= requestAnimationFrame(edgeScroll);
  });
  card.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    point = { x: event.clientX, y: event.clientY };
    follow();
  });
  const stop = () => {
    if (!dragging) return;
    card.classList.remove('dragging', `dragging-${dragging}`);
    dragging = null;
    point = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  };
  card.addEventListener('pointerup', stop);
  card.addEventListener('pointercancel', stop);
  card.addEventListener('lostpointercapture', stop);
  return card;
}
