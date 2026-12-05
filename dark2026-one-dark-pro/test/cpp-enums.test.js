'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { analyzeEnums, enumTypeSeeds, registerEnumTypeHighlighting } = require('../src/cpp-enums');
const themeSemantics = require('../themes/dark2026-one-dark-pro-color-theme.json').semanticTokenColors;
const classColor = themeSemantics['class:cpp'].foreground;
const enumColor = themeSemantics['enum:cpp'].foreground;
const enumMemberColor = themeSemantics['enumMember:cpp'].foreground;

class Range {
  constructor(start, end) { this.start = start; this.end = end; }
  intersection(other) {
    const lt = (a, b) => a.line < b.line || (a.line === b.line && a.character < b.character);
    if (lt(this.end, other.start) || lt(other.end, this.start)) return undefined;
    return this;
  }
}
function makeDoc(uriString, text) {
  let source = text;
  return {
    uri: { toString: () => uriString }, languageId: 'cpp', version: 1,
    getText(range) { return range ? source.slice(this.offsetAt(range.start), this.offsetAt(range.end)) : source; },
    positionAt(offset) { const lines = source.slice(0, offset).split('\n'); return { line: lines.length - 1, character: lines.at(-1).length }; },
    offsetAt(position) { return source.split('\n').slice(0, position.line).reduce((size, line) => size + line.length + 1, 0) + position.character; },
    edit(offset, length, next) { source = source.slice(0, offset) + next + source.slice(offset + length); this.version++; return { document: this, contentChanges: [{ rangeOffset: offset, rangeLength: length, text: next }] }; },
    ranges(word) { return [...source.matchAll(new RegExp(`\\b${word}\\b`, 'g'))].map(match => new Range(this.positionAt(match.index), this.positionAt(match.index + word.length))); },
  };
}
function host(source, provider, definitionProvider, options = {}) {
  const document = makeDoc(options.uri || 'file:///drain.h', source);
  const docs = new Map([[document.uri.toString(), document]]);
  for (const [uri, text] of Object.entries(options.headers || {})) docs.set(uri, typeof text === 'string' ? makeDoc(uri, text) : text);
  const listeners = new Map(), calls = [], definitionCalls = [], history = [], memberHistory = [];
  const on = name => callback => { listeners.set(name, callback); return { dispose() { listeners.delete(name); } }; };
  const values = { colorTheme: 'Dark 2026 + One Dark Pro', cppEnumTypeHighlighting: true, nativeEnums: false };
  const disposedTypes = [];
  const editor = {
    document, decorations: [], memberDecorations: [],
    visibleRanges: options.visibleRanges,
    setDecorations(type, ranges) {
      if (type.color === enumMemberColor) {
        this.memberDecorations = ranges;
        memberHistory.push(ranges.map(range => document.getText(range)));
      } else {
        this.decorations = ranges;
        history.push(ranges.map(range => document.getText(range)));
      }
    },
  };
  const workspace = {
    getConfiguration: () => ({ get: (key, fallback) => values[key] ?? fallback }),
    onDidChangeTextDocument: on('text'), onDidCloseTextDocument: on('close'), onDidChangeConfiguration: on('config'),
  };
  if (options.headers) {
    workspace.openTextDocument = async uri => {
      const found = docs.get(uri.toString());
      if (!found) throw new Error(`Missing document: ${uri}`);
      return found;
    };
  }
  const vscode = {
    Range, DecorationRangeBehavior: { ClosedClosed: 1 },
    window: { visibleTextEditors: [editor],
      createTextEditorDecorationType(opts) {
        assert.ok([enumColor, enumMemberColor].includes(opts.color));
        assert.equal(opts.rangeBehavior, 1);
        return { color: opts.color, dispose() { disposedTypes.push(opts.color); } };
      },
      onDidChangeVisibleTextEditors: on('editors'), onDidChangeTextEditorVisibleRanges: on('scroll'), onDidChangeActiveTextEditor: on('active') },
    workspace,
    extensions: { onDidChange: on('extensions') },
    languages: { onDidChangeDiagnostics: on('diagnostics'), registerDocumentSemanticTokensProvider() { assert.fail('Must not replace cpptools'); } },
    commands: { async executeCommand(command, uri, position) {
      if (command === 'vscode.provideDocumentSemanticTokensLegend') return { tokenTypes: values.nativeEnums ? ['type', 'enum'] : ['type', 'enumMember'] };
      if (command === 'vscode.executeDefinitionProvider') {
        definitionCalls.push(position);
        return definitionProvider ? definitionProvider(document, position) : [];
      }
      assert.equal(command, 'vscode.executeDocumentHighlights', 'Use symbol highlights without requesting the native semantic token stream');
      calls.push(position);
      return provider ? provider(document, position) : document.ranges('DrainDirection').map(range => ({ range }));
    } },
  };
  const marked = () => editor.decorations.map(range => document.getText(range));
  const markedMembers = () => editor.memberDecorations.map(range => document.getText(range));
  // Model cpptools' generic type color and TextMate red fallback first, then VS Code's decoration foreground.
  const typeColor = range => editor.decorations.some(mark => document.offsetAt(mark.start) === document.offsetAt(range.start)) ? enumColor : classColor;
  const memberColor = range => editor.memberDecorations.some(mark => document.offsetAt(mark.start) === document.offsetAt(range.start)) ? enumMemberColor : '#e06c75';
  return { vscode, document, docs, editor, values, calls, definitionCalls, history, memberHistory, listeners,
    marked, markedMembers, typeColor, memberColor, disposed: () => disposedTypes.includes(enumColor),
    disposedTypes: () => [...disposedTypes], emit: (name, event) => listeners.get(name)?.(event) };
}
async function until(predicate) {
  const deadline = Date.now() + 3000;
  while (!predicate()) { assert.ok(Date.now() < deadline, 'Enum highlighting timed out'); await delay(10); }
}
const sample = `enum class DrainDirection { from_front, from_back };
using enum DrainDirection;
template<DrainDirection direction> class DrainView {};
DrainDirection direction;
DrainView<DrainDirection::from_front> view;
`;

