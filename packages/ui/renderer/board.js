// The focus view's layout, as numbers only (board-view.js draws it). Every item in a schematic has a
// box on the board: its centre and its full size, as fractions of the board's width and height, so a
// layout survives the window changing size, and which is in front. How big an item shows depends on
// how close its outer edge is to the window's side: at full size in the middle, smaller the closer
// it gets, and at its smallest a compact card by the time its edge reaches the side. The user places
// things by dragging them. A layout is kept on this computer for each schematic, never with it.

// Distances of an item's outer edge (the one nearer the window's side) from that side, as fractions
// of the board's width. Where an item starts to shrink is the focus area's edge (fullFrom, below).
export const SMALLEST_BY = 0.03; // by here it's at its smallest, and from here out it's its card
export const SMALLEST_SCALE = 0.18; // its smallest (the user found 0.25 left cards mostly empty)
export const MIDDLE_CENTRE = 0.1; // without a known edge, a centre this far inside fullFrom counts as the middle
export const EDGE = 0.07; // and centres nearer than this to a side as cards
export const FILL = [0.2, 0.8]; // the focus area as it usually is: what a lone item in the middle fills, across
export const DEFAULT_SIZE = { w: 0.45, h: 0.72 }; // an item's full size until the user sizes it
export const MARGIN = 16; // px around the board's edges, and between stacked cards

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// The focus area: the middle of the board that a lone item fills, and that an item dragged to the
// board's top fills, alone or in half of it, beside another. How wide it is, a fraction of the
// board's width, is the user's: set with the bars at its edges (see board-view.js) and kept for
// every schematic alike; a board's size (`board`, in px) carries it as `focus`. Never so narrow
// that it's no use (FOCUS_LEAST px at least, and FOCUS_LIMITS[0]), nor so wide that the sides can't
// hold their cards.
export const FOCUS_WIDTH = FILL[1] - FILL[0];
export const FOCUS_LIMITS = [0.3, 0.68];
export const FOCUS_LEAST = 420; // px
export function focusLimits(width) {
  const high = FOCUS_LIMITS[1];
  return [Math.min(high, Math.max(FOCUS_LIMITS[0], FOCUS_LEAST / Math.max(1, width))), high];
}
export const focusOf = (board = {}) => {
  const [low, high] = focusLimits(board.width ?? 0);
  return clamp(board.focus ?? FOCUS_WIDTH, low, high);
};
const fromSide = (cx) => Math.min(cx, 1 - cx);

// Where items start to shrink: the focus area's edge (the user's choice: resizing the focus area is
// what sets where cards begin to scale down). An item whose outer edge is this far in or more is
// open at full size. The board showing sets it as its focus area changes (setFocusWidth); it's one
// for every board alike, as the focus area's width is. The usual focus area gives 0.2.
const EPSILON = 1e-6; // so what fills the focus area, its edge exactly there, counts as in it
let fullFromNow = (1 - FOCUS_WIDTH) / 2;
export const fullFrom = () => fullFromNow;
export function setFocusWidth(focus) {
  fullFromNow = (1 - clamp(focus, 0, FOCUS_LIMITS[1])) / 2;
}

// The scale an open item shows at, its outer edge `e` from the side: 1 from fullFrom in, falling
// steadily to its smallest (`least`, see leastScale) by SMALLEST_BY.
export function scaleAtEdge(e, least = SMALLEST_SCALE) {
  const from = fullFromNow;
  return 1 - (1 - least) * clamp((from - EPSILON - e) / (from - EPSILON - SMALLEST_BY), 0, 1);
}

