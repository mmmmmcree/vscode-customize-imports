'use strict';

// One clock supplies both the CSS caret (including Vim) and the canvas trail.
(() => {
  window.vscodeCursorColorFlow?.dispose();
  const options = window.vscodeCursorTrailOptions || {};
  const caretStyles = options.CURSOR_STYLES_ENABLED !== false;
  const seconds = Number.isFinite(options.COLOR_CYCLE_SECONDS) ? Math.max(2, Math.min(60, options.COLOR_CYCLE_SECONDS)) : 12;
  const fps = Math.min(30, Number.isFinite(options.MAX_FPS) ? Math.max(15, options.MAX_FPS) : 30);
  const frameMs = 1000 / fps;
  const names = ['rose', 'pink', 'fuchsia', 'blush', 'orchid', 'violet', 'ice'];
  let palette = [[255,104,186],[255,104,212],[255,104,237],[230,104,255],[215,104,255],[163,104,255],[104,226,255]]
    .map(([r,g,b]) => ({ r, g, b }));
  const gradientProperty = '--customize-imports-cursor-gradient';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const removers = [];
  const styledTargets = new Set();
  let root = null;
  let paletteKey, paletteContext, revision = 0, frame = null;
  let accumulatedMs = 0, activeSince = null;
  let isFocused = document.hasFocus(), caretPresent = false, disposed = false;
  let rafId = null, tickTimer = null, scanTimer = null, rootObserver = null;
  let activeCarets = [];
  let lastGradient = '';

  const wrap = value => ((value % 1) + 1) % 1;
  const rgb = color => `rgb(${color.r.toFixed(1)},${color.g.toFixed(1)},${color.b.toFixed(1)})`;
  function toHsl(color) {
    const r = color.r / 255, g = color.g / 255, b = color.b / 255;
    const maximum = Math.max(r,g,b), minimum = Math.min(r,g,b);
    const delta = maximum - minimum, l = (maximum + minimum) / 2;
    if (!delta) return { h: 0, s: 0, l };
    let h;
    if (maximum === r) h = (g-b) / delta;
    else if (maximum === g) h = (b-r) / delta + 2;
    else h = (r-g) / delta + 4;
    return { h: wrap(h / 6), s: delta / (1 - Math.abs(2*l - 1)), l };
  }
  function rotateHue(color, phase) {
    const h = wrap(color.h + phase) * 6;
    const c = (1 - Math.abs(2*color.l - 1)) * color.s;
    const x = c * (1 - Math.abs(h % 2 - 1)), m = color.l - c / 2;
    const sector = Math.min(5, Math.floor(h));
    return { r: ([c,x,0,0,x,c][sector]+m)*255,
      g: ([x,c,c,x,0,0][sector]+m)*255, b: ([0,0,x,c,c,x][sector]+m)*255 };
  }
  function buildSpatialPalette(colors) {
    // Like 77caafe, interpolate hue along the shortest arc before converting to RGB.
    // Space anchors by color distance so nearby pinks do not form wide stripes.
    const anchors = colors.map(color => ({ ...color, position: 0 }));
    let distance = 0;
    for (let i = 1; i < anchors.length; i++) {
      const previous = anchors[i - 1], current = anchors[i];
      const hueDelta = wrap(current.h - previous.h + 0.5) - 0.5;
      current.h = previous.h + hueDelta;
      distance += Math.max(0.000001, Math.hypot(hueDelta, (current.s - previous.s) * 0.25, (current.l - previous.l) * 0.5));
      current.position = distance;
    }
    anchors.forEach(color => { color.position /= distance; });
    // Cache dense HSL samples once per palette change; both renderers use them.
    const positions = new Set(anchors.map(color => color.position));
    for (let i = 0; i <= 32; i++) positions.add(i / 32);
    let index = 0;
    return [...positions].sort((a, b) => a - b).map(position => {
      while (index < anchors.length - 2 && position > anchors[index + 1].position) index++;
      const left = anchors[index], right = anchors[index + 1];
      const t = (position - left.position) / (right.position - left.position);
      return { position, color: { h: left.h + (right.h - left.h) * t,
        s: left.s + (right.s - left.s) * t, l: left.l + (right.l - left.l) * t } };
    });
  }
  let paletteHsl = palette.map(toHsl), spatialPalette = buildSpatialPalette(paletteHsl);

  function clearTargetGradients() {
    for (const el of styledTargets) {
      if (el.isConnected) el.style.removeProperty(gradientProperty);
    }
    styledTargets.clear();
    lastGradient = '';
  }

  function syncRoot() {
    const current = document.querySelector('.monaco-workbench');
    if (current === root) return;
    rootObserver?.disconnect();
    root = current;
    paletteKey = undefined;
    if (root) {
      // Clear any stale workbench-root inline gradient left by older versions so
      // custom property mutations never invalidate the whole workbench subtree.
      if (root.style.getPropertyValue(gradientProperty)) {
        root.style.removeProperty(gradientProperty);
      }
      rootObserver = new MutationObserver(() => {
        syncPalette();
        refresh();
      });
      rootObserver.observe(root, { attributes: true, attributeFilter: ['class'] });
      syncPalette();
    }
  }

  function syncPalette() {
    if (!root) return;
    const css = getComputedStyle(root);
    const values = names.map(name => css.getPropertyValue(`--customize-imports-cursor-${name}`).trim());
    const key = values.join('|');
    if (key === paletteKey) return;
    paletteKey = key;
    if (!paletteContext) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      paletteContext = canvas.getContext('2d', { willReadFrequently: true });
    }
    palette = values.map((value, index) => {
      if (!value || !paletteContext || !CSS.supports('color', value)) return palette[index];
      paletteContext.clearRect(0, 0, 1, 1);
      paletteContext.fillStyle = value; paletteContext.fillRect(0, 0, 1, 1);
      const [r,g,b] = paletteContext.getImageData(0, 0, 1, 1).data;
      return { r, g, b };
    });
    paletteHsl = palette.map(toHsl);
    spatialPalette = buildSpatialPalette(paletteHsl);
    revision++;
  }

  function setRunning(running) {
    const now = performance.now();
    if (running && activeSince === null) activeSince = now;
    else if (!running && activeSince !== null) { accumulatedMs += now - activeSince; activeSince = null; }
  }

  function elapsedMs() {
    return accumulatedMs + (activeSince === null ? 0 : Math.max(0, performance.now() - activeSince));
  }

  // Pure frame computation with zero DOM writes so callers (e.g. trail-effect)
  // can read colors before layout queries without triggering forced style recalc.
  function getFrame() {
    if (disposed && frame) return frame;
    const elapsed = elapsedMs();
    const bucket = Math.floor(elapsed / frameMs), key = `${revision}:${bucket}`;
    if (frame?.key !== key) {
      const phase = wrap(bucket * frameMs / (seconds * 1000));
      // 77caafe: h(t) = (baseHue + elapsedSeconds * 30) % 360.
      // Keep the spatial stops fixed and roll the whole gradient's HSL hue.
      const stops = spatialPalette.map(stop => ({ position: stop.position, color: rotateHue(stop.color, phase) }));
      const gradient = `linear-gradient(180deg,${stops.map(stop => `${rgb(stop.color)} ${(stop.position*100).toFixed(5)}%`).join(',')})`;
      frame = { key, phase, hueOffset: phase * 360, palette, stops,
        head: stops[0].color, tail: stops[stops.length - 1].color, glow: rotateHue(paletteHsl[2], phase), gradient };
    }
    return frame;
  }

  function collectCaretTargets() {
    const targets = [];
    if (!root) return targets;
    for (const caret of root.querySelectorAll('.monaco-editor .cursor')) {
      if (caret.style.display === 'none') continue;
      targets.push(caret);
    }
    const vimSelector = window.vscodeVimCursorEffects?.getBlockSelector?.();
    if (vimSelector) {
      for (const el of root.querySelectorAll(vimSelector)) targets.push(el);
    }
    return targets;
  }

  // Apply the animated gradient directly to leaf cursor elements instead of
  // .monaco-workbench so Blink only recalculates 1-2 leaf nodes per tick.
  function publishGradient(gradient, forceTargets) {
    if (disposed || !caretStyles || !root) return;
    let targets = activeCarets;
    if (forceTargets || !targets.length || targets.some(el => !el.isConnected)) {
      targets = collectCaretTargets();
      activeCarets = targets;
    } else {
      const vimSelector = window.vscodeVimCursorEffects?.getBlockSelector?.();
      if (vimSelector) {
        const vimTargets = root.querySelectorAll(vimSelector);
        if (vimTargets.length) {
          const combined = new Set(targets);
          for (const el of vimTargets) combined.add(el);
          targets = [...combined];
        }
      }
    }
    if (!targets.length) return;
    const sameGradient = gradient === lastGradient;
    for (const el of targets) {
      if (!sameGradient || !styledTargets.has(el)) {
        el.style.setProperty(gradientProperty, gradient);
        styledTargets.add(el);
      }
    }
    lastGradient = gradient;
    if (styledTargets.size > 32) {
      for (const el of styledTargets) {
        if (!el.isConnected) styledTargets.delete(el);
      }
    }
  }

  function stopAnimation() {
    if (tickTimer !== null) { clearTimeout(tickTimer); tickTimer = null; }
    if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
  }

  function scheduleNextTick() {
    if (disposed || !caretStyles || !caretPresent || activeSince === null || document.hidden) return;
    if (tickTimer !== null || rafId !== null) return;
    const elapsed = elapsedMs();
    const nextBucket = (Math.floor(elapsed / frameMs) + 1) * frameMs;
    const waitMs = Math.max(4, Math.min(frameMs, nextBucket - elapsed));
    tickTimer = setTimeout(() => {
      tickTimer = null;
      if (disposed || !caretStyles || !caretPresent || activeSince === null || document.hidden) return;
      rafId = requestAnimationFrame(animate);
    }, waitMs);
  }

  function animate() {
    rafId = null;
    if (disposed || !caretStyles || !caretPresent || activeSince === null || document.hidden) return;
    const current = getFrame();
    publishGradient(current.gradient, false);
    scheduleNextTick();
  }

  function refresh() {
    if (disposed) return;
    syncRoot();
    const reduced = reducedMotion.matches || Boolean(root?.classList.contains('monaco-reduce-motion'));
    setRunning(isFocused && !document.hidden && !reduced);
    caretPresent = false;
    activeCarets = [];
    if (caretStyles && root && activeSince !== null) {
      const targets = collectCaretTargets();
      if (targets.length > 0) {
        activeCarets = targets;
        caretPresent = true;
      }
    }
    const current = getFrame();
    if (caretPresent && activeSince !== null) {
      publishGradient(current.gradient, true);
      scheduleNextTick();
    } else {
      stopAnimation();
    }
  }

  function listen(target, type, listener, options) {
    target.addEventListener(type, listener, options);
    removers.push(() => target.removeEventListener(type, listener, options));
  }
  function bootstrap() {
    if (disposed) return;
    isFocused = document.hasFocus();
    listen(window, 'focus', () => { isFocused = document.hasFocus(); refresh(); });
    listen(window, 'blur', () => { isFocused = false; refresh(); });
    listen(document, 'visibilitychange', () => { isFocused = document.hasFocus(); refresh(); });
    listen(document, 'focusin', refresh);
    listen(document, 'pointerup', refresh, true);
    listen(reducedMotion, 'change', refresh);
    refresh();
    scanTimer = setInterval(refresh, 1000);
  }
  const api = {
    getFrame,
    getStats: () => ({ phase: frame?.phase || 0, hueOffset: frame?.hueOffset || 0, gradient: frame?.gradient || '', running: activeSince !== null,
      animating: rafId !== null || tickTimer !== null, cycleSeconds: seconds, targets: activeCarets.length, disposed }),
    dispose() {
      disposed = true;
      stopAnimation(); clearInterval(scanTimer); rootObserver?.disconnect();
      removers.splice(0).forEach(remove => remove());
      clearTargetGradients();
      activeCarets = [];
      root = null;
      if (window.vscodeCursorColorFlow === api) delete window.vscodeCursorColorFlow;
    },
  };
  window.vscodeCursorColorFlow = api;
  if (document.readyState === 'loading') listen(document, 'DOMContentLoaded', bootstrap, { once: true });
  else bootstrap();
})();
