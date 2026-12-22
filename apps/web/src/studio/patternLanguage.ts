import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  pickedCompletion,
  startCompletion,
} from '@codemirror/autocomplete';
import { javascriptLanguage } from '@codemirror/lang-javascript';
import { HighlightStyle, LanguageSupport, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import type { EditorState, Range } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  hoverTooltip,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { tags } from '@lezer/highlight';
import {
  CHORD_BOOKS,
  CHORD_KINDS,
  PATTERN_SCALES,
  PATTERN_SOUNDS,
  REFERENCE,
  type Reference,
} from '@tonestrata/core/strudel/reference';
import { IGNORED } from '@tonestrata/core/strudel/vocabulary';

const byName = new Map(REFERENCE.map((entry) => [entry.name, entry]));
const ALIASES: Record<string, string> = {
  sound: 's',
  lp: 'lpf',
  cutoff: 'lpf',
  hp: 'hpf',
  hcutoff: 'hpf',
  resonance: 'lpq',
  legato: 'clip',
  dist: 'distort',
  delayfb: 'delayfeedback',
  trans: 'transpose',
  scaleTrans: 'scaleTranspose',
};
const lookUp = (name: string) => byName.get(ALIASES[name] ?? name);
const signature = ({ name, args, use }: Reference) => (use === 'value' ? name : `${name}(${args})`);

/** The string the cursor is in and the call it belongs to, as in `.scale("C4:mi|nor")`. */
function stringAt(state: EditorState, position: number): { name: string; from: number } | undefined {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(position, -1);
  while (node && node.name !== 'String' && node.name !== 'TemplateString') node = node.parent;
  if (!node || position <= node.from) return undefined;
  const closed = node.to - node.from > 1 && /["'`]/.test(state.sliceDoc(node.to - 1, node.to));
  if (closed && position === node.to) return undefined;
  let call: SyntaxNode | null = node.parent;
  while (call && call.name !== 'CallExpression') call = call.parent;
  const callee = call?.firstChild;
  const property = callee?.name === 'MemberExpression' ? callee.lastChild : callee;
  return { name: property ? state.sliceDoc(property.from, property.to) : '', from: node.from + 1 };
}

const ROOTS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const SOUNDS: Completion[] = PATTERN_SOUNDS.map(({ name, help, drum }) => ({
  label: name,
  detail: help === name ? undefined : help,
  type: 'constant',
  section: drum ? { name: 'Drums', rank: 0 } : { name: 'Instruments', rank: 1 },
}));
const STEPS: Completion[] = [
  { label: 'x', detail: 'plays' },
  { label: '~', detail: 'rests' },
];

function insideString(context: CompletionContext, name: string, from: number): CompletionResult | null {
  const before = context.state.sliceDoc(from, context.pos);
  const word = /[^\s[\]<>{}(),|]*$/.exec(before)?.[0] ?? '';
  const start = context.pos - word.length;
  switch (name) {
    case 's':
    case 'sound':
      return { from: start, options: SOUNDS, validFor: /^\w*$/ };
    case 'scale': {
      const colon = word.indexOf(':');
      if (colon >= 0)
        return {
          from: start + colon + 1,
          options: PATTERN_SCALES.map((label) => ({ label, type: 'constant' })),
          validFor: /^[\w:]*$/,
        };
      return {
        from: start,
        options: ROOTS.flatMap((root) =>
          [3, 4].map((octave) => ({
            label: `${root}${octave}:`,
            type: 'constant',
            apply: chain(`${root}${octave}:`),
          })),
        ),
      };
    }
    case 'chord': {
      const root = /^[A-G][b#]?/.exec(word)?.[0];
      if (!root)
        return {
          from: start,
          options: ROOTS.map((label) => ({ label, type: 'constant', apply: chain(label) })),
        };
      return {
        from: start,
        options: CHORD_KINDS.map(([kind, help], rank) => ({
          label: root + kind,
          detail: help,
          type: 'constant',
          boost: -rank,
        })),
        validFor: /^[A-G][\w^#]*$/,
      };
    }
    case 'dict':
      return {
        from: start,
        options: CHORD_BOOKS.map(([label, info]) => ({ label, info, type: 'constant' })),
      };
    case 'mode':
      return {
        from: start,
        options: ['below', 'above', 'duck', 'root'].map((label) => ({ label, type: 'constant' })),
        validFor: /^\w*$/,
      };
    case 'struct':
      return context.explicit ? { from: context.pos, options: STEPS } : null;
    default:
      return null;
  }
}

/** Inserts the text and opens the next list straight away. */
const chain = (text: string) => (view: EditorView, completion: Completion, from: number, to: number) => {
  view.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor: from + text.length },
    annotations: pickedCompletion.of(completion),
    userEvent: 'input.complete',
  });
  startCompletion(view);
};

/** Inserts a call with its example arguments selected, ready to type over. */
function insertCall(entry: Reference) {
  return (view: EditorView, completion: Completion, from: number, to: number) => {
    const isCalled = view.state.sliceDoc(to, to + 1) === '(';
    const text = entry.use === 'value' || isCalled ? entry.name : `${entry.name}(${entry.args})`;
    const quoted = /^"[^"]*"$/.test(entry.args) ? 1 : 0;
    const anchor = from + entry.name.length + 1 + quoted;
    const hasArguments = !isCalled && entry.use !== 'value' && entry.args !== '';
    view.dispatch({
      changes: { from, to, insert: text },
      selection: hasArguments
        ? { anchor, head: from + text.length - 1 - quoted }
        : { anchor: from + text.length },
      annotations: pickedCompletion.of(completion),
      userEvent: 'input.complete',
    });
  };
}

