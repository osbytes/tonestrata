# Embedding

The Share dialog, `pnpm tonestrata embed <scene> -t <type>`, the `embed_scene` tool and `/oembed` give these. For the link that
chat apps show as a card, use `-t chat`.

| Where                                   | Use                                                                        |
| --------------------------------------- | -------------------------------------------------------------------------- |
| Any website, Notion, WordPress, itch.io | `iframe`                                                                   |
| Your own page                           | `component`: the `<tonestrata-player>` element, which follows your colours |
| GitHub, forums                          | `markdown` or `bbcode`: a cover that links to the scene                    |
| Anything that plays a file              | `audio` or `m3u`                                                           |
| Streams                                 | `obs`: a browser source that starts on its own                             |
| Offline                                 | Export as a web page. Its link back uses `PUBLIC_ORIGIN`                   |

## Discord

**A link is enough.** Paste a chat link (`/s/…` or `/p/…`) from a server with an https `PUBLIC_ORIGIN`. The card shows the
cover, title and an "Open in Tonestrata" button, and plays the sound if the server has ffmpeg. Discord cuts links near 2,000 characters; the Share dialog warns.

**The `/tonestrata` command** makes a scene from words and posts it:

1. Create an application at <https://discord.com/developers/applications>.
2. Set `DISCORD_APP_ID` and `DISCORD_PUBLIC_KEY` on the server.
3. Set the interactions address to `https://your-host/discord/interactions`.
4. Run `DISCORD_APP_ID=… DISCORD_BOT_TOKEN=… pnpm tonestrata discord-register`.

The studio also runs as an Activity inside Discord once Activities are enabled for the application.

## Telegram

1. Get a token from [@BotFather](https://t.me/BotFather) and set `TELEGRAM_BOT_TOKEN`.
2. On a public server also set `TELEGRAM_WEBHOOK_SECRET` to a long random string, then run
   `pnpm tonestrata telegram-register`. Without `PUBLIC_ORIGIN` the bot polls instead, which suits a home computer.

Send the bot a description to get audio back, or type its name in any chat to search the presets.
