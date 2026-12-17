'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const Module = require('node:module');
const gradient = require('../media/syntax-gradient');

const DARK_BG = '#121314';
const ONE_DARK_FG = '#abb2bf';

function oklchOf(css) {
  const parsed = gradient.parseCssColor(css);
  assert.ok(parsed, `Expected parseable color: ${css}`);
  return gradient.rgbToOklch(parsed);
}

function contrastOn(css, bg = DARK_BG) {
  return gradient.contrastRatio(gradient.parseCssColor(css), gradient.parseCssColor(bg));
}

function signedHueTurn(from, to) {
  const delta = gradient.normalizeHue(oklchOf(to).h - oklchOf(from).h);
  return delta > 180 ? delta - 360 : delta;
}

class FakeStyle {
  constructor(initial = {}) {
    this._props = new Map(Object.entries(initial));
    this.color = initial.color || '';
  }
  setProperty(name, value) { this._props.set(name, String(value)); }
  getPropertyValue(name) { return this._props.get(name) || ''; }
  removeProperty(name) { this._props.delete(name); }
}

class FakeTextNode {
  constructor(data, parent = null) {
    this.nodeType = 3;
    this.data = data;
    this.parentElement = parent;
    this.isConnected = true;
  }
}

class FakeElement {
  constructor(tag, className = '', { color = '', text = '', rect = null } = {}) {
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this.className = className;
    this.style = new FakeStyle({ color });
    this._attrs = new Map();
    this.children = [];
    this.childNodes = [];
    this.parentElement = null;
    this.previousSibling = null;
    this.isConnected = true;
    this._rect = rect || { left: 0, right: 40, top: 10, bottom: 30, width: 40, height: 20 };
    if (text) this.setText(text);
  }
  get textContent() {
    if (this.childNodes.length === 0) return '';
    return this.childNodes.map(n => (n.nodeType === 3 ? n.data : n.textContent)).join('');
  }
  setText(value) {
    for (const child of this.childNodes) child.isConnected = false;
    const textNode = new FakeTextNode(value, this);
    this.childNodes = [textNode];
    this.children = [];
  }
  append(...nodes) {
    for (const node of nodes) {
      node.parentElement = this;
      node.previousSibling = this.childNodes.at(-1) || null;
      node.isConnected = this.isConnected;
      this.childNodes.push(node);
      if (node.nodeType === 1) this.children.push(node);
    }
  }
  setAttribute(name, value) { this._attrs.set(name, String(value)); }
  getAttribute(name) { return this._attrs.has(name) ? this._attrs.get(name) : null; }
  hasAttribute(name) { return this._attrs.has(name); }
  removeAttribute(name) { this._attrs.delete(name); }
  getBoundingClientRect() { return this._rect; }
  matches(selector) {
    const classes = new Set(this.className.split(/\s+/).filter(Boolean));
    if (selector.includes('[data-dark2026-gradient]')) return this.hasAttribute(gradient.TOKEN_ATTR);
    if (selector.includes('span[class*="mtk"]')) {
      if (this.tagName !== 'SPAN') return false;
      const hasMtk = [...classes].some(c => c.includes('mtk'));
      if (!hasMtk || classes.has('cursor') || classes.has('colorpicker-color-decoration')) return false;
      let cur = this.parentElement;
      while (cur) {
        const curClasses = new Set(cur.className.split(/\s+/).filter(Boolean));
        if (curClasses.has('view-lines') || curClasses.has('sticky-widget')) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    if (selector.includes('.view-lines') || selector.includes('.sticky-widget-lines')) {
      if (!classes.has('view-lines') && !classes.has('sticky-widget-lines')) return false;
      let cur = this.parentElement;
      while (cur) {
        if (cur.className.split(/\s+/).includes('monaco-editor')) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    if (selector === '.monaco-workbench') return classes.has('monaco-workbench');
    return false;
  }
  closest(selector) {
    let cur = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  querySelectorAll(selector) {
    const found = [];
    const walk = node => {
      for (const child of node.children) {
        if (child.matches(selector)) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

test('OKLCH gradient derivation covers Dark 2026 + One Dark Pro and C++ colors with readable contrast', () => {
  const derivedChromatic = [
    '#c678dd', '#61afef', '#56b6c2',
    '#9bbde0', '#7ec8b5', '#3eb498', '#b8a9ff', '#ffc28c', '#f44747',
  ];
  for (const hex of derivedChromatic) {
    const result = gradient.deriveTokenGradient(hex, {
      background: DARK_BG,
      foreground: ONE_DARK_FG,
      stringRainbow: true,
    });
    assert.ok(result, `Expected gradient for ${hex}`);
    assert.equal(result.stops.length, 2);
    assert.equal(result.rainbowString, false);
    assert.equal(result.angle, null);
    assert.equal(result.stops[0], result.base);
    assert.ok(Math.abs(signedHueTurn(hex, result.stops[1]) - 32) < 2, `Hue turn mismatch for ${hex}`);
    const sourceOk = oklchOf(hex);
    const endOk = oklchOf(result.stops[1]);
    const gamutCeiling = gradient.maxChromaInGamut(endOk.l, endOk.h);
    assert.ok(
      endOk.c >= Math.min(sourceOk.c, gamutCeiling) - 0.005,
      `Expected vivid end within sRGB gamut for ${hex}: got C=${endOk.c}`
    );
    if (hex !== '#f44747') {
      assert.ok(endOk.c > sourceOk.c, `Expected higher chroma for ${hex}`);
    }
    const required = Math.min(4.5, contrastOn(hex));
    for (const stop of result.stops) {
      assert.ok(contrastOn(stop) >= required - 0.05, `Low contrast for ${hex} -> ${stop}`);
    }
  }
});

test('variable red #e06c75 deepens into crimson red instead of drifting toward orange', () => {
  const result = gradient.deriveTokenGradient('#e06c75', {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
    stringRainbow: true,
  });
  assert.equal(result.kind, 'tuned');
  assert.equal(result.rainbowString, false);
  assert.equal(result.angle, null);
  assert.equal(result.stops.length, 2);
  const startOk = oklchOf(result.stops[0]);
  const endOk = oklchOf(result.stops[1]);
  assert.ok(endOk.l < startOk.l - 0.05, `Expected deeper lightness: ${startOk.l} -> ${endOk.l}`);
  assert.ok(endOk.c > startOk.c, `Expected richer crimson chroma: ${startOk.c} -> ${endOk.c}`);
  assert.ok(endOk.h >= 10 && endOk.h <= 24, `Expected crimson red hue (not orange), got ${endOk.h}`);
  assert.ok(contrastOn(result.stops[1]) >= 3.9, `Expected readable crimson on #121314`);

  const faded = gradient.deriveTokenGradient('rgba(224, 108, 117, 0.5)', {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
  });
  assert.equal(faded.kind, 'tuned');
  assert.ok(faded.stops.every(stop => stop.endsWith(', 0.5)')));
});

test('class soft rose gold #e4b49e sweeps into sunset rose instead of drifting toward yellow', () => {
  const result = gradient.deriveTokenGradient('#e4b49e', {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
    stringRainbow: true,
  });
  assert.equal(result.kind, 'tuned');
  assert.equal(result.rainbowString, false);
  assert.equal(result.angle, null);
  assert.equal(result.stops.length, 2);
  const startOk = oklchOf(result.stops[0]);
  const endOk = oklchOf(result.stops[1]);
  assert.ok(endOk.l < startOk.l - 0.1, `Expected deeper rose-gold lightness: ${startOk.l} -> ${endOk.l}`);
  assert.ok(endOk.c > startOk.c + 0.08, `Expected vivid sunset-rose chroma boost: ${startOk.c} -> ${endOk.c}`);
  assert.ok(endOk.h >= 4 && endOk.h <= 18, `Expected sunset-rose hue (not yellow), got ${endOk.h}`);
  assert.ok(contrastOn(result.stops[1]) >= 6.0, `Expected readable sunset rose on #121314`);

  const faded = gradient.deriveTokenGradient('rgba(228, 180, 158, 0.5)', {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
  });
  assert.equal(faded.kind, 'tuned');
  assert.ok(faded.stops.every(stop => stop.endsWith(', 0.5)')));
});

test('literal caramel orange #dc8652 deepens into coral orange instead of drifting toward gold', () => {
  const result = gradient.deriveTokenGradient('#dc8652', {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
    stringRainbow: true,
  });
  assert.equal(result.kind, 'tuned');
  assert.equal(result.rainbowString, false);
  assert.equal(result.angle, null);
  assert.equal(result.stops.length, 2);
  const startOk = oklchOf(result.stops[0]);
  const endOk = oklchOf(result.stops[1]);
  assert.ok(endOk.l < startOk.l - 0.02, `Expected deeper orange lightness: ${startOk.l} -> ${endOk.l}`);
  assert.ok(endOk.c > startOk.c, `Expected richer coral-orange chroma: ${startOk.c} -> ${endOk.c}`);
  assert.ok(endOk.h >= 28 && endOk.h <= 42, `Expected deep coral-orange hue (not gold or crimson), got ${endOk.h}`);
  assert.ok(contrastOn(result.stops[1]) >= 5.5, `Expected readable coral orange on #121314`);

  const faded = gradient.deriveTokenGradient('rgba(220, 134, 82, 0.5)', {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
  });
  assert.equal(faded.kind, 'tuned');
  assert.ok(faded.stops.every(stop => stop.endsWith(', 0.5)')));
});

test('enum type electric ice cyan #70dcee sweeps into neon azure with crisp contrast', () => {
  const result = gradient.deriveTokenGradient('#70dcee', {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
    stringRainbow: true,
  });
  assert.equal(result.kind, 'tuned');
  assert.equal(result.rainbowString, false);
  assert.equal(result.angle, null);
  assert.equal(result.stops.length, 2);
  const startOk = oklchOf(result.stops[0]);
  const endOk = oklchOf(result.stops[1]);
  assert.ok(endOk.l < startOk.l - 0.08, `Expected deeper azure lightness: ${startOk.l} -> ${endOk.l}`);
  assert.ok(endOk.c > startOk.c, `Expected richer neon-azure chroma: ${startOk.c} -> ${endOk.c}`);
  const endHue = gradient.normalizeHue(endOk.h);
  assert.ok(endHue >= 235 && endHue <= 255, `Expected neon-azure hue, got ${endHue}`);
  assert.ok(contrastOn(result.stops[1]) >= 7.0, `Expected readable neon azure on #121314`);

  const faded = gradient.deriveTokenGradient('rgba(112, 220, 238, 0.5)', {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
  });
  assert.equal(faded.kind, 'tuned');
  assert.ok(faded.stops.every(stop => stop.endsWith(', 0.5)')));
});

test('string rainbow gives #98c379 a balanced-brightness 9-stop rainbow including quotes and translucent strings', () => {
  const normal = gradient.deriveTokenGradient('#98c379', {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
    stringRainbow: true,
    punctuation: false,
  });
  assert.equal(normal.rainbowString, true);
  assert.equal(normal.kind, 'string-rainbow');
  assert.equal(normal.angle, 135);
  assert.equal(normal.stops.length, 9);
  for (const stop of normal.stops) {
    const ok = oklchOf(stop);
    assert.ok(ok.l >= 0.65 && ok.l <= 0.76, `Expected calm lightness (0.65-0.76) for ${stop}, got ${ok.l}`);
    assert.ok(contrastOn(stop) >= 6.0, `Expected strong contrast (>= 6.0) on #121314 for ${stop}`);
  }

  // Punctuation-only spans inside strings (quotes, `"://"`) still receive the exact same string rainbow.
  const quote = gradient.deriveTokenGradient('#98c379', {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
    stringRainbow: true,
    punctuation: true,
  });
  assert.equal(quote.rainbowString, true);
  assert.equal(quote.kind, 'string-rainbow');
  assert.deepEqual(quote.stops, normal.stops);

  // Dimmed/unused translucent strings keep their alpha across all 9 rainbow stops.
  const faded = gradient.deriveTokenGradient('rgba(152, 195, 121, 0.5)', {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
    stringRainbow: true,
  });
  assert.equal(faded.rainbowString, true);
  assert.equal(faded.stops.length, 9);
  assert.ok(faded.stops.every(stop => stop.endsWith(', 0.5)')));

  // Disabling stringRainbow falls back cleanly to standard 2-stop green->mint OKLCH derivation.
  const greenOnly = gradient.deriveTokenGradient('#98c379', {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
    stringRainbow: false,
  });
  assert.equal(greenOnly.rainbowString, false);
  assert.equal(greenOnly.stops.length, 2);
  assert.equal(greenOnly.angle, null);
  assert.ok(Math.abs(signedHueTurn('#98c379', greenOnly.stops[1]) - 32) < 2);
});

test('neutral foreground uses pastel rainbow when neutralChroma > 0 and stays solid when 0 or punctuation', () => {
  const pastel = gradient.deriveTokenGradient(ONE_DARK_FG, {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
    neutralChroma: 0.075,
    punctuation: false,
  });
  assert.equal(pastel.neutral, true);
  assert.equal(pastel.rainbowString, false);
  assert.equal(pastel.stops.length, 9);
  assert.equal(pastel.angle, 135);

  const solid = gradient.deriveTokenGradient(ONE_DARK_FG, {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
    neutralChroma: 0,
    punctuation: false,
  });
  assert.equal(solid.stops.length, 2);
  assert.equal(solid.stops[0], solid.stops[1]);

  const punct = gradient.deriveTokenGradient(ONE_DARK_FG, {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
    neutralChroma: 0.075,
    punctuation: true,
  });
  assert.equal(punct.stops.length, 2);
  assert.equal(punct.kind, 'neutral-punct');

  const comment = gradient.deriveTokenGradient('#7f848e', {
    background: DARK_BG,
    foreground: ONE_DARK_FG,
    neutralChroma: 0.075,
  });
  assert.equal(comment.stops.length, 2);
  assert.equal(comment.kind, 'neutral-muted');
});

test('createGradientEngine links split string runs, accepts C++ ced decorations, preserves emojis, and cleans up on stop', () => {
  const body = new FakeElement('body');
  const workbench = new FakeElement('div', 'monaco-workbench');
  workbench.style.setProperty('--vscode-editor-background', DARK_BG);
  workbench.style.setProperty('--vscode-editor-foreground', ONE_DARK_FG);
  const editor = new FakeElement('div', 'monaco-editor');
  const viewLines = new FakeElement('div', 'view-lines');
  const viewLine = new FakeElement('div', 'view-line');
  const lineWrapper = new FakeElement('span');

  const kw = new FakeElement('span', 'mtk5', { text: 'const', rect: { left: 0, right: 40, top: 10, bottom: 30 } });
  const concept = new FakeElement('span', 'mtk8 ced-1-concept-1', { text: 'queue_c', rect: { left: 48, right: 108, top: 10, bottom: 30 } });
  const foreign = new FakeElement('span', 'mtk1 ghost-text-decoration', { text: 'hint', rect: { left: 112, right: 144, top: 10, bottom: 30 } });
  const foreignCed = new FakeElement('span', 'mtk4 ced-9-colorhighlight-1', { text: '#ff00ff', rect: { left: 148, right: 204, top: 10, bottom: 30 } });
  const openQuote = new FakeElement('span', 'mtk4', { text: '"', rect: { left: 210, right: 218, top: 10, bottom: 30 } });
  const strPart1 = new FakeElement('span', 'mtk4', { text: '🚀 Hello ', rect: { left: 218, right: 298, top: 10, bottom: 30 } });
  const strPart2 = new FakeElement('span', 'mtk4', { text: 'World', rect: { left: 298, right: 348, top: 10, bottom: 30 } });
  const closeQuote = new FakeElement('span', 'mtk4', { text: '"', rect: { left: 348, right: 356, top: 10, bottom: 30 } });

  lineWrapper.append(kw, concept, foreign, foreignCed, openQuote, strPart1, strPart2, closeQuote);
  viewLine.append(lineWrapper);
  viewLines.append(viewLine);

  const sticky = new FakeElement('div', 'sticky-widget');
  const stickyLines = new FakeElement('div', 'sticky-widget-lines');
  const stickyTok = new FakeElement('span', 'mtk6', { text: 'fn', rect: { left: 0, right: 16, top: 0, bottom: 20 } });
  stickyLines.append(stickyTok);
  sticky.append(stickyLines);

  editor.append(viewLines, sticky);
  workbench.append(editor);
  body.append(workbench);

  const observers = [];
  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; this.disconnected = false; observers.push(this); }
    observe() {}
    disconnect() { this.disconnected = true; }
  }
  const frames = [];
  const highlightsMap = new Map();
  class FakeHighlight extends Set {}
  class FakeStaticRange {
    constructor(opts) { Object.assign(this, opts); }
  }
  const fakeDoc = {
    body,
    documentElement: body,
    querySelector: s => body.querySelector(s),
    querySelectorAll: s => body.querySelectorAll(s),
  };
  const fakeWin = {
    MutationObserver: FakeMutationObserver,
    requestAnimationFrame: cb => { frames.push(cb); return frames.length; },
    cancelAnimationFrame: () => {},
    getComputedStyle: el => el.style,
    CSS: { highlights: highlightsMap },
    Highlight: FakeHighlight,
    StaticRange: FakeStaticRange,
  };

  const classColors = new Map([
    ['mtk1', '#abb2bf'],
    ['mtk4', '#98c379'],
    ['mtk5', '#c678dd'],
    ['mtk6', '#61afef'],
    ['mtk8', '#e4b49e'],
    ['ced-1-concept-1', '#7ec8b5'],
    ['ced-9-colorhighlight-1', '#ff00ff'],
  ]);
  const safeCedClasses = new Set(['ced-1-concept-1']);

  const engine = gradient.createGradientEngine({
    document: fakeDoc,
    window: fakeWin,
    stringRainbow: true,
  });
  engine.start({ classColors, safeCedClasses });
  while (frames.length) frames.shift()();

  // Regular token, C++ ced concept, and sticky scroll token are painted.
  assert.equal(kw.getAttribute(gradient.TOKEN_ATTR), 'true');
  assert.equal(concept.getAttribute(gradient.TOKEN_ATTR), 'true');
  assert.ok(concept.style.getPropertyValue(gradient.VARS.stops).includes('rgba(126, 200, 181, 1)'));
  assert.equal(stickyTok.getAttribute(gradient.TOKEN_ATTR), 'true');

  // Foreign ghost text and foreign ced decoration are untouched.
  assert.equal(foreign.hasAttribute(gradient.TOKEN_ATTR), false);
  assert.equal(foreignCed.hasAttribute(gradient.TOKEN_ATTR), false);

  // Split string spans (including opening and closing quotes) share one continuous 146px rainbow run.
  for (const part of [openQuote, strPart1, strPart2, closeQuote]) {
    assert.equal(part.getAttribute(gradient.TOKEN_ATTR), 'true');
    assert.equal(part.getAttribute(gradient.RAINBOW_STRING_ATTR), 'true');
    assert.equal(part.style.getPropertyValue(gradient.VARS.angle), '135deg');
    assert.equal(part.style.getPropertyValue(gradient.VARS.size), '146px 100%');
  }
  assert.equal(openQuote.style.getPropertyValue(gradient.VARS.position), '0px 0');
  assert.equal(strPart1.style.getPropertyValue(gradient.VARS.position), '-8px 0');
  assert.equal(strPart2.style.getPropertyValue(gradient.VARS.position), '-88px 0');
  assert.equal(closeQuote.style.getPropertyValue(gradient.VARS.position), '-138px 0');

  // Emoji inside rainbow string is registered in CSS.highlights without splitting the text node.
  const emojiHighlight = highlightsMap.get(gradient.EMOJI_HIGHLIGHT_NAME);
  assert.ok(emojiHighlight && emojiHighlight.size === 1);
  const [range] = [...emojiHighlight];
  assert.equal(range.startOffset, 0);
  assert.equal(range.endOffset, 2); // UTF-16 surrogate pair for 🚀
  assert.equal(strPart1.childNodes.length, 1);

  // Stopping the engine (e.g., switching away from Dark 2026) strips every mark and highlight.
  engine.stop();
  for (const el of [kw, concept, openQuote, strPart1, strPart2, closeQuote, stickyTok]) {
    assert.equal(el.hasAttribute(gradient.TOKEN_ATTR), false);
    assert.equal(el.hasAttribute(gradient.RAINBOW_STRING_ATTR), false);
    assert.equal(el.style.getPropertyValue(gradient.VARS.stops), '');
    assert.equal(el.style.getPropertyValue(gradient.VARS.size), '');
  }
  assert.equal(highlightsMap.has(gradient.EMOJI_HIGHLIGHT_NAME), false);
  assert.ok(observers.every(obs => obs.disconnected));
  engine.dispose();
});

test('linkGradientRuns separates wrapped rows and distinct gradient kinds', () => {
  const parent = new FakeElement('span');
  const row1a = new FakeElement('span', 'mtk4', { text: 'part1', rect: { left: 10, right: 60, top: 20, bottom: 40 } });
  const row1b = new FakeElement('span', 'mtk4', { text: 'part2', rect: { left: 60, right: 110, top: 20, bottom: 40 } });
  const row2a = new FakeElement('span', 'mtk4', { text: 'wrap1', rect: { left: 10, right: 60, top: 40, bottom: 60 } });
  parent.append(row1a, row1b, row2a);
  // Same key across a row wrap refuses to span across rows.
  gradient.linkGradientRuns(parent, () => 'same-key');
  assert.equal(row1a.style.getPropertyValue(gradient.VARS.size), '');
  assert.equal(row2a.style.getPropertyValue(gradient.VARS.size), '');

  // Different key for row2 lets row1a + row1b link cleanly.
  gradient.linkGradientRuns(parent, el => (el === row2a ? 'other' : 'same-key'));
  assert.equal(row1a.style.getPropertyValue(gradient.VARS.size), '100px 100%');
  assert.equal(row1a.style.getPropertyValue(gradient.VARS.position), '0px 0');
  assert.equal(row1b.style.getPropertyValue(gradient.VARS.size), '100px 100%');
  assert.equal(row1b.style.getPropertyValue(gradient.VARS.position), '-50px 0');
  assert.equal(row2a.style.getPropertyValue(gradient.VARS.size), '');
});

test('extension source() bundles syntax-gradient.js and gradient configuration options', async () => {
  const originalLoad = Module._load;
  const values = {
    glowIntensity: 1.2,
    frequencyAware: true,
    syntaxGradient: true,
    stringRainbow: true,
    gradientAngle: 60,
    gradientHueShift: 28,
    gradientLightnessDelta: 0.1,
    gradientNeutralChroma: 0.05,
  };
  const fakeVscode = {
    Uri: { joinPath: (base, ...parts) => ({ fsPath: path.join(base.fsPath, ...parts) }) },
    workspace: { getConfiguration: () => ({ get: (key, fallback) => values[key] ?? fallback }) },
  };
  Module._load = function (request, parent, isMain) {
    if (request === 'vscode') return fakeVscode;
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    const extPath = require.resolve('../src/extension');
    delete require.cache[extPath];
    const { source } = require(extPath);
    const bundled = await source({ extensionUri: { fsPath: path.resolve(__dirname, '..') } });
    assert.ok(bundled.includes('window.dark2026SynthwaveOptions = '));
    assert.ok(bundled.includes('__dark2026SyntaxGradient'));
    const match = bundled.match(/window\.dark2026SynthwaveOptions = (\{.*?\});\n/);
    assert.ok(match, 'Expected serialized options JSON');
    const parsed = JSON.parse(match[1]);
    assert.equal(parsed.syntaxGradient, true);
    assert.equal(parsed.stringRainbow, true);
    assert.equal(parsed.gradientAngle, 60);
    assert.equal(parsed.gradientHueShift, 28);
    assert.equal(parsed.gradientLightnessDelta, 0.1);
    assert.equal(parsed.gradientNeutralChroma, 0.05);
    assert.ok(parsed.css.includes('data-dark2026-gradient="true"'));
    assert.ok(parsed.css.includes('data-dark2026-rainbow-string="true"'));
    // Verify the generated workbench bundle itself has valid JS syntax.
    new Function(bundled);
  } finally {
    Module._load = originalLoad;
  }
});

test('synthwave84.js integrates scanColors, C++ ced safety filtering, theme switching and dispose', () => {
  const gradientSrc = fs.readFileSync(path.resolve(__dirname, '../media/syntax-gradient.js'), 'utf8');
  const synthwaveSrc = fs.readFileSync(path.resolve(__dirname, '../media/synthwave84.js'), 'utf8');

  const head = new FakeElement('head');
  const body = new FakeElement('body');
  const workbench = new FakeElement('div', 'monaco-workbench');
  workbench.classList = {
    _set: new Set(['monaco-workbench']),
    toggle(name, force) { if (force) this._set.add(name); else this._set.delete(name); },
    remove(name) { this._set.delete(name); },
    contains(name) { return this._set.has(name); },
  };
  workbench.style.setProperty('--vscode-dark2026OneDarkPro-glow', '#fc28a8');
  workbench.style.setProperty('--vscode-editor-background', DARK_BG);
  workbench.style.setProperty('--vscode-editor-foreground', ONE_DARK_FG);

  const editor = new FakeElement('div', 'monaco-editor');
  const viewLines = new FakeElement('div', 'view-lines');
  const viewLine = new FakeElement('div', 'view-line');
  const wrapper = new FakeElement('span');
  const strSpan = new FakeElement('span', 'mtk4', { text: '"hello"', rect: { left: 0, right: 56, top: 10, bottom: 30 } });
  const cppEnumSpan = new FakeElement('span', 'mtk8 ced-2-enum-1', { text: 'StateFlag', rect: { left: 60, right: 132, top: 10, bottom: 30 } });
  const cppEnumMemberSpan = new FakeElement('span', 'mtk8 ced-4-enummember-1', { text: 'eNone', rect: { left: 136, right: 176, top: 10, bottom: 30 } });
  const bgCedSpan = new FakeElement('span', 'mtk8 ced-3-bg-1', { text: '#7ec8b5', rect: { left: 180, right: 236, top: 10, bottom: 30 } });
  for (const el of [strSpan, cppEnumSpan, cppEnumMemberSpan, bgCedSpan]) {
    el.classList = el.className.split(/\s+/);
  }
  wrapper.append(strSpan, cppEnumSpan, cppEnumMemberSpan, bgCedSpan);
  viewLine.append(wrapper);
  viewLines.append(viewLine);
  editor.append(viewLines);
  workbench.append(editor);
  body.append(workbench);

  const createdStyles = [];
  const headObservers = [];
  const frames = [];
  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; this.target = null; }
    observe(target) { this.target = target; if (target === head) headObservers.push(this); }
    disconnect() {}
  }

  const inlineSheet = {
    ownerNode: null,
    href: null,
    cssRules: [
      { selectorText: '.mtk4', style: { color: '#98c379' } },
      { selectorText: '.mtk8', style: { color: '#e4b49e' } },
      { selectorText: '.ced-2-enum-1', style: { color: '#70dcee' } },
      { selectorText: '.ced-4-enummember-1', style: { color: '#3eb498' } },
      { selectorText: '.ced-3-bg-1', style: { color: '#7ec8b5', backgroundColor: '#223344' } },
    ],
  };

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    MutationObserver: FakeMutationObserver,
    requestAnimationFrame: cb => { frames.push(cb); return frames.length; },
    cancelAnimationFrame: () => {},
    getComputedStyle: el => el.style,
    document: {
      head,
      body,
      documentElement: body,
      styleSheets: [inlineSheet],
      createElement(tag) {
        if (tag === 'canvas') {
          let current = '#000000';
          return {
            getContext: () => ({
              set fillStyle(val) { current = String(val).toLowerCase(); },
              get fillStyle() { return current; },
            }),
          };
        }
        const el = {
          tagName: tag.toUpperCase(),
          id: '',
          textContent: '',
          contains: () => false,
          remove() { this.removed = true; },
        };
        if (tag === 'style') createdStyles.push(el);
        return el;
      },
      querySelector: s => body.querySelector(s),
      querySelectorAll: s => body.querySelectorAll(s),
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.head = head;
  head.appendChild = node => node;
  sandbox.dark2026SynthwaveOptions = {
    css: '.dark2026-synthwave{}',
    intensity: 1,
    frequencyAware: false,
    syntaxGradient: true,
    stringRainbow: true,
    gradientAngle: 50,
    gradientHueShift: 32,
    gradientLightnessDelta: 0.12,
    gradientNeutralChroma: 0.075,
  };

  vm.runInNewContext(gradientSrc + '\n' + synthwaveSrc, sandbox);
  while (frames.length) frames.shift()();

  assert.equal(sandbox.__dark2026SyntaxGradient, undefined);
  assert.ok(createdStyles[0].textContent.includes('--dark2026-gradient-angle:50deg;'));
  assert.equal(strSpan.getAttribute(gradient.TOKEN_ATTR), 'true');
  assert.equal(strSpan.getAttribute(gradient.RAINBOW_STRING_ATTR), 'true');
  assert.equal(cppEnumSpan.getAttribute(gradient.TOKEN_ATTR), 'true');
  assert.equal(cppEnumMemberSpan.getAttribute(gradient.TOKEN_ATTR), 'true');
  assert.ok(createdStyles[1].textContent.includes('.mtk8{--synthwave-glow-strength:0.65;}'));
  assert.ok(createdStyles[1].textContent.includes('.ced-4-enummember-1{--synthwave-glow-strength:0.72;}'));
  // ced-* with opaque backgroundColor must NOT be accepted into gradient painting.
  assert.equal(bgCedSpan.hasAttribute(gradient.TOKEN_ATTR), false);

  const stats = sandbox.dark2026Synthwave.getStats();
  assert.equal(stats.active, true);
  assert.equal(stats.syntaxGradient, true);
  assert.equal(stats.stringRainbow, true);
  assert.equal(stats.gradient.running, true);

  // Switch away from Dark 2026 + One Dark Pro -> marks must be cleared immediately.
  workbench.style.setProperty('--vscode-dark2026OneDarkPro-glow', '#00000000');
  for (const obs of headObservers) obs.cb([{ target: head }]);
  return new Promise(resolve => setTimeout(() => {
    assert.equal(sandbox.dark2026Synthwave.getStats().active, false);
    assert.equal(sandbox.dark2026Synthwave.getStats().gradient.running, false);
    assert.equal(strSpan.hasAttribute(gradient.TOKEN_ATTR), false);
    assert.equal(cppEnumSpan.hasAttribute(gradient.TOKEN_ATTR), false);
    assert.equal(cppEnumMemberSpan.hasAttribute(gradient.TOKEN_ATTR), false);
    sandbox.dark2026Synthwave.dispose();
    assert.equal(sandbox.dark2026Synthwave, undefined);
    assert.equal(createdStyles[0].removed, true);
    assert.equal(createdStyles[1].removed, true);
    resolve();
  }, 20));
});

test('createGradientEngine avoids forced layout during writes and skips full rescan when a view-line is removed', () => {
  const body = new FakeElement('body');
  const workbench = new FakeElement('div', 'monaco-workbench');
  workbench.style.setProperty('--vscode-editor-background', DARK_BG);
  workbench.style.setProperty('--vscode-editor-foreground', ONE_DARK_FG);
  const editor = new FakeElement('div', 'monaco-editor');
  const viewLines = new FakeElement('div', 'view-lines');
  const line1 = new FakeElement('div', 'view-line');
  const wrap1 = new FakeElement('span');
  let rectReads = 0;
  const partA = new FakeElement('span', 'mtk4', { text: '"hello ', rect: { left: 0, right: 50, top: 10, bottom: 30 } });
  const partB = new FakeElement('span', 'mtk4', { text: 'world"', rect: { left: 50, right: 100, top: 10, bottom: 30 } });
  partA.getBoundingClientRect = () => { rectReads++; return partA._rect; };
  partB.getBoundingClientRect = () => { rectReads++; return partB._rect; };
  wrap1.append(partA, partB);
  line1.append(wrap1);
  viewLines.append(line1);
  editor.append(viewLines);
  workbench.append(editor);
  body.append(workbench);

  const observers = [];
  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; this.target = null; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() {}
  }
  const frames = [];
  const fakeDoc = {
    body, documentElement: body,
    querySelector: s => body.querySelector(s),
    querySelectorAll: s => body.querySelectorAll(s),
  };
  const fakeWin = {
    MutationObserver: FakeMutationObserver,
    requestAnimationFrame: cb => { frames.push(cb); return frames.length; },
    cancelAnimationFrame: () => {},
    getComputedStyle: el => el.style,
  };
  const classColors = new Map([['mtk4', '#98c379']]);
  const engine = gradient.createGradientEngine({ document: fakeDoc, window: fakeWin, stringRainbow: true });
  engine.start({ classColors, safeCedClasses: new Set() });

  // Frame 1: token write pass must NOT read layout rects synchronously.
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.equal(rectReads, 0, 'write frame must not force synchronous getBoundingClientRect');
  assert.equal(partA.getAttribute(gradient.TOKEN_ATTR), 'true');

  // Frame 2: deferred link pass reads rects once cleanly and links the run.
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.equal(rectReads, 2);
  assert.equal(partA.style.getPropertyValue(gradient.VARS.size), '100px 100%');
  assert.equal(partB.style.getPropertyValue(gradient.VARS.position), '-50px 0');

  // Removing a whole .view-line from .view-lines during scroll must NOT re-queue remaining tokens.
  const viewLinesObs = observers.find(o => o.target === viewLines);
  assert.ok(viewLinesObs);
  const removedLine = new FakeElement('div', 'view-line');
  viewLinesObs.cb([{ type: 'childList', target: viewLines, addedNodes: [], removedNodes: [removedLine] }]);
  assert.equal(frames.length, 0, 'scrolling out a view-line must not schedule a full-viewport rescan');
  engine.dispose();
});

test('synthwave84.css includes portrait responsive hover sizing, right-side activitybar indicator, and statusbar clip', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../media/synthwave84.css'), 'utf8');
  assert.match(css, /\.activitybar\.right\b[^{]*\.action-item\.checked::after/);
  assert.match(css, /\.part\.statusbar\.dark2026-synthwave-debugging\s*\{[^}]*overflow:\s*hidden/);
  assert.match(css, /@media\s*\(max-aspect-ratio:\s*1\/1\)/);
  assert.match(css, /max-height:\s*calc\(100vh - 24px\)/);
});