test('enum seeds cover scoped, attributed, forward, qualified and using-enum syntax without comments or literals', () => {
  const source = `enum class [[deprecated("enum Fake")]] Direction { Front };
enum struct Phase;
enum Raw : int { First };
using enum ns::Direction;
enum : int { Anonymous };
// enum class Comment;
#define DECL enum class Macro
const char* text = R"tag(enum class RawText)tag";`;
  assert.deepEqual(enumTypeSeeds(source).map(token => token.text), ['Direction', 'Phase', 'Raw', 'Direction']);
});

test('generic cpptools type colors are overridden only for DrainDirection and its symbol references', async t => {
  const state = host(sample);
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor);
  t.after(() => subscription.dispose());
  await until(() => state.marked().length === 5);
  assert.equal(state.calls.length, 1, 'The declaration highlight result also covers using-enum');
  assert.ok(state.document.ranges('DrainDirection').every(range => state.typeColor(range) === enumColor));
  assert.ok(state.document.ranges('DrainView').every(range => state.typeColor(range) === classColor));
  assert.ok(state.marked().every(word => word === 'DrainDirection'), 'Keywords and enum members are not painted');
});

test('an identically named class in another namespace is excluded by language-service symbol ranges', async t => {
  const source = 'namespace a { enum class Mode { Ready }; Mode mode; }\nnamespace b { class Mode {}; Mode mode; }';
  const state = host(source, document => document.ranges('Mode').slice(0, 2).map(range => ({ range })));
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor);
  t.after(() => subscription.dispose());
  await until(() => state.marked().length === 2);
  const ranges = state.document.ranges('Mode');
  assert.ok(ranges.slice(0, 2).every(range => state.typeColor(range) === enumColor));
  assert.ok(ranges.slice(2).every(range => state.typeColor(range) === classColor));
});

