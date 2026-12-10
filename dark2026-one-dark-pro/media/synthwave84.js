/* Workbench script loaded by Custom CSS and JS Loader, not the extension host. */
(() => {
  'use strict';
  const options = window.dark2026SynthwaveOptions || {};
  const gradientLib = window.__dark2026SyntaxGradient || null;
  delete window.__dark2026SyntaxGradient;
  window.dark2026Synthwave?.dispose();
  const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
  const intensity = Number.isFinite(options.intensity) ? clamp(options.intensity, 0, 2) : 1;
  const frequencyAware = options.frequencyAware !== false;
  const syntaxGradient = options.syntaxGradient !== false && Boolean(gradientLib);
  const stringRainbow = options.stringRainbow !== false;
  const gradientAngle = Number.isFinite(options.gradientAngle) ? clamp(options.gradientAngle, 0, 360) : 45;
  const gradientHueShift = Number.isFinite(options.gradientHueShift) ? clamp(options.gradientHueShift, 0, 180) : 32;
  const gradientLightnessDelta = Number.isFinite(options.gradientLightnessDelta)
    ? clamp(options.gradientLightnessDelta, 0, 0.5) : 0.12;
  const gradientNeutralChroma = Number.isFinite(options.gradientNeutralChroma)
    ? clamp(options.gradientNeutralChroma, 0, 0.4) : 0.075;
  const profiles = {
    text: 0.10, comment: 0.04, variable: 0.18, string: 0.24, literal: 0.34,
    keyword: 0.40, namespace: 0.52, function: 0.52, type: 0.65, enum: 0.72, concept: 0.78,
    typeParameter: 0.40, valueParameter: 0.28, diagnostic: 0.55,
  };
  // One Dark Pro token colors and our C++ colors identify role groups.
  // Every shadow still uses currentColor; no separate glow color palette is used.
  const roles = {
    '#abb2bf': 'text', '#ffffff': 'text', '#282c34': 'text',
    '#7f848e': 'comment', '#5c6370': 'comment', '#e06c75': 'variable',
    '#98c379': 'string', '#dc8652': 'literal', '#c678dd': 'keyword',
    '#61afef': 'function', '#56b6c2': 'enum', '#e4b49e': 'type',
    '#9bbde0': 'namespace', '#7ec8b5': 'concept',
    '#70dcee': 'type', '#3eb498': 'enum',
    '#b8a9ff': 'typeParameter', '#ffc28c': 'valueParameter',
    '#f44747': 'diagnostic', '#be5046': 'diagnostic',
  };
  // Pure foreground colors used by this extension's own C++ supplementary decorations.
  const cppDecorationColors = new Set(['#7ec8b5', '#70dcee', '#3eb498', '#b8a9ff', '#ffc28c']);
  const colorContext = document.createElement('canvas').getContext('2d');
  // Keep static theme CSS separate from dynamic per-class glow strengths so
  // frequency-aware updates never force Blink to re-parse the full base stylesheet.
  const style = document.createElement('style');
  style.id = 'dark2026-synthwave';
  document.head.appendChild(style);
  const glowStyle = document.createElement('style');
  glowStyle.id = 'dark2026-synthwave-glow';
  document.head.appendChild(glowStyle);
  const baseCss = (options.css || '')
    + `\n.dark2026-synthwave{--synthwave-overall-intensity:${intensity};--dark2026-gradient-angle:${gradientAngle}deg;}\n`;
  let disposed = false;
  let active = false;
  let timer = null;
  let scrollTimer = null;
  let isScrolling = false;
  let pendingAfterScroll = false;
  let rebuild = true;
  let classRoles = new Map();
  let classColors = new Map();
  let safeCedClasses = new Set();
  let gradientStarted = false;
  let lastCounts = {};
  let strengths = {};
  let publishedStrengths = null;
  let publishedRoleKey = '';
  let workbenchSeen = Boolean(document.querySelector('.monaco-workbench'));
  let statusbar = null;
  const gradientEngine = syntaxGradient
    ? gradientLib.createGradientEngine({
        hueShift: gradientHueShift,
        lightnessDelta: gradientLightnessDelta,
        neutralChroma: gradientNeutralChroma,
        stringRainbow,
      })
    : null;

  function sameColor(first, second) {
    if (!first || !second) return false;
    colorContext.fillStyle = '#000000';
    colorContext.fillStyle = first;
    const normalized = colorContext.fillStyle;
    colorContext.fillStyle = '#000000';
    colorContext.fillStyle = second;
    return normalized === colorContext.fillStyle;
  }

  function sameMap(a, b) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a) if (b.get(k) !== v) return false;
    return true;
  }

  function sameSet(a, b) {
    if (a.size !== b.size) return false;
    for (const v of a) if (!b.has(v)) return false;
    return true;
  }

  function updateStatusbar(workbench, colors) {
    const current = workbench.querySelector('.part.statusbar');
    if (current !== statusbar) {
      statusbarObserver.disconnect();
      statusbar?.classList.remove('dark2026-synthwave-debugging');
      statusbar = current;
      if (statusbar) statusbarObserver.observe(statusbar, { attributes: true, attributeFilter: ['style'] });
    }
    if (!statusbar) return;
    // VS Code writes the resolved target color inline; comparing that value avoids
    // sampling its in-progress background transition or relying on a private class.
    const debug = colors.getPropertyValue('--vscode-statusBar-debuggingBackground').trim();
    const normal = colors.getPropertyValue('--vscode-statusBar-background').trim();
    const debugging = active && !sameColor(debug, normal) && sameColor(statusbar.style.backgroundColor, debug);
    statusbar.classList.toggle('dark2026-synthwave-debugging', debugging);
  }

  function hasOpaqueBackground(ruleStyle) {
    if (!ruleStyle) return false;
    const bgColor = (ruleStyle.backgroundColor || '').trim().toLowerCase();
    if (bgColor && !['transparent', 'rgba(0, 0, 0, 0)', 'initial', 'inherit', 'unset'].includes(bgColor)) {
      return true;
    }
    const bgImage = (ruleStyle.backgroundImage || '').trim().toLowerCase();
    return Boolean(bgImage && !['none', 'initial', 'inherit', 'unset'].includes(bgImage));
  }

  function isOwnOrStaticStyleNode(node) {
    const id = node?.id || '';
    return node === style || node === glowStyle
      || id === 'codiconStyles' || id.startsWith('customize-imports-') || id.startsWith('dark2026-');
  }

  function scanColors() {
    const nextRoles = new Map();
    const nextColors = new Map();
    const cedWithBackground = new Set();
    function visit(rules) {
      for (const rule of rules) {
        if (rule.selectorText) {
          if (hasOpaqueBackground(rule.style)) {
            for (const match of rule.selectorText.matchAll(/\.ced-[\w-]+\b/g)) {
              cedWithBackground.add(match[0].slice(1));
            }
          }
          if (rule.style?.color) {
            colorContext.fillStyle = '#000000';
            colorContext.fillStyle = rule.style.color;
            const normalized = colorContext.fillStyle.toLowerCase();
            const role = roles[normalized] || 'text';
            for (const match of rule.selectorText.matchAll(/\.(?:mtk\d+|ced-[\w-]+)\b/g)) {
              const name = match[0].slice(1);
              nextRoles.set(name, role);
              nextColors.set(name, normalized);
            }
          }
        }
        if (rule.cssRules) visit(rule.cssRules);
      }
    }
    for (const sheet of document.styleSheets) {
      // Monaco emits token/decorations colors in inline sheets. The large
      // workbench stylesheet has no token palette and need not be rescanned.
      if (isOwnOrStaticStyleNode(sheet.ownerNode) || sheet.href) continue;
      try { visit(sheet.cssRules); } catch { /* Ignore inaccessible external sheets. */ }
    }
    const nextSafeCed = new Set();
    for (const [name, color] of nextColors) {
      if (name.startsWith('ced-') && !cedWithBackground.has(name) && cppDecorationColors.has(color)) {
        nextSafeCed.add(name);
      }
    }
    return { classRoles: nextRoles, classColors: nextColors, safeCedClasses: nextSafeCed };
  }

  function countRoles() {
    const counts = Object.fromEntries(Object.keys(profiles).map(role => [role, 0]));
    let seen = 0;
    // Monaco only renders a viewport of lines. Cap work for very large/minified views.
    for (const token of document.querySelectorAll('.monaco-editor .view-lines .view-line span[class*="mtk"]')) {
      if (++seen > 5000) break;
      if (!token.textContent.trim()) continue;
      const names = [...token.classList];
      const name = names.find(value => value.startsWith('ced-') && classRoles.has(value))
        || names.find(value => /^mtk\d+$/.test(value));
      if (name) counts[classRoles.get(name) || 'text']++;
    }
    return counts;
  }

  function strengthsChangedMeaningfully(next) {
    if (!publishedStrengths) return true;
    for (const role of Object.keys(profiles)) {
      if (Math.abs((next[role] || 0) - (publishedStrengths[role] || 0)) >= 0.04) return true;
    }
    return false;
  }

  function update() {
    timer = null;
    if (disposed) return;
    const workbench = document.querySelector('.monaco-workbench');
    if (!workbench) return;
    const colors = getComputedStyle(workbench);
    const marker = colors.getPropertyValue('--vscode-dark2026OneDarkPro-glow').trim().toLowerCase();
    active = marker === '#fc28a8' || marker === '#fc28a8ff';
    workbench.classList.toggle('dark2026-synthwave', active);
    updateStatusbar(workbench, colors);
    if (!active) {
      if (gradientStarted) {
        gradientStarted = false;
        gradientEngine?.stop();
      }
      return;
    }
    let paletteChanged = false;
    if (rebuild) {
      const scanned = scanColors();
      paletteChanged = !sameMap(classColors, scanned.classColors)
        || !sameSet(safeCedClasses, scanned.safeCedClasses);
      ({ classRoles, classColors, safeCedClasses } = scanned);
      rebuild = false;
    }
    if (style.textContent !== baseCss) style.textContent = baseCss;
    lastCounts = frequencyAware ? countRoles() : {};
    const total = Object.values(lastCounts).reduce((sum, value) => sum + value, 0);
    strengths = {};
    for (const [role, base] of Object.entries(profiles)) {
      const share = (1 + (lastCounts[role] || 0)) / (total + Object.keys(profiles).length);
      const rarity = frequencyAware && total ? clamp(Math.sqrt(0.1 / share), 0.65, 1.35) : 1;
      strengths[role] = Math.round(clamp(base * rarity * intensity, 0, 1.25) * 100) / 100;
    }
    // Decorations override a semantic provider's generic type color. Give their
    // glow role priority too, while keeping the hue tied to currentColor.
    const ordered = [...classRoles].sort(([a], [b]) => Number(a.startsWith('ced-')) - Number(b.startsWith('ced-')));
    const roleKey = ordered.map(([name, role]) => `${name}:${role}`).join(',');
    if (roleKey !== publishedRoleKey || strengthsChangedMeaningfully(strengths)) {
      publishedRoleKey = roleKey;
      publishedStrengths = { ...strengths };
      const rules = ordered.map(([name, role]) =>
        `.dark2026-synthwave .monaco-editor .view-line .${name}{--synthwave-glow-strength:${strengths[role]};}`);
      const glowCss = rules.join('\n');
      if (glowStyle.textContent !== glowCss) glowStyle.textContent = glowCss;
    }
    if (gradientEngine && (!gradientStarted || paletteChanged)) {
      gradientStarted = true;
      gradientEngine.start({ classColors, safeCedClasses });
    }
  }

  function schedule(delay = 600, colorsChanged = false) {
    if (disposed) return;
    rebuild = rebuild || colorsChanged;
    if (isScrolling && !colorsChanged && delay > 0) {
      pendingAfterScroll = true;
      return;
    }
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(update, delay);
  }
  const statusbarObserver = new MutationObserver(() => schedule(0));
  const themeObserver = new MutationObserver(records => {
    const relevant = records.some(record => {
      const t = record.target;
      return !isOwnOrStaticStyleNode(t) && !isOwnOrStaticStyleNode(t?.parentElement)
        && !style.contains(t) && !glowStyle.contains(t);
    });
    if (relevant) schedule(0, true);
  });
  themeObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
  const editorObserver = new MutationObserver(records => {
    if (!workbenchSeen) {
      workbenchSeen = Boolean(document.querySelector('.monaco-workbench'));
      if (workbenchSeen) {
        schedule(0, true);
        if (!frequencyAware) editorObserver.disconnect();
      }
      return;
    }
    if (!active || !frequencyAware) return;
    if (isScrolling) {
      pendingAfterScroll = true;
      return;
    }
    if (records.some(record => {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      return target?.closest?.('.monaco-editor .view-lines');
    })) schedule(600);
  });
  if (!workbenchSeen || frequencyAware) {
    editorObserver.observe(document.body || document.documentElement, {
      childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'],
    });
  }
  const onScroll = () => {
    if (!frequencyAware || !active) return;
    isScrolling = true;
    if (scrollTimer !== null) clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      scrollTimer = null;
      isScrolling = false;
      if (pendingAfterScroll) {
        pendingAfterScroll = false;
        schedule(250);
      }
    }, 200);
  };
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  }
  const api = {
    getStats: () => ({
      active,
      debugging: Boolean(statusbar?.classList.contains('dark2026-synthwave-debugging')),
      counts: { ...lastCounts },
      strengths: { ...strengths },
      classes: classRoles.size,
      syntaxGradient,
      stringRainbow,
      gradient: gradientEngine?.getStats() || null,
    }),
    dispose() {
      disposed = true;
      gradientStarted = false;
      gradientEngine?.dispose();
      themeObserver.disconnect(); editorObserver.disconnect(); statusbarObserver.disconnect();
      if (typeof document.removeEventListener === 'function') {
        document.removeEventListener('scroll', onScroll, { capture: true });
      }
      if (timer !== null) clearTimeout(timer);
      if (scrollTimer !== null) clearTimeout(scrollTimer);
      document.querySelector('.monaco-workbench')?.classList.remove('dark2026-synthwave');
      statusbar?.classList.remove('dark2026-synthwave-debugging');
      style.remove();
      glowStyle.remove();
      if (window.dark2026Synthwave === api) { delete window.dark2026Synthwave; delete window.dark2026SynthwaveOptions; }
    },
  };
  window.dark2026Synthwave = api;
  update();
})();
