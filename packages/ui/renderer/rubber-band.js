// Rubber banding for something that scrolls, as macOS does it: scrolled on past its top or its end,
// what's in it is pulled a little further, more and more stiffly, and comes back, so the user feels
// the end rather than nothing happening. Chromium does this for the page itself, not for an area
// inside it. It moves with `translate`, which leaves `transform` free for anything that animates it,
// on a layer of its own while it moves, so the text isn't repainted at every step.
//
// The user's scrolling is always in control (the user's choice, 2026-11-28: a set bounce, with later
// scrolls ignored, felt broken): every scroll past the end pulls it further (the pull: how far the
// scrolling has gone past the end), and how far it shows is that, stretched (`stretched`): less and
// less the further it is, never past MAX. Scrolling back brings what shows home at full power, and
// letting go brings what shows home, so neither waits on a long pull. Once nothing has pulled for a
// moment, it lets go and comes home.
// Only the user's own scrolling pulls (the user's choice, 2026-11-28): a trackpad goes on sending
// scrolls for a second or more after the fingers lift, slowing (it coasts), and pulling on those held
// it out, stuck, until they stopped. A scroll is coasting once a scroll is smaller than the few before
// it and well below the biggest of that scroll, its wobbles as it slows no matter (`coastStep`); from
// then it's ignored (it lets go at
// once) until a scroll clearly bigger than before says the fingers are on it again. A coast that
// reaches the end gives one scroll's bounce, as macOS does, and the rest of it is ignored.
// And once it has let go, it stays let go until the trackpad has been quiet a moment (QUIET_MS): a
// coast fades out in small scrolls further and further apart, which pulled it out a little again
// as it came home, a small scroll at the end (the user saw it).
// All that is guessing, as a page isn't told when the fingers touch or leave the trackpad. In the
// family's windows (SmartDesktop's, and since 2026-12-02 each app's own) it is: macOS's own scroll
// phases (@smartdesktop/ui's native/scroll-phase.mm, built into each app, passed on by each page's
// preload as `smartdesktop-scroll-fingers`, `-coasting` and `-idle` on
// the window), and then it does as a Mac's own scroll views do (the user's choice, 2026-11-28): it
// pulls only while the fingers are on the trackpad, holds while they rest there, lets go the moment
// they lift, and ignores the coast but for one bounce when a flick coasts into the end. A mouse
// wheel has no phases, and goes the guessing way.
// Where it shows follows the pull on a spring (critically damped: no wobble, no jumps), so the
// uneven scrolls a trackpad sends never show as jitter. (Ignoring the coast but letting any scroll
// bigger than the last pull, it went out and in and out on a hard flick: it juddered.)

const MAX = 80; // px: how far it can be pulled, at most (it never quite gets there)
const HOLD_MS = 90; // the pull holds this long after the last scroll that added to it
const QUIET_MS = 200; // let go, it stays let go until no scroll has come for this long
const STRAGGLER_MS = 300; // a scroll this soon after the trackpad's coast ended is its last
const LET_GO_MS = 55; // then it lets go: the time to come about two thirds of the way home
const SPRING = 40; // how quickly where it shows follows the pull (radians a second)
const FRESH_MS = 120; // a scroll after this long with none (or the other way) starts a new one
const RECENT = 3; // smaller than any of this many scrolls before it,
const BELOW = 0.75; // and under this much of the biggest so far: coasting
const AGAIN = 1.25; // while coasting, a scroll this much bigger than the biggest: fingers again

// How far it shows for how far it's been pulled: less and less, never past MAX; and back.
export const stretched = (pull) => Math.sign(pull) * MAX * (1 - 1 / (1 + Math.abs(pull) / (MAX * 1.5)));
export const unstretched = (shows) => {
  const part = Math.min(Math.abs(shows) / MAX, 0.999);
  return Math.sign(shows) * MAX * 1.5 * (1 / (1 - part) - 1);
};

// One step of a critically damped spring towards `target`, `dt` seconds on: exactly, at any dt.
export function follow({ at, speed }, target, dt) {
  const away = at - target;
  const decay = Math.exp(-SPRING * dt);
  const push = speed + SPRING * away;
  return { at: target + (away + push * dt) * decay, speed: (speed - SPRING * push * dt) * decay };
}

// What a scroll does to the pull (+ pulled down past the top, − up past the end) while it's out or
// past an end: `out` is how far it shows (stretched(pull), or where it is coming home once let go).
// Gives the next pull, and `added` if it pulled further (the pull then holds a moment).
export function pullStep(pull, out, delta) {
  if (out && Math.sign(-delta) !== Math.sign(out)) {
    // Scrolling back brings what shows home, at full power, before anything scrolls; never past home.
    const next = out - delta;
    return { pull: Math.sign(next) === Math.sign(out) ? unstretched(next) : 0, added: false };
  }
  // Further: the whole scroll, from where it shows.
  return { pull: (out ? unstretched(out) : 0) - delta, added: true };
}

