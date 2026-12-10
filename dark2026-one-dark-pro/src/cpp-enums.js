'use strict';

const { tokenizeCpp } = require('./cpp-concepts');

const ENUM_NON_NAMES = new Set(['class', 'struct', 'enum', 'typename', 'const', 'volatile']);
const CPP_NON_TYPE_KEYWORDS = new Set((
  'alignas alignof and and_eq asm auto bitand bitor bool break case catch char char8_t char16_t char32_t '
  + 'class co_await co_return co_yield compl concept const const_cast consteval constexpr constinit continue '
  + 'decltype default delete do double dynamic_cast else enum explicit export extern false final float for '
  + 'friend goto if import inline int long module mutable namespace new noexcept not not_eq nullptr operator '
  + 'or or_eq override private protected public register reinterpret_cast requires return short signed sizeof '
  + 'static static_assert static_cast struct switch template this thread_local throw true try typedef typeid '
  + 'typename union unsigned using virtual void volatile wchar_t while xor xor_eq'
).split(' '));
const STD_NON_ENUM_TYPES = /^(?:u?int(?:8|16|32|64|max|ptr)|size|ssize|ptrdiff)_t$/;
const NON_TYPE_PREV_KEYWORDS = new Set([
  'class', 'struct', 'union', 'namespace', 'concept', 'typename', 'goto', 'case', 'return', 'co_return', 'co_yield', 'throw', 'delete',
]);
const DECL_BEFORE_TYPE_TOKENS = new Set([
  ';', '{', '}', '(', ',', '<', ':', 'const', 'volatile', 'static', 'constexpr', 'consteval', 'constinit',
  'inline', 'extern', 'mutable', 'virtual', 'explicit', 'friend', 'thread_local', '::',
]);
const CV_REF_PTR_TOKENS = new Set(['const', 'volatile', '*', '&', '&&', '...']);
const isIdentifier = token => Boolean(token && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(token.text) && !ENUM_NON_NAMES.has(token.text));
const isTypeCandidateWord = token => Boolean(token && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(token.text)
  && !CPP_NON_TYPE_KEYWORDS.has(token.text) && token.text !== 'std' && !STD_NON_ENUM_TYPES.test(token.text));

function skipAttributes(tokens, index) {
  let j = index;
  while (tokens[j]?.text === '[' && tokens[j + 1]?.text === '[') {
    let depth = 0;
    do {
      if (tokens[j].text === '[') depth++;
      else if (tokens[j].text === ']') depth--;
      j++;
    } while (j < tokens.length && depth);
  }
  return j;
}

function skipTemplateAngleList(tokens, openIndex) {
  if (tokens[openIndex]?.text !== '<') return -1;
  let depth = 0, parens = 0, brackets = 0, braces = 0;
  for (let i = openIndex; i < tokens.length; i++) {
    const word = tokens[i].text;
    if (word === '(') parens++;
    else if (word === ')' && parens > 0) parens--;
    else if (word === '[') brackets++;
    else if (word === ']' && brackets > 0) brackets--;
    else if (word === '{') braces++;
    else if (word === '}' && braces > 0) braces--;
    else if (parens === 0 && brackets === 0 && braces === 0) {
      if (word === '<') {
        if (depth > 0 && tokens[i + 1]?.text === '<' && tokens[i + 1].start === tokens[i].end) { i++; continue; }
        depth++;
      } else if (word === '>') {
        depth--;
        if (depth === 0) return i;
      }
    }
  }
  return -1;
}

function findTemplateArgClose(tokens, openIndex) {
  if (tokens[openIndex]?.text !== '<') return -1;
  if (tokens[openIndex + 1]?.text === '<' && tokens[openIndex + 1].start === tokens[openIndex].end) return -1;
  let depth = 0, parens = 0, brackets = 0, braces = 0;
  for (let i = openIndex; i < tokens.length; i++) {
    const word = tokens[i].text;
    if (word === '(') parens++;
    else if (word === ')') { if (parens === 0) return -1; parens--; }
    else if (word === '[') brackets++;
    else if (word === ']') { if (brackets === 0) return -1; brackets--; }
    else if (word === '{') braces++;
    else if (word === '}') { if (braces === 0) return -1; braces--; }
    else if (parens === 0 && brackets === 0 && braces === 0) {
      if (word === ';' || word === '=') return -1;
      if (word === '<') {
        if (tokens[i + 1]?.text === '<' && tokens[i + 1].start === tokens[i].end) { i++; continue; }
        depth++;
      } else if (word === '>') {
        depth--;
        if (depth === 0) return i;
      }
    }
  }
  return -1;
}

function findEnumBodyOpen(tokens, index) {
  let j = skipAttributes(tokens, index);
  if (tokens[j]?.text === '{') return j;
  if (tokens[j]?.text !== ':') return -1;
  j++;
  let parens = 0, brackets = 0;
  for (; j < tokens.length; j++) {
    const word = tokens[j].text;
    if (word === '(') parens++;
    else if (word === ')') { if (parens === 0) return -1; parens--; }
    else if (word === '[') brackets++;
    else if (word === ']') { if (brackets === 0) return -1; brackets--; }
    else if (parens === 0 && brackets === 0) {
      if (word === '{') return j;
      if ([';', '}', ',', '='].includes(word)) return -1;
    }
  }
  return -1;
}

