# @tonestrata/server

## 0.5.0

### Minor Changes

- c3936a1: Save is now at the top, beside Share, and says how the scene stands: Save, Update when you changed a saved scene, or Saved.
  Update replaces the saved scene instead of adding another, and the arrow beside it saves a new one. Rename a saved scene
  from its menu under Saved, or type over the title of the open one.
  
  The library is calmer: listening, adding and deleting moved from buttons on every item to a menu, on a right click or a
  long press. The scene panel no longer runs past the edge of the window when a scene has many sections.

## 0.4.0

### Minor Changes

- 30e017c: Sounds come in kinds: rain on a tin roof, a tent or a window, a steam train or the underground, a typewriter or a laptop.
  Say which you want, or pick it where you edit the sound. Scenes you already have sound the same, but a few of the built-in
  ones, such as Tin roof and Waterfall, now use the new kinds, and there are four more. `tonestrata sounds` and the
  `list_sounds` tool list them all.
  
  Every sound and pattern can be named: type over its name, press F2, or say "rename the pattern to Moon bells". Save single
  sounds to use in other scenes, or copy one and paste it into another scene or a message.
  
  In the library, listen to any scene or sound before you take it, and add a bass, drums or a melody written for the key and
  chords of your scene. Sharing shows what others will see, with one button to copy the link and a code for a phone to scan.
  Whoever opens your link is greeted by the scene and a Play button, and can go back to what they had. Settings that few
  people need are folded away, and stay open for those who use them.

## 0.3.0

### Minor Changes

- e04cbc8: A scene can have a picture to look at instead of its layers: an image or video from your device, from an address on the
  web, or made by a model with your own key. Without one, the studio suggests openly
  licensed ones chosen by hand for what is in the scene, and finds more when asked. `tonestrata pictures` and the
  `find_pictures` tool find them, and `tonestrata picture` and `set_picture` set one.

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