test('multiple enum symbols retain independent reference groups', async t => {
  const source = 'enum class Direction { A }; Direction direction;\nenum class Phase { B }; Phase phase;\nusing enum Direction; using enum Phase;';
  const state = host(source, (document, position) => {
    const word = document.getText().slice(document.offsetAt(position)).match(/^\w+/)[0];
    return document.ranges(word).map(range => ({ range }));
  });
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor);
  t.after(() => subscription.dispose());
  await until(() => state.marked().length === 6);
  assert.equal(state.calls.length, 2);
  assert.equal(state.marked().filter(word => word === 'Direction').length, 3);
  assert.equal(state.marked().filter(word => word === 'Phase').length, 3);
});

test('native enum classification bypasses the fallback without replacing the semantic provider', async t => {
  const state = host(sample); state.values.nativeEnums = true;
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor);
  t.after(() => subscription.dispose());
  await delay(30);
  assert.deepEqual(state.marked(), []); assert.equal(state.calls.length, 0);
});

test('editing and slow revalidation retain references, and unchanged scrolling does not repaint', async t => {
  let slow = false, release;
  const pending = new Promise(resolve => { release = resolve; });
  const state = host(sample, async document => {
    if (slow) await pending;
    return document.ranges('DrainDirection').map(range => ({ range }));
  });
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor);
  t.after(() => { release(); subscription.dispose(); });
  await until(() => state.marked().length === 5);
  const before = state.history.length;
  slow = true; state.emit('text', state.document.edit(0, 0, '// heading\n'));
  assert.equal(state.marked().length, 5);
  await until(() => state.calls.length === 2);
  assert.equal(state.marked().length, 5);
  release(); await delay(30);
  const count = state.history.length;
  state.emit('scroll'); await delay(300);
  assert.equal(state.history.length, count);
  assert.equal(state.calls.length, 2);
  assert.ok(state.history.slice(before).every(words => words.length === 5));
});

test('temporary indexing misses retain old reference colors and later diagnostics refresh them', async t => {
  let missing = false;
  const state = host(sample, document => missing ? [] : document.ranges('DrainDirection').map(range => ({ range })));
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor);
  t.after(() => subscription.dispose());
  await until(() => state.marked().length === 5);
  missing = true; const before = state.history.length;
  state.emit('text', state.document.edit(state.document.getText().length, 0, '\n'));
  await until(() => state.calls.length >= 3);
  assert.equal(state.marked().length, 5);
  assert.ok(state.history.slice(before).every(words => words.length === 5));
  missing = false; state.emit('diagnostics', { uris: [state.document.uri] });
  await until(() => state.calls.length >= 4);
  assert.equal(state.marked().length, 5);
});

test('changing an enum declaration to a class immediately removes the old enum foreground', async t => {
  const state = host('enum class DrainDirection { A }; DrainDirection direction; class DrainView {};');
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor);
  t.after(() => subscription.dispose());
  await until(() => state.marked().length === 2);
  state.emit('text', state.document.edit(0, 'enum class'.length, 'class'));
  assert.deepEqual(state.marked(), []);
  assert.ok(state.document.ranges('DrainDirection').every(range => state.typeColor(range) === classColor));
});

test('disable and disposal remove decorations and listeners without additional language requests', async () => {
  const state = host(sample);
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor);
  await until(() => state.marked().length === 5);
  state.values.cppEnumTypeHighlighting = false;
  state.emit('config', { affectsConfiguration: key => key === 'dark2026OneDarkPro.cppEnumTypeHighlighting' });
  assert.deepEqual(state.marked(), []);
  await delay(300); assert.equal(state.calls.length, 1);
  subscription.dispose(); assert.ok(state.disposed()); assert.equal(state.listeners.size, 0);
});