function parseEnumMembers(tokens, openBraceIndex) {
  const members = [];
  let braces = 1, parens = 0, brackets = 0, atItemStart = true;
  let i = openBraceIndex + 1;
  for (; i < tokens.length && braces > 0; i++) {
    const token = tokens[i], word = token.text;
    if (word === '{') { braces++; atItemStart = false; continue; }
    if (word === '}') { braces--; continue; }
    if (word === '(') { parens++; atItemStart = false; continue; }
    if (word === ')' && parens > 0) { parens--; continue; }
    if (word === '[') { brackets++; atItemStart = false; continue; }
    if (word === ']' && brackets > 0) { brackets--; continue; }
    if (braces !== 1 || parens !== 0 || brackets !== 0) continue;
    if (word === ',') { atItemStart = true; continue; }
    if (atItemStart) {
      atItemStart = false;
      if (isIdentifier(token)) {
        const after = skipAttributes(tokens, i + 1);
        if (['=', ',', '}'].includes(tokens[after]?.text)) members.push({ ...token });
      }
      continue;
    }
    if (word === '<' && isIdentifier(tokens[i - 1])) {
      const close = findTemplateArgClose(tokens, i);
      if (close > i) i = close;
    }
  }
  return { members, closeBraceIndex: braces === 0 ? i - 1 : tokens.length - 1 };
}

function qualifiedStart(tokens, index) {
  let start = index;
  while (start >= 2 && tokens[start - 1]?.text === '::' && isIdentifier(tokens[start - 2])) start -= 2;
  if (start >= 1 && tokens[start - 1]?.text === '::') start -= 1;
  return start;
}

function isExternalTypeCandidate(tokens, index) {
  const token = tokens[index];
  if (!isTypeCandidateWord(token)) return false;
  const prev = tokens[index - 1]?.text;
  const next = tokens[index + 1]?.text;
  const qStart = qualifiedStart(tokens, index);
  const before = tokens[qStart - 1]?.text;
  const before2 = tokens[qStart - 2]?.text;

  // Exclude member access (`obj.x`) and alias declaration names (`using Alias = ...`).
  if (prev === '.') return false;
  if (prev === 'using' && next === '=') return false;

  // `Enum::Member` / `ns::Enum::Member` / `case Enum::Member:`.
  if (next === '::' && isIdentifier(tokens[index + 2])) return true;

  // Trailing return type (`auto f() const -> ns::Mode { ... }`), excluding `ptr->member`.
  if (before === '->') {
    return ['const', 'volatile', 'noexcept', '&', '&&', 'override', 'final'].includes(before2)
      || ['{', 'override', 'final', 'noexcept', 'const', 'volatile'].includes(next);
  }

  // Non-type declaration or statement keywords (`class Foo`, `return x`, `case x:`) when not qualified.
  if (NON_TYPE_PREV_KEYWORDS.has(prev)) return false;

  // `using Alias = ns::Mode;` and `using ns::Mode;` (exclude `using namespace ns;`).
  if (before === '=' && tokens[qStart - 3]?.text === 'using' && isIdentifier(tokens[qStart - 2])
    && [';', '*', '&', '&&', 'const', 'volatile'].includes(next)) return true;
  if (before === 'using' && prev === '::' && next === ';') return true;

  // `sizeof(ns::Mode)`, `alignof(ns::Mode)`, `typeid(ns::Mode)`.
  if (before === '(' && next === ')' && ['sizeof', 'alignof', 'typeid'].includes(before2)) return true;

  // Brace-initialization `ns::Mode{...}` in value/return/argument contexts.
  if (next === '{' && ['=', '(', ',', 'return', 'co_return', '?', ':', '{'].includes(before)) return true;

  // Template arguments & casts: `std::optional<ns::Mode>`, `static_cast<ns::Mode>(x)`, `pair<int, ns::Mode>`.
  if (before === '<' && ['>', ',', '*', '&', '&&', 'const', 'volatile', '...'].includes(next)) return true;
  if (before === ',' && next === '>') return true;

  // Type followed directly by a declarator (`Mode dir`, `Mode func()`, `template<Mode M>`),
  // or followed by cv/ptr/ref qualifiers then a declarator or parameter/template delimiter.
  if (next && isTypeCandidateWord(tokens[index + 1])) return true;
  if (CV_REF_PTR_TOKENS.has(next) && (!before || DECL_BEFORE_TYPE_TOKENS.has(before))) {
    let j = index + 1;
    while (j < tokens.length && CV_REF_PTR_TOKENS.has(tokens[j].text)) j++;
    const after = tokens[j];
    if (isTypeCandidateWord(after) || [')', ',', '>', '=', ';'].includes(after?.text)) return true;
  }

  // Cv-qualified unnamed parameter (`void f(const ns::Mode)`).
  if (['const', 'volatile'].includes(before) && [')', ',', '>', '*', '&', '&&', '='].includes(next)) return true;

  // Unnamed parameter in a function/callable signature: `void f(ns::Mode);`, `std::function<void(ns::Mode)>`.
  if ((before === '(' || before === ',') && (next === ')' || next === ',')) {
    let depth = 0, openIndex = -1;
    for (let j = qStart - 1; j >= 0; j--) {
      const w = tokens[j].text;
      if (w === ')') depth++;
      else if (w === '(') {
        if (depth === 0) { openIndex = j; break; }
        depth--;
      }
    }
    if (openIndex > 0) {
      const beforeOpen = tokens[openIndex - 1];
      const beforeOpen2 = tokens[openIndex - 2]?.text;
      if (beforeOpen.text === 'void' || beforeOpen.text === 'auto'
        || (isIdentifier(beforeOpen) && beforeOpen2 && (isTypeCandidateWord(tokens[openIndex - 2])
          || ['void', 'auto', 'int', 'bool', 'char', 'short', 'long', 'float', 'double', 'unsigned', 'signed',
            'const', 'volatile', 'virtual', 'static', 'inline', 'constexpr', 'consteval', 'explicit', 'friend',
            '*', '&', '&&', '>', '::', 'operator'].includes(beforeOpen2)))) {
        return true;
      }
    }
  }

  return false;
}