// How small an item can get at the side: as small as its card's face (its kind's icon, its title, and
// a row for each tag under it, such as New or its draft) still fits with room round it, between
// LEAST_SCALE[0] and LEAST_SCALE[1]. Items start the same size, and all scaled down alike they made
// a side of cards all the same size (the user's choice: some variety, a card with a short title
// smaller as it needs less room). Always its full size's shape. `full` is its full size in px;
// `measure(text, px)` the width of `text` in the card's title font at that size.
export const LEAST_SCALE = [0.1, 0.2];
// `tags`: the words of each pill under the title (an item's open threads, say), each of which must fit
// across the card too (the user saw one cut off on a card with a short title).
export function leastScale({ title, icon = true, rows = 0, tags = [], full, measure }) {
  const words = String(title ?? '').split(/\s+/).filter(Boolean);
  const fits = (scale) => {
    const width = full.width * scale;
    const height = full.height * scale;
    // As the card's styles size them (styles.css, .board-card): its title's font and its icon follow
    // its width, within limits.
    const font = clamp(width * 0.085, 10, 12);
    const inner = width - 2 * 9 - 6; // its padding, and a little room either side
    const lines = [];
    for (const word of words) {
      if (measure(word, font) > inner) return false;
      const joined = lines.length ? `${lines.at(-1)} ${word}` : null;
      if (joined && measure(joined, font) <= inner) lines[lines.length - 1] = joined;
      else lines.push(word);
    }
    if (lines.length > 3) return false; // a title is cut after three lines
    if (tags.some((tag) => measure(tag, 11) + 16 > inner)) return false; // a pill's text and padding
    const iconRoom = icon ? clamp(width * 0.22, 18, 38) + clamp(width * 0.025, 2, 4) + 2 : 0;
    const needed = 2 * 6 + iconRoom + Math.max(1, lines.length) * font * 1.3 + rows * 17;
    return needed <= height * 0.8; // with room above and below
  };
  for (let scale = LEAST_SCALE[0]; scale < LEAST_SCALE[1]; scale += 0.005) if (fits(scale)) return scale;
  return LEAST_SCALE[1];
}

// Whether it's its card (1) rather than its open view (0). An item is always the same shape, its full
// size scaled; once it's at its smallest its content becomes its card's (kind, title and comments),
// which can still be read at that size, and as soon as it starts growing again it's open. The swap
// is at one point, not spread out.
export function cardnessAtEdge(e) {
  return e <= SMALLEST_BY ? 1 : 0;
}

// 'middle' (open, full size), 'side' (open, smaller, as usable as in the middle) or 'edge' (its card).
export function zoneAtEdge(e) {
  return e >= fullFromNow - EPSILON ? 'middle' : e <= SMALLEST_BY ? 'edge' : 'side';
}

// Without a known edge, by its centre alone (for the layout's own decisions, before anything is
// measured): the same three.
export function zoneAt(cx) {
  const out = fromSide(cx);
  return out >= Math.min(0.45, fullFromNow + MIDDLE_CENTRE) ? 'middle' : out >= EDGE ? 'side' : 'edge';
}

// An item's zone: by its outer edge (`ex`, known once it's been shown or dragged), else its centre.
export const zoneOf = (box) => (box.ex != null ? zoneAtEdge(box.ex) : zoneAt(box.cx));
export const isCard = (box) => zoneOf(box) === 'edge';

// An item's width depends on how near its outer edge is to the side, and where its edge is depends on
// its width. `widthAt(e)` (px, rising with e) and `edgeAt(w)` (the edge a frame `w` px wide would
// have, falling with w) meet once, so there's one answer for each place, found by halving: no item
// ever flips between two sizes. Returns { width, edge }.
export function settleSize(widthAt, edgeAt, low, high) {
  let [a, b] = [low, high];
  for (let i = 0; i < 40; i++) {
    const w = (a + b) / 2;
    if (widthAt(edgeAt(w)) > w) a = w;
    else b = w;
  }
  const width = (a + b) / 2;
  return { width, edge: edgeAt(width) };
}

const LEFT_CARDS = 0.06; // where cards sit down each side
const RIGHT_CARDS = 1 - LEFT_CARDS;

export const emptyLayout = () => ({ boxes: {} });

// A layout read back from storage, keeping only what's well formed.
export function cleanLayout(saved) {
  const boxes = {};
  const number = (value) => typeof value === 'number' && Number.isFinite(value);
  for (const [id, box] of Object.entries(saved?.boxes ?? {})) {
    if (!box || ![box.cx, box.cy, box.w, box.h].every(number)) continue;
    boxes[id] = { cx: clamp(box.cx, 0, 1), cy: clamp(box.cy, 0, 1), w: clamp(box.w, 0.05, 1), h: clamp(box.h, 0.05, 1), z: number(box.z) ? box.z : 0, sized: Boolean(box.sized), ...(number(box.ex) && { ex: box.ex }), ...((box.half === 'left' || box.half === 'right') && { half: box.half }) };
  }
  return { boxes };
}