test('overlapping edits keep document-highlight requests serial and discard stale responses', async t => {
  let release, active = 0, maximum = 0;
  const pending = new Promise(resolve => { release = resolve; });
  const state = host(sample, async document => {
    active++; maximum = Math.max(maximum, active);
    await pending; active--;
    return document.ranges('DrainDirection').map(range => ({ range }));
  });
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor);
  t.after(() => { release(); subscription.dispose(); });
  await until(() => state.calls.length === 1);
  state.emit('text', state.document.edit(state.document.getText().length, 0, '\n'));
  await delay(300); assert.equal(state.calls.length, 1);
  release(); await until(() => state.marked().length === 5);
  assert.equal(maximum, 1); assert.equal(state.calls.length, 2);
});


test('analyzeEnums extracts template-class enum members while skipping concrete classes, full specializations and elaborated types', () => {
  const source = `enum GlobalFlag : std::uint8_t { gNone = 0 };
class Concrete { enum CFlag : std::uint8_t { cNone = 0 }; };
template <typename T> void tfunc() requires requires(T t) { t.x(); } { enum LFlag { lNone = 0 }; }
class ConcreteAfterRequires { enum AfterFlag { afterNone = 0 }; };
template <> class Spec<int> { enum SFlag { sNone = 0 }; };
template <typename T>
  requires requires(T t) { { t.run() } noexcept; }
class EXPORT Runtime : public Base<T*> {
  enum StateFlag : std::uint8_t {
    eNone = 0,
    eWorkersStarted = 1u << 0,
    eRuntimeStopped [[deprecated("a, b")]] = 1u << 1,
    eComplex = Trait<A, B, C>::value + foo(1, 2) + S{1, 2}.x,
    eCmp = kOne < kTwo,
    eCmp2 = kThree > kFour,
  };
  enum : std::uint8_t { aNone = 0, aSet = 1 };
  struct Inner { enum InnerFlag { iNone = 0 }; };
  void helper(enum StateFlag param) { int notMember = 0; }
};
class OuterConcrete {
  template <typename T>
  struct NestedTmpl { enum NestedFlag : int { nNone = 0 }; };
};`;
  const parsed = analyzeEnums(source);
  assert.deepEqual(
    parsed.typeSeeds.map(seed => [seed.text, seed.inTemplateClass]),
    [
      ['GlobalFlag', false], ['CFlag', false], ['LFlag', false], ['AfterFlag', false], ['SFlag', false],
      ['StateFlag', true], ['InnerFlag', true], ['StateFlag', true], ['NestedFlag', true],
    ],
  );
  assert.deepEqual(
    parsed.memberSeeds.map(seed => seed.text),
    ['eNone', 'eWorkersStarted', 'eRuntimeStopped', 'eComplex', 'eCmp', 'eCmp2', 'aNone', 'aSet', 'iNone', 'nNone'],
  );
});