function collectExternalCandidates(tokens, excludedStarts) {
  const candidates = [];
  for (let i = 0; i < tokens.length; i++) {
    if (excludedStarts.has(tokens[i].start)) continue;
    if (isExternalTypeCandidate(tokens, i)) candidates.push(tokens[i]);
  }
  return candidates;
}

// Only explicit enum syntax establishes local enum types and template-class enumerators.
// Local and cross-file references come from Go to Definition and symbol highlights,
// never from matching names globally.
function analyzeEnums(text) {
  const tokens = tokenizeCpp(text);
  const typeSeeds = [], memberSeeds = [];
  const occurrences = new Map();
  for (const token of tokens) {
    if (!isIdentifier(token)) continue;
    let list = occurrences.get(token.text);
    if (!list) { list = []; occurrences.set(token.text, list); }
    list.push(token);
  }
  const braceStack = [];
  let templateClassDepth = 0, parens = 0, brackets = 0;
  let pendingTemplate = false, pendingClassTemplate = false, inRequires = false;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i], word = token.text;
    if (word === '(') { parens++; continue; }
    if (word === ')') { if (parens > 0) parens--; continue; }
    if (word === '[') { brackets++; continue; }
    if (word === ']') { if (brackets > 0) brackets--; continue; }
    if (word === '{') {
      if (parens === 0 && brackets === 0 && pendingClassTemplate) {
        braceStack.push({ isTemplateClass: true, restorePendingTemplate: false });
        templateClassDepth++;
        pendingTemplate = false; pendingClassTemplate = false; inRequires = false;
      } else if (parens === 0 && brackets === 0 && pendingTemplate && inRequires) {
        braceStack.push({ isTemplateClass: false, restorePendingTemplate: true });
        pendingTemplate = false; pendingClassTemplate = false; inRequires = false;
      } else {
        braceStack.push({ isTemplateClass: false, restorePendingTemplate: false });
        if (parens === 0 && brackets === 0) { pendingTemplate = false; pendingClassTemplate = false; inRequires = false; }
      }
      continue;
    }
    if (word === '}') {
      const frame = braceStack.pop();
      if (frame?.isTemplateClass) templateClassDepth--;
      if (frame?.restorePendingTemplate) pendingTemplate = true;
      continue;
    }
    if (parens === 0 && brackets === 0) {
      if (word === ';') { pendingTemplate = false; pendingClassTemplate = false; inRequires = false; continue; }
      if (word === 'template' && tokens[i + 1]?.text === '<') {
        const close = skipTemplateAngleList(tokens, i + 1);
        if (close > i + 1) {
          pendingTemplate = close > i + 2;
          pendingClassTemplate = false; inRequires = false;
          i = close;
        }
        continue;
      }
      if (pendingTemplate) {
        if (word === 'requires') { inRequires = true; continue; }
        if (word === '<' && (pendingClassTemplate || inRequires)) {
          const close = findTemplateArgClose(tokens, i);
          if (close > i) { i = close; continue; }
        }
        if (['class', 'struct', 'union'].includes(word) && !['enum', 'friend'].includes(tokens[i - 1]?.text)) {
          pendingClassTemplate = true; inRequires = false; continue;
        }
        if (pendingClassTemplate && ['*', '&', '='].includes(word)) pendingClassTemplate = false;
      }
    }
    if (word !== 'enum') continue;

    const isUsingEnum = tokens[i - 1]?.text === 'using';
    const inTemplateClass = templateClassDepth > 0;
    let j = i + 1;
    if (['class', 'struct'].includes(tokens[j]?.text)) j++;
    j = skipAttributes(tokens, j);
    if (tokens[j]?.text === '::') j++;
    let typeToken;
    if (isIdentifier(tokens[j])) {
      while (tokens[j + 1]?.text === '::' && isIdentifier(tokens[j + 2])) j += 2;
      typeToken = tokens[j];
      j++;
    }
    const bodyOpen = isUsingEnum ? -1 : findEnumBodyOpen(tokens, j);
    if (typeToken) {
      const afterName = skipAttributes(tokens, j);
      const isDeclaration = !isUsingEnum && (bodyOpen !== -1 || tokens[afterName]?.text === ';' || tokens[afterName]?.text === ':');
      typeSeeds.push({ ...typeToken, keywordStart: token.start, isDeclaration, inTemplateClass });
    }
    if (bodyOpen !== -1) {
      const { members, closeBraceIndex } = parseEnumMembers(tokens, bodyOpen);
      if (inTemplateClass) members.forEach(member => memberSeeds.push({ ...member, inTemplateClass: true }));
      i = closeBraceIndex;
    }
  }
  const excludedStarts = new Set([
    ...typeSeeds.map(seed => seed.start),
    ...memberSeeds.map(seed => seed.start),
  ]);
  const externalCandidates = collectExternalCandidates(tokens, excludedStarts);
  return { typeSeeds, memberSeeds, occurrences, externalCandidates };
}

