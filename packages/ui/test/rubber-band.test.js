import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coastStep, follow, pullStep, stretched, unstretched } from '../renderer/rubber-band.js';

test('every scroll pulls it further, each showing less the further out it is, never past its stretch, both ways', () => {
  // A steady scroll past the end, 30 px at a time: what shows.
  let pull = 0;
  const shows = [];
  for (let i = 0; i < 40; i++) {
    pull = pullStep(pull, stretched(pull), 30).pull;
    shows.push(stretched(pull));
  }
  const steps = shows.map((at, i) => (i ? shows[i - 1] : 0) - at);
  for (let i = 1; i < steps.length; i++) {
    assert.ok(steps[i] > 0, 'every scroll moves it'); // never ignored
    assert.ok(steps[i] < steps[i - 1], 'each with less power');
  }
  assert.ok(shows.at(-1) > -80);
  // One big scroll doesn't reach the limit at once.
  assert.ok(stretched(pullStep(0, 0, 120).pull) > -60);
  assert.equal(stretched(-200), -stretched(200));
  assert.ok(Math.abs(unstretched(stretched(150)) - 150) < 1e-6);
});

test('scrolling back brings what shows home at full power, never past home', () => {
  const out = -50;
  assert.ok(Math.abs(stretched(pullStep(unstretched(out), out, -20).pull) - -30) < 1e-6);
  assert.deepEqual(pullStep(unstretched(out), out, -80), { pull: 0, added: false });
  // Coming home after being let go: scrolling back still takes it from where it shows.
  assert.ok(Math.abs(stretched(pullStep(0, -12, -5).pull) - -7) < 1e-6);
});

// Scrolls 16 ms apart: whether each counts as coasting.
const coasts = (deltas) => {
  let stream = null;
  return deltas.map((delta, i) => (stream = coastStep(stream, delta, 1000 + i * 16)).coasting);
};

test('the trackpad slowing after the fingers lift is coasting, the fingers moving are not', () => {
  // Fingers pulling, unevenly: never coasting.
  assert.ok(coasts([12, 20, 18, 26, 22, 30, 24, 28, 25, 31]).every((one) => !one));
  // A flick: the fingers, then the coast, slowing, its sizes wobbling as they fall.
  const flick = coasts([30, 60, 110, 120, 104, 92, 96, 80, 70, 74, 58, 50, 44, 30, 20, 12, 6]);
  assert.ok(!flick.slice(0, 5).some(Boolean));
  assert.ok(flick.slice(8).every(Boolean), `coasting: ${flick.join(', ')}`); // once coasting, the wobbles don't end it
});

test('the fingers on it again during a coast, or a new scroll, pull again', () => {
  let stream = null;
  for (const [i, delta] of [100, 80, 60, 40, 30].entries()) stream = coastStep(stream, delta, 1000 + i * 16);
  assert.ok(stream.coasting);
  assert.ok(!coastStep(stream, 140, 1100).coasting); // clearly bigger: the fingers
  assert.ok(!coastStep(stream, 20, 1400).coasting); // after a pause: a new scroll
  assert.ok(!coastStep(stream, -20, 1100).coasting); // the other way: a new scroll
  // A coast that has bounced stays bounced while it goes on (it bounced on every scroll, juddering),
  // and a new scroll can bounce again.
  const bounced = { ...stream, bounced: true };
  assert.ok(coastStep(bounced, 25, 1100).bounced);
  assert.ok(!coastStep(bounced, 25, 1400).bounced);
});

test('where it shows follows the pull smoothly: no jumps, no overshoot', () => {
  let shown = { at: 0, speed: 0 };
  let before = 0;
  for (let f = 0; f < 60; f++) {
    shown = follow(shown, 40, 1 / 60);
    assert.ok(shown.at - before < 10); // never a jump: at most a quarter of the way in a frame
    assert.ok(shown.at <= 40.001); // never past where it's going (no wobble)
    before = shown.at;
  }
  assert.ok(Math.abs(shown.at - 40) < 0.5); // there within a second
  // A long frame (the window busy) is still exact, not thrown out.
  const late = follow({ at: 0, speed: 0 }, 40, 0.05);
  assert.ok(late.at > 0 && late.at < 40);
});