test('template-class StateFlag::eNone recovers both enum type and enum member colors despite cpptools quirks', async t => {
  const source = `template <typename Scheduler>
class Runtime {
    enum StateFlag : std::uint8_t
    {
        eNone = 0,
        eWorkersStarted = 1u << 0,
        eRuntimeStopped = 1u << 1,
    };
    std::uint8_t m_flags = StateFlag::eNone;
    void stop() { m_flags |= StateFlag::eWorkersStarted; m_flags |= eRuntimeStopped; }
};`;
  const state = host(
    source,
    (document, position) => {
      const offset = document.offsetAt(position);
      const word = document.getText().slice(offset).match(/^\w+/)[0];
      const all = document.ranges(word);
      // Reproduce cpptools 1.35.6: declaration highlight of a template-class enum type
      // returns only the declaration, while a usage highlight returns all usages.
      if (word === 'StateFlag') {
        const isDecl = document.offsetAt(all[0].start) === offset;
        return (isDecl ? [all[0]] : all.slice(1)).map(range => ({ range }));
      }
      return all.map(range => ({ range }));
    },
    (document, position) => {
      const word = document.getText().slice(document.offsetAt(position)).match(/^\w+/)[0];
      const first = document.ranges(word)[0];
      return first ? [{ targetUri: document.uri, targetSelectionRange: first }] : [];
    },
  );
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor, enumMemberColor);
  t.after(() => subscription.dispose());
  await until(() => state.marked().length === 3 && state.markedMembers().length === 6);
  assert.ok(state.document.ranges('StateFlag').every(range => state.typeColor(range) === enumColor));
  assert.ok(state.document.ranges('eNone').every(range => state.memberColor(range) === enumMemberColor));
  assert.ok(state.document.ranges('eWorkersStarted').every(range => state.memberColor(range) === enumMemberColor));
  assert.ok(state.document.ranges('eRuntimeStopped').every(range => state.memberColor(range) === enumMemberColor));
  assert.equal(state.definitionCalls.length, 1, 'One Go to Definition plus usage highlight covers all remaining StateFlag uses');
});

test('template-class using-enum enumerators fall back to Go to Definition when highlights miss uses', async t => {
  const source = `template <typename T>
class ConstrainedRuntime {
    enum class Mode : std::uint8_t { mIdle = 0, mBusy = 1 };
    using enum Mode;
    Mode m_mode = mIdle;
    Mode m_mode2 = Mode::mBusy;
    void reset() { m_mode = Mode::mIdle; }
};`;
  const state = host(
    source,
    (document, position) => {
      const offset = document.offsetAt(position);
      const word = document.getText().slice(offset).match(/^\w+/)[0];
      const all = document.ranges(word);
      if (word === 'Mode') {
        const isDecl = document.offsetAt(all[0].start) === offset;
        return (isDecl ? [all[0]] : all.slice(1)).map(range => ({ range }));
      }
      if (word === 'mIdle') {
        // cpptools highlights declaration + qualified Mode::mIdle but omits unqualified using-enum mIdle.
        const isUnqualified = document.offsetAt(all[1].start) === offset;
        return isUnqualified ? [] : [all[0], all[2]].map(range => ({ range }));
      }
      return all.map(range => ({ range }));
    },
    (document, position) => {
      const word = document.getText().slice(document.offsetAt(position)).match(/^\w+/)[0];
      return [{ uri: document.uri, range: document.ranges(word)[0] }];
    },
  );
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor, enumMemberColor);
  t.after(() => subscription.dispose());
  await until(() => state.marked().length === 6 && state.markedMembers().length === 5);
  assert.ok(state.document.ranges('Mode').every(range => state.typeColor(range) === enumColor));
  assert.ok(state.document.ranges('mIdle').every(range => state.memberColor(range) === enumMemberColor));
  assert.ok(state.document.ranges('mBusy').every(range => state.memberColor(range) === enumMemberColor));
});