const topZ = (layout) => Math.max(0, ...Object.values(layout.boxes).map((box) => box.z));

// The items whose centres are in the middle.
// Comments on the whole schematic (`comment:` ids) are notes on the board, not things to work on,
// and nor are the items offered for the other half of the focus area (`choice`, see offerChoices).
export const inMiddle = (layout) => Object.keys(layout.boxes).filter((id) => !id.startsWith('comment:') && !layout.boxes[id].choice && zoneOf(layout.boxes[id]) === 'middle');

// Whether an item fills the middle: it's there alone, and the user hasn't sized it. One being dragged
// never does, so it doesn't jump under the pointer; it fills once let go.
export function fills(layout, id, dragging = null) {
  const box = layout.boxes[id];
  if (!box || box.sized || box.half || box.choice || id === dragging || zoneOf(box) !== 'middle') return false;
  return inMiddle(layout).length === 1;
}

// The box a lone item fills, the focus area, as fractions, for a board this size in px (and the
// focus area's width, `focus`, as the user set it).
export function fillBox(board) {
  const margin = Math.min(0.2, MARGIN / Math.max(1, board.height));
  return { cx: 0.5, cy: 0.5, w: focusOf(board), h: 1 - 2 * margin };
}

// Half the focus area, 'left' or 'right', with MARGIN px between the two halves: what an item
// dragged to the board's top on one side fills, and the item picked to go beside it the other.
export function halfBox(board, side) {
  const whole = fillBox(board);
  const gap = Math.min(0.05, MARGIN / Math.max(1, board.width));
  const w = (whole.w - gap) / 2;
  return { cx: 0.5 + (side === 'left' ? -1 : 1) * (gap / 2 + w / 2), cy: whole.cy, w, h: whole.h };
}
export const otherSide = (side) => (side === 'left' ? 'right' : 'left');

// What an item dragged to the board's top would fill, by where the pointer is across (`x`, px):
// the focus area's left half from its left third or further left, its right half from its right
// third or further right, else all of it.
export function snapTarget(x, board) {
  const { cx, w } = fillBox(board);
  const left = (cx - w / 2) * board.width;
  const third = (w * board.width) / 3;
  if (x < left + third) return 'left';
  if (x > left + 2 * third) return 'right';
  return 'whole';
}

// A box without what only the layout's own moves keep: its kept edge, a snap and its memory, and
// the marks of a choice offered.
const plain = (box) => {
  const { ex, restore, half, choice, was, ...kept } = box ?? {};
  return kept;
};

// Whatever fills the middle keeps that as its own box, before anything else comes into the middle,
// so it doesn't jump when it stops filling; and what fills half of it has that half's box as the
// focus area is now. `board` is the board's size in px.
export function settleFilling(layout, board) {
  const filling = Object.keys(layout.boxes).filter((id) => fills(layout, id));
  const halves = Object.keys(layout.boxes).filter((id) => layout.boxes[id].half);
  if (!filling.length && !halves.length) return layout;
  const boxes = { ...layout.boxes };
  for (const id of filling) boxes[id] = { ...boxes[id], ...fillBox(board) };
  for (const id of halves) boxes[id] = { ...boxes[id], ...halfBox(board, boxes[id].half) };
  return { boxes };
}

// An item brought to the middle: centred, in front, at its full size. Nothing else moves, and
// whatever filled the middle stays as it was (`board` is the board's size in px, if known). With
// `alone` (chosen on the overview), it's the only thing there: everything else in or near the middle
// goes to the nearer side, at the same height, and it fills the middle.
export function bringToMiddle(layout, id, board = null, { alone = false } = {}) {
  const settled = forgetSnap(board && !alone ? settleFilling(layout, board) : layout);
  const was = settled.boxes[id];
  const boxes = { ...settled.boxes };
  if (alone) {
    const count = (left) => Object.entries(boxes).filter(([other, box]) => other !== id && isCard(box) && (box.cx < 0.5) === left).length;
    for (const [other, box] of Object.entries(boxes)) {
      if (other === id || isCard(box)) continue;
      const left = box.cx === 0.5 ? count(true) <= count(false) : box.cx < 0.5;
      boxes[other] = { ...plain(box), cx: left ? LEFT_CARDS : RIGHT_CARDS, ex: 0 };
    }
  }
  const kept = plain(was);
  boxes[id] = { w: DEFAULT_SIZE.w, h: DEFAULT_SIZE.h, sized: false, ...kept, ...(alone && { sized: false }), cx: 0.5, cy: 0.5, z: topZ(settled) + 1 };
  return { boxes };
}