// Following one scroll (a run of wheel events): `stream` is { peak, recent, coasting, bounced, way,
// at }, `bounced` once its coast has bounced at the end (once only: each coasting scroll bounced
// again as the last came home, and it juddered).
// Gives the next, `coasting` once it's the trackpad slowing on its own, not the user.
export function coastStep(stream, delta, now) {
  const size = Math.abs(delta);
  const way = Math.sign(delta);
  if (!stream || now - stream.at > FRESH_MS || way !== stream.way) return { peak: size, recent: [size], coasting: false, bounced: false, way, at: now };
  let { peak, coasting } = stream;
  const { bounced } = stream;
  const recent = [...stream.recent, size].slice(-(RECENT + 1));
  if (coasting) {
    if (size > peak * AGAIN) {
      coasting = false;
      peak = size;
    }
  } else {
    peak = Math.max(peak, size);
    const before = recent.slice(0, -1);
    if (before.length >= RECENT && before.every((one) => size < one) && size < peak * BELOW) coasting = true;
  }
  return { peak, recent, coasting, bounced, way, at: now };
}

// The trackpad's phases, once the window has given any (`native`), for every rubber band in the page.
const phase = { native: false, fingers: false, coasting: false, changedAt: 0 };
const phaseHeard = new Set();
if (typeof window !== 'undefined') {
  for (const [name, fingers, coasting] of [['fingers', true, false], ['coasting', false, true], ['idle', false, false]]) {
    window.addEventListener(`smartdesktop-scroll-${name}`, () => {
      Object.assign(phase, { native: true, fingers, coasting, changedAt: performance.now() });
      for (const heard of phaseHeard) heard();
    });
  }
}

// A recording of what it does, for finding a judder (off unless `globalThis.rubberTrace` is an array,
// set from the developer tools): each scroll, phase and frame, with where the content is.
const trace = (record) => {
  const list = globalThis.rubberTrace;
  if (!Array.isArray(list)) return;
  list.push({ t: Math.round(performance.now() * 10) / 10, ...record });
  if (list.length > 6000) list.splice(0, list.length - 6000);
};

// What's in a scrolling area is moved, not the area: the area stays where it is, clipping what's in it,
// as a native scroll view does (the user's choice, 2026-11-28: moving the area itself slid its top
// under its column's edge, the first card cut off flat). Each child of it is moved, by both axes'
// offsets at once; one that sets its own `translate` (dragged, say) is left as it is, and so is one
// marked `data-rubber-band="fixed"`: what floats over the area, stuck to its edge (SmartDoc's
// comparison's controls, which slid with the pages: 2026-12-08).
const offsets = new WeakMap(); // area → { x, y }
const moved = new WeakSet(); // children moved here
function place(scroller, axis, at) {
  const offset = offsets.get(scroller) ?? { x: 0, y: 0 };
  offset[axis] = at;
  offsets.set(scroller, offset);
  const value = offset.x || offset.y ? `${offset.x.toFixed(3)}px ${offset.y.toFixed(3)}px` : '';
  for (const child of scroller.children ?? []) {
    if (child.style.translate && !moved.has(child)) continue;
    if (child.dataset?.rubberBand === 'fixed') continue;
    child.style.translate = value;
    if (value) moved.add(child);
    else moved.delete(child);
  }
}
// Each child on a layer of its own while it moves, so its text isn't drawn again each frame (one with a
// `will-change` of its own is left as it is).
const layered = new WeakSet();
function layer(scroller, on) {
  for (const child of scroller.children ?? []) {
    if (child.dataset?.rubberBand === 'fixed') continue;
    if (on && !child.style.willChange) {
      child.style.willChange = 'translate';
      layered.add(child);
    } else if (!on && layered.has(child)) {
      child.style.willChange = '';
      layered.delete(child);
    }
  }
}