test('template fallback excludes identically named classes and variables in other namespaces', async t => {
  const source = `template <typename T>
class Runtime {
    enum StateFlag : std::uint8_t { eNone = 0 };
    std::uint8_t m_flags = StateFlag::eNone;
};
namespace other {
    class StateFlag {};
    StateFlag flag;
    int eNone = 1;
    int copy = eNone;
}`;
  const state = host(
    source,
    (document, position) => {
      const offset = document.offsetAt(position);
      const word = document.getText().slice(offset).match(/^\w+/)[0];
      const all = document.ranges(word);
      if (word === 'StateFlag') {
        if (offset === document.offsetAt(all[0].start)) return [{ range: all[0] }];
        if (offset === document.offsetAt(all[1].start)) return [{ range: all[1] }];
        return all.slice(2).map(range => ({ range }));
      }
      if (word === 'eNone') {
        return offset <= document.offsetAt(all[1].start)
          ? all.slice(0, 2).map(range => ({ range }))
          : all.slice(2).map(range => ({ range }));
      }
      return [];
    },
    (document, position) => {
      const offset = document.offsetAt(position);
      const word = document.getText().slice(offset).match(/^\w+/)[0];
      const all = document.ranges(word);
      const target = offset <= document.offsetAt(all[1].start) ? all[0] : all[2];
      return [{ uri: document.uri, range: target }];
    },
  );
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor, enumMemberColor);
  t.after(() => subscription.dispose());
  await until(() => state.marked().length === 2 && state.markedMembers().length === 2);
  const flagRanges = state.document.ranges('StateFlag');
  assert.ok(flagRanges.slice(0, 2).every(range => state.typeColor(range) === enumColor));
  assert.ok(flagRanges.slice(2).every(range => state.typeColor(range) === classColor));
  const memberRanges = state.document.ranges('eNone');
  assert.ok(memberRanges.slice(0, 2).every(range => state.memberColor(range) === enumMemberColor));
  assert.ok(memberRanges.slice(2).every(range => state.memberColor(range) === '#e06c75'));
});

test('same-named enums in separate template classes keep independent ownership and survive transient misses', async t => {
  const source = `template <typename T>
class First {
    enum StateFlag : std::uint8_t { eNone = 0 };
    std::uint8_t a = StateFlag::eNone;
};
template <typename T>
class Second {
    enum StateFlag : std::uint8_t { eNone = 0 };
    std::uint8_t b = StateFlag::eNone;
};`;
  let indexingReady = true;
  const state = host(
    source,
    (document, position) => {
      const offset = document.offsetAt(position);
      const word = document.getText().slice(offset).match(/^\w+/)[0];
      const all = document.ranges(word);
      if (word === 'StateFlag') {
        const hit = all.find(range => document.offsetAt(range.start) === offset);
        return hit ? [{ range: hit }] : [];
      }
      const split = document.getText().indexOf('class Second');
      const group = all.filter(range => (document.offsetAt(range.start) < split) === (offset < split));
      return group.map(range => ({ range }));
    },
    (document, position) => {
      if (!indexingReady) return [];
      const offset = document.offsetAt(position);
      const word = document.getText().slice(offset).match(/^\w+/)[0];
      const split = document.getText().indexOf('class Second');
      const all = document.ranges(word).filter(range => (document.offsetAt(range.start) < split) === (offset < split));
      return all.length ? [{ uri: document.uri, range: all[0] }] : [];
    },
  );
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor, enumMemberColor);
  t.after(() => subscription.dispose());
  await until(() => state.marked().length === 4 && state.markedMembers().length === 4);

  // Transient empty definition responses keep existing confirmed template references.
  indexingReady = false;
  const before = state.history.length;
  state.emit('text', state.document.edit(0, 0, '// header\n'));
  await delay(350);
  assert.equal(state.marked().length, 4);
  assert.equal(state.markedMembers().length, 4);
  assert.ok(state.history.slice(before).every(words => words.length === 4));

  // Changing Second's enum declaration to class removes only Second's type and member marks immediately.
  indexingReady = true;
  const secondEnum = state.document.getText().lastIndexOf('enum StateFlag');
  state.emit('text', state.document.edit(secondEnum, 'enum'.length, 'class'));
  assert.equal(state.marked().length, 2);
  assert.equal(state.markedMembers().length, 2);
});

test('native enum providers bypass both type and template-member fallbacks and disposal cleans up both decorations', async () => {
  const source = `template <typename T>
class Runtime {
    enum StateFlag : std::uint8_t { eNone = 0 };
    std::uint8_t m_flags = StateFlag::eNone;
};`;
  const state = host(source);
  state.values.nativeEnums = true;
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor, enumMemberColor);
  await delay(30);
  assert.deepEqual(state.marked(), []);
  assert.deepEqual(state.markedMembers(), []);
  assert.equal(state.calls.length, 0);
  assert.equal(state.definitionCalls.length, 0);
  subscription.dispose();
  assert.deepEqual(state.disposedTypes().sort(), [enumMemberColor, enumColor].sort());
});

