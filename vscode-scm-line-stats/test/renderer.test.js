'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { managedImport, ensureRenderer, bundleRenderer } = require('../src/renderer');
const { createStrings } = require('../media/strings');

test('startup is read-only and an explicit renderer update is atomic and idempotent', async t => {
  const parent = path.resolve(__dirname, '../test-results');
  await fs.mkdir(parent, { recursive: true });
  const root = await fs.mkdtemp(path.join(parent, 'renderer-'));
  t.after(async () => {
    assert.equal(path.dirname(path.resolve(root)), parent);
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const workbench = path.join(root, 'app/out/vs/code/electron-browser/workbench/workbench.html');
  await fs.mkdir(path.dirname(workbench), { recursive: true });
  await fs.writeFile(workbench, '<html><head></head><body></body><script src="./workbench.js"></script></html>');
  const values = { presentation: 'native', displayMode: 'hover', statusbar: false, imports: [
    'file:///keep/existing.js',
    'file:///extensions/local-tools.scm-line-stats-0.2.1/media/strings.js',
    'file:///extensions/local-tools.scm-line-stats-0.2.1/media/native-hover.js',
  ] };
  const uri = filePath => ({ fsPath: filePath, scheme: 'file', toString: () => pathToFileURL(filePath).toString() });
  const config = { get: (key, fallback) => values[key] ?? fallback, update: async (key, value) => { values[key] = value; } };
  let calls = 0;
  const vscode = {
    env: { language: 'zh-cn', appRoot: path.join(root, 'app') },
    workspace: { getConfiguration: () => config },
    ConfigurationTarget: { Global: 1 },
    extensions: { getExtension: () => ({ activate: async () => {} }) },
    window: { showInformationMessage: async () => {}, showWarningMessage: async () => {} },
    Uri: { file: uri, joinPath: (base, ...parts) => uri(path.join(base.fsPath, ...parts)) },
    commands: { executeCommand: async command => {
      calls++;
      assert.fail(`The legacy Loader writer must not be called: ${command}`);
    } },
  };
  const options = { vscode, context: {
    extensionUri: uri(path.resolve(__dirname, '..')),
    globalStorageUri: { ...uri(path.join(root, 'storage/local-tools.scm-line-stats')), scheme: 'vscode-userdata', toString: () => 'vscode-userdata:/storage/local-tools.scm-line-stats' },
  }, text: createStrings('en'), output: { appendLine() {} } };
  const first = await ensureRenderer(options);
  assert.equal(first.state, 'manual-update-required');
  assert.equal(calls, 0);
  assert.equal(values.imports.length, 3, 'startup does not change imports');
  assert.equal((await fs.readFile(workbench, 'utf8')).includes('VSCODE-CUSTOM-CSS-START'), false);
  assert.equal((await ensureRenderer({ ...options, resetMode: true })).state, 'reload-required');
  assert.equal(values.imports.length, 2);
  assert.equal(values.imports[0], 'file:///keep/existing.js');
  assert.match(values.imports[1], /^file:/);
  assert.match(values.imports[1], /local-tools.scm-line-stats\/native-hover.js$/);
  const source = await fs.readFile(new URL(values.imports[1]), 'utf8');
  assert.match(source, /scmLineStatsDisplayLanguage = "zh-cn"/);
  assert.match(source, /DOMContentLoaded/);
  assert.match(source, /sl-bar-add/);
  assert.equal((await ensureRenderer(options)).state, 'ready');
  assert.equal(calls, 0);
  values.displayMode = 'inline';
  assert.equal((await ensureRenderer(options)).state, 'disabled');
  await ensureRenderer({ ...options, resetMode: true });
  assert.equal(values.displayMode, 'hover');
  assert.equal(values.presentation, 'native');
  assert.equal(calls, 0);
  await fs.writeFile(workbench, '');
  assert.equal((await ensureRenderer(options)).state, 'manual-update-required');
  assert.equal(await fs.readFile(workbench, 'utf8'), '', 'startup never repairs or rewrites application files');
  assert.equal((await ensureRenderer({ ...options, resetMode: true })).state, 'ready');
  assert.match(await fs.readFile(workbench, 'utf8'), /src="\.\/workbench.js"/);
});

test('bundle carries both language resources and drawing code from the shipped files', async () => {
  const bundle = await bundleRenderer(path.resolve(__dirname, '..'), 'en');
  assert.ok(bundle.source.includes(bundle.marker));
  assert.match(bundle.source, /createStrings/);
  assert.match(bundle.source, /DOMContentLoaded/);
  assert.match(bundle.source, /sl-added/);
  assert.match(bundle.source, /sl-deleted/);
  assert.match(bundle.source, /sl-bar-add/);
  assert.match(bundle.source, /sl-bar-del/);
});

test('malformed and unrelated loader imports are preserved', () => {
  assert.equal(managedImport('file:///existing/script.js', 'file:///current.js'), false);
  assert.equal(managedImport('file:///%broken', 'file:///current.js'), false);
  assert.equal(managedImport(null, 'file:///current.js'), false);
  assert.equal(managedImport('file:///globalStorage/local-tools.scm-line-stats/native-hover.js', ''), true);
});

test('native hover card flips vertically in portrait/narrow viewports and bottom panel without covering the row', async () => {
  const vm = require('node:vm');
  const [stringsSrc, protocolSrc, hoverSrc] = await Promise.all([
    fs.readFile(path.resolve(__dirname, '../media/strings.js'), 'utf8'),
    fs.readFile(path.resolve(__dirname, '../media/protocol.js'), 'utf8'),
    fs.readFile(path.resolve(__dirname, '../media/native-hover.js'), 'utf8'),
  ]);
  function makeNode(tag, className = '') {
    const attrs = new Map();
    const node = {
      tagName: tag.toUpperCase(),
      className,
      id: '',
      textContent: '',
      children: [],
      isConnected: true,
      style: {},
      classList: {
        _set: new Set(className.split(/\s+/).filter(Boolean)),
        add(...cs) { cs.forEach(c => this._set.add(c)); },
        remove(...cs) { cs.forEach(c => this._set.delete(c)); },
      },
      append(...nodes) { this.children.push(...nodes); },
      appendChild(n) { n._parent = this; this.children.push(n); return n; },
      replaceChildren() { this.children = []; },
      remove() {
        this.isConnected = false;
        if (this._parent) this._parent.children = this._parent.children.filter(c => c !== this);
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      matches: () => false,
      querySelector: () => null,
      closest: () => null,
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 300, bottom: 130, width: 300, height: 130 }),
    };
    return node;
  }
  const head = makeNode('head');
  const workbench = makeNode('div', 'monaco-workbench');
  const sandbox = {
    console,
    Element: Object,
    innerWidth: 540,
    innerHeight: 960,
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout, clearTimeout,
    addEventListener() {}, removeEventListener() {},
    document: {
      readyState: 'complete',
      documentElement: { lang: 'en' },
      head,
      body: workbench,
      addEventListener() {}, removeEventListener() {},
      createElement: tag => makeNode(tag),
      querySelector: sel => (sel === '.monaco-workbench' ? workbench : null),
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(`${stringsSrc}\n${protocolSrc}\n${hoverSrc}`, sandbox);

  const hoverApi = sandbox.scmLineStatsNativeHover;
  assert.ok(hoverApi);

  // Case 1: Portrait narrow viewport (540x960) with wide sidebar row (left=20, right=280, top=180, bottom=202).
  // Card is 300px wide: neither right (280+8+300=588 > 528) nor left (20-8-300 < 12) fits -> must place below row.
  const narrowRow = makeNode('div', 'resource');
  narrowRow.setAttribute('data-tooltip', 'Modified\nChanges: +12 −3\nsrc/app.js\nTotal: +12 −3 · 1 file\u2063');
  narrowRow.getBoundingClientRect = () => ({ left: 20, top: 180, right: 280, bottom: 202, width: 260, height: 22 });
  hoverApi.showForElement(narrowRow, false);
  let card = workbench.children.find(c => c.id === 'scm-line-stats-hover');
  assert.ok(card);
  assert.equal(parseFloat(card.style.top), 210, 'card placed below row (bottom + 8) without covering it');
  assert.ok(parseFloat(card.style.left) >= 12 && parseFloat(card.style.left) + 300 <= 540 - 12);

  // Case 2: SCM docked in bottom panel near viewport bottom (top=860, bottom=882) -> must flip ABOVE row.
  const bottomRow = makeNode('div', 'resource');
  bottomRow.setAttribute('data-tooltip', 'Modified\nChanges: +5 −1\nsrc/index.js\nTotal: +5 −1 · 1 file\u2063');
  bottomRow.closest = sel => (sel.includes('.part.panel.bottom') ? {} : null);
  bottomRow.getBoundingClientRect = () => ({ left: 16, top: 860, right: 524, bottom: 882, width: 508, height: 22 });
  hoverApi.showForElement(bottomRow, false);
  card = workbench.children.find(c => c.id === 'scm-line-stats-hover');
  assert.equal(parseFloat(card.style.top), 860 - 130 - 8, 'card flips above bottom-panel row');

  // Case 3: Landscape viewport (1920x1080) with left sidebar (left=0, right=300) -> keeps side-by-side right placement.
  sandbox.innerWidth = 1920;
  sandbox.innerHeight = 1080;
  const landscapeRow = makeNode('div', 'resource');
  landscapeRow.setAttribute('data-tooltip', 'Modified\nChanges: +4 −2\nsrc/main.js\nTotal: +4 −2 · 1 file\u2063');
  landscapeRow.getBoundingClientRect = () => ({ left: 0, top: 200, right: 300, bottom: 222, width: 300, height: 22 });
  hoverApi.showForElement(landscapeRow, false);
  card = workbench.children.find(c => c.id === 'scm-line-stats-hover');
  assert.equal(parseFloat(card.style.left), 308);
  assert.equal(parseFloat(card.style.top), 200);

  hoverApi.dispose();
});