// An item dragged to the board's top has the middle to itself (see board-view.js), and keeps, as
// `restore`, its own box before and those of what it sent to the sides: dragged away again, it
// takes its size back and they come back to the middle, as a Mac window dragged down from filling
// the screen does. Anything else coming into the middle forgets it (the user's choice: the middle is
// no longer its own). In memory only, never saved.
// What fills half of the focus area keeps its own box from before (`restore.self`) until it's
// dragged away or resized, whatever else happens (see leaveHalf).
export function forgetSnap(layout) {
  if (!Object.values(layout.boxes).some((box) => box.restore && !box.half)) return layout;
  const boxes = {};
  for (const [id, box] of Object.entries(layout.boxes)) {
    const { restore, ...kept } = box;
    boxes[id] = box.half ? box : kept;
  }
  return { boxes };
}

// --- Half the focus area each, side by side --------------------------------------------------
// The user's choice, as Windows' Snap Assist: an item dragged to the board's top on one side fills
// that half of the focus area (snapToHalf). The items open in the focus area then are offered for
// the other half (offerChoices), laid out there as their cards; one picked fills it, side by side
// with the first, and the rest go to the nearer side (pickChoice). Not picking (dismissChoices)
// puts them back where they were. Each half follows the focus area's width as it changes (see
// board-view.js). Dragged away or resized, an item leaves its half (leaveHalf): dragged, it takes
// back the size it had before; what's in the other half stays there.

// The items open in the focus area, offered for the other half when `id` fills one: halves
// already there too, as the new one takes the place of one of them.
export const offeredFor = (layout, id) => inMiddle(layout).filter((other) => other !== id);

// `id` fills `side` of the focus area, in front: `from` is its own box before it was dragged
// there, which it takes back when it's dragged away (`restore.self`). Nothing else moves.
export function snapToHalf(layout, id, side, board, from = layout.boxes[id]) {
  const settled = forgetSnap(layout);
  return { boxes: { ...settled.boxes, [id]: { ...plain(settled.boxes[id]), ...halfBox(board, side), sized: false, half: side, z: topZ(settled) + 1, restore: { self: plain(from), others: {} } } } };
}

// Where the items offered for `side` of the focus area go: a grid filling that half, each cell a
// card no taller than three quarters of its width, centred. Returns each one's box, as fractions.
export function choiceBoxes(board, side, ids) {
  const half = halfBox(board, side);
  const columns = ids.length <= 1 ? 1 : ids.length <= 4 ? 2 : 3;
  const rows = Math.ceil(ids.length / columns);
  const gap = MARGIN;
  const width = (half.w * board.width - gap * (columns + 1)) / columns;
  const height = Math.min(width * 0.75, (half.h * board.height - gap * (rows + 1)) / rows);
  const top = (half.cy * board.height) - (rows * height + (rows - 1) * gap) / 2;
  const left = (half.cx - half.w / 2) * board.width + gap;
  return Object.fromEntries(ids.map((id, i) => {
    const row = Math.floor(i / columns);
    // A last row with fewer items is centred under the rest.
    const inRow = Math.min(columns, ids.length - row * columns);
    const shift = ((columns - inRow) * (width + gap)) / 2;
    const x = left + shift + (i % columns) * (width + gap);
    const y = top + row * (height + gap);
    return [id, { cx: (x + width / 2) / board.width, cy: (y + height / 2) / board.height, w: width / board.width, h: height / board.height }];
  }));
}

