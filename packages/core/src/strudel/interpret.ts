import * as strudel from '@strudel/core';
import { mini } from '@strudel/mini';
import '@strudel/tonal';
import { type Expression, type Node, type Pattern as PatternNode, parse } from 'acorn';
import {
  CONTROLS,
  FUNCTIONS,
  IGNORED,
  MAX_RATE,
  METHODS,
  RATE_FUNCTIONS,
  VALUES,
  VISUAL_METHODS,
} from './vocabulary.ts';

const MAX_CODE_CHARS = 8000;
const MAX_STEPS = 20_000;

/** A Strudel pattern. The library ships no types; this is the part we use. */
export interface StrudelPattern {
  /** `randSeed` in `controls` moves everything random to another place in its sequence. */
  queryArc(begin: number, end: number, controls?: Record<string, unknown>): StrudelHap[];
}
export interface StrudelHap {
  whole?: { begin: { valueOf(): number }; end: { valueOf(): number } };
  hasOnset(): boolean;
  value: unknown;
}

export class PatternError extends Error {
  constructor(
    message: string,
    /** Character offset in the source, when known. */
    readonly position?: number,
  ) {
    super(message);
  }
}

export interface Interpreted {
  pattern: StrudelPattern;
  /** Set when the code calls setcpm, setcps, setCpm or setCps. */
  cyclesPerMinute?: number;
  /** Things that were understood and skipped, for telling the user. */
  warnings: string[];
}

type Callable = (...args: unknown[]) => unknown;
const library: Record<string, unknown> = { ...strudel };

function isPattern(value: unknown): value is StrudelPattern & Record<string, Callable> {
  return value instanceof strudel.Pattern;
}

/**
 * Runs the subset of Strudel that people write in patterns, by walking the syntax tree. There is no eval, no
 * `Function`, no property access except allow-listed pattern methods, and a budget on work done.
 */