const toCompletion = (entry: Reference): Completion => ({
  label: entry.name,
  detail: entry.use === 'value' ? undefined : `(${entry.args})`,
  info: entry.help,
  type: entry.use === 'value' ? 'constant' : 'function',
  // Short names are the common ones: lpf before lpattack.
  boost: -entry.name.length,
  apply: insertCall(entry),
});
const AFTER_DOT = REFERENCE.filter((entry) => entry.use === 'method' || entry.use === 'both').map(
  toCompletion,
);
const AT_START = REFERENCE.filter((entry) => entry.use !== 'method').map(toCompletion);

export function completePattern(context: CompletionContext): CompletionResult | null {
  const inside = stringAt(context.state, context.pos);
  if (inside) return insideString(context, inside.name, inside.from);
  const node = syntaxTree(context.state).resolveInner(context.pos, -1);
  if (/Comment|Number/.test(node.name)) return null;
  const method = context.matchBefore(/\.\s*[a-zA-Z]\w*$|\.$/);
  if (method) {
    if (/\d/.test(context.state.sliceDoc(method.from - 1, method.from))) return null;
    return {
      from: method.from + /^\.\s*/.exec(method.text)![0].length,
      options: AFTER_DOT,
      validFor: /^\w*$/,
    };
  }
  const word = context.matchBefore(/\w+$/);
  if (!word && !context.explicit) return null;
  return { from: word?.from ?? context.pos, options: AT_START, validFor: /^\w*$/ };
}

/** Explains the function or sound under the pointer. */
export const patternHover = hoverTooltip((view, position, side) => {
  const { from: lineStart, text } = view.state.doc.lineAt(position);
  const word = [...text.matchAll(/\w+/g)].find((match) => {
    const from = lineStart + match.index;
    return position >= from && position <= from + match[0].length;
  });
  if (!word) return null;
  const from = lineStart + word.index;
  const to = from + word[0].length;
  if ((from === position && side < 0) || (to === position && side > 0)) return null;
  let title: string | undefined;
  let help: string | undefined;
  if (stringAt(view.state, position)) {
    const sound = PATTERN_SOUNDS.find((item) => item.name === word[0]);
    if (!sound || sound.help === sound.name) return null;
    title = sound.name;
    help = sound.help.charAt(0).toUpperCase() + sound.help.slice(1);
  } else if (IGNORED.has(word[0])) {
    title = word[0];
    help = 'Works in Strudel, but has no effect here.';
  } else {
    const entry = lookUp(word[0]);
    if (!entry) return null;
    title = signature(entry);
    help = entry.help;
  }
  return {
    pos: from,
    end: to,
    above: true,
    create: () => {
      const dom = document.createElement('div');
      dom.className = 'cm-help';
      const code = document.createElement('code');
      code.textContent = title;
      const words = document.createElement('p');
      words.textContent = help;
      dom.append(code, words);
      return { dom };
    },
  };
});

const mark = (name: string) => Decoration.mark({ class: name });
const OPERATOR = mark('cm-mini-operator');
const REST = mark('cm-mini-rest');
const NUMBER = mark('cm-mini-number');
const NO_EFFECT = mark('cm-no-effect');

/** Colours mini-notation inside strings, which the JavaScript grammar sees as plain text. */
function decorate(view: EditorView): DecorationSet {
  const marks: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name === 'PropertyName' || node.name === 'VariableName') {
          if (IGNORED.has(view.state.sliceDoc(node.from, node.to)))
            marks.push(NO_EFFECT.range(node.from, node.to));
          return;
        }
        if (node.name !== 'String' && node.name !== 'TemplateString') return;
        const start = node.from + 1;
        const text = view.state.sliceDoc(start, node.to - 1);
        for (const match of text.matchAll(/[~]|(?<![\w#^])-?\d*\.?\d+(?!\w)|[[\]<>{}(),|*/!@?%.:-]/g)) {
          const at = start + match.index;
          const kind = match[0] === '~' ? REST : /\d/.test(match[0]) ? NUMBER : OPERATOR;
          marks.push(kind.range(at, at + match[0].length));
        }
      },
    });
  }
  return Decoration.set(marks, true);
}

const miniNotation = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      )
        this.decorations = decorate(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

const highlight = HighlightStyle.define([
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--code-call)' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--code-string)' },
  { tag: [tags.number, tags.bool], color: 'var(--code-number)' },
  { tag: [tags.comment], color: 'var(--muted-foreground)', fontStyle: 'italic' },
  { tag: [tags.keyword, tags.operator, tags.punctuation, tags.bracket], color: 'var(--muted-foreground)' },
]);

export const patternLanguage = new LanguageSupport(javascriptLanguage, [
  syntaxHighlighting(highlight),
  miniNotation,
  patternHover,
]);