// The rubber band of one element along one axis ('y' down, 'x' across): `wheel(event)` for each scroll
// over it, which it takes (preventing it) when it pulls it past an end or eases it home.
function createBand(scroller, axis) {
  const across = axis === 'x';
  const position = () => (across ? scroller.scrollLeft : scroller.scrollTop);
  const range = () => (across ? scroller.scrollWidth - scroller.clientWidth : scroller.scrollHeight - scroller.clientHeight);
  // (While recording: the content's scroll position and offset every frame, for 2 s after a scroll.)
  let sampling = 0;
  let sampleUntil = 0;
  const sample = (now) => {
    trace({ kind: 'sample', axis, top: Math.round(position() * 100) / 100, translate: scroller.firstElementChild?.style.translate || '0' });
    sampling = now < sampleUntil ? requestAnimationFrame(sample) : 0;
  };
  let pull = 0; // + pulled down past the top, − pulled up past the end
  let shown = { at: 0, speed: 0 };
  let lastAdded = 0; // when the pull was last added to
  let stream = null; // the scroll going on (see coastStep)
  let byFingers = false; // pulled with the fingers on the trackpad (macOS's phases): held until they lift
  let coastBounced = false; // this coast (macOS's phases) has bounced at the end
  let released = false; // let go, and staying so until the trackpad is quiet or scrolls the other way
  let releasedWay = 0; // the way of the scrolls that pulled it (a coast never turns back)
  let lastWheel = 0;
  let frame = 0;
  let last = 0;
  let unlayer = 0; // its layer kept a moment after it settles (see tick)

  const tick = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const holding = byFingers ? phase.fingers : now - lastAdded <= HOLD_MS;
    if (!holding) {
      byFingers = false;
      if (pull && !released) {
        released = true;
        releasedWay = -Math.sign(pull);
      }
      // Let go: what shows comes home (not the pull, which could be long).
      const shows = stretched(pull) * Math.exp(-(dt * 1000) / LET_GO_MS);
      pull = Math.abs(shows) < 0.5 ? 0 : unstretched(shows);
    }
    shown = follow(shown, stretched(pull), dt);
    trace({ kind: 'frame', dt: Math.round(dt * 10000) / 10, holding, pull: Math.round(pull * 100) / 100, target: Math.round(stretched(pull) * 100) / 100, at: Math.round(shown.at * 100) / 100, speed: Math.round(shown.speed) });
    // Moved in whole screen pixels, so it lands on home exactly: drawn at fractions of a pixel, its
    // text jumped as it snapped home at the end (the user saw one judder there).
    const pixel = 1 / (globalThis.devicePixelRatio || 1);
    const at = Math.round(shown.at / pixel) * pixel;
    if (!pull && Math.abs(at) < pixel / 2 && Math.abs(shown.speed) < 8) {
      shown = { at: 0, speed: 0 };
      place(scroller, axis, 0);
      // Its layer kept a moment longer: let go in the same frame it settled, the text was drawn
      // again there, a hitch just as it came home.
      clearTimeout(unlayer);
      unlayer = setTimeout(() => {
        if (!frame) layer(scroller, false);
      }, 1000);
      frame = 0;
      return;
    }
    clearTimeout(unlayer);
    layer(scroller, true);
    place(scroller, axis, at);
    frame = requestAnimationFrame(tick);
  };

  // The fingers lifting let go at once; touching again, a coast may bounce once more.
  phaseHeard.add(() => {
    trace({ kind: 'phase', fingers: phase.fingers, coasting: phase.coasting });
    if (phase.fingers) coastBounced = false;
    if (!phase.fingers && pull && !frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  });

  function wheel(event) {
    const now = performance.now();
    const raw = across ? event.deltaX : event.deltaY;
    const delta = event.deltaMode === 1 ? raw * 16 : raw;
    const end = range();
    if (Array.isArray(globalThis.rubberTrace)) {
      trace({ kind: 'wheel', axis, delta: Math.round(delta * 100) / 100, top: Math.round(position() * 100) / 100, range: end, pull: Math.round(pull * 100) / 100, fingers: phase.fingers, coasting: phase.coasting });
      sampleUntil = now + 2000;
      if (!sampling) sampling = requestAnimationFrame(sample);
    }
    // (Every scroll is followed, as a flick starts coasting before it reaches the end.)
    stream = coastStep(stream, delta, now);
    if (released && (now - lastWheel > QUIET_MS || Math.sign(delta) !== releasedWay)) released = false;
    lastWheel = now;
    const pastTop = end > 0 && position() <= 0 && delta < 0;
    const pastEnd = end > 0 && position() >= end - 1 && delta > 0;
    const out = pull ? stretched(pull) : shown.at;
    if (!out && !pastTop && !pastEnd) return;
    const outward = !out || Math.sign(-delta) === Math.sign(out);
    // Scrolling back with nothing pulling any more, it only settling home: the content scrolls, as it
    // settles (it waited for it to settle, and the list stuck at its end a moment: the recording).
    if (!outward && !pull) return;
    event.preventDefault();
    // A scroll just after the trackpad's phase changed, with none of its own (the coast's last, after
    // it ended): not a mouse wheel's, nothing (it pulled 14 px as a mouse wheel's: the recording).
    if (phase.native && !phase.fingers && !phase.coasting && now - phase.changedAt < STRAGGLER_MS && outward) return;
    const start = () => {
      if (!frame) {
        last = now;
        frame = requestAnimationFrame(tick);
      }
    };
    // macOS says what the trackpad is doing: no guessing.
    if (phase.native && (phase.fingers || phase.coasting)) {
      released = false;
      if (phase.coasting && outward) {
        // The coast: one bounce if it carries the content into the end, the rest of it nothing. A
        // coast that started with it already out never bounces: coming home, its next scroll bounced
        // it out again (the recording showed it, 11 and 40 px, the extra scroll the user saw).
        if (out || coastBounced) {
          coastBounced = true;
          return;
        }
        coastBounced = true;
        byFingers = false;
        pull = pullStep(0, 0, delta).pull;
        lastAdded = 0;
        return start();
      }
      const next = pullStep(pull, out, delta);
      pull = next.pull;
      if (next.added && phase.fingers) byFingers = true;
      lastAdded = now;
      return start();
    }
    // Let go: what's left of this scroll doesn't pull it out again.
    if (released && outward) return;
    if (stream.coasting && outward) {
      // The trackpad coasting, not the user: reaching the end, one scroll's bounce (let go at once),
      // once in the whole coast; already out, or bounced, nothing.
      if (out || stream.bounced) return;
      stream = { ...stream, bounced: true };
      pull = pullStep(0, 0, delta).pull;
      lastAdded = 0;
      if (!frame) {
        last = now;
        frame = requestAnimationFrame(tick);
      }
      return;
    }
    const next = pullStep(pull, out, delta);
    pull = next.pull;
    if (next.added) lastAdded = now;
    if (!frame) {
      last = now;
      frame = requestAnimationFrame(tick);
    }
  }
  // The recording's view of what a scroll did (see rubberBand), and whether it's out.
  return {
    wheel,
    out: () => Boolean(pull || shown.at),
    traced(event) {
      const before = pull;
      let prevented = false;
      // (A plain stand-in: an object over the event can't be given its own deltaY, a getter there.)
      wheel({ deltaY: event.deltaY, deltaX: event.deltaX, deltaMode: event.deltaMode, ctrlKey: event.ctrlKey, preventDefault: () => { prevented = true; event.preventDefault(); } });
      trace({ kind: 'handled', axis, before: Math.round(before * 100) / 100, after: Math.round(pull * 100) / 100, prevented, released });
    },
  };
}

