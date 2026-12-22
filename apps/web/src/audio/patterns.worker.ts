import { PatternPlayer } from '@tonestrata/core/strudel/player';
import type { Clock, FromPatterns, ToPatterns } from './messages.ts';

/** How far ahead notes are made. Longer survives slower devices; shorter makes edits audible sooner. */
const AHEAD_SECONDS = 0.35;

const player = new PatternPlayer();
let problemCount = 0;
let sceneId = 0;
let started = false;

const post = (message: FromPatterns) => self.postMessage(message);

function report(): void {
  const problems = player.getProblems();
  problemCount = problems.length;
  post({ type: 'ready', id: sceneId, problems, warnings: player.getWarnings() });
}

self.onmessage = ({ data }: MessageEvent<ToPatterns>) => {
  switch (data.type) {
    case 'scene':
      sceneId = data.id;
      player.setScene(data.scene);
      report();
      break;
    case 'ping':
      post({ type: 'pong', id: data.id });
      break;
    case 'connect': {
      const { port } = data;
      port.onmessage = ({ data: clock }: MessageEvent<Clock>) => {
        if (!started || clock.restart) {
          // Begin on a first beat, wherever the audio clock has got to.
          player.reset(clock.time, Math.floor(clock.bar));
          started = true;
        }
        const notes = player.advance(clock.time + AHEAD_SECONDS * Math.max(1, clock.speed));
        if (notes.length > 0) port.postMessage(notes);
        if (player.getProblems().length > problemCount) report();
      };
      break;
    }
  }
};