// The items `ids` offered for `side` of the focus area: each laid out there as its card
// (`choice`), keeping the box it had (`was`, a half it filled and all) to go back to.
export function offerChoices(layout, ids, side, board) {
  const cells = choiceBoxes(board, side, ids);
  const boxes = { ...layout.boxes };
  for (const id of ids) {
    const { choice, was, ...own } = boxes[id];
    boxes[id] = { ...cells[id], z: own.z ?? 0, choice: true, was: own };
  }
  return { boxes };
}
// An item's own box from before it filled a half, or its box.
const ownBox = (box) => (box.half && box.restore?.self ? box.restore.self : plain(box));
export const choicesOf = (layout) => Object.keys(layout.boxes).filter((id) => layout.boxes[id].choice);

// The item `picked` fills the other half from `snapped`, in front; the rest offered go to the
// nearer side of the board, at the height they were.
export function pickChoice(layout, snapped, picked, board) {
  const side = otherSide(layout.boxes[snapped]?.half ?? 'left');
  const boxes = { ...layout.boxes };
  const z = topZ(layout) + 1;
  const count = (left) => Object.values(boxes).filter((box) => !box.choice && isCard(box) && (box.cx < 0.5) === left).length;
  for (const id of choicesOf(layout)) {
    const was = boxes[id].was;
    if (id === picked) boxes[id] = { ...plain(was), ...halfBox(board, side), sized: false, half: side, z, restore: { self: ownBox(was), others: {} } };
    else {
      const left = was.cx === 0.5 ? count(true) <= count(false) : was.cx < 0.5;
      boxes[id] = { ...plain(was), cx: left ? LEFT_CARDS : RIGHT_CARDS, ex: 0 };
    }
  }
  return { boxes };
}

// No pick: the items offered go back where they were.
export function dismissChoices(layout) {
  const ids = choicesOf(layout);
  if (!ids.length) return layout;
  const boxes = { ...layout.boxes };
  for (const id of ids) boxes[id] = boxes[id].was;
  return { boxes };
}

// An item leaves its half of the focus area: dragged away (`self`), it takes back the size it had
// before it was snapped there, where it is now; resized, it keeps the size it shows at.
export function leaveHalf(layout, id, { self = false } = {}) {
  const box = layout.boxes[id];
  if (!box?.half) return layout;
  const { restore, half, ...kept } = box;
  const own = self && restore?.self;
  return { boxes: { ...layout.boxes, [id]: own ? { ...plain(own), ex: kept.ex, cx: kept.cx, cy: kept.cy, z: kept.z } : kept } };
}

// An open item made as big as the middle allows, as a lone one fills it, and in front (a double click
// on its title bar). It keeps that size, whatever else comes into the middle. `board` is the board's
// size in px.
export function fillMiddle(layout, id, board) {
  const settled = forgetSnap(settleFilling(layout, board));
  const kept = plain(settled.boxes[id]);
  return { boxes: { ...settled.boxes, [id]: { ...kept, ...fillBox(board), sized: true, z: topZ(settled) + 1 } } };
}

// Whether an item fills the middle, alone there or made to (fillMiddle).
export function filling(layout, id, board) {
  const box = layout.boxes[id];
  if (!box || box.half || box.choice) return false;
  if (fills(layout, id)) return true;
  const fill = fillBox(board);
  const near = (a, b) => Math.abs(a - b) < 0.005;
  return box.ex == null && near(box.cx, fill.cx) && near(box.cy, fill.cy) && near(box.w, fill.w) && near(box.h, fill.h);
}

