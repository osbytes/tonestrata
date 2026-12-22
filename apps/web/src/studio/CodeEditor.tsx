import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  closeCompletion,
  completionKeymap,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { bracketMatching, indentUnit } from '@codemirror/language';
import { type Diagnostic, setDiagnostics } from '@codemirror/lint';
import { Annotation, EditorState } from '@codemirror/state';
import { drawSelection, EditorView, keymap, tooltips } from '@codemirror/view';
import { useEffect, useRef } from 'react';
import { completePattern, patternLanguage } from './patternLanguage.ts';
import { onCloseSuggestions } from './suggestions.ts';

const fromOutside = Annotation.define<boolean>();

export interface CodeProblem {
  message: string;
  position?: number;
}

export default function CodeEditor({
  value,
  onChange,
  maxLength,
  problem,
  labelledBy,
  describedBy,
}: {
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  problem?: CodeProblem;
  labelledBy: string;
  describedBy: string;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>(null);
  const latest = useRef(onChange);
  latest.current = onChange;

  useEffect(() => {
    const element = holder.current!;
    const dialog = element.closest('[role=dialog]');
    const view = new EditorView({
      parent: element,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          drawSelection(),
          bracketMatching(),
          closeBrackets(),
          indentUnit.of('  '),
          EditorView.lineWrapping,
          patternLanguage,
          autocompletion({ override: [completePattern], icons: false, maxRenderedOptions: 200 }),
          // Inside a sheet the lists must stay within it: anything outside cannot be clicked.
          tooltips({
            parent: dialog instanceof HTMLElement ? dialog : document.body,
            position: dialog ? 'absolute' : 'fixed',
            tooltipSpace: (current) =>
              dialog?.getBoundingClientRect() ?? {
                top: 0,
                left: 0,
                bottom: current.dom.ownerDocument.documentElement.clientHeight,
                right: current.dom.ownerDocument.documentElement.clientWidth,
              },
          }),
          keymap.of([...closeBracketsKeymap, ...completionKeymap, ...defaultKeymap, ...historyKeymap]),
          EditorState.changeFilter.of((change) => change.newDoc.length <= maxLength || !change.docChanged),
          EditorView.contentAttributes.of({
            'aria-labelledby': labelledBy,
            'aria-describedby': describedBy,
            autocapitalize: 'off',
            autocorrect: 'off',
            spellcheck: 'false',
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((item) => item.annotation(fromOutside)))
              latest.current(update.state.doc.toString());
          }),
        ],
      }),
    });
    editor.current = view;
    const stopListening = onCloseSuggestions(() => closeCompletion(view));
    return () => {
      stopListening();
      view.destroy();
    };
  }, []);

  useEffect(() => {
    const view = editor.current;
    if (!view || view.state.doc.toString() === value) return;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      annotations: fromOutside.of(true),
    });
  }, [value]);

  useEffect(() => {
    const view = editor.current;
    if (!view) return;
    const diagnostics: Diagnostic[] = [];
    if (problem?.position !== undefined) {
      const { length } = view.state.doc;
      const from = Math.min(problem.position, length);
      const word = /^[\w$]+|^"[^"]*"?|^./.exec(view.state.sliceDoc(from, length))?.[0].length ?? 0;
      diagnostics.push({
        // A mistake at the very end has nothing after it to underline.
        from: word === 0 ? Math.max(0, from - 1) : from,
        to: from + word,
        severity: 'error',
        message: problem.message,
      });
    }
    view.dispatch(setDiagnostics(view.state, diagnostics));
  }, [problem]);

  return <div ref={holder} />;
}
