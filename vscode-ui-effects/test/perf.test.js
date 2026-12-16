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

test('trail-effect resyncs canvas on portrait/DPI changes, snaps trails on resize, and clips to editor bounds', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../media/trail-effect.js'), 'utf8');
  const winListeners = new Map();
  const docListeners = new Map();
  const rafs = [];
  const clipCalls = [];
  const setTransformCalls = [];
  let now = 1000;

  let editorRect = { left: 260, top: 60, right: 640, bottom: 900, width: 380, height: 840 };
  let cursorRect = { left: 300, top: 200, right: 308, bottom: 218, width: 8, height: 18 };

  const overflowGuard = {
    isConnected: true,
    getBoundingClientRect: () => ({ ...editorRect }),
  };
  const editorEl = {
    isConnected: true,
    querySelector: sel => (sel === '.overflow-guard' ? overflowGuard : null),
    getBoundingClientRect: () => ({ ...editorRect }),
  };
  const cursorEl = {
    isConnected: true,
    style: new FakeStyle(),
    closest: sel => (sel === '.monaco-editor' ? editorEl : null),
    getBoundingClientRect: () => ({ ...cursorRect }),
  };

  const fakeCtx = {
    setTransform: (...args) => setTransformCalls.push(args),
    clearRect() {},
    save() {},
    restore() {},
    beginPath() {},
    rect: (...args) => clipCalls.push(args),
    clip() {},
    scale() {},
    moveTo() {},
    lineTo() {},
    bezierCurveTo() {},
    stroke() {},
    arc() {},
    fill() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const fakeCanvas = {
    id: '',
    width: 0,
    height: 0,
    style: { visibility: '' },
    getContext: () => fakeCtx,
    remove() {},
  };

  const sandbox = {
    console,
    innerWidth: 1920,
    innerHeight: 1080,
    devicePixelRatio: 1,
    performance: { now: () => now },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: cb => { rafs.push(cb); return rafs.length; },
    cancelAnimationFrame: () => {},
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener() {},
    vscodeCursorTrailOptions: { MAX_FPS: 60, SMOKE_ENABLED: false },
    vscodeCursorColorFlow: {
      getFrame: () => ({
        phase: 0,
        palette: [{ r: 255, g: 104, b: 186 }],
        stops: [{ position: 0, color: { r: 255, g: 104, b: 186 } }, { position: 1, color: { r: 104, g: 226, b: 255 } }],
        head: { r: 255, g: 104, b: 186 },
        tail: { r: 104, g: 226, b: 255 },
        glow: { r: 255, g: 104, b: 237 },
      }),
    },
    document: {
      readyState: 'complete',
      hidden: false,
      hasFocus: () => true,
      body: { appendChild() {} },
      createElement: () => fakeCanvas,
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      },
      removeEventListener() {},
      querySelectorAll: sel => (sel === '.monaco-editor .cursor' ? [cursorEl] : []),
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(src, sandbox);
  assert.equal(fakeCanvas.width, 1920);
  assert.equal(fakeCanvas.height, 1080);

  // Tick initial frame so the seeded cursor becomes active (globalAlpha = 1),
  // then move cursor inside the narrow editor and render -> must clip to editorRect.
  if (rafs.length) { now += 20; rafs.shift()(now); }
  cursorRect = { left: 420, top: 260, right: 428, bottom: 278, width: 8, height: 18 };
  docListeners.get('pointerup')[0]();
  assert.ok(rafs.length > 0);
  now += 20;
  rafs.shift()(now);
  now += 20;
  if (rafs.length) rafs.shift()(now);
  assert.ok(clipCalls.some(args => args[0] === 260 && args[1] === 60 && args[2] === 380 && args[3] === 840));

  // Switch to portrait viewport with 1.5x DPI (e.g. moving to secondary portrait screen).
  sandbox.innerWidth = 720;
  sandbox.innerHeight = 1280;
  sandbox.devicePixelRatio = 1.5;
  editorRect = { left: 40, top: 50, right: 680, bottom: 1200, width: 640, height: 1150 };
  cursorRect = { left: 100, top: 180, right: 108, bottom: 198, width: 8, height: 18 };
  winListeners.get('resize')[0]();
  assert.equal(fakeCanvas.width, 1080);
  assert.equal(fakeCanvas.height, 1920);
  assert.deepEqual(setTransformCalls[setTransformCalls.length - 1], [1.5, 0, 0, 1.5, 0, 0]);
  assert.equal(fakeCanvas.style.visibility, 'hidden');

  // Cursor scrolled horizontally outside the narrow editor clip rect must be ignored.
  rafs.length = 0;
  cursorRect = { left: 710, top: 180, right: 718, bottom: 198, width: 8, height: 18 };
  docListeners.get('pointerup')[0]();
  assert.equal(rafs.length, 1, 'keydown/pointerup schedules check');
  now += 20;
  rafs.shift()(now);
  assert.equal(fakeCanvas.style.visibility, 'hidden', 'off-editor cursor must not paint outside clip bounds');

  sandbox.vscodeCursorTrail.dispose();
});

test('vscode-logo.css matches modern nested letterpress and adds portrait/narrow containment rules', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../media/vscode-logo.css'), 'utf8');
  assert.match(css, /\.editor-group-watermark\s+\.letterpress\b/);
  assert.match(css, /@media\s*\(max-aspect-ratio:\s*1\/1\)/);
  assert.match(css, /@container\s*\(max-width:/);
});
