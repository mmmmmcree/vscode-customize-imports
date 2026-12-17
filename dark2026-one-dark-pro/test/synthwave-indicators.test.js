'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const cssPath = path.join(__dirname, '..', 'media', 'synthwave84.css');
const css = fs.readFileSync(cssPath, 'utf8');

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '');
}

function findRuleBody(source, selectorFragment) {
  const clean = stripComments(source);
  const re = /([^{}]+)\{([^{}]+)\}/g;
  let match;
  while ((match = re.exec(clean)) !== null) {
    if (match[1].includes(selectorFragment)) return { selector: match[1].trim(), body: match[2] };
  }
  return null;
}

test('synthwave84.css has balanced braces', () => {
  const clean = stripComments(css);
  let depth = 0;
  for (const ch of clean) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    assert.ok(depth >= 0, 'Unexpected closing brace');
  }
  assert.equal(depth, 0, 'Unclosed CSS block');
});

test('checked composite-bar indicator enforces full-width zero-border geometry over Modern UI tabs', () => {
  const rule = findRuleBody(css, '.action-item.checked > .active-item-indicator');
  assert.ok(rule, 'Expected checked .active-item-indicator rule');
  for (const decl of [
    'top: 0 !important',
    'right: 0 !important',
    'bottom: 0 !important',
    'left: 0 !important',
    'width: 100% !important',
    'height: 100% !important',
    'border: 0 !important',
    'overflow: hidden !important',
    'transform: none !important',
  ]) {
    assert.ok(rule.body.includes(decl), `Missing declaration "${decl}" in checked indicator rule`);
  }
});

test('connected-tab shoulder ::after overrides are fully neutralized for 100% light bar width', () => {
  const barRule = findRuleBody(css, '.tab-border-bottom-container');
  assert.ok(barRule, 'Expected shared light bar rule');
  assert.ok(barRule.selector.includes('.active-item-indicator::after'));
  assert.ok(barRule.selector.includes('.action-label::after'));
  for (const decl of [
    'display: block !important',
    'position: absolute !important',
    'top: auto !important',
    'right: 0 !important',
    'bottom: 0 !important',
    'left: 0 !important',
    'width: 100% !important',
    'height: 4px !important',
    'border: 0 !important',
    'border-radius: 0 !important',
    'box-shadow: none !important',
  ]) {
    assert.ok(barRule.body.includes(decl), `Missing declaration "${decl}" in shared light bar rule`);
  }

  const activeBar = findRuleBody(css, '.action-item.checked > .active-item-indicator::after');
  assert.ok(activeBar, 'Expected active/checked light bar rule');
  assert.ok(activeBar.body.includes('opacity: 1 !important'));
  assert.ok(activeBar.body.includes('clip-path: inset(0 0 0 0) !important'));
});

test('connected-tab footer preserves scaleY(-1) while non-connected footer anchors bar to top', () => {
  const connectedFooter = findRuleBody(css, 'modern-ui-connected-editor-tabs.monaco-workbench:not(.agent-sessions-workbench)');
  assert.ok(connectedFooter, 'Expected connected footer rule');
  assert.ok(connectedFooter.body.includes('transform: scaleY(-1) !important'));

  const classicFooterBar = findRuleBody(css, ':not(.modern-ui-connected-editor-tabs) .pane-composite-part > .header-or-footer.footer');
  assert.ok(classicFooterBar, 'Expected non-connected footer rule');
  assert.ok(
    css.includes('top: 0 !important;\n  bottom: auto !important;')
      || css.includes('top: 0 !important;\r\n  bottom: auto !important;'),
    'Expected non-connected footer ::after top: 0 !important; bottom: auto !important;'
  );
});

test('editor tab hides competing native .tab-fill::after line and restores modern-ui active glow', () => {
  const hideFillRule = findRuleBody(css, '.tab.active > .tab-fill::after');
  assert.ok(hideFillRule, 'Expected rule hiding .tab-fill::after');
  assert.ok(hideFillRule.body.includes('display: none !important'));

  const fillGlow = findRuleBody(css, '.modern-ui-tabs.monaco-workbench .part.editor .tabs-container > .tab.active > .tab-fill');
  assert.ok(fillGlow, 'Expected modern-ui active .tab-fill glow rule');
  assert.ok(fillGlow.body.includes('box-shadow: inset 0 -5px 25px #fc28a825 !important'));
});

test('vertical activitybar active indicator beats VS Code drag-drop ::after rule', () => {
  const rule = findRuleBody(css, '.part.activitybar > .content:not(.dragged-over)');
  assert.ok(rule, 'Expected high-specificity vertical activitybar rule');
  for (const decl of [
    'display: block !important',
    'width: 4px !important',
    'height: 100% !important',
    'left: 0 !important',
  ]) {
    assert.ok(rule.body.includes(decl), `Missing declaration "${decl}" in vertical activitybar rule`);
  }
  const rightRule = findRuleBody(css, '.part.activitybar.right > .content:not(.dragged-over)');
  assert.ok(rightRule, 'Expected right-side vertical activitybar rule');
  assert.ok(rightRule.body.includes('right: 0 !important'));
  assert.ok(rightRule.body.includes('left: auto !important'));
});