test('analyzeEnums collects cross-file type candidates while skipping keywords, std primitives and member accesses', () => {
  const source = `#include "types.h"
using DirAlias = DrainDirection;
void apply(DrainDirection);
auto current() const -> DrainDirection {
  DrainDirection dir = DrainDirection::from_front;
  std::optional<DrainDirection> opt;
  std::uint8_t raw = static_cast<std::uint8_t>(dir);
  auto cast = static_cast<DrainDirection>(raw);
  auto init = DrainDirection{0};
  auto sz = sizeof(DrainDirection);
  obj.field = ptr->member;
  return dir;
}`;
  const candidates = analyzeEnums(source).externalCandidates.map(token => token.text);
  assert.ok(candidates.filter(word => word === 'DrainDirection').length >= 9);
  assert.ok(!candidates.includes('std'));
  assert.ok(!candidates.includes('uint8_t'));
  assert.ok(!candidates.includes('field'));
  assert.ok(!candidates.includes('member'));
  assert.ok(!candidates.includes('DirAlias'));
  assert.ok(!candidates.includes('dir'));
  assert.ok(!candidates.includes('raw'));
});

test('cross-file enum class references are colored via header definition without coloring same-named classes', async t => {
  const typesHeader = makeDoc('file:///types.h', `namespace app {
enum class DrainDirection : std::uint8_t { from_front, from_back };
class Widget {};
}
namespace other {
class DrainDirection {};
}`);
  const mainSource = `#include "types.h"
app::DrainDirection current = app::DrainDirection::from_front;
std::optional<app::DrainDirection> backup;
app::Widget widget;
other::DrainDirection other_obj;
`;
  const state = host(
    mainSource,
    (document, position) => {
      const offset = document.offsetAt(position);
      const word = document.getText().slice(offset).match(/^\w+/)[0];
      const all = document.ranges(word);
      if (word === 'DrainDirection') {
        const isOther = document.offsetAt(all[3].start) === offset;
        return (isOther ? [all[3]] : all.slice(0, 3)).map(range => ({ range }));
      }
      return all.map(range => ({ range }));
    },
    (document, position) => {
      const offset = document.offsetAt(position);
      const word = document.getText().slice(offset).match(/^\w+/)[0];
      if (word === 'DrainDirection') {
        const all = document.ranges('DrainDirection');
        const isOther = document.offsetAt(all[3].start) === offset;
        const target = typesHeader.ranges('DrainDirection')[isOther ? 1 : 0];
        return [{ targetUri: typesHeader.uri, targetSelectionRange: target }];
      }
      if (word === 'Widget') {
        return [{ targetUri: typesHeader.uri, targetSelectionRange: typesHeader.ranges('Widget')[0] }];
      }
      return [];
    },
    { uri: 'file:///main.cpp', headers: { 'file:///types.h': typesHeader } },
  );
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor, enumMemberColor);
  t.after(() => subscription.dispose());
  await until(() => state.marked().length === 3);
  const dirRanges = state.document.ranges('DrainDirection');
  assert.ok(dirRanges.slice(0, 3).every(range => state.typeColor(range) === enumColor));
  assert.equal(state.typeColor(dirRanges[3]), classColor, 'Same-named class in another namespace stays class color');
  assert.ok(state.document.ranges('Widget').every(range => state.typeColor(range) === classColor));
});

