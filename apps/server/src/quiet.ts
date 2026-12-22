/** Strudel greets on standard output when it loads. Commands and MCP over stdio need that stream clean. */
const greeting = (args: unknown[]) =>
  typeof args[0] === 'string' && /@strudel|cannot use window/.test(args[0]);

for (const level of ['log', 'warn'] as const) {
  const original = console[level].bind(console);
  console[level] = (...args: unknown[]) => {
    if (!greeting(args)) original(...args);
  };
}
