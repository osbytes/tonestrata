# Tonestrata

Soundscapes, noise, music and backing tracks that you describe in words, mix like layers of rock, and share as a link.
Everything you hear is synthesised as it plays. There are no samples, no accounts, and no tracking.

```sh
pnpm install
pnpm build
pnpm start          # http://localhost:8787
```

Needs Node 22 or later and pnpm. `pnpm dev` runs the studio on port 5173 with live reload, next to the server.
ffmpeg is optional: with it, chat apps can play a scene right in the link preview.

## What it does

- **Say it**: "rain on a tin roof with distant thunder", "12 bar blues in E, no melody", then "darker, and no birds",
  "swap the rain for the ocean" or "bring the rain closer". It is a conversation: each reply lists what changed and can
  be undone. Type it, or dictate it.
  "It's too boomy" and "I can't sleep" work, and so do "ii-V-I in Bb" and "low-pass the drums at 2k":
  see [docs/WORDS.md](docs/WORDS.md).
  This works offline, with rules. For freer descriptions, Settings can switch on a model: local ones through Ollama
  or LM Studio, or OpenAI, Anthropic, Google, xAI, Mistral, Groq, DeepSeek, OpenRouter and others with your own key.
- **Talk while it plays**: a live voice model from OpenAI, Google or xAI listens, answers and changes the scene as you
  speak. It needs your own key, and the provider charges by the minute.
- **Start from 99 checked scenes**: noise, sleep, focus, weather, nature, places, meditation, music, and backing
  tracks with the lead left out. Every one is measured for loudness, clipping and silence by `pnpm vet`.
- **Choose the kind of each sound**: rain on a tin roof, a tent or a window; a typewriter or a laptop; a steam train or
  the underground. Say it, or pick it from the sound's panel, and listen to anything in the library before you add it:
  right-click it, or press and hold.
- **Name and keep your sounds**: type over the name of any sound or pattern, save it to use in other scenes, or copy it
  and paste it into one. A copied sound is a link, so it can go to a friend too.
- **Mix**: each sound is a stratum; drag it to set its level, or right-click for everything else. Slow drift, one
  slider per octave and a sleep timer take their cue from myNoise.
- **Type exact values**: the number beside every slider can be typed over, as in `92.5`, `30% left` or `1:30`.
- **Look at a picture instead**: one button swaps the layers for an image or video. It suggests a few chosen by hand to
  suit the scene, and finds more on Wikimedia Commons and Openverse, with no key. Fill the screen with it. Or use your own file, an address on the web, or have a model from OpenAI, Google, xAI, OpenRouter and others make one with your own key.
- **Let it evolve**: one slider adds fills, ghost notes, new voicings and parts sitting out, and slowly turns the controls
  of rain and noise. Sections give it an intro, a breakdown and a return. "Lo-fi beats that evolve, with a breakdown"
  sets up both.
- **Write patterns** in [Strudel](https://strudel.cc) code (Add sound, then Write a pattern), with
  highlighting, suggestions, help on hover, and mistakes underlined as you type.
- **Install it**: the studio can be added to a phone or desktop, and opens and plays without a connection.
- **Use the keyboard**: Ctrl K (⌘K) finds every command, scene and sound, and `?` lists the shortcuts.
- **Share**: the whole scene is in the link, or in a code that a phone can scan. Nothing is uploaded.
- **Take it elsewhere**: MP3, WAV, stems, DAWproject, MIDI, Strudel code, JSON, or one web page that plays offline.
  Exports are seamless loops unless you turn that off: see [docs/FORMATS.md](docs/FORMATS.md).
- **Embed it** in a page, Discord, Telegram, Notion or OBS: see [docs/EMBEDDING.md](docs/EMBEDDING.md).

## What is kept where

Saved scenes and sounds, settings and model keys stay in the browser's local storage, and pictures in its database: only a picture
with an address on the web travels in a link. There is no account, and the server has no database. Keys are
not encrypted, and go only to the provider they belong to; on a shared computer, turn off "Keep keys in this browser" and
they go when the tab closes. The server draws previews, renders files and runs the bots, and stores only a cache of those.

## Command line and MCP

```sh
pnpm tonestrata compose "slow ambient in D dorian with rain" --save -f wav
pnpm tonestrata render lofi-rain -s 60 -f mp3     # a seamless loop of about a minute
pnpm tonestrata render lofi-rain -s 60 --no-loop  # exactly a minute, with a fade
pnpm tonestrata import song.mid
pnpm tonestrata pictures campfire -k video        # finds some that suit it
pnpm tonestrata picture campfire https://example.com/fire.mp4
pnpm tonestrata embed campfire -t iframe          # or -t chat for a Discord or Telegram link
pnpm tonestrata presets rain
pnpm tonestrata sounds                            # every sound, and the kinds it comes in
pnpm tonestrata mcp                               # tools for an AI assistant, over stdio
```

The server offers the same tools to assistants at `/mcp`.

## Hosting

Everything is in one image: studio, server, bots, MCP, command line and ffmpeg. It needs no database.

```sh
docker run -d -p 8787:8787 -v tonestrata-cache:/cache -e PUBLIC_ORIGIN=https://tonestrata.osbytes.io ghcr.io/osbytes/tonestrata
docker exec <container> tonestrata compose "rain on a tent"
```

Or copy [deploy/.env.example](deploy/.env.example) to `deploy/.env` and run
`docker compose -f deploy/compose.yaml up -d`. Set `PUBLIC_ORIGIN` to the https address people will use; links and
previews are built from it. Behind a proxy, set `TRUST_PROXY=true`. `/cache` holds only finished sounds and pictures, so
it can be lost. To build the image yourself: `docker build -t tonestrata .`

- **Checks**: `/health` says whether to restart it, `/ready` whether to send it visitors. When it is told to stop, it
  finishes what is under way for up to `SHUTDOWN_SECONDS`.
- **Log**: JSON on standard output. An error page shows an id that is in the log too.
- **Traces and metrics**: set `OTEL_EXPORTER_OTLP_ENDPOINT` to your OpenTelemetry collector.
- **Several servers**: set `REDIS_URL` so that they share the rate limits.

Releases are made with changesets: see [docs/RELEASING.md](docs/RELEASING.md).

## Licence

AGPL-3.0-only, because Strudel is AGPL. If you change Tonestrata and let others use it over a network, you must offer them
your source. Other people's work is listed in [THIRD_PARTY.md](THIRD_PARTY.md).
