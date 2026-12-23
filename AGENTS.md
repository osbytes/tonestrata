# Working on Tonestrata

| Folder          | What is in it                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| `packages/core` | Scenes, share links, the sound engine, word understanding, import, export. Plain TypeScript, no DOM, no Node. |
| `apps/web`      | The studio (React, Tailwind, shadcn) and the `<tonestrata-player>` embed.                                     |
| `apps/server`   | Hono server, link previews, Discord and Telegram bots, MCP, command line.                                     |

Why things are as they are: [docs/PRINCIPLES.md](docs/PRINCIPLES.md) and [docs/DECISION.md](docs/DECISION.md).

## Before you finish

```sh
pnpm typecheck && pnpm lint && pnpm test && pnpm vet && pnpm build
```

- Changed an instrument, texture or noise? Run `pnpm calibrate`, then `pnpm vet --write`, and raise `RENDER_VERSION`
  in `apps/server/src/studio.ts` so old cached audio is not served.
- Changed the scene format? Old links must still open. Add defaults; never rename or remove a field.
- Would people notice the change? Add a changeset: see [docs/RELEASING.md](docs/RELEASING.md).

## Rules

- **Never `eval` a pattern.** Links come from strangers. Code runs only through `strudel/interpret.ts`, and only the
  names in `strudel/vocabulary.ts` exist.
- Nothing in playback may use `Math.random`: evolving is computed from scene, bar and note, so links and loops match.
- One engine makes all sound: live, exported and on the server. Do not add a second path.
- A function that the pattern editor should suggest goes in `strudel/reference.ts`. A test plays each entry.
- Everything the studio can do to a scene is also possible from the command line and MCP.
- Use shadcn components, `ScrollArea` for anything that scrolls, and the colour tokens in `styles.css`.
- Touch targets are at least 44 px on touch screens. Respect reduced motion.
- On the server, what comes from outside sits behind an interface with an adapter, a fake beside it and a shared contract
  test, and is wired in `services.ts`. A new setting goes in `config.ts` and `deploy/.env.example`; nothing else reads
  `process.env`. See [docs/PRINCIPLES.md](docs/PRINCIPLES.md#how-the-server-is-built).
- Log with `log`, never `console`, outside the command line's own answers. Never log a scene, prompt, address or token.
- No analytics. Models are off until someone sets one up.
- Names are whole words. Comments say why, not what.