export function interpret(code: string): Interpreted {
  if (code.length > MAX_CODE_CHARS) throw new PatternError('This pattern is too long.');
  let program: ReturnType<typeof parse>;
  try {
    program = parse(code, { ecmaVersion: 2022, sourceType: 'module', allowAwaitOutsideFunction: true });
  } catch (error) {
    const position = error instanceof SyntaxError && 'pos' in error ? Number(error.pos) : undefined;
    // The parser ends its messages with a line and column; the position says that already.
    const message = error instanceof Error ? error.message.replace(/ \(\d+:\d+\)$/, '.') : 'Syntax error.';
    throw new PatternError(message, position);
  }

  const warnings = new Set<string>();
  const scope = new Map<string, unknown>();
  const labelled: unknown[] = [];
  let last: unknown;
  let cyclesPerMinute: number | undefined;
  let steps = 0;

  const fail = (node: Node, message: string): never => {
    throw new PatternError(message, node.start);
  };

  const tempoCall = (node: Expression): boolean => {
    if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier') return false;
    const name = node.callee.name.toLowerCase();
    if (name === 'samples' || name === 'usei18n' || name === 'hydra' || name === 'inithydra') {
      warnings.add(`${node.callee.name}() was skipped: sounds here are synthesised, not sampled.`);
      return true;
    }
    if (name !== 'setcpm' && name !== 'setcps') return false;
    const [argument] = node.arguments;
    const value = argument && argument.type !== 'SpreadElement' ? evaluate(argument, scope) : undefined;
    const rate = isPattern(value) ? Number(value.queryArc(0, 1)[0]?.value) : Number(value);
    if (Number.isFinite(rate) && rate > 0) cyclesPerMinute = name === 'setcps' ? rate * 60 : rate;
    return true;
  };

  const evaluate = (node: Expression, names: Map<string, unknown>): unknown => {
    if (++steps > MAX_STEPS) fail(node, 'This pattern does too much work.');
    switch (node.type) {
      case 'Literal': {
        if (typeof node.value === 'string') {
          return node.raw?.startsWith('"') ? toMini(node.value, node) : node.value;
        }
        if (typeof node.value === 'number' || typeof node.value === 'boolean') return node.value;
        return fail(node, 'Only numbers and strings can be used here.');
      }
      case 'TemplateLiteral': {
        const [quasi] = node.quasis;
        if (node.expressions.length > 0 || !quasi) return fail(node, 'Template strings cannot contain ${}.');
        return toMini(quasi.value.cooked ?? '', node);
      }
      case 'Identifier': {
        if (names.has(node.name)) return names.get(node.name);
        if (node.name === 'undefined') return undefined;
        if (VALUES.has(node.name) || FUNCTIONS.has(node.name)) return library[node.name];
        return fail(node, `"${node.name}" is not available here.`);
      }
      case 'ArrayExpression':
        return node.elements.map((element) => {
          if (!element || element.type === 'SpreadElement') return fail(node, 'Spread is not supported.');
          return evaluate(element, names);
        });
      case 'ObjectExpression': {
        const entries = node.properties.map((property) => {
          if (property.type !== 'Property' || property.computed || property.method) {
            return fail(property, 'Only plain key: value pairs are supported.');
          }
          const key = property.key.type === 'Identifier' ? property.key.name : literalKey(property.key);
          if (key === undefined || key === '__proto__') return fail(property, 'That key is not allowed.');
          return [key, evaluate(property.value, names)] as const;
        });
        return Object.fromEntries(entries);
      }
      case 'UnaryExpression': {
        const value = evaluate(node.argument, names);
        if (typeof value === 'number' && node.operator === '-') return -value;
        if (typeof value === 'number' && node.operator === '+') return value;
        return fail(node, `"${node.operator}" is only supported on numbers.`);
      }
      case 'BinaryExpression': {
        if (node.left.type === 'PrivateIdentifier') return fail(node, 'Not supported.');
        const left = evaluate(node.left, names);
        const right = evaluate(node.right, names);
        if (typeof left !== 'number' || typeof right !== 'number') {
          return fail(node, 'Arithmetic works on plain numbers only.');
        }
        switch (node.operator) {
          case '+':
            return left + right;
          case '-':
            return left - right;
          case '*':
            return left * right;
          case '/':
            return left / right;
          case '%':
            return left % right;
          default:
            return fail(node, `"${node.operator}" is not supported.`);
        }
      }
      case 'ArrowFunctionExpression': {
        const { body } = node;
        if (body.type === 'BlockStatement')
          return fail(node, 'Use a one-line function, like x => x.fast(2).');
        const parameters = node.params.map((parameter: PatternNode) =>
          parameter.type === 'Identifier'
            ? parameter.name
            : fail(parameter, 'Only simple names are supported.'),
        );
        return (...args: unknown[]) => {
          const inner = new Map(names);
          parameters.forEach((name, index) => {
            inner.set(name, args[index]);
          });
          return evaluate(body, inner);
        };
      }
      case 'CallExpression':
        return call(node, names);
      case 'ParenthesizedExpression':
        return evaluate(node.expression, names);
      case 'AwaitExpression':
        return evaluate(node.argument, names);
      case 'MemberExpression': {
        if (node.computed || node.property.type !== 'Identifier')
          return fail(node, 'Square brackets cannot be used here.');
        const { name } = node.property;
        return fail(
          node.property,
          METHODS.has(name)
            ? `.${name} needs brackets after it: .${name}()`
            : `.${name}() is not supported here.`,
        );
      }
      default:
        return fail(node, `${node.type} is not supported in patterns.`);
    }
  };

  const call = (node: Expression & { type: 'CallExpression' }, names: Map<string, unknown>): unknown => {
    const args = node.arguments.map((argument) =>
      argument.type === 'SpreadElement'
        ? fail(argument, 'Spread is not supported.')
        : evaluate(argument, names),
    );
    const { callee } = node;
    if (callee.type === 'Identifier') {
      const { name } = callee;
      const local = names.get(name);
      if (typeof local === 'function') return (local as Callable)(...args);
      if (!FUNCTIONS.has(name)) return fail(callee, `"${name}" is not available here.`);
      checkRate(name, args, node);
      noteIgnored(name);
      const target = library[name];
      if (typeof target !== 'function') return fail(callee, `"${name}" is not a function.`);
      return target(...args);
    }
    if (callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier') {
      if (callee.object.type === 'Super') return fail(callee, 'Not supported.');
      const { name } = callee.property;
      const target = evaluate(callee.object, names);
      const pattern =
        typeof target === 'string' || typeof target === 'number' ? strudel.reify(target) : target;
      if (typeof pattern === 'function' && METHODS.has(name)) {
        return composeTransform(pattern as Callable, name, args, callee);
      }
      if (!isPattern(pattern)) return fail(callee, `.${name}() needs a pattern in front of it.`);
      if (VISUAL_METHODS.has(name)) return pattern;
      if (!METHODS.has(name)) return fail(callee.property, `.${name}() is not supported here.`);
      checkRate(name, args, node);
      noteIgnored(name);
      const method = pattern[name];
      if (typeof method !== 'function') return fail(callee.property, `.${name}() is not supported here.`);
      return method.apply(pattern, args);
    }
    return fail(callee, 'That kind of call is not supported.');
  };

  /** `rev.fast(2)` style chains on curried transforms. */
  const composeTransform = (first: Callable, name: string, args: unknown[], node: Node): Callable => {
    return (input: unknown) => {
      const result = first(input);
      if (!isPattern(result)) return fail(node, `.${name}() needs a pattern in front of it.`);
      const method = result[name];
      return typeof method === 'function' ? method.apply(result, args) : result;
    };
  };

  const noteIgnored = (name: string) => {
    if (IGNORED.has(name) && CONTROLS.has(name) && !VISUAL_METHODS.has(name)) {
      warnings.add(`${name}() has no effect here.`);
    }
  };

  const checkRate = (name: string, args: unknown[], node: Node) => {
    if (!RATE_FUNCTIONS.has(name)) return;
    for (const argument of args) {
      const values =
        typeof argument === 'number'
          ? [argument]
          : isPattern(argument)
            ? argument.queryArc(0, 1).map((hap) => Number(hap.value))
            : [];
      if (values.some((value) => value > MAX_RATE)) fail(node, `${name}() is limited to ${MAX_RATE}.`);
    }
  };

  const toMini = (text: string, node: Node): unknown => {
    for (const match of text.matchAll(/(?:[*!]\s*|\(\s*|,\s*)(\d+(?:\.\d+)?)/g)) {
      if (match[0][0] !== ',' && Number(match[1]) > MAX_RATE) {
        fail(node, `Repeats in a pattern are limited to ${MAX_RATE}.`);
      }
    }
    try {
      return mini(text);
    } catch (error) {
      const detail = error instanceof Error ? error.message.replace(/^\[mini\]\s*/, '') : 'not valid';
      return fail(node, `Pattern text: ${detail}`);
    }
  };

  try {
    for (const statement of program.body) {
      if (statement.type === 'EmptyStatement') continue;
      if (statement.type === 'ExpressionStatement') {
        if (!tempoCall(statement.expression)) last = evaluate(statement.expression, scope);
      } else if (statement.type === 'LabeledStatement' && statement.body.type === 'ExpressionStatement') {
        // `_$:` and `_name:` are muted in Strudel.
        const muted = statement.label.name.startsWith('_') || statement.label.name.endsWith('_');
        const value = evaluate(statement.body.expression, scope);
        if (!muted) labelled.push(value);
      } else if (statement.type === 'VariableDeclaration') {
        for (const declaration of statement.declarations) {
          if (declaration.id.type !== 'Identifier' || !declaration.init) {
            fail(declaration, 'Only simple names are supported.');
          } else {
            scope.set(declaration.id.name, evaluate(declaration.init, scope));
          }
        }
      } else {
        fail(statement, 'Only pattern expressions are supported.');
      }
    }
  } catch (error) {
    if (error instanceof PatternError) throw error;
    throw new PatternError(error instanceof Error ? error.message : 'This pattern failed.');
  }

  const parts = labelled.length > 0 ? labelled : [last];
  const patterns = parts.map((part) => (typeof part === 'string' ? mini(part) : part)).filter(isPattern);
  if (patterns.length === 0) throw new PatternError('This code does not produce a pattern.');
  const [only] = patterns;
  const pattern: StrudelPattern = patterns.length === 1 && only ? only : strudel.stack(...patterns);
  return { pattern, cyclesPerMinute, warnings: [...warnings] };
}

function literalKey(node: Expression | { type: 'PrivateIdentifier' }): string | undefined {
  return node.type === 'Literal' && typeof node.value === 'string' ? node.value : undefined;
}