test('header edits preserve shifted cross-file enum colors, remove converted classes and pick up new enums', async t => {
  const typesHeader = makeDoc('file:///types.h', `enum class Mode { Idle, Busy };
class Target {};
`);
  const mainSource = `#include "types.h"
Mode current = Mode::Idle;
Target target;
`;
  const state = host(
    mainSource,
    (document, position) => {
      const word = document.getText().slice(document.offsetAt(position)).match(/^\w+/)[0];
      return document.ranges(word).map(range => ({ range }));
    },
    (document, position) => {
      const word = document.getText().slice(document.offsetAt(position)).match(/^\w+/)[0];
      const match = typesHeader.ranges(word)[0];
      return match ? [{ uri: typesHeader.uri, range: match }] : [];
    },
    { uri: 'file:///main.cpp', headers: { 'file:///types.h': typesHeader } },
  );
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor, enumMemberColor);
  t.after(() => subscription.dispose());
  await until(() => state.marked().length === 2 && state.marked().every(w => w === 'Mode'));

  // Inserting comments in the header shifts Mode's declaration without dropping its color in main.cpp.
  const beforeShift = state.history.length;
  state.emit('text', typesHeader.edit(0, 0, '// header banner\n'));
  assert.equal(state.marked().length, 2);
  assert.ok(state.history.slice(beforeShift).every(words => words.length === 2));

  // Changing `enum class Mode` to `class Mode` in types.h removes Mode's enum color immediately.
  const enumPos = typesHeader.getText().indexOf('enum class Mode');
  state.emit('text', typesHeader.edit(enumPos, 'enum class'.length, 'class'));
  assert.deepEqual(state.marked(), []);

  // Converting `class Target` to `enum class Target` in types.h colors Target after revalidation.
  const targetPos = typesHeader.getText().indexOf('class Target');
  state.emit('text', typesHeader.edit(targetPos, 'class'.length, 'enum class'));
  await until(() => state.marked().length === 1 && state.marked()[0] === 'Target');
});

test('cross-file enums only probe visible candidates, recover on scroll and survive transient indexing misses', async t => {
  const typesHeader = makeDoc('file:///types.h', `enum class Mode { Idle };
enum class Color { Red };
`);
  const mainSource = `#include "types.h"
Mode current = Mode::Idle;
// filler 1
// filler 2
// filler 3
Color tint = Color::Red;
`;
  let ready = true;
  const state = host(
    mainSource,
    (document, position) => {
      const word = document.getText().slice(document.offsetAt(position)).match(/^\w+/)[0];
      return document.ranges(word).map(range => ({ range }));
    },
    (document, position) => {
      if (!ready) return [];
      const word = document.getText().slice(document.offsetAt(position)).match(/^\w+/)[0];
      const match = typesHeader.ranges(word)[0];
      return match ? [{ uri: typesHeader.uri, range: match }] : [];
    },
    {
      uri: 'file:///main.cpp',
      headers: { 'file:///types.h': typesHeader },
      visibleRanges: [new Range({ line: 0, character: 0 }, { line: 2, character: 80 })],
    },
  );
  const subscription = registerEnumTypeHighlighting(state.vscode, enumColor, enumMemberColor);
  t.after(() => subscription.dispose());
  await until(() => state.marked().length === 2);
  assert.deepEqual(state.marked(), ['Mode', 'Mode']);
  assert.equal(state.definitionCalls.length, 1, 'Offscreen Color is not probed before scrolling into view');

  // Transient miss on edit retains confirmed cross-file Mode colors until diagnostics recover.
  ready = false;
  const beforeMiss = state.history.length;
  state.emit('text', state.document.edit(0, 0, '// top\n'));
  await delay(350);
  assert.deepEqual(state.marked(), ['Mode', 'Mode']);
  assert.ok(state.history.slice(beforeMiss).every(words => words.length === 2));

  // Scrolling Color into view after IntelliSense recovers colors Color too.
  ready = true;
  state.editor.visibleRanges = [new Range({ line: 0, character: 0 }, { line: 8, character: 80 })];
  state.emit('diagnostics', { uris: [state.document.uri] });
  await until(() => state.marked().length === 4);
  assert.deepEqual(state.marked(), ['Mode', 'Mode', 'Color', 'Color']);
});
