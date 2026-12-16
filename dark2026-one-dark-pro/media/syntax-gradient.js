/* OKLCH syntax gradient derivation, continuous run linking and emoji preservation.
 * Loaded alongside synthwave84.js in the VS Code workbench renderer and testable in Node. */
(function (root) {
  'use strict';

  const NEUTRAL_CHROMA_THRESHOLD = 0.045;
  const DEFAULT_ANCHOR_HUE = 300;
  const ANCHOR_MINIMUM_CHROMA = 0.075;
  const ANCHOR_MINIMUM_LIGHTNESS = 0.4;
  const END_VIVIDNESS = 0.85;
  const DIM_VIVIDNESS = 0.3;
  const DIM_CONTRAST = 3;
  const END_LIGHTNESS_PULL = 0.5;
  const RAINBOW_LIGHTNESS_PULL = 0.7;
  const RAINBOW_STOP_COUNT = 9;
  const PASTEL_EDGE_STEP = 0.005;
  const JEWEL_CHROMA_FACTOR = 2;
  const READABLE_CONTRAST = 4.5;
  const READABILITY_STEP = 0.01;
  const READABILITY_MAX_STEPS = 60;
  const CHROMA_CEILING = 0.4;
  const BISECTION_STEPS = 18;
  const CUSP_LIGHTNESS_SAMPLES = 48;
  const SAME_ROW_TOLERANCE_PX = 1;
  const DEFAULT_MAX_TOKENS_PER_FRAME = 600;

  const DEFAULT_GRADIENT_PARAMS = Object.freeze({
    angle: 45,
    hueShift: 32,
    lightnessDelta: 0.12,
    neutralChroma: 0.075,
  });

  // One Dark Pro string color (#98C379) and a balanced dark-background prism rainbow
  // tuned for #121314 (uniform OKLCH lightness L=0.68-0.74, WCAG contrast 6.1-8.5:1).
  const STRING_COLOR_HEX = '#98C379';
  const RAINBOW_ANGLE = 135;
  const STRING_RAINBOW_STOPS = Object.freeze([
    '#df728c',
    '#d88f5c',
    '#c9a852',
    '#7ec065',
    '#38c2a6',
    '#50b1e2',
    '#8c8be6',
    '#c47ad4',
    '#df728c',
  ]);

  // Hand-tuned overrides for token colors where raw positive OKLCH hue rotation
  // drifts into an unwanted hue or needs deeper gradient contrast (e.g. #e06c75
  // coral red, #e4b49e soft rose gold, #dc8652 caramel orange, #70dcee ice cyan).
  const TUNED_GRADIENTS = Object.freeze({
    '#E06C75': Object.freeze(['#e06c75', '#d93548']),
    '#E4B49E': Object.freeze(['#e4b49e', '#e86c86']),
    '#DC8652': Object.freeze(['#dc8652', '#ea6746']),
    '#70DCEE': Object.freeze(['#70dcee', '#3ea8fa']),
  });

  const TOKEN_SELECTOR =
    '.monaco-editor :is(.view-lines, .sticky-widget) span[class*="mtk"]:not(.cursor):not(.colorpicker-color-decoration)';
  const ROOT_SELECTOR = '.monaco-editor .view-lines, .monaco-editor .sticky-widget-lines';
  const OWN_TOKEN_CLASS = /^(?:mtk\w*|bracket-highlighting-(?:\d+|unexpected))$/;
  const PUNCTUATION_ONLY = /^[()[\]{}.,;:+\-*/%=<>!?&|~^@#`'"\\]+$/;
  const HEX_COLOR = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
  // Fast pre-filter covering Unicode RGI_Emoji while skipping plain ASCII and CJK code.
  const MAYBE_EMOJI = /[\u00A9\u00AE\u203C-\u2BFF\u3030\u303D\u3297\u3299\uD800-\uDFFF]/;
  const EMOJI_HIGHLIGHT_NAME = 'dark2026-gradient-emoji';

  const TOKEN_ATTR = 'data-dark2026-gradient';
  const RAINBOW_STRING_ATTR = 'data-dark2026-rainbow-string';
  const VARS = Object.freeze({
    stops: '--dark2026-token-gradient-stops',
    angle: '--dark2026-token-gradient-angle',
    size: '--dark2026-gradient-size',
    position: '--dark2026-gradient-position',
  });

  const cuspCache = new Map();

  function clamp(value, minimum = 0, maximum = 1) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  function limit(value, bound) {
    return clamp(value, -bound, bound);
  }

  function parseCssColor(value) {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    const hex = HEX_COLOR.exec(trimmed);
    if (hex) {
      const compact = hex[1];
      const expanded = compact.length <= 4
        ? [...compact].map(ch => ch + ch).join('')
        : compact;
      return {
        r: Number.parseInt(expanded.slice(0, 2), 16),
        g: Number.parseInt(expanded.slice(2, 4), 16),
        b: Number.parseInt(expanded.slice(4, 6), 16),
        alpha: expanded.length === 8 ? Number.parseInt(expanded.slice(6, 8), 16) / 255 : 1,
      };
    }
    const channels = trimmed.match(/[+-]?(?:\d*\.)?\d+/g);
    if (!channels || channels.length < 3) return null;
    return {
      r: clamp(Number(channels[0]), 0, 255),
      g: clamp(Number(channels[1]), 0, 255),
      b: clamp(Number(channels[2]), 0, 255),
      alpha: clamp(channels[3] === undefined ? 1 : Number(channels[3])),
    };
  }

  const STRING_RAINBOW_RGB = STRING_RAINBOW_STOPS.map(hex => parseCssColor(hex));
  const STRING_COLOR_RGB = parseCssColor(STRING_COLOR_HEX);
  const TUNED_GRADIENTS_RGB = new Map(
    Object.entries(TUNED_GRADIENTS).map(([key, stops]) => [key, stops.map(hex => parseCssColor(hex))])
  );

  function formatRgba(color, alpha) {
    return `rgba(${Math.round(clamp(color.r, 0, 255))}, ${Math.round(clamp(color.g, 0, 255))}, ${Math.round(clamp(color.b, 0, 255))}, ${Number(clamp(alpha).toFixed(4))})`;
  }

  function toHexKey(color) {
    return '#' + [color.r, color.g, color.b]
      .map(ch => Math.round(clamp(ch, 0, 255)).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }

  function sameRgb(left, right) {
    return Math.round(left.r) === Math.round(right.r)
      && Math.round(left.g) === Math.round(right.g)
      && Math.round(left.b) === Math.round(right.b);
  }

  function sameOpaqueColor(left, rightCss) {
    const right = parseCssColor(rightCss);
    return right !== null && sameRgb(left, right) && left.alpha === right.alpha;
  }

  function srgbToLinear(value) {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }

  function linearToSrgb(value) {
    const channel = value <= 0.0031308 ? 12.92 * value : 1.055 * (value ** (1 / 2.4)) - 0.055;
    return channel * 255;
  }

  function rgbToOklch(color) {
    const red = srgbToLinear(color.r);
    const green = srgbToLinear(color.g);
    const blue = srgbToLinear(color.b);
    const lRoot = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
    const mRoot = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
    const sRoot = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
    const l = 0.2104542553 * lRoot + 0.793617785 * mRoot - 0.0040720468 * sRoot;
    const a = 1.9779984951 * lRoot - 2.428592205 * mRoot + 0.4505937099 * sRoot;
    const b = 0.0259040371 * lRoot + 0.7827717662 * mRoot - 0.808675766 * sRoot;
    return { l, c: Math.hypot(a, b), h: (Math.atan2(b, a) * 180) / Math.PI };
  }

  function oklchToRgb(color) {
    const hue = (color.h * Math.PI) / 180;
    const a = color.c * Math.cos(hue);
    const b = color.c * Math.sin(hue);
    const l = (color.l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (color.l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (color.l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return {
      r: linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      g: linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      b: linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    };
  }

  function isInSrgbGamut(color) {
    return Number.isFinite(color.r) && color.r >= 0 && color.r <= 255
      && Number.isFinite(color.g) && color.g >= 0 && color.g <= 255
      && Number.isFinite(color.b) && color.b >= 0 && color.b <= 255;
  }

  function gamutMapOklch(color) {
    const direct = oklchToRgb(color);
    if (isInSrgbGamut(direct)) return direct;
    let lo = 0;
    let hi = color.c;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (isInSrgbGamut(oklchToRgb({ l: color.l, c: mid, h: color.h }))) lo = mid;
      else hi = mid;
    }
    return oklchToRgb({ l: color.l, c: lo, h: color.h });
  }

  function normalizeHue(hue) {
    return ((hue % 360) + 360) % 360;
  }

  function maxChromaInGamut(lightness, hue) {
    if (lightness <= 0 || lightness >= 1) return 0;
    let lo = 0;
    let hi = CHROMA_CEILING;
    for (let i = 0; i < BISECTION_STEPS; i++) {
      const mid = (lo + hi) / 2;
      if (isInSrgbGamut(oklchToRgb({ l: lightness, c: mid, h: hue }))) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  function gamutCusp(hue) {
    const key = Math.round(normalizeHue(hue) * 2) / 2;
    const cached = cuspCache.get(key);
    if (cached) return cached;
    let best = { l: 0.5, c: 0, h: key };
    for (let sample = 1; sample < CUSP_LIGHTNESS_SAMPLES; sample++) {
      const lightness = sample / CUSP_LIGHTNESS_SAMPLES;
      const chroma = maxChromaInGamut(lightness, key);
      if (chroma > best.c) best = { l: lightness, c: chroma, h: key };
    }
    cuspCache.set(key, best);
    return best;
  }

  function relativeLuminance(color) {
    return 0.2126 * srgbToLinear(color.r)
      + 0.7152 * srgbToLinear(color.g)
      + 0.0722 * srgbToLinear(color.b);
  }

  function contrastRatio(left, right) {
    const a = relativeLuminance(left);
    const b = relativeLuminance(right);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }

  function isPunctuationOnly(value) {
    const text = String(value || '').replace(/\u00a0/g, ' ').trim();
    return text.length > 0 && PUNCTUATION_ONLY.test(text);
  }

  function rankPaletteAnchorHue(colors) {
    const palette = new Map();
    for (const sample of colors) {
      const cssColor = typeof sample === 'string' ? sample : sample[0];
      const weight = typeof sample === 'string' ? 1 : sample[1];
      if (!(weight > 0)) continue;
      const parsed = parseCssColor(cssColor);
      if (!parsed) continue;
      const color = rgbToOklch(parsed);
      if (color.c < ANCHOR_MINIMUM_CHROMA || color.l < ANCHOR_MINIMUM_LIGHTNESS) continue;
      const entry = palette.get(cssColor) || { ...color, count: 0 };
      entry.count += weight;
      palette.set(cssColor, entry);
    }
    let best = null;
    let bestScore = -1;
    for (const entry of palette.values()) {
      const score = entry.count * entry.c;
      if (score > bestScore) {
        best = entry;
        bestScore = score;
      }
    }
    return best ? best.h : null;
  }

  function pickAccentHue(colors) {
    let best = null;
    for (const cssColor of colors) {
      const parsed = parseCssColor(cssColor);
      if (!parsed) continue;
      const color = rgbToOklch(parsed);
      if (color.c >= NEUTRAL_CHROMA_THRESHOLD && (!best || color.c > best.c)) best = color;
    }
    return best ? best.h : null;
  }

  function readabilityFor(source, background) {
    const parsed = background ? parseCssColor(background) : null;
    if (!parsed || parsed.alpha === 0) return null;
    return {
      background: parsed,
      minimum: Math.min(READABLE_CONTRAST, contrastRatio(source, parsed)),
      direction: rgbToOklch(parsed).l < 0.5 ? 1 : -1,
    };
  }

  function toReadableRgb(color, readability) {
    let candidate = color;
    let rgb = gamutMapOklch(candidate);
    if (!readability) return rgb;
    for (
      let step = 0;
      step < READABILITY_MAX_STEPS && contrastRatio(rgb, readability.background) < readability.minimum;
      step++
    ) {
      candidate = { ...candidate, l: clamp(candidate.l + readability.direction * READABILITY_STEP) };
      rgb = gamutMapOklch(candidate);
    }
    return rgb;
  }

  function deriveChromaticStops(base, options, dim) {
    const turn = dim || options.punctuation ? options.hueShift / 2 : options.hueShift;
    const hue = base.h + turn;
    const lightness = dim
      ? base.l
      : clamp(base.l + limit((gamutCusp(hue).l - base.l) * END_LIGHTNESS_PULL, options.lightnessDelta));
    const headroom = maxChromaInGamut(lightness, hue);
    const vividness = dim ? DIM_VIVIDNESS : END_VIVIDNESS;
    const chroma = Math.max(base.c, base.c + (headroom - base.c) * vividness);
    return [base, { l: lightness, c: chroma, h: hue }];
  }

  function pastelEdge(hue, chroma, direction) {
    let lightness = direction > 0 ? 1 - PASTEL_EDGE_STEP : PASTEL_EDGE_STEP;
    while (lightness > 0 && lightness < 1 && maxChromaInGamut(lightness, hue) < chroma) {
      lightness -= direction * PASTEL_EDGE_STEP;
    }
    return clamp(lightness);
  }

  function deriveRainbowStops(base, options, direction) {
    const stops = [];
    for (let index = 0; index < RAINBOW_STOP_COUNT; index++) {
      const hue = options.anchorHue + (360 * index) / (RAINBOW_STOP_COUNT - 1);
      if (direction < 0) {
        const lightness = clamp(base.l + options.lightnessDelta);
        stops.push({
          l: lightness,
          c: Math.min(options.neutralChroma * JEWEL_CHROMA_FACTOR, maxChromaInGamut(lightness, hue)),
          h: hue,
        });
        continue;
      }
      const edge = pastelEdge(hue, options.neutralChroma, direction);
      const room = (edge - base.l) * direction;
      const offset = room > 0 ? room * RAINBOW_LIGHTNESS_PULL * direction : edge - base.l;
      const lightness = clamp(base.l + limit(offset, options.lightnessDelta));
      stops.push({
        l: lightness,
        c: Math.min(options.neutralChroma, maxChromaInGamut(lightness, hue)),
        h: hue,
      });
    }
    return stops;
  }

  function deriveMutedStops(base, options) {
    if (!(options.neutralChroma > 0)) return [base, base];
    return [
      base,
      {
        l: base.l,
        c: Math.max(base.c, options.neutralChroma / 2),
        h: options.anchorHue + (options.punctuation ? 0 : options.hueShift / 2),
      },
    ];
  }

  function isBodyText(source, base, options, readability) {
    if (options.foreground) return sameOpaqueColor(source, options.foreground);
    if (readability) return contrastRatio(source, readability.background) >= READABLE_CONTRAST;
    return base.l >= 0.7 || base.l <= 0.4;
  }

  function isDim(source, readability) {
    return readability !== null && contrastRatio(source, readability.background) < DIM_CONTRAST;
  }

  function deriveTokenGradient(cssColor, rawOptions = {}) {
    const parsed = parseCssColor(cssColor);
    if (!parsed) return null;
    const options = {
      anchorHue: Number.isFinite(rawOptions.anchorHue) ? rawOptions.anchorHue : DEFAULT_ANCHOR_HUE,
      hueShift: Number.isFinite(rawOptions.hueShift) ? rawOptions.hueShift : DEFAULT_GRADIENT_PARAMS.hueShift,
      lightnessDelta: Number.isFinite(rawOptions.lightnessDelta)
        ? rawOptions.lightnessDelta : DEFAULT_GRADIENT_PARAMS.lightnessDelta,
      neutralChroma: Number.isFinite(rawOptions.neutralChroma)
        ? rawOptions.neutralChroma : DEFAULT_GRADIENT_PARAMS.neutralChroma,
      punctuation: Boolean(rawOptions.punctuation),
      background: rawOptions.background || null,
      foreground: rawOptions.foreground || null,
      stringRainbow: Boolean(rawOptions.stringRainbow),
      isString: rawOptions.isString,
    };

    const baseFormatted = formatRgba(parsed, parsed.alpha);
    const isStringToken = options.isString !== undefined
      ? Boolean(options.isString)
      : sameRgb(parsed, STRING_COLOR_RGB);

    // String rainbow takes precedence over punctuation-only detection so string quotes
    // and punctuation-only literals (e.g. `"://"`) stay unbroken inside one rainbow run.
    if (options.stringRainbow && isStringToken) {
      const stops = parsed.alpha >= 1
        ? [...STRING_RAINBOW_STOPS]
        : STRING_RAINBOW_RGB.map(rgb => formatRgba(rgb, parsed.alpha));
      return {
        stops,
        angle: RAINBOW_ANGLE,
        base: baseFormatted,
        neutral: false,
        rainbowString: true,
        kind: 'string-rainbow',
      };
    }

    const tunedKey = toHexKey(parsed);
    const tunedStops = TUNED_GRADIENTS[tunedKey];
    if (tunedStops && (options.hueShift > 0 || options.lightnessDelta > 0)) {
      const stops = parsed.alpha >= 1
        ? [...tunedStops]
        : TUNED_GRADIENTS_RGB.get(tunedKey).map(rgb => formatRgba(rgb, parsed.alpha));
      return {
        stops,
        angle: null,
        base: baseFormatted,
        neutral: false,
        rainbowString: false,
        kind: 'tuned',
      };
    }

    const base = rgbToOklch(parsed);
    const neutral = base.c < NEUTRAL_CHROMA_THRESHOLD;
    const readability = readabilityFor(parsed, options.background);
    let oklchStops;
    let angle = null;
    let kind;

    if (!neutral) {
      const dim = isDim(parsed, readability);
      oklchStops = deriveChromaticStops(base, options, dim);
      kind = dim ? 'dim-chromatic' : (options.punctuation ? 'chromatic-punct' : 'chromatic');
    } else if (!options.punctuation && options.neutralChroma > 0 && isBodyText(parsed, base, options, readability)) {
      const direction = readability ? readability.direction : (base.l >= 0.5 ? 1 : -1);
      oklchStops = deriveRainbowStops(base, options, direction);
      angle = RAINBOW_ANGLE;
      kind = 'body-rainbow';
    } else {
      oklchStops = deriveMutedStops(base, options);
      kind = options.punctuation ? 'neutral-punct' : 'neutral-muted';
    }

    const stops = oklchStops.map(stop =>
      formatRgba(stop === base ? parsed : toReadableRgb(stop, readability), parsed.alpha));

    return {
      stops,
      angle,
      base: baseFormatted,
      neutral,
      rainbowString: false,
      kind,
    };
  }

  function formatGradientStops(stops) {
    const last = Math.max(1, stops.length - 1);
    return stops
      .map((stop, index) => `${stop} ${Number(((100 * index) / last).toFixed(2))}%`)
      .join(', ');
  }

  function clearRunVariables(token) {
    if (token.style.getPropertyValue(VARS.size) === '') return;
    token.style.removeProperty(VARS.size);
    token.style.removeProperty(VARS.position);
  }

  function formatPx(value) {
    return `${Number(value.toFixed(2))}px`;
  }

  function collectRuns(parent, keyOf) {
    const runs = [];
    const singles = [];
    let current = [];
    let currentKey = null;

    const close = () => {
      if (current.length >= 2) runs.push(current);
      else singles.push(...current);
      current = [];
      currentKey = null;
    };

    for (const child of parent.children) {
      const key = keyOf(child);
      const previous = current[current.length - 1];
      const adjacent = previous !== undefined && child.previousSibling === previous;
      if (key !== null && key === currentKey && adjacent) {
        current.push(child);
        continue;
      }
      close();
      if (key !== null) {
        current = [child];
        currentKey = key;
      }
    }
    close();
    return { runs, singles };
  }

  function linkGradientRuns(parent, keyOf) {
    const { runs, singles } = collectRuns(parent, keyOf);
    // Read every bounding box BEFORE any style writes (including clearing singles)
    // so standalone calls never interleave writes and reads.
    const measured = runs.length > 0
      ? runs.map(run => run.map(token => token.getBoundingClientRect()))
      : null;
    for (const token of singles) clearRunVariables(token);
    if (!measured) return;
    applyMeasuredRuns(runs, measured);
  }

  function applyMeasuredRuns(runs, measured) {
    runs.forEach((run, index) => {
      const rects = measured[index];
      const top = rects[0].top;
      if (rects.some(rect => Math.abs(rect.top - top) > SAME_ROW_TOLERANCE_PX)) {
        run.forEach(clearRunVariables);
        return;
      }
      const left = Math.min(...rects.map(rect => rect.left));
      const width = Math.max(...rects.map(rect => rect.right)) - left;
      if (!(width > 0)) {
        run.forEach(clearRunVariables);
        return;
      }
      const sizeValue = `${formatPx(width)} 100%`;
      run.forEach((token, position) => {
        const posValue = `${formatPx(left - rects[position].left)} 0`;
        if (token.style.getPropertyValue(VARS.size) !== sizeValue) {
          token.style.setProperty(VARS.size, sizeValue);
        }
        if (token.style.getPropertyValue(VARS.position) !== posValue) {
          token.style.setProperty(VARS.position, posValue);
        }
      });
    });
  }

  function compileEmojiRegex() {
    try { return new RegExp('\\p{RGI_Emoji}', 'vg'); }
    catch { return null; }
  }

  function createEmojiPreserver(doc, env) {
    const regex = compileEmojiRegex();
    const cssObj = env.CSS;
    const HighlightCtor = env.Highlight;
    const StaticRangeCtor = env.StaticRange;
    const supported = Boolean(
      regex && cssObj && cssObj.highlights && typeof cssObj.highlights.set === 'function'
      && typeof HighlightCtor === 'function'
      && (typeof StaticRangeCtor === 'function' || typeof doc.createRange === 'function')
    );
    if (!supported) {
      return {
        syncToken() {},
        clearToken() {},
        prune() {},
        clearAll() {},
        dispose() {},
        count: () => 0,
      };
    }

    const highlight = new HighlightCtor();
    const tokenNodes = new WeakMap();
    const nodeCache = new WeakMap();
    const trackedNodes = new Set();
    let registered = false;

    function ensureRegistered() {
      if (!registered) {
        cssObj.highlights.set(EMOJI_HIGHLIGHT_NAME, highlight);
        registered = true;
      }
    }

    function createRange(node, startOffset, endOffset) {
      if (typeof StaticRangeCtor === 'function') {
        return new StaticRangeCtor({
          startContainer: node,
          startOffset,
          endContainer: node,
          endOffset,
        });
      }
      const range = doc.createRange();
      range.setStart(node, startOffset);
      range.setEnd(node, endOffset);
      return range;
    }

    function removeNode(node) {
      const cached = nodeCache.get(node);
      if (cached) {
        for (const range of cached.ranges) highlight.delete(range);
        nodeCache.delete(node);
      }
      trackedNodes.delete(node);
    }

    function clearToken(token) {
      const nodes = tokenNodes.get(token);
      if (!nodes) return;
      for (const node of nodes) removeNode(node);
      tokenNodes.delete(token);
    }

    function syncToken(token) {
      const text = token.textContent || '';
      if (!text || !MAYBE_EMOJI.test(text)) {
        clearToken(token);
        return;
      }
      const previous = tokenNodes.get(token);
      const current = new Set();
      for (const child of token.childNodes || []) {
        if (child.nodeType !== 3) continue;
        const data = child.data || '';
        if (!data || !MAYBE_EMOJI.test(data)) {
          removeNode(child);
          continue;
        }
        const cached = nodeCache.get(child);
        if (cached && cached.text === data) {
          current.add(child);
          continue;
        }
        removeNode(child);
        regex.lastIndex = 0;
        const ranges = [];
        let match;
        while ((match = regex.exec(data)) !== null) {
          ensureRegistered();
          const range = createRange(child, match.index, match.index + match[0].length);
          highlight.add(range);
          ranges.push(range);
        }
        if (ranges.length > 0) {
          nodeCache.set(child, { text: data, ranges });
          trackedNodes.add(child);
          current.add(child);
        }
      }
      if (previous) {
        for (const oldNode of previous) {
          if (!current.has(oldNode)) removeNode(oldNode);
        }
      }
      if (current.size > 0) tokenNodes.set(token, current);
      else tokenNodes.delete(token);
    }

    function prune() {
      for (const node of trackedNodes) {
        if (!node.isConnected) removeNode(node);
      }
    }

    function clearAll() {
      for (const node of [...trackedNodes]) removeNode(node);
      if (typeof highlight.clear === 'function') highlight.clear();
      if (registered && typeof cssObj.highlights.delete === 'function') {
        cssObj.highlights.delete(EMOJI_HIGHLIGHT_NAME);
        registered = false;
      }
    }

    return {
      syncToken,
      clearToken,
      prune,
      clearAll,
      dispose: clearAll,
      count: () => trackedNodes.size,
    };
  }

  function clearTokenMark(token) {
    token.removeAttribute(TOKEN_ATTR);
    token.removeAttribute(RAINBOW_STRING_ATTR);
    token.style.removeProperty(VARS.stops);
    token.style.removeProperty(VARS.angle);
    clearRunVariables(token);
  }

  function clearGradientMarks(rootNode) {
    if (!rootNode || typeof rootNode.querySelectorAll !== 'function') return;
    for (const token of rootNode.querySelectorAll(`[${TOKEN_ATTR}]`)) {
      clearTokenMark(token);
    }
  }

  function createGradientEngine(config = {}) {
    const doc = config.document || document;
    const env = config.window || root;
    const MutationObserverCtor = config.MutationObserver || env.MutationObserver;
    const requestFrame = config.requestAnimationFrame || env.requestAnimationFrame.bind(env);
    const cancelFrame = config.cancelAnimationFrame || env.cancelAnimationFrame.bind(env);
    const getStyle = config.getComputedStyle || env.getComputedStyle.bind(env);
    const maxTokensPerFrame = config.maxTokensPerFrame || DEFAULT_MAX_TOKENS_PER_FRAME;
    const tokenSelector = config.tokenSelector || TOKEN_SELECTOR;
    const rootSelector = config.rootSelector || ROOT_SELECTOR;

    const params = {
      hueShift: Number.isFinite(config.hueShift) ? config.hueShift : DEFAULT_GRADIENT_PARAMS.hueShift,
      lightnessDelta: Number.isFinite(config.lightnessDelta)
        ? config.lightnessDelta : DEFAULT_GRADIENT_PARAMS.lightnessDelta,
      neutralChroma: Number.isFinite(config.neutralChroma)
        ? config.neutralChroma : DEFAULT_GRADIENT_PARAMS.neutralChroma,
      stringRainbow: config.stringRainbow !== false,
    };

    const pendingTokens = new Set();
    const pendingLinkParents = new Set();
    const tokenState = new WeakMap();
    const colorCache = new Map();
    const viewLineObservers = new Map();
    const emoji = createEmojiPreserver(doc, env);

    let discoveryObserver = null;
    let running = false;
    let disposed = false;
    let frameId = 0;
    let linkFrameId = 0;
    let profileRefreshTimer = null;
    let resizeTimer = null;
    let resizeListenerAttached = false;
    let hasTokenPalette = false;
    let profileVersion = 0;
    let anchorHue = DEFAULT_ANCHOR_HUE;
    let context = { background: null, foreground: null };
    let classColors = new Map();
    let safeCedClasses = new Set();

    function isAcceptedToken(token) {
      if (!token || typeof token.className !== 'string') return false;
      const names = token.className.split(/\s+/);
      let hasMtk = false;
      for (const name of names) {
        if (!name) continue;
        if (name.startsWith('mtk')) {
          hasMtk = true;
          if (!OWN_TOKEN_CLASS.test(name)) return false;
          continue;
        }
        if (OWN_TOKEN_CLASS.test(name)) continue;
        if (name.startsWith('ced-') && safeCedClasses.has(name)) continue;
        return false;
      }
      return hasMtk;
    }

    // Fast path: resolve color from Monaco's scanned inline stylesheets without triggering
    // getComputedStyle. Falls back to getComputedStyle for bracket highlights, inline styles,
    // or multiple overlapping ced-* rules.
    function fastTokenColor(token) {
      if (token.style && token.style.color) return null;
      const names = token.className.split(/\s+/);
      let mtkColor = null;
      let cedColor = null;
      let cedCount = 0;
      for (const name of names) {
        if (!name) continue;
        if (name.startsWith('bracket-highlighting-')) return null;
        if (name.startsWith('ced-')) {
          cedCount++;
          if (cedCount > 1) return null;
          cedColor = classColors.get(name) || null;
          if (!cedColor) return null;
        } else if (/^mtk\d+$/.test(name)) {
          mtkColor = classColors.get(name) || null;
        }
      }
      return cedColor || mtkColor;
    }

    function readContext() {
      if (typeof config.readContext === 'function') return config.readContext();
      const host = doc.querySelector('.monaco-workbench') || doc.body || doc.documentElement;
      if (!host) return { background: null, foreground: null };
      const styles = getStyle(host);
      return {
        background: styles.getPropertyValue('--vscode-editor-background').trim() || null,
        foreground: styles.getPropertyValue('--vscode-editor-foreground').trim() || null,
      };
    }

    function resolveAnchorHue() {
      const samples = [];
      let count = 0;
      for (const token of doc.querySelectorAll(tokenSelector)) {
        if (++count > 400) break;
        const text = (token.textContent || '').replace(/\u00a0/g, ' ').trim();
        if (!text || isPunctuationOnly(text)) continue;
        const color = fastTokenColor(token) || getStyle(token).color;
        if (color) samples.push(color);
      }
      const paletteHue = rankPaletteAnchorHue(samples);
      hasTokenPalette = paletteHue !== null;
      if (paletteHue !== null) return paletteHue;
      const host = doc.querySelector('.monaco-workbench') || doc.body || doc.documentElement;
      if (!host) return DEFAULT_ANCHOR_HUE;
      const styles = getStyle(host);
      const accents = [
        '--vscode-dark2026OneDarkPro-neonStart',
        '--vscode-dark2026OneDarkPro-neonMiddle',
        '--vscode-activityBarBadge-background',
        '--vscode-focusBorder',
        '--vscode-textLink-foreground',
      ].map(name => styles.getPropertyValue(name));
      return pickAccentHue(accents) ?? DEFAULT_ANCHOR_HUE;
    }

    function deriveCached(cssColor, punctuation) {
      const key = `${cssColor}|${punctuation ? 1 : 0}`;
      if (colorCache.has(key)) return colorCache.get(key);
      const derived = deriveTokenGradient(cssColor, {
        anchorHue,
        hueShift: params.hueShift,
        lightnessDelta: params.lightnessDelta,
        neutralChroma: params.neutralChroma,
        punctuation,
        background: context.background,
        foreground: context.foreground,
        stringRainbow: params.stringRainbow,
      });
      if (derived) {
        derived.stopsCss = formatGradientStops(derived.stops);
        derived.angleCss = derived.angle === null ? 'initial' : `${derived.angle}deg`;
        derived.runKey = `${derived.base}|${derived.kind}`;
      }
      colorCache.set(key, derived);
      return derived;
    }

    function runKey(element) {
      if (!element || element.getAttribute?.(TOKEN_ATTR) !== 'true') return null;
      const state = tokenState.get(element);
      return state && state.profileVersion === profileVersion ? state.runKey : null;
    }

    function flushLinks() {
      linkFrameId = 0;
      if (!running || disposed || pendingLinkParents.size === 0) return;
      const allSingles = [];
      const allRuns = [];
      for (const parent of pendingLinkParents) {
        if (!parent.isConnected) continue;
        const { runs, singles } = collectRuns(parent, runKey);
        for (const s of singles) allSingles.push(s);
        for (const r of runs) allRuns.push(r);
      }
      pendingLinkParents.clear();
      // Batch ALL getBoundingClientRect() reads across every modified line in one
      // clean frame (after browser layout) BEFORE writing any run CSS variables.
      const measured = allRuns.length > 0
        ? allRuns.map(run => run.map(token => token.getBoundingClientRect()))
        : null;
      for (const token of allSingles) clearRunVariables(token);
      if (measured) applyMeasuredRuns(allRuns, measured);
    }

    function scheduleLinkFlush() {
      if (linkFrameId === 0 && pendingLinkParents.size > 0 && running && !disposed) {
        linkFrameId = requestFrame(flushLinks);
      }
    }

    function flushTokens() {
      frameId = 0;
      if (!running || disposed) return;

      // Phase 1: batch all DOM reads (accept checks + computed colors) before any style writes.
      const batch = [];
      const rejected = [];
      let processed = 0;
      for (const token of pendingTokens) {
        pendingTokens.delete(token);
        if (!token.isConnected) continue;
        if (!isAcceptedToken(token)) {
          rejected.push(token);
        } else {
          const cssColor = fastTokenColor(token) || getStyle(token).color;
          const punctuation = isPunctuationOnly(token.textContent || '');
          batch.push({ token, cssColor, punctuation });
        }
        if (++processed >= maxTokensPerFrame) break;
      }

      // Phase 2: apply style writes and emoji highlights (pure write pass, zero layout reads).
      for (const token of rejected) {
        if (token.hasAttribute(TOKEN_ATTR)) {
          clearTokenMark(token);
          if (token.parentElement) pendingLinkParents.add(token.parentElement);
        }
        emoji.clearToken(token);
        tokenState.delete(token);
      }

      for (const item of batch) {
        const { token, cssColor, punctuation } = item;
        const previous = tokenState.get(token);
        if (
          previous
          && previous.profileVersion === profileVersion
          && previous.cssColor === cssColor
          && previous.punctuation === punctuation
        ) {
          emoji.syncToken(token);
          continue;
        }
        const colors = deriveCached(cssColor, punctuation);
        if (!colors) {
          clearTokenMark(token);
          emoji.clearToken(token);
          tokenState.delete(token);
          if (token.parentElement) pendingLinkParents.add(token.parentElement);
          continue;
        }

        token.style.setProperty(VARS.stops, colors.stopsCss);
        token.style.setProperty(VARS.angle, colors.angleCss);
        token.setAttribute(TOKEN_ATTR, 'true');
        if (colors.rainbowString) token.setAttribute(RAINBOW_STRING_ATTR, 'true');
        else token.removeAttribute(RAINBOW_STRING_ATTR);
        emoji.syncToken(token);

        tokenState.set(token, {
          profileVersion,
          cssColor,
          punctuation,
          runKey: colors.runKey,
        });
        if (token.parentElement) pendingLinkParents.add(token.parentElement);
      }

      // Phase 3: defer run-linking rect measurements to the next animation frame
      // so Phase 2 writes never trigger forced synchronous layout during scrolling.
      scheduleLinkFlush();
      emoji.prune();

      if (pendingTokens.size > 0 && running && !disposed) {
        frameId = requestFrame(flushTokens);
      }
    }

    function queueToken(token) {
      if (!running || disposed) return;
      pendingTokens.add(token);
      if (frameId === 0) frameId = requestFrame(flushTokens);
    }

    function queueFromNode(node) {
      if (!node || !running || disposed) return;
      if (node.nodeType === 3) {
        const token = node.parentElement && node.parentElement.closest?.(tokenSelector);
        if (token) queueToken(token);
        return;
      }
      if (node.nodeType !== 1) return;
      if (node.matches?.(tokenSelector)) queueToken(node);
      if (typeof node.querySelectorAll === 'function') {
        for (const token of node.querySelectorAll(tokenSelector)) queueToken(token);
      }
    }

    function attachRoot(rootEl) {
      if (!rootEl || viewLineObservers.has(rootEl) || !running || disposed) return;
      const observer = new MutationObserverCtor(records => {
        for (const record of records) {
          if (record.type === 'characterData' || record.type === 'attributes') {
            queueFromNode(record.target);
            continue;
          }
          for (const added of record.addedNodes) queueFromNode(added);
          // Removing a span inside a line can split or merge remaining adjacent runs.
          // Do NOT re-scan the entire .view-lines / .sticky-widget-lines container when
          // Monaco scrolls out whole .view-line elements!
          if (record.removedNodes && record.removedNodes.length > 0
              && record.target?.nodeType === 1 && record.target !== rootEl) {
            pendingLinkParents.add(record.target);
            scheduleLinkFlush();
          }
        }
      });
      observer.observe(rootEl, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class'],
      });
      viewLineObservers.set(rootEl, observer);
      queueFromNode(rootEl);
      if (!hasTokenPalette && profileRefreshTimer === null) {
        profileRefreshTimer = setTimeout(() => {
          profileRefreshTimer = null;
          if (running && !disposed && !hasTokenPalette) refresh();
        }, 60);
      }
    }

    function pruneRoots() {
      for (const [rootEl, observer] of viewLineObservers) {
        if (!rootEl.isConnected) {
          observer.disconnect();
          viewLineObservers.delete(rootEl);
        }
      }
    }

    function discoverRoots(node) {
      if (!node || node.nodeType !== 1) return;
      // Fast-reject spans and individual view-lines added during editor scrolling;
      // a .view-lines or .sticky-widget-lines container never lives inside them.
      if (node.tagName === 'SPAN') return;
      if (typeof node.className === 'string' && node.className.includes('view-line')
          && !node.className.includes('view-lines')) return;
      if (node.matches?.(rootSelector)) attachRoot(node);
      if (node.childNodes && node.childNodes.length === 0) return;
      if (typeof node.querySelectorAll === 'function') {
        for (const found of node.querySelectorAll(rootSelector)) attachRoot(found);
      }
    }

    function updateMetadata(metadata) {
      if (!metadata) return;
      if (metadata.classColors) classColors = metadata.classColors;
      if (metadata.safeCedClasses) safeCedClasses = metadata.safeCedClasses;
    }

    function refresh(metadata) {
      if (disposed) return;
      updateMetadata(metadata);
      if (!running) return;
      pruneRoots();
      for (const found of doc.querySelectorAll(rootSelector)) attachRoot(found);
      context = readContext();
      anchorHue = resolveAnchorHue();
      profileVersion++;
      colorCache.clear();
      for (const rootEl of viewLineObservers.keys()) queueFromNode(rootEl);
    }

    function relinkAllVisibleLines() {
      resizeTimer = null;
      if (!running || disposed) return;
      for (const rootEl of viewLineObservers.keys()) {
        if (!rootEl.isConnected) continue;
        if (typeof rootEl.querySelectorAll === 'function') {
          for (const line of rootEl.querySelectorAll('.view-line > span, .sticky-line-content > span')) {
            pendingLinkParents.add(line);
          }
        }
      }
      scheduleLinkFlush();
    }

    function onResize() {
      if (!running || disposed) return;
      if (resizeTimer !== null) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(relinkAllVisibleLines, 120);
    }

    function start(metadata) {
      if (disposed) return;
      updateMetadata(metadata);
      if (running) {
        refresh();
        return;
      }
      running = true;
      discoveryObserver = new MutationObserverCtor(records => {
        for (const record of records) {
          for (const added of record.addedNodes) discoverRoots(added);
        }
      });
      const observeTarget = doc.body || doc.documentElement;
      if (observeTarget) discoveryObserver.observe(observeTarget, { childList: true, subtree: true });
      if (!resizeListenerAttached && typeof env.addEventListener === 'function') {
        env.addEventListener('resize', onResize, { passive: true });
        resizeListenerAttached = true;
      }
      refresh();
    }

    function stop() {
      if (!running) return;
      running = false;
      discoveryObserver?.disconnect();
      discoveryObserver = null;
      if (resizeListenerAttached && typeof env.removeEventListener === 'function') {
        env.removeEventListener('resize', onResize);
        resizeListenerAttached = false;
      }
      if (resizeTimer !== null) {
        clearTimeout(resizeTimer);
        resizeTimer = null;
      }
      for (const observer of viewLineObservers.values()) observer.disconnect();
      viewLineObservers.clear();
      pendingTokens.clear();
      pendingLinkParents.clear();
      if (profileRefreshTimer !== null) {
        clearTimeout(profileRefreshTimer);
        profileRefreshTimer = null;
      }
      if (frameId !== 0) {
        cancelFrame(frameId);
        frameId = 0;
      }
      if (linkFrameId !== 0) {
        cancelFrame(linkFrameId);
        linkFrameId = 0;
      }
      hasTokenPalette = false;
      clearGradientMarks(doc);
      emoji.clearAll();
      colorCache.clear();
    }

    function dispose() {
      if (disposed) return;
      stop();
      emoji.dispose();
      disposed = true;
    }

    return {
      start,
      refresh,
      stop,
      dispose,
      getStats: () => ({
        running,
        roots: viewLineObservers.size,
        anchorHue: Math.round(anchorHue * 10) / 10,
        cacheSize: colorCache.size,
        emojiNodes: emoji.count(),
        stringRainbow: params.stringRainbow,
      }),
    };
  }

  const api = {
    DEFAULT_GRADIENT_PARAMS,
    STRING_COLOR_HEX,
    STRING_RAINBOW_STOPS,
    TUNED_GRADIENTS,
    RAINBOW_ANGLE,
    TOKEN_ATTR,
    RAINBOW_STRING_ATTR,
    VARS,
    EMOJI_HIGHLIGHT_NAME,
    parseCssColor,
    formatRgba,
    toHexKey,
    rgbToOklch,
    oklchToRgb,
    isInSrgbGamut,
    gamutMapOklch,
    normalizeHue,
    maxChromaInGamut,
    gamutCusp,
    relativeLuminance,
    contrastRatio,
    isPunctuationOnly,
    rankPaletteAnchorHue,
    pickAccentHue,
    deriveTokenGradient,
    formatGradientStops,
    linkGradientRuns,
    clearRunVariables,
    clearGradientMarks,
    createGradientEngine,
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.__dark2026SyntaxGradient = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
