import test from 'node:test';
import assert from 'node:assert/strict';
import { scopeCss } from '../renderer/home-module.js';

// An app's stylesheet in its home's shadow root: the page's root and body are the root's host and
// the home's own element there; nothing else changes.
test('scopeCss makes root and body the shadow root’s', () => {
  assert.equal(scopeCss(':root { --a: 1; }'), ':host { --a: 1; }');
  assert.equal(scopeCss('html, body { margin: 0; }'), ':host, .home-body { margin: 0; }');
  assert.equal(scopeCss('body:not(.has-board) .toolbar { display: none; }'), '.home-body:not(.has-board) .toolbar { display: none; }');
  assert.equal(scopeCss('}body.platform-darwin .x{a:b}'), '}.home-body.platform-darwin .x{a:b}');
  // Minified, as Vite gives it.
  assert.equal(scopeCss(':root{--a:1}html,body{height:100%}body{color:red}'), ':host{--a:1}:host,.home-body{height:100%}.home-body{color:red}');
  // Words that only contain them are left alone.
  assert.equal(scopeCss('tbody td, .card-body, .bodyish { x: y; }'), 'tbody td, .card-body, .bodyish { x: y; }');
});