// Open items in the middle are drawn where the user put them, overlapping as they like, but one
// mustn't hide another: the user found two at full size, one over the other, left no way to see
// what was behind. So where one shows less than STAGGER px beyond those in front of it on every side,
// those items are drawn as a cascade over the space they take together: the one furthest back at
// its top left, each one further forward STAGGER px lower and to the right, and each made that much
// smaller from the side the others are on, so every one behind keeps its title bar and left edge in
// view. Only how they're drawn: their boxes stay as the user left them, so moving one away gives the
// rest their own size back. `board` is the board's size in px; `skip`, ids left out (what's being
// dragged). Returns the boxes drawn differently, by id.
export const STAGGER = 40;
export function stagger(layout, board, skip = []) {
  const { width, height } = board;
  const open = inMiddle(layout).filter((id) => !skip.includes(id)).map((id) => {
    const box = layout.boxes[id];
    return { id, z: box.z ?? 0, left: (box.cx - box.w / 2) * width, right: (box.cx + box.w / 2) * width, top: (box.cy - box.h / 2) * height, bottom: (box.cy + box.h / 2) * height };
  }).sort((a, b) => a.z - b.z || a.id.localeCompare(b.id));
  // `back` hardly shows past `front` anywhere.
  const hidden = (back, front) => back.left > front.left - STAGGER && back.right < front.right + STAGGER && back.top > front.top - STAGGER && back.bottom < front.bottom + STAGGER;
  // Items that hide one another, directly or through another, cascade together.
  const group = new Map(open.map((one) => [one.id, one.id]));
  const root = (id) => (group.get(id) === id ? id : root(group.get(id)));
  for (const [i, back] of open.entries()) {
    for (const front of open.slice(i + 1)) if (hidden(back, front)) group.set(root(back.id), root(front.id));
  }
  const groups = new Map();
  for (const one of open) groups.set(root(one.id), [...(groups.get(root(one.id)) ?? []), one]);
  const drawn = {};
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const span = {
      left: Math.min(...members.map((one) => one.left)), right: Math.max(...members.map((one) => one.right)),
      top: Math.min(...members.map((one) => one.top)), bottom: Math.max(...members.map((one) => one.bottom)),
    };
    const steps = members.length - 1;
    // Never so many steps that an item is less than three quarters of the space.
    const step = Math.min(STAGGER, ((span.right - span.left) * 0.25) / steps, ((span.bottom - span.top) * 0.25) / steps);
    const w = span.right - span.left - steps * step;
    const h = span.bottom - span.top - steps * step;
    members.forEach((one, k) => {
      drawn[one.id] = { cx: (span.left + k * step + w / 2) / width, cy: (span.top + k * step + h / 2) / height, w: w / width, h: h / height };
    });
  }
  return drawn;
}

// In front of everything else.
export function toFront(layout, id) {
  const box = layout.boxes[id];
  if (!box || box.z === topZ(layout)) return layout;
  return { boxes: { ...layout.boxes, [id]: { ...box, z: topZ(layout) + 1 } } };
}

// Cards stacked down one edge from the top, `heights` in px. If they don't all fit, they overlap
// evenly, so each still shows its top. Returns each one's centre height, as a fraction.
function stack(ids, heights, height) {
  const sizes = ids.map((id) => heights[id] ?? 80);
  const total = sizes.reduce((sum, one) => sum + one, 0) + MARGIN * (ids.length - 1);
  const room = height - 2 * MARGIN;
  const step = (index) => (total <= room || ids.length < 2 ? sizes.slice(0, index).reduce((sum, one) => sum + one + MARGIN, 0) : index * ((room - sizes.at(-1)) / (ids.length - 1)));
  return ids.map((id, index) => (MARGIN + step(index) + sizes[index] / 2) / height);
}


// The two sides share the cards: what links to the centre starts on the left and the rest on the
// right, then cards move from the taller side's end to the other until neither is taller by more
// than a card. Returns [left, right].
export function balance(left, right, heights) {
  const sides = [[...left], [...right]];
  const tall = (side) => side.reduce((sum, id) => sum + (heights[id] ?? 80) + MARGIN, 0);
  for (;;) {
    const [short, long] = tall(sides[0]) <= tall(sides[1]) ? [sides[0], sides[1]] : [sides[1], sides[0]];
    const moving = long.at(-1);
    if (moving === undefined || tall(long) - tall(short) <= (heights[moving] ?? 80) + MARGIN) return sides;
    short.push(long.pop());
  }
}

// The first layout for a schematic: `centre` filling the middle, and the rest as cards down both
// edges from the top, shared between them (see balance). `heights` are the cards' in px.
export function defaultLayout({ centre, left: linking, right: rest }, heights, board) {
  const [left, right] = balance(linking, rest, heights);
  const boxes = {};
  if (centre) boxes[centre] = { ...DEFAULT_SIZE, cx: 0.5, cy: 0.5, z: 1, sized: false };
  stack(left, heights, board.height).forEach((cy, index) => { boxes[left[index]] = { ...DEFAULT_SIZE, cx: LEFT_CARDS, cy, z: 0, sized: false, ex: 0 }; });
  stack(right, heights, board.height).forEach((cy, index) => { boxes[right[index]] = { ...DEFAULT_SIZE, cx: RIGHT_CARDS, cy, z: 0, sized: false, ex: 0 }; });
  return { boxes };
}

