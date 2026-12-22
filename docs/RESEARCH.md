# Research

- **myNoise**: ten sliders, one per octave, each a separate stretch of sound; "animate" modes that move them slowly;
  calibration to the listener's hearing. Tonestrata keeps these ideas, and can import a myNoise link's slider levels.
  <https://mynoise.net/NoiseMachines/help.php>
- **Strudel**: links hold base64 code after `#`. Patterns are pure functions of time, which makes offline rendering and
  exact repeat detection possible. <https://strudel.cc/learn/mini-notation/>
- **Discord**: link previews read Open Graph tags; video plays in the card, audio does not, so previews are MP4. Custom
  iframes appear only inside Activities. <https://docs.discord.com/developers/link-previews/overview.md>
- **Telegram**: bots can send audio, answer inline queries and open Mini Apps.
  <https://core.telegram.org/bots/api>, <https://core.telegram.org/bots/webapps>
- **DAWproject**: an open format for whole projects, read by Bitwig, Studio One and Cubase.
  <https://github.com/bitwig/dawproject>
- **Gapless MP3**: the format pads both ends of a file. The LAME "Info" frame records how much, and players that read it
  cut the padding away.
