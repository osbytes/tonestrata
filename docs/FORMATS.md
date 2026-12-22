# Import and export

| Format                       | Out | In  | Notes                                                                            |
| ---------------------------- | --- | --- | -------------------------------------------------------------------------------- |
| Link                         | yes | yes | The whole scene                                                                  |
| JSON                         | yes | yes | Every setting, readable                                                          |
| MP3                          | yes | yes | 192 kbps. Files made here reopen as the exact scene                              |
| WAV                          | yes | yes | 24-bit, 48 kHz, with loop points for samplers                                    |
| Stems                        | yes |     | One WAV per sound, in a zip                                                      |
| DAWproject                   | yes |     | Audio and notes, for Bitwig, Studio One and Cubase                               |
| MIDI                         | yes | yes | Notes only                                                                       |
| Strudel code                 | yes | yes | Patterns and sections as written, without evolving; the rest as close imitations |
| strudel.cc and myNoise links |     | yes |                                                                                  |
| Any other recording          |     | yes | Becomes noise with the same balance of frequencies. Outside the studio: ffmpeg   |
| Web page                     | yes |     | One HTML file that plays offline, with a link back to the scene in Tonestrata    |

The studio, `pnpm tonestrata render` and the MCP tools all make every format. On your own computer a file can be up to an hour
long; addresses under `/export` stop at ten minutes.

MIDI and DAWproject are written at normal tape speed.

## Seamless loops

Anything with a length loops by default. Turn it off with the switch in the studio, `--no-loop` on the command line,
`loop: false` over MCP, or `?loop=false` on `/export`.

**Length.** Each pattern is played silently, bar by bar, to find when it comes back to where it began. The loop is a whole
number of rounds of all of them together, as near as possible to the length asked for. It may run up to twice as long, or
to 64 seconds, so that a progression can finish: a 12-bar blues asked for at 30 seconds becomes 32.7.

**Sections.** A scene with sections is exported once through them unless you ask for another length. Asked for less than
half that, the loop goes back to the first section early.

**What varies.** Random patterns, and scenes that evolve, never repeat when played live. A loop holds one performance of
them, and plays it the same way each time round, so a longer loop has more variety. "New variation" gives another one.
Their fixed part, such as the chords under a random melody, still gets its whole number of rounds.

**What is cut short.** Patterns that need longer than the loop start again at the bar line. The studio names them. Scenes
without patterns or sections keep the length asked for.

**A long take instead.** With the loop off, up to an hour of MP3 keeps changing to the end.

**The seam.** Notes still ringing at the end are added to the start, as they would sound the second time round. Noise,
textures and drones have their end blended into their start at a steady level. Slow drift is fitted to the length.

**Players.** WAV repeats exactly anywhere. MP3 repeats exactly in players that read its gapless header; others add a short
gap that the format cannot avoid.
