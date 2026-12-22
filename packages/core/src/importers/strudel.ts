import { type Expression, type Node, parse, type Statement } from 'acorn';
import { SCENE_COMMENT } from '../exporters/strudel.ts';
import { type LayerInput, Scene } from '../scene.ts';
import { decodeScene } from '../share.ts';
import { interpret } from '../strudel/interpret.ts';
import { ImportError, type Imported } from './types.ts';

const MAX_LAYERS = 16;
const MAX_CODE = 4000;

/** Each `$:` line becomes a layer, so it can be mixed on its own. */
export function importStrudel(code: string): Imported {
  // The app was first called Strata.
  const exact = code
    .replace(/^\/\/ strata:/m, SCENE_COMMENT)
    .split('\n')
    .find((line) => line.startsWith(SCENE_COMMENT));
  if (exact)
    return {
      scene: decodeScene(exact.slice(SCENE_COMMENT.length).trim()),
      notes: ['Restored from the scene saved in this code.'],
    };

  // Interpreting the whole thing first gives one clear error and the tempo.
  const { cyclesPerMinute, warnings } = interpret(code);
  const program = parse(code, { ecmaVersion: 2022, sourceType: 'module', allowAwaitOutsideFunction: true });
  const names = new Map<string, string>();
  const parts: { name: string; code: string; mute: boolean }[] = [];
  let last: { name: string; code: string; mute: boolean } | undefined;
  for (const statement of program.body as Statement[]) {
    if (statement.type === 'VariableDeclaration') {
      for (const { id, init } of statement.declarations) {
        if (id.type === 'Identifier' && init) names.set(id.name, `(${inline(code, init, names)})`);
      }
    } else if (statement.type === 'LabeledStatement' && statement.body.type === 'ExpressionStatement') {
      const label = statement.label.name;
      parts.push({
        name: label.replace(/^[_$]+|_+$/g, ''),
        code: inline(code, statement.body.expression, names),
        mute: label.startsWith('_') || label.endsWith('_'),
      });
    } else if (statement.type === 'ExpressionStatement' && !isSetup(statement.expression)) {
      last = { name: '', code: inline(code, statement.expression, names), mute: false };
    }
  }
  if (parts.length === 0 && last) parts.push(...splitStack(last.code));
  const notes = [...warnings];
  if (parts.length > MAX_LAYERS) notes.push(`Only the first ${MAX_LAYERS} patterns were kept.`);
  const layers = parts.slice(0, MAX_LAYERS).map((part, index): LayerInput => {
    if (part.code.length > MAX_CODE)
      throw new ImportError(`Pattern ${index + 1} is longer than ${MAX_CODE} characters.`);
    return {
      kind: 'pattern',
      name: part.name || `Pattern ${index + 1}`,
      code: part.code,
      mute: part.mute,
      level: 0.7,
      send: 0.05,
      drift: 0,
    };
  });
  const title = /^\s*\/\/\s*"?(?:@title\s+)?([^"\n]{1,80})/.exec(code)?.[1]?.trim();
  // Strudel's own default is 0.5 cycles per second.
  const bpm = Math.min(240, Math.max(20, (cyclesPerMinute ?? 30) * 4));
  return { scene: Scene.parse({ title: title || 'Strudel pattern', bpm, layers }), notes };
}

/** strudel.cc links keep the code in the hash. Short links (`?xyz`) need the site's database, so they cannot be read. */
export function codeFromStrudelUrl(url: URL): string {
  const hash = url.hash.slice(1);
  if (!hash)
    throw new ImportError(
      'Strudel short links can only be opened by strudel.cc. Open it there, then paste the code here.',
    );
  try {
    const bytes = Uint8Array.from(atob(decodeURIComponent(hash)), (char) => char.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (cause) {
    throw new ImportError('This Strudel link is damaged.', { cause });
  }
}

function isSetup(node: Expression): boolean {
  const call = node.type === 'AwaitExpression' ? node.argument : node;
  return (
    call.type === 'CallExpression' &&
    call.callee.type === 'Identifier' &&
    /^(setcpm|setcps|samples|useI18n|initHydra|hydra)$/i.test(call.callee.name)
  );
}

/** The source of a node, with names declared earlier replaced by their own source. */
function inline(code: string, node: Node, names: Map<string, string>): string {
  const replacements: { start: number; end: number; text: string }[] = [];
  const visit = (current: unknown, parent: Record<string, unknown> | undefined, key: string): void => {
    if (Array.isArray(current)) {
      for (const item of current) visit(item, parent, key);
      return;
    }
    if (typeof current !== 'object' || current === null || !('type' in current)) return;
    const item = current as Record<string, unknown> & Node;
    if (item.type === 'Identifier') {
      const text = names.get(String(item.name));
      const isLabel =
        (parent?.type === 'MemberExpression' && key === 'property') ||
        (parent?.type === 'Property' && key === 'key');
      if (text && !isLabel) replacements.push({ start: item.start, end: item.end, text });
      return;
    }
    for (const [name, child] of Object.entries(item)) visit(child, item, name);
  };
  visit(node, undefined, '');
  let result = '';
  let position = node.start;
  for (const { start, end, text } of replacements.sort((a, b) => a.start - b.start)) {
    result += code.slice(position, start) + text;
    position = end;
  }
  return result + code.slice(position, node.end);
}

/** `stack(a, b, c)` on its own is several parts written as one. */
function splitStack(code: string): { name: string; code: string; mute: boolean }[] {
  const whole = [{ name: '', code, mute: false }];
  const [statement] = parse(code, {
    ecmaVersion: 2022,
    sourceType: 'module',
    allowAwaitOutsideFunction: true,
  }).body;
  if (statement?.type !== 'ExpressionStatement') return whole;
  const { expression } = statement;
  if (
    expression.type !== 'CallExpression' ||
    expression.callee.type !== 'Identifier' ||
    expression.callee.name !== 'stack'
  )
    return whole;
  if (expression.arguments.length < 2 || expression.arguments.length > MAX_LAYERS) return whole;
  return expression.arguments.map((argument) => ({
    name: '',
    code: code.slice(argument.start, argument.end),
    mute: false,
  }));
}
