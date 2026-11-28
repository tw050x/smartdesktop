import assert from 'node:assert/strict';
import { test } from 'node:test';

// rubber-band.js in a stand-in page: a window that hears SmartDesktop's scroll phases, animation
// frames run by hand, and a list at its end, scrolled with wheel events.
globalThis.window = new EventTarget();
let now = 0;
let frames = [];
globalThis.performance = { now: () => now };
globalThis.requestAnimationFrame = (callback) => frames.push(callback);
globalThis.Element = class {};
globalThis.getComputedStyle = (node) => node.computed;
const { rubberBand, rubberBandAll } = await import('../renderer/rubber-band.js');

const list = () => {
  const handlers = {};
  let scrolled = 0; // scrolls the content took (not prevented)
  const content = { style: {} }; // what's in it, which moves (not the area)
  const scroller = {
    scrollHeight: 1000, clientHeight: 400, scrollTop: 600, style: {}, children: [content],
    addEventListener: (type, handler) => { handlers[type] = handler; },
  };
  rubberBand(scroller);
  const shows = () => Number.parseFloat(String(content.style.translate ?? '').split(' ')[1] || 0);
  const wheel = (deltaY) => {
    let prevented = false;
    handlers.wheel({ deltaY, deltaX: 0, deltaMode: 0, ctrlKey: false, preventDefault() { prevented = true; } });
    if (!prevented) scrolled++;
  };
  return { shows, wheel, scrolled: () => scrolled };
};
// Time on, by frames of 16 ms.
const run = (ms) => {
  for (let t = 0; t < ms; t += 16) {
    now += 16;
    const due = frames;
    frames = [];
    for (const frame of due) frame(now);
  }
};
const phase = (name) => window.dispatchEvent(new Event(`smartdesktop-scroll-${name}`));

test('with macOS’s phases: the fingers pull and hold it out, and lifting them lets go at once', () => {
  const { shows, wheel } = list();
  phase('fingers');
  for (let i = 0; i < 5; i++) {
    wheel(20);
    run(16);
  }
  run(400); // the fingers resting on the trackpad: it holds, however long
  const held = shows();
  assert.ok(held < -20, `held out: ${held}`);
  phase('coasting'); // the fingers lift (a coast after)
  for (let i = 0; i < 20; i++) {
    wheel(10 - i * 0.4); // the coast: ignored
    run(16);
  }
  assert.ok(shows() > held / 3, `let go at once, not held out by the coast: ${shows()}`);
  phase('idle');
  run(1000);
  assert.equal(shows(), 0);
});

test('with macOS’s phases: a flick coasting into the end bounces once, not on every scroll of the coast', () => {
  const { shows, wheel } = list();
  phase('coasting');
  wheel(40); // the coast reaches the end: a bounce
  run(48);
  const bounce = shows();
  assert.ok(bounce < 0);
  let outAgain = 0;
  let before = shows();
  for (let i = 0; i < 40; i++) {
    wheel(30 - i * 0.6);
    run(16);
    if (shows() < before - 0.5) outAgain++;
    before = shows();
  }
  assert.ok(outAgain <= 2, `it went out again ${outAgain} times while coasting`); // (the bounce's own way out)
  phase('idle');
  run(1000);
  assert.equal(shows(), 0);
});

test('with macOS’s phases: a coast after pulling out never bounces it out again once it’s home', () => {
  const { shows, wheel } = list();
  phase('fingers');
  for (const delta of [16, 34, 31, 130, 84]) {
    wheel(delta);
    run(16);
  }
  phase('coasting'); // the fingers lift while it's out, and the trackpad coasts on
  let home = false;
  let outAgain = false;
  for (let i = 0; i < 80; i++) {
    wheel(Math.max(1, 90 - i * 1.2));
    run(16);
    if (shows() === 0) home = true;
    else if (home) outAgain = true;
  }
  assert.ok(home, 'it came home');
  assert.ok(!outAgain, 'and the coast didn’t bounce it out again'); // (the recording: 11 and 40 px)
  phase('idle');
  run(1000);
});

test('with macOS’s phases: scrolling back once it’s pulled home scrolls the content, while it settles', () => {
  const { shows, wheel, scrolled } = list();
  phase('fingers');
  for (const delta of [20, 30]) {
    wheel(delta);
    run(16);
  }
  wheel(-80); // back: home
  wheel(-30); // and on: the content, though it's still settling (it stuck there a moment)
  assert.ok(shows() !== 0, 'still settling');
  assert.equal(scrolled(), 1);
  phase('idle');
  run(1000);
});

test('with macOS’s phases: the coast’s last scroll, just after it ends, doesn’t pull', () => {
  const { shows, wheel } = list();
  phase('coasting');
  phase('idle');
  wheel(14); // (the recording: 14 px out)
  run(48);
  assert.equal(shows(), 0);
});

// A page's scrolling areas, rubber banded by one listener (rubberBandAll).
test('every scrolling area of a page: the innermost under the pointer, at its end, is rubber banded', () => {
  const page = new EventTarget();
  rubberBandAll(page);
  const area = (scrollTop, extra = {}) => Object.assign(new Element(), {
    scrollTop, scrollLeft: 0, scrollHeight: 1000, clientHeight: 400, scrollWidth: 400, clientWidth: 400,
    style: {}, children: [{ style: {} }], computed: { overflowY: 'auto', overflowX: 'hidden', translate: 'none' }, ...extra,
  });
  const moved = (one) => one.children[0].style.translate;
  const scroll = (path, deltaY, taken = false) => {
    let prevented = taken;
    const event = new Event('wheel');
    Object.assign(event, { deltaY, deltaX: 0, deltaMode: 0, ctrlKey: false, metaKey: false });
    Object.defineProperty(event, 'defaultPrevented', { get: () => prevented });
    event.composedPath = () => path;
    event.preventDefault = () => { prevented = true; };
    page.dispatchEvent(event);
    return prevented;
  };
  const outer = area(0);
  const inner = area(600); // at its end
  phase('fingers');
  assert.ok(scroll([inner, outer], 30), 'the inner area, at its end, is pulled');
  run(48);
  assert.ok(moved(inner), 'what’s in it moves');
  assert.ok(!inner.style.translate, 'not the area itself, which stays put, clipping it');
  assert.ok(!moved(outer));
  const middle = area(300); // can still scroll: the browser's
  assert.ok(!scroll([middle, outer], 30));
  const canvas = area(600);
  scroll([canvas], 30, true); // taken already (a canvas panning): left alone
  run(48);
  assert.ok(!moved(canvas), 'a scroll something else took is left alone');
  // A child placed by its own translate (dragged, say) keeps it.
  const dragged = { style: { translate: '5px 7px' } };
  const placed = area(600, { children: [{ style: {} }, dragged] });
  scroll([placed], 30);
  run(48);
  assert.equal(dragged.style.translate, '5px 7px');
  assert.ok(moved(placed));
  phase('idle');
  run(1000);
  assert.ok(!moved(inner), 'home again');
});