function enumTypeSeeds(text) {
  return analyzeEnums(text).typeSeeds.map(({ text: word, start, end }) => ({ text: word, start, end }));
}

function moved(token, changes = []) {
  let shift = 0;
  for (const change of changes) {
    const start = change.rangeOffset, end = start + change.rangeLength;
    if (end <= token.start) shift += change.text.length - change.rangeLength;
    else if (start < token.end) return undefined;
  }
  return { ...token, start: token.start + shift, end: token.end + shift };
}

function shiftGroups(previousGroups, currentSeeds, changes, text) {
  const seeds = new Map(currentSeeds.map(seed => [seed.start, seed]));
  const groups = new Map();
  for (const group of previousGroups.values()) {
    const seed = moved(group.seed, changes), current = seed && seeds.get(seed.start);
    if (!current || current.text !== seed.text || current.end !== seed.end) continue;
    const references = group.references.map(token => moved(token, changes))
      .filter(token => token && text.slice(token.start, token.end) === seed.text);
    groups.set(seed.start, { seed: current, references });
  }
  return groups;
}

function collectTokens(document, seedList, groups) {
  const text = document.getText();
  const seeds = new Map(seedList.map(seed => [seed.start, seed]));
  const tokens = new Map();
  seedList.forEach(seed => tokens.set(seed.start, seed));
  for (const [key, group] of groups) {
    const seed = seeds.get(key);
    if (!seed || seed.text !== group.seed.text || seed.end !== group.seed.end) { groups.delete(key); continue; }
    for (const token of group.references) {
      if (text.slice(token.start, token.end) === seed.text) tokens.set(token.start, token);
    }
  }
  return [...tokens.values()].sort((a, b) => a.start - b.start);
}

function shiftExternalGroups(previousGroups, changes, text) {
  const groups = new Map();
  for (const [key, group] of previousGroups) {
    const tokens = group.tokens.map(token => moved(token, changes))
      .filter(token => token && text.slice(token.start, token.end) === group.target.text);
    if (tokens.length) groups.set(key, { target: group.target, tokens });
  }
  return groups;
}

function collectTypeTokens(document, value) {
  const text = document.getText();
  const tokens = new Map();
  for (const token of collectTokens(document, value.typeSeeds, value.typeGroups)) {
    tokens.set(token.start, token);
  }
  for (const [key, group] of value.externalGroups) {
    const valid = [];
    for (const token of group.tokens) {
      if (text.slice(token.start, token.end) === group.target.text) {
        valid.push(token);
        tokens.set(token.start, token);
      }
    }
    if (valid.length) group.tokens = valid;
    else value.externalGroups.delete(key);
  }
  return [...tokens.values()].sort((a, b) => a.start - b.start);
}

function matchingHighlights(document, answer, expectedText) {
  const text = document.getText(), references = [];
  for (const highlight of Array.isArray(answer) ? answer : []) {
    if (!highlight?.range) continue;
    const start = document.offsetAt(highlight.range.start), end = document.offsetAt(highlight.range.end);
    if (end > start && text.slice(start, end) === expectedText) references.push({ start, end, text: expectedText });
  }
  return references;
}

function matchingSeed(document, definitions, seeds, isType) {
  const uriString = document.uri.toString();
  for (const target of Array.isArray(definitions) ? definitions : []) {
    const uri = target?.targetUri || target?.uri;
    const range = target?.targetSelectionRange || target?.range;
    if (!uri || !range || uri.toString() !== uriString) continue;
    const start = document.offsetAt(range.start), end = document.offsetAt(range.end);
    const match = seeds.find(seed => (!isType || seed.isDeclaration)
      && start <= seed.end && end >= (isType ? seed.keywordStart : seed.start));
    if (match) return match;
  }
  return undefined;
}

