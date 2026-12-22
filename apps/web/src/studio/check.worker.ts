import { Scene } from '@tonestrata/core/scene';
import { PatternPlayer } from '@tonestrata/core/strudel/player';

export interface CheckReply {
  type: 'ready' | 'checked';
  problem?: { message: string; position?: number };
}

const BARS = 4;
const SECONDS_A_BAR = 4;

/** Reads a pattern and plays its first bars silently: some mistakes, like an unknown chord, only show then. */
self.onmessage = ({ data }: MessageEvent<string>) => {
  const reply: CheckReply = { type: 'checked' };
  try {
    const player = new PatternPlayer();
    player.setScene(Scene.parse({ bpm: 60, layers: [{ kind: 'pattern', code: data }] }));
    player.advance(BARS * SECONDS_A_BAR);
    const [problem] = player.getProblems();
    if (problem) reply.problem = { message: problem.message, position: problem.position };
  } catch {
    // An empty pattern is not a mistake while someone is typing.
  }
  self.postMessage(reply);
};
self.postMessage({ type: 'ready' } satisfies CheckReply);
