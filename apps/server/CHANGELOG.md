# @tonestrata/server

## 0.2.0

### Minor Changes

- a69aefe: Easier to run: JSON logs with request ids, optional OpenTelemetry traces and metrics, a `/ready` check, shared rate limits
  through Redis, and a server that finishes its work before it stops.
- 81c1668: Search forgives typos and goes by meaning everywhere: scenes, sounds, Ctrl K, the bots, the command line and MCP. "Beach" finds
  the ocean, "insomnia" finds the sleep scenes, and the best match comes first.
- d839ac1: Drag a scene or a sound from the library onto the board, and it lands where you drop it. In the list of scenes, the
  button that adds a scene's sounds now sits on its picture and shows when you point at it, or always on a touch screen.
  
  Sounds added to an empty board are drawn again, not left blank.

### Patch Changes

- 7c010d3: Adding a sound now offers "Write a Strudel pattern", so you can start from your own code. It is in the command menu too.

## 0.1.0

First release: describe, mix, share and export soundscapes and backing tracks, in one image with the studio, server,
Discord and Telegram bots, MCP and command line.
