'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class FakeStyle {
  constructor(initial = {}) {
    this._props = new Map(Object.entries(initial));
    this.display = initial.display || '';
    this.visibility = initial.visibility || '';
    this.opacity = initial.opacity || '';
    this.setCalls = [];
  }
  setProperty(name, value) {
    this._props.set(name, String(value));
    this.setCalls.push(name);
  }
  getPropertyValue(name) { return this._props.get(name) || ''; }
  getPropertyPriority() { return ''; }
  removeProperty(name) { this._props.delete(name); }
}

test('cursor-color-flow updates leaf cursors directly without mutating .monaco-workbench and keeps getFrame pure', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../media/cursor-color-flow.js'), 'utf8');
  const workbench = {
    style: new FakeStyle({
      '--customize-imports-cursor-rose': '#ff68ba',
      '--customize-imports-cursor-pink': '#ff68d4',
      '--customize-imports-cursor-fuchsia': '#ff68ed',
      '--customize-imports-cursor-blush': '#e668ff',
      '--customize-imports-cursor-orchid': '#d768ff',
      '--customize-imports-cursor-violet': '#a368ff',
      '--customize-imports-cursor-ice': '#68e2ff',
    }),
    classList: { contains: () => false },
    querySelectorAll(sel) {
      if (sel === '.monaco-editor .cursor') return [caret];
      if (sel === '.monaco-editor .ced-1-0') return [vimCaret];
      return [];
    },
  };
  const caret = { isConnected: true, style: new FakeStyle() };
  const vimCaret = { isConnected: true, style: new FakeStyle() };

  const timers = [];
  const rafs = [];
  let now = 1000;
  const sandbox = {
    console,
    performance: { now: () => now },
    CSS: { supports: () => true },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: cb => { rafs.push(cb); return rafs.length; },
    cancelAnimationFrame: () => {},
    getComputedStyle: el => el.style,
    addEventListener() {},
    removeEventListener() {},
    vscodeVimCursorEffects: { getBlockSelector: () => '.monaco-editor .ced-1-0' },
    document: {
      readyState: 'complete',
      hidden: false,
      hasFocus: () => true,
      addEventListener() {},
      removeEventListener() {},
      querySelector: sel => (sel === '.monaco-workbench' ? workbench : null),
      createElement: () => ({
        width: 1, height: 1,
        getContext: () => ({
          clearRect() {}, fillRect() {}, fillStyle: '',
          getImageData: () => ({ data: [255, 104, 186, 255] }),
        }),
      }),
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(src, sandbox);

  // Workbench root must NEVER receive inline --customize-imports-cursor-gradient mutations.
  assert.equal(workbench.style.setCalls.length, 0);
  assert.equal(workbench.style.getPropertyValue('--customize-imports-cursor-gradient'), '');

  // Leaf cursor and Vim cursor elements MUST receive the animated gradient directly.
  assert.ok(caret.style.getPropertyValue('--customize-imports-cursor-gradient').startsWith('linear-gradient(180deg,'));
  assert.ok(vimCaret.style.getPropertyValue('--customize-imports-cursor-gradient').startsWith('linear-gradient(180deg,'));

  // Calling getFrame() on a new time bucket must be 100% pure (zero DOM writes).
  const beforeCaretWrites = caret.style.setCalls.length;
  now += 500;
  const nextFrame = sandbox.vscodeCursorColorFlow.getFrame();
  assert.ok(nextFrame.gradient.startsWith('linear-gradient(180deg,'));
  assert.equal(caret.style.setCalls.length, beforeCaretWrites);
  assert.equal(workbench.style.setCalls.length, 0);

  // Dispose cleans up inline gradient from leaf targets.
  sandbox.vscodeCursorColorFlow.dispose();
  assert.equal(caret.style.getPropertyValue('--customize-imports-cursor-gradient'), '');
  assert.equal(vimCaret.style.getPropertyValue('--customize-imports-cursor-gradient'), '');
});