// Items with no place yet, such as one a new draft adds, go down whichever edge has less in it, below
// what's there (the sides keep them apart if there isn't room: see separate).
export function placeNew(layout, ids, heights, board) {
  const missing = ids.filter((id) => !layout.boxes[id]);
  if (!missing.length) return layout;
  const lowest = (right) => Object.entries(layout.boxes).filter(([, box]) => isCard(box) && (box.cx > 0.5) === right)
    .reduce((low, [id, box]) => Math.max(low, box.cy * board.height + (heights[id] ?? 80) / 2), 0);
  const tops = { left: Math.max(MARGIN, lowest(false) + MARGIN), right: Math.max(MARGIN, lowest(true) + MARGIN) };
  const boxes = { ...layout.boxes };
  for (const id of missing) {
    const side = tops.left < tops.right ? 'left' : 'right';
    const height = heights[id] ?? 80;
    const cy = Math.min(tops[side] + height / 2, board.height - MARGIN - height / 2) / board.height;
    boxes[id] = { ...DEFAULT_SIZE, cx: side === 'left' ? LEFT_CARDS : RIGHT_CARDS, cy: clamp(cy, 0, 1), z: 0, sized: false, ex: 0 };
    tops[side] += height + MARGIN;
  }
  return { boxes };
}

// Which side of the middle an item is on: 'left', 'right', or null in the middle.
export const sideOf = (box) => (zoneOf(box) === 'middle' ? null : box.cx < 0.5 ? 'left' : 'right');

// Cards on one side, each wanting to stay where it was put (`top`, px, with its `height`). Cards that
// would overlap, or touch, join into a group, stacked one under another with `gap` between, as near
// as it can be to where its cards were put (its cards, on average, moved as little as they can),
// inside `top`..`bottom`. Groups that come to touch join up; cards apart stay where they are.
// Returns each card's top, in the order given.
export function groupCards(cards, { top: first, bottom, gap }) {
  if (!cards.length) return [];
  const sorted = [...cards].sort((a, b) => a.top - b.top);
  const place = (group) => {
    const tall = group.cards.reduce((sum, card) => sum + card.height + gap, -gap);
    let offset = 0;
    const wanted = group.cards.map((card) => {
      const at = card.top - offset;
      offset += card.height + gap;
      return at;
    });
    group.tall = tall;
    group.top = Math.min(Math.max(first, wanted.reduce((sum, one) => sum + one, 0) / wanted.length), Math.max(first, bottom - tall));
  };
  const groups = [];
  for (const card of sorted) {
    const group = { cards: [card] };
    place(group);
    groups.push(group);
    // Join the group above while they overlap or touch.
    while (groups.length > 1) {
      const [above, below] = groups.slice(-2);
      if (below.top >= above.top + above.tall + gap) break;
      groups.splice(-2, 2, { cards: [...above.cards, ...below.cards] });
      place(groups.at(-1));
    }
  }
  const tops = new Map();
  for (const group of groups) {
    let at = group.top;
    for (const card of group.cards) {
      tops.set(card, at);
      at += card.height + gap;
    }
  }
  return cards.map((card) => ({ id: card.id, top: tops.get(card) }));
}

