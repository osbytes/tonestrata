# Principles

1. **The link is the file.** A scene fits in its address. No account, database or upload is needed to share it.
2. **A link is not to be trusted.** It may hold any code its sender wished. It is parsed, never evaluated, and limited in
   work and length.
3. **What you hear is what you export.** One engine plays live, renders files and serves previews.
4. **Words first, models optional.** The offline reader handles everyday requests. A model is a choice, and what it returns
   is checked like any other stranger's input.
5. **Checked defaults.** A preset ships only if it passes loudness, peak and silence checks.
6. **Say what happened.** Tell people which words were understood, which pattern does not repeat, and where a mistake is.
7. **Usable by everyone.** Keyboard, screen reader, touch, light and dark, reduced motion.
8. **Leave no trace.** No analytics, no outside requests until someone asks for one.

## How the server is built

These follow the [osbytes playbook](https://github.com/osbytes/playbook).

1. **Interfaces first.** What the server needs from outside is a small interface in this project's own words: `Bot`,
   `DiscordClient`, `TelegramClient`, `FileStore`, `RateLimiters`, `Renderer`, `VideoMaker`, `SceneModel`,
   `PictureFinder`. Only its adapter
   imports the library behind it, and lint checks that. `services.ts` picks the adapters.
2. **A fake beside each, one contract for both.** `test/contracts.test.ts` runs the same promises against the fake and the
   real one. Tests use the fakes and never patch modules or globals.
3. **Twelve-factor.** Settings come from the environment and are checked at the start; `config.ts` alone reads them. Any
   number of servers can run side by side. What is on disk can be lost. Told to stop, a server finishes its work first.
4. **Seen from outside.** One line of JSON for each event on standard output, with a request id that people are shown when
   something fails. Traces and metrics go only to the operator's own collector, and only when one is set.
5. **Nothing personal in either.** No scene, prompt, visitor's address or token: log the pattern `/s/:payload`, never the
   address.
