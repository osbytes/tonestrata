# Decisions

**Own sound engine, Strudel for patterns only.** Strudel's own audio runs only in a browser and mostly plays downloaded
samples. A pure TypeScript engine runs in an AudioWorklet, a worker and Node, so files, previews and live sound match.
The price is that sampled instruments are imitated, not reproduced.

**An interpreter instead of `eval`.** strudel.cc runs the code in a link. Here the server renders strangers' links too, so
patterns run through a small tree-walking interpreter that knows a fixed list of names. Controls the engine does not render
are accepted and marked in the editor.

**Scene in the hash, except for chat.** Browsers never send the part after `#`, so studio links are private. Chat apps need
a server to draw the card, so their links carry the same payload in the path.

**Rules before models.** Word matching is instant, free, private and predictable. Models are reached through one function;
if a model writes a pattern that does not play, it is asked once more, then the built-in band writes that part.

**Models through the AI SDK, straight from the browser.** One library covers every provider, and a key never passes through
a Tonestrata server. To change a scene a model returns only what differs: asked for the whole scene, small models altered
sounds nobody mentioned.

**Live voice without a token server.** OpenAI, Google and xAI let a page trade its own key for a short-lived one, so the
connection goes from the browser to the provider. Vercel's gateway does not, so it is left out. The model changes
the scene through the same composer as typed requests.

**Loops are planned, not faded.** See [FORMATS.md](FORMATS.md). Patterns are compared bar by bar over 256 bars to find where
they repeat. The search is by result, not by reading code, so it covers `every`, `<a b c>` and polymeter alike.

**Evolving is worked out, not random.** Every fill, voicing and slow change is computed from the scene, the bar and the
note. So a link always plays the same performance, files match what was heard, and a loop only has to count bars modulo its
length. It works on the notes a pattern plays, not on its code, so it suits any pattern, and it only reuses sounds and
pitches that are already there. The first bar is always as written.

**Bass follows the chords.** Accompaniment basses use Strudel's `mode("root:e1").voicing()`, which only yields chord tones
in a bass guitar's range. Walking lines are written out note by note, with a half step into each new root.

**CodeMirror 6 for patterns.** Small enough to load on demand, works on phones, and strudel.cc uses it. Monaco is several
times larger and does not support touch.

**A picture is an address or stays at home.** An image is too big for a link, and keeping uploads would need storage, limits
and someone to answer for what is in them. So a scene names a picture by its https address, or by a random id that only
the browser holding the file knows. A link always opens on the layers: another site learns of a visit only when someone
turns to the picture.

**Pictures are chosen by hand first.** What the libraries give for a word is often dull or beside the point. So every sound
and common word has a few images and videos in `picture-picks.ts` that someone looked at, all from Wikimedia Commons. The
studio offers those without asking anyone, so it is quick and sends no word of the scene. "Find more" asks Wikimedia
Commons and Openverse, which need no key and say how each file is licensed. The search on Commons is often too busy to
answer, but its categories always do, so each subject has a category too. Openverse allows a few searches a day, so it
fills in for images Commons does not find. The credit is kept in the scene, because the licences ask for it.

**Full screen fills the window too.** Phones and embedded browsers refuse full screen, some without saying so. So the
picture covers the window by itself, and the browser is asked for the rest of the screen on top of that.

**No database, login, translation layer or tRPC.** There is nothing to store and one small set of endpoints.
Accounts would be worth their cost only for syncing saved scenes between devices, or a public gallery.

**Redis only for several servers.** One server counts requests in memory. Several need one count, so `REDIS_URL` adds it.
If Redis goes away each server counts for itself: a looser limit for a while is better than no service. Sounds and
pictures stay on each server's disk, because any server can make them again.

**Telemetry by hand.** Automatic instrumentation records whole addresses. Here those hold a person's scene, and for Telegram
the bot's token. A few spans and metrics written out in `observe/` cover requests, renders, models, cache, limits and bots.