// Keeping the things on one side apart. `rects` are where they'd show, in px ({ id, left, top,
// width, height, rank }, rank being the order down the side; `open` for something open, which is
// placed first and never moved aside; `out` for a card, the way to the window's side, -1 or 1, with
// `room`, how far that side is). Each is placed in turn. A card in the way of something gets the
// cheapest of four ways out: sliding towards the side, shrinking into the room by the side (to half
// its size at most), or moving up or down clear of what's in its way. Things side by side need `aside` room
// between them. `fixed` stay exactly where they are, such as what's being dragged. Returns each
// one's top, left and scale, and whether they all end above `bottom`.
export const SMALLEST_FIT = 0.5;
export function separate(rects, { top: first, bottom, gap = MARGIN, across: aside = gap }, fixed = []) {
  const placed = [...fixed];
  const hits = (r) => placed.filter((other) => r.left < other.left + other.width + aside && other.left < r.left + r.width + aside
    && r.top < other.top + other.height + gap && other.top < r.top + r.height + gap);
  const order = [...rects].sort((a, b) => Number(Boolean(b.open)) - Number(Boolean(a.open)) || a.top - b.top || a.rank - b.rank || a.left - b.left);
  for (const rect of order) {
    const start = { ...rect, top: Math.max(first, rect.top), scale: 1, way: 'stay' };
    let best = start;
    if (hits(start).length) {
      // Down, below whatever is in the way.
      const down = { ...start, way: 'down' };
      for (let blocking = hits(down); blocking.length; blocking = hits(down)) down.top = Math.max(...blocking.map((other) => other.top + other.height + gap));
      const ways = [{ at: down, cost: down.top - start.top }];
      // Up, above whatever is in the way, if that's nearer.
      const up = { ...start, way: 'up' };
      for (let blocking = hits(up), tries = 0; blocking.length && tries < 20; blocking = hits(up), tries++) up.top = Math.min(...blocking.map((other) => other.top - gap - rect.height));
      if (up.top >= first && !hits(up).length) ways.push({ at: up, cost: start.top - up.top });
      if (rect.out) {
        const inWay = hits(start);
        // Towards the side, just clear of what's in the way.
        const clear = rect.out > 0 ? Math.max(...inWay.map((other) => other.left + other.width + aside)) : Math.min(...inWay.map((other) => other.left - aside));
        const slid = { ...start, way: 'slide', left: rect.out > 0 ? clear : clear - rect.width };
        const shift = Math.abs(slid.left - start.left);
        if (shift <= rect.room && !hits(slid).length) ways.push({ at: slid, cost: shift });
        // Smaller, into the room by the side, its outer edge against the side.
        const outer = rect.out > 0 ? start.left + start.width + rect.room : start.left - rect.room;
        const width = rect.out > 0 ? outer - clear : clear - outer;
        const scale = Math.min(1, width / rect.width);
        if (scale >= SMALLEST_FIT && scale < 1) {
          const small = { ...start, way: 'shrink', scale, width: rect.width * scale, height: rect.height * scale, left: rect.out > 0 ? outer - rect.width * scale : outer };
          if (!hits(small).length) ways.push({ at: small, cost: (1 - scale) * rect.height * 1.5 });
        }
      }
      // Once a card has taken a way out it sticks with it: held to it outright for a while
      // (`lock`), and after that it changes only for a way that's clearly better, so it doesn't
      // flip between two as things move.
      const kept = ways.find((one) => one.at.way === rect.prefer);
      if (kept && rect.lock) best = kept.at;
      else {
        if (kept) kept.cost *= 0.5;
        best = ways.sort((a, b) => a.cost - b.cost)[0].at;
      }
    }
    placed.push(best);
  }
  const moved = placed.slice(fixed.length);
  return {
    tops: Object.fromEntries(moved.map((r) => [r.id, r.top])),
    lefts: Object.fromEntries(moved.map((r) => [r.id, r.left])),
    scales: Object.fromEntries(moved.map((r) => [r.id, r.scale ?? 1])),
    ways: Object.fromEntries(moved.map((r) => [r.id, r.way ?? 'stay'])),
    fits: moved.every((r) => r.top + r.height <= bottom),
  };
}

// What's kept: only the boxes of items still in the schematic, rounded. Which half of the focus
// area an item fills is kept; an item offered for one is kept where it was before.
export function layoutToSave(layout, ids) {
  const round = (value) => Math.round(value * 10000) / 10000;
  const boxes = {};
  for (const id of ids) {
    const box = layout.boxes[id]?.choice ? layout.boxes[id].was : layout.boxes[id];
    if (box) boxes[id] = { cx: round(box.cx), cy: round(box.cy), w: round(box.w), h: round(box.h), z: box.z, ...(box.sized && { sized: true }), ...(box.ex != null && { ex: round(box.ex) }), ...(box.half && { half: box.half }) };
  }
  return { boxes };
}