// Elements with a rubber band of their own (rubberBand), marked on the element: in SmartDesktop's Home
// each app's home brings its own copy of this file, and every copy must see them.
const OWN = Symbol.for('smartdesktop.rubberBand');
const bands = new WeakMap(); // element → { x, y } bands, made as they're needed
function bandOf(scroller, axis) {
  let pair = bands.get(scroller);
  if (!pair) bands.set(scroller, (pair = {}));
  pair[axis] ??= createBand(scroller, axis);
  return pair[axis];
}
const axisOf = (event) => (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? 'x' : 'y');
const handle = (band, event) => (Array.isArray(globalThis.rubberTrace) ? band.traced(event) : band.wheel(event));

// One element, rubber banded down and across, by scrolls over it.
export function rubberBand(scroller) {
  scroller[OWN] = true;
  scroller.addEventListener('wheel', (event) => {
    if (event.ctrlKey || event.metaKey) return;
    handle(bandOf(scroller, axisOf(event)), event);
  }, { passive: false });
}

// Every scrolling area of a page, rubber banded (the user's choice, 2026-11-28: home's columns and every
// view in the tabs, as the chat): one listener for the page, which finds the innermost area under the
// pointer that scrolls along the scroll's axis. While it can still scroll that way, the browser scrolls
// it; at its end (or easing home from one), it's rubber banded. Left alone: a scroll something else
// has taken (a canvas panning or zooming), a zoom (⌘ or a pinch), an area with a rubber band of its
// own (rubberBand). (What's in an area is moved, not the area: see place.)
const SCROLLS = /^(auto|scroll|overlay)$/;
function scrollerFor(event, axis) {
  for (const node of event.composedPath()) {
    if (!(node instanceof Element)) continue;
    if (node[OWN]) return null;
    const band = bands.get(node)?.[axis];
    if (band?.out()) return node;
    const style = getComputedStyle(node);
    if (!SCROLLS.test(axis === 'x' ? style.overflowX : style.overflowY)) continue;
    const end = axis === 'x' ? node.scrollWidth - node.clientWidth : node.scrollHeight - node.clientHeight;
    if (end < 1) continue;
    const delta = axis === 'x' ? event.deltaX : event.deltaY;
    const at = axis === 'x' ? node.scrollLeft : node.scrollTop;
    // Still able to scroll that way: the browser's.
    if ((delta < 0 && at > 0) || (delta > 0 && at < end - 1)) return null;
    return node;
  }
  return null;
}
export function rubberBandAll(target = window) {
  target.addEventListener('wheel', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey) return;
    const axis = axisOf(event);
    const scroller = scrollerFor(event, axis);
    if (scroller) handle(bandOf(scroller, axis), event);
  }, { passive: false });
}