function registerEnumTypeHighlighting(vscode, color, memberColor) {
  const decoration = vscode.window.createTextEditorDecorationType({ color,
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed });
  const memberDecoration = memberColor && vscode.window.createTextEditorDecorationType({ color: memberColor,
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed });
  const states = new Map(), legends = new Map(), painted = new WeakMap(), paintedMembers = new WeakMap();
  const analysisCache = new WeakMap();
  const requests = [];
  let generation = 0, timer, running = false, disposed = false;
  const enabled = () => vscode.workspace.getConfiguration('workbench').get('colorTheme') === 'Dark 2026 + One Dark Pro'
    && vscode.workspace.getConfiguration('dark2026OneDarkPro').get('cppEnumTypeHighlighting', true);
  function analyzed(document) {
    const cached = analysisCache.get(document);
    if (cached?.version === document.version) return cached.value;
    const value = analyzeEnums(document.getText());
    analysisCache.set(document, { version: document.version, value });
    return value;
  }
  function state(document) {
    let value = states.get(document);
    if (!value) {
      value = { version: -1, typeSeeds: [], memberSeeds: [], occurrences: new Map(), externalCandidates: [],
        typeGroups: new Map(), memberGroups: new Map(), externalGroups: new Map(),
        externalCovered: new Set(), externalRejected: new Set(),
        localComplete: false, complete: false, retries: 0 };
      states.set(document, value);
    }
    if (value.version !== document.version) {
      const parsed = analyzed(document);
      value.version = document.version;
      value.typeSeeds = parsed.typeSeeds;
      value.memberSeeds = parsed.memberSeeds;
      value.occurrences = parsed.occurrences;
      value.externalCandidates = parsed.externalCandidates;
      value.externalCovered = new Set();
      value.externalRejected = new Set();
      value.localComplete = false;
      value.complete = false;
      value.retries = 0;
    }
    return value;
  }
  async function nativeEnums(document) {
    if (vscode.workspace.getConfiguration('editor', document.uri).get('semanticHighlighting.enabled') === false) return false;
    const key = document.uri.toString();
    let entry = legends.get(key);
    if (!entry) {
      entry = { native: false };
      entry.promise = Promise.resolve().then(() => vscode.commands.executeCommand('vscode.provideDocumentSemanticTokensLegend', document.uri))
        .then(legend => { entry.native = Boolean(legend?.tokenTypes.includes('enum')); return entry.native; }, () => false);
      legends.set(key, entry);
    }
    return entry.promise;
  }
  function applyDecoration(editor, document, type, cache, sorted) {
    const signature = `${document.uri.toString()}\n${sorted.map(token => `${token.start}:${token.end}`).join(',')}`;
    if (cache.get(editor) === signature) return;
    cache.set(editor, signature);
    editor.setDecorations(type, sorted.map(token => new vscode.Range(document.positionAt(token.start), document.positionAt(token.end))));
  }
  function paint(editor) {
    const document = editor.document;
    const active = enabled() && document.languageId === 'cpp' && !legends.get(document.uri.toString())?.native;
    const value = active ? state(document) : undefined;
    const typeTokens = active ? collectTypeTokens(document, value) : [];
    applyDecoration(editor, document, decoration, painted, typeTokens);
    if (memberDecoration) {
      const memberTokens = active ? collectTokens(document, value.memberSeeds, value.memberGroups) : [];
      applyDecoration(editor, document, memberDecoration, paintedMembers, memberTokens);
    }
  }
  function pump() {
    if (disposed || running || !requests.length) return;
    const job = requests.shift();
    if (job.epoch !== generation) { job.resolve(undefined); pump(); return; }
    running = true;
    Promise.resolve().then(() => vscode.commands.executeCommand(job.command, job.document.uri, job.document.positionAt(job.offset)))
      .then(job.resolve, () => job.resolve(undefined)).finally(() => { running = false; pump(); });
  }
  function invoke(command, document, offset, epoch) {
    return new Promise(resolve => { requests.push({ command, document, offset, epoch, resolve }); pump(); });
  }
  async function resolveCategory(editor, document, version, epoch, seeds, previousGroups, occurrences, maxSeeds, isType) {
    const limited = seeds.slice(0, maxSeeds);
    const seedStarts = new Set(seeds.map(seed => seed.start));
    const seedsByName = new Map();
    for (const seed of seeds) {
      let list = seedsByName.get(seed.text);
      if (!list) { list = []; seedsByName.set(seed.text, list); }
      list.push(seed);
    }
    const groups = new Map(previousGroups);
    const covered = new Set(), rejected = new Set(), populated = new Set();
    let complete = true;
    const mergeGroup = (ownerSeed, tokens) => {
      const existing = groups.get(ownerSeed.start);
      const map = new Map((existing?.references || []).map(token => [token.start, token]));
      for (const token of tokens) if (token.text === ownerSeed.text) map.set(token.start, token);
      groups.set(ownerSeed.start, { seed: ownerSeed, references: [...map.values()] });
    };
    const replaceGroup = (ownerSeed, tokens) => {
      const positions = new Set(tokens.map(token => token.start));
      for (const key of groups.keys()) if (positions.has(key) && key !== ownerSeed.start) groups.delete(key);
      groups.set(ownerSeed.start, { seed: ownerSeed, references: tokens });
    };
    const visible = editor.visibleRanges?.length
      ? token => editor.visibleRanges.some(view => view.intersection(new vscode.Range(document.positionAt(token.start), document.positionAt(token.end))))
      : () => false;

    for (const seed of limited) {
      if (covered.has(seed.start)) continue;
      const answer = await invoke('vscode.executeDocumentHighlights', document, seed.start, epoch);
      if (disposed || generation !== epoch || document.version !== version || !enabled()) return undefined;
      const references = matchingHighlights(document, answer, seed.text);
      if (!references.length) { complete = false; continue; }
      const positions = new Set(references.map(token => token.start));
      positions.forEach(start => covered.add(start));

      const onlySeeds = references.every(token => seedStarts.has(token.start));
      const sameName = seedsByName.get(seed.text) || [seed];
      const hasDeclaration = !isType || sameName.some(item => item.isDeclaration);
      if ((!onlySeeds && !seed.inTemplateClass) || !hasDeclaration) {
        replaceGroup(seed, references);
        continue;
      }

      // cpptools omits non-declaration references from declaration highlights inside
      // class templates (and for `using enum` enumerators). Confirm uncovered
      // same-name identifiers via Go to Definition and expand their highlights.
      const uncovered = (occurrences.get(seed.text) || []).filter(token => !covered.has(token.start)
        && !rejected.has(token.start) && !seedStarts.has(token.start));
      if (!uncovered.length) {
        if (populated.has(seed.start)) mergeGroup(seed, references);
        else replaceGroup(seed, references);
        continue;
      }

      const ordered = [...uncovered].sort((a, b) => Number(visible(b)) - Number(visible(a)) || a.start - b.start);
      const confirmedByOwner = new Map([[seed.start, new Map(references.map(token => [token.start, token]))]]);
      let inconclusive = false, capped = false, probes = 0;

      for (let idx = 0; idx < ordered.length; idx++) {
        const candidate = ordered[idx];
        if (covered.has(candidate.start) || rejected.has(candidate.start)) continue;
        if (probes >= 16) { capped = true; break; }
        probes++;
        const defs = await invoke('vscode.executeDefinitionProvider', document, candidate.start, epoch);
        if (disposed || generation !== epoch || document.version !== version || !enabled()) return undefined;
        if (!Array.isArray(defs) || !defs.length) { inconclusive = true; complete = false; continue; }
        const owner = matchingSeed(document, defs, sameName, isType);
        const hasMore = ordered.slice(idx + 1).some(other => !covered.has(other.start) && !rejected.has(other.start));
        let peers = [];
        if (hasMore) {
          const peerAnswer = await invoke('vscode.executeDocumentHighlights', document, candidate.start, epoch);
          if (disposed || generation !== epoch || document.version !== version || !enabled()) return undefined;
          peers = matchingHighlights(document, peerAnswer, candidate.text);
        }
        if (owner) {
          let bucket = confirmedByOwner.get(owner.start);
          if (!bucket) { bucket = new Map([[owner.start, owner]]); confirmedByOwner.set(owner.start, bucket); }
          bucket.set(candidate.start, candidate);
          covered.add(candidate.start);
          for (const peer of peers) {
            if (seedStarts.has(peer.start) && peer.start !== owner.start) continue;
            bucket.set(peer.start, peer);
            covered.add(peer.start);
          }
        } else {
          rejected.add(candidate.start);
          for (const peer of peers) if (!seedStarts.has(peer.start)) rejected.add(peer.start);
        }
      }

      for (const [ownerStart, bucket] of confirmedByOwner) {
        const ownerSeed = sameName.find(item => item.start === ownerStart) || seed;
        if (inconclusive || populated.has(ownerStart)) mergeGroup(ownerSeed, [...bucket.values()]);
        else replaceGroup(ownerSeed, [...bucket.values()]);
        populated.add(ownerStart);
        if (!capped) covered.add(ownerStart);
      }
    }
    return { groups, complete };
  }
  async function resolveExternalTarget(document, definitions, expectedText, version, epoch) {
    const localUri = document.uri.toString();
    for (const target of definitions) {
      if (disposed || generation !== epoch || document.version !== version || !enabled()) return { aborted: true };
      const uri = target?.targetUri || target?.uri;
      const range = target?.targetSelectionRange || target?.range;
      if (!uri || !range) continue;
      const targetUri = uri.toString();
      if (targetUri === localUri) {
        const localMatch = matchingSeed(document, [target], state(document).typeSeeds, true);
        if (localMatch) return { target: { uri: localUri, start: localMatch.start, end: localMatch.end, keywordStart: localMatch.keywordStart, text: localMatch.text } };
        continue;
      }
      let defDoc;
      try { defDoc = await vscode.workspace.openTextDocument(uri); } catch { return { inconclusive: true }; }
      if (disposed || generation !== epoch || document.version !== version || !enabled()) return { aborted: true };
      const start = defDoc.offsetAt(range.start), end = defDoc.offsetAt(range.end);
      const decl = analyzed(defDoc).typeSeeds.find(seed => seed.isDeclaration
        && seed.text === expectedText && start <= seed.end && end >= seed.keywordStart);
      if (decl) {
        return { target: { uri: targetUri, start: decl.start, end: decl.end, keywordStart: decl.keywordStart, text: decl.text } };
      }
    }
    return { target: undefined };
  }
  async function resolveExternal(editor, document, value, version, epoch) {
    if (typeof vscode.workspace.openTextDocument !== 'function') return { complete: true };
    const localCovered = new Set(collectTokens(document, value.typeSeeds, value.typeGroups).map(token => token.start));
    const isVisible = editor.visibleRanges?.length
      ? token => editor.visibleRanges.some(view => view.intersection(new vscode.Range(document.positionAt(token.start), document.positionAt(token.end))))
      : () => true;
    const pending = value.externalCandidates.filter(token => !localCovered.has(token.start)
      && !value.externalCovered.has(token.start) && !value.externalRejected.has(token.start) && isVisible(token));
    if (!pending.length) return { complete: true };

    let complete = true;
    let probes = 0;
    const populatedTargets = new Set();
    const removeFromExternalGroups = starts => {
      for (const [key, group] of value.externalGroups) {
        const remaining = group.tokens.filter(token => !starts.has(token.start));
        if (remaining.length) group.tokens = remaining;
        else value.externalGroups.delete(key);
      }
    };

    for (const candidate of pending) {
      if (localCovered.has(candidate.start) || value.externalCovered.has(candidate.start)
        || value.externalRejected.has(candidate.start)) continue;
      if (probes >= 32) break;
      probes++;
      const defs = await invoke('vscode.executeDefinitionProvider', document, candidate.start, epoch);
      if (disposed || generation !== epoch || document.version !== version || !enabled()) return undefined;
      if (!Array.isArray(defs) || !defs.length) { complete = false; continue; }
      const checked = await resolveExternalTarget(document, defs, candidate.text, version, epoch);
      if (checked.aborted) return undefined;
      if (checked.inconclusive) { complete = false; continue; }

      const allSameName = value.occurrences.get(candidate.text) || [];
      const needPeers = Boolean(checked.target) || allSameName.some(other => other.start !== candidate.start
        && !localCovered.has(other.start) && !value.externalCovered.has(other.start)
        && !value.externalRejected.has(other.start));
      let peers = [];
      if (needPeers) {
        const peerAnswer = await invoke('vscode.executeDocumentHighlights', document, candidate.start, epoch);
        if (disposed || generation !== epoch || document.version !== version || !enabled()) return undefined;
        peers = matchingHighlights(document, peerAnswer, candidate.text);
      }

      if (checked.target) {
        const bucket = new Map([[candidate.start, candidate]]);
        for (const peer of peers) bucket.set(peer.start, peer);
        const key = `${checked.target.uri}\n${checked.target.start}`;
        const existing = value.externalGroups.get(key);
        if (existing && (populatedTargets.has(key) || !peers.length)) {
          for (const token of existing.tokens) bucket.set(token.start, token);
        }
        populatedTargets.add(key);
        const merged = [...bucket.values()].sort((a, b) => a.start - b.start);
        value.externalGroups.set(key, { target: checked.target, tokens: merged });
        for (const token of merged) value.externalCovered.add(token.start);
      } else {
        const rejectedStarts = new Set([candidate.start, ...peers.map(peer => peer.start)]);
        for (const start of rejectedStarts) value.externalRejected.add(start);
        removeFromExternalGroups(rejectedStarts);
      }
    }
    return { complete };
  }
  async function update() {
    timer = undefined;
    const epoch = generation;
    let retryDelay;
    for (const editor of vscode.window.visibleTextEditors) {
      if (disposed || generation !== epoch) return;
      const document = editor.document;
      if (!enabled() || document.languageId !== 'cpp') { paint(editor); continue; }
      const version = document.version, native = await nativeEnums(document);
      if (disposed || generation !== epoch || document.version !== version || !enabled()) return;
      paint(editor);
      if (native) continue;
      const value = state(document);
      let complete = value.localComplete;
      if (!value.localComplete) {
        const typeResult = await resolveCategory(editor, document, version, epoch,
          value.typeSeeds, value.typeGroups, value.occurrences, 32, true);
        if (!typeResult) return;
        value.typeGroups = typeResult.groups;
        complete = typeResult.complete;
        if (memberDecoration && value.memberSeeds.length) {
          const memberResult = await resolveCategory(editor, document, version, epoch,
            value.memberSeeds, value.memberGroups, value.occurrences, 128, false);
          if (!memberResult) return;
          value.memberGroups = memberResult.groups;
          complete = complete && memberResult.complete;
        } else {
          value.memberGroups = new Map();
        }
        value.localComplete = complete;
      }
      const externalResult = await resolveExternal(editor, document, value, version, epoch);
      if (!externalResult) return;
      complete = complete && externalResult.complete;
      value.complete = complete;
      if (complete) value.retries = 0;
      else if (value.retries < 3) {
        const delay = 1000 * (2 ** value.retries++);
        retryDelay = retryDelay === undefined ? delay : Math.min(retryDelay, delay);
      }
      paint(editor);
    }
    if (retryDelay !== undefined && !disposed && generation === epoch && !timer) {
      timer = setTimeout(() => { void update(); }, retryDelay);
    }
  }
  function schedule() {
    generation++;
    requests.splice(0).forEach(job => job.resolve(undefined));
    clearTimeout(timer);
    timer = setTimeout(() => { void update(); }, 250);
  }
  function trackHeaderChange(event) {
    if (event.document.languageId !== 'cpp' && !analysisCache.has(event.document)) return false;
    const changedUri = event.document.uri.toString();
    const headerEnums = analyzed(event.document).typeSeeds;
    let affected = false;
    for (const [document, value] of states) {
      if (document === event.document) continue;
      const nextGroups = new Map();
      let hadTarget = false;
      for (const [key, group] of value.externalGroups) {
        if (group.target.uri !== changedUri) { nextGroups.set(key, group); continue; }
        hadTarget = true;
        const shifted = moved(group.target, event.contentChanges);
        const decl = shifted && headerEnums.find(seed => seed.isDeclaration
          && seed.start === shifted.start && seed.end === shifted.end && seed.text === shifted.text);
        if (decl) {
          const updatedTarget = { uri: changedUri, start: decl.start, end: decl.end, keywordStart: decl.keywordStart, text: decl.text };
          nextGroups.set(`${changedUri}\n${decl.start}`, { target: updatedTarget, tokens: group.tokens });
        }
      }
      if (hadTarget || analysisCache.has(event.document) || event.document.languageId === 'cpp') {
        value.externalGroups = nextGroups;
        value.externalCovered = new Set();
        value.externalRejected = new Set();
        value.complete = false;
        value.retries = 0;
        affected = true;
      }
    }
    return affected;
  }
  function changed(event) {
    const document = event.document;
    const isTracked = states.has(document)
      || vscode.window.visibleTextEditors.some(editor => editor.document === document && document.languageId === 'cpp');
    let affected = false;
    if (isTracked) {
      const value = state(document), text = document.getText();
      value.typeGroups = shiftGroups(value.typeGroups, value.typeSeeds, event.contentChanges, text);
      value.memberGroups = shiftGroups(value.memberGroups, value.memberSeeds, event.contentChanges, text);
      value.externalGroups = shiftExternalGroups(value.externalGroups, event.contentChanges, text);
      value.externalCovered = new Set();
      value.externalRejected = new Set();
      value.localComplete = false;
      value.complete = false; value.retries = 0;
      affected = true;
    }
    if (trackHeaderChange(event)) affected = true;
    if (!affected) return;
    vscode.window.visibleTextEditors.forEach(paint);
    schedule();
  }
  function reset() {
    legends.clear();
    states.forEach(value => {
      value.externalCovered = new Set();
      value.externalRejected = new Set();
      value.localComplete = false;
      value.complete = false;
      value.retries = 0;
    });
    vscode.window.visibleTextEditors.forEach(paint); schedule();
  }
  const subscriptions = [
    vscode.window.onDidChangeVisibleTextEditors(schedule),
    vscode.window.onDidChangeTextEditorVisibleRanges(schedule),
    vscode.window.onDidChangeActiveTextEditor(schedule),
    vscode.workspace.onDidChangeTextDocument(changed),
    vscode.workspace.onDidCloseTextDocument(document => { states.delete(document); legends.delete(document.uri.toString()); schedule(); }),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (['workbench.colorTheme', 'dark2026OneDarkPro.cppEnumTypeHighlighting', 'editor.semanticHighlighting.enabled', 'C_Cpp'].some(name => event.affectsConfiguration(name))) reset();
    }),
    vscode.languages.onDidChangeDiagnostics(event => {
      let relevant = false;
      for (const editor of vscode.window.visibleTextEditors) {
        const document = editor.document;
        if (event.uris.some(uri => uri.toString() === document.uri.toString())) {
          const value = states.get(document);
          if (value) {
            value.externalRejected = new Set();
            value.localComplete = false;
            value.complete = false;
            value.retries = 0;
          }
          if (!legends.get(document.uri.toString())?.native) legends.delete(document.uri.toString());
          relevant = true;
        }
      }
      if (relevant) schedule();
    }),
    vscode.extensions.onDidChange(reset),
  ];
  void update();
  return { dispose() {
    disposed = true; generation++; clearTimeout(timer);
    subscriptions.forEach(subscription => subscription.dispose());
    requests.splice(0).forEach(job => job.resolve(undefined));
    states.clear(); legends.clear(); decoration.dispose(); memberDecoration?.dispose();
  } };
}

module.exports = { analyzeEnums, enumTypeSeeds, registerEnumTypeHighlighting };
