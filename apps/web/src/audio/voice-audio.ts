/** Microphone in, voice out, as the base64 PCM that live voice models speak. Separate from the engine's own sound. */

const CHUNK_SECONDS = 0.1;
/** Collects what the microphone hears and passes it on in small pieces. */
const COLLECTOR = `registerProcessor('collector', class extends AudioWorkletProcessor {
  constructor() { super(); this.kept = []; this.size = 0; }
  process([input]) {
    const samples = input[0];
    if (!samples) return true;
    this.kept.push(samples.slice()); this.size += samples.length;
    if (this.size >= sampleRate * ${CHUNK_SECONDS}) {
      const all = new Float32Array(this.size); let at = 0;
      for (const part of this.kept) { all.set(part, at); at += part.length; }
      this.port.postMessage(all, [all.buffer]); this.kept = []; this.size = 0;
    }
    return true;
  }
});`;

export class VoiceAudio {
  private context = new AudioContext({ latencyHint: 'interactive' });
  private stream: MediaStream | undefined;
  private playing = new Set<AudioBufferSourceNode>();
  private playedUntil = 0;
  private meter = new AnalyserNode(this.context, { fftSize: 256 });
  private samples = new Float32Array(256);
  private sdk = import('ai');

  /** `onSpeaking` says when the voice starts and when it has finished being heard. */
  constructor(private onSpeaking: (speaking: boolean) => void) {
    // Asked for inside the click, which is when browsers allow sound.
    void this.context.resume();
  }

  async listen(rate: number, onChunk: (audio: string) => void): Promise<void> {
    const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
    // iPhones silence the microphone in the "playback" kind of session.
    if (audioSession) audioSession.type = 'play-and-record';
    this.stream = await navigator.mediaDevices.getUserMedia({
      // Keeps the scene and the voice, which come out of the speaker, out of what the model hears.
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    const { experimental_encodeRealtimeAudio: encode, experimental_resampleAudio: resample } = await this.sdk;
    const url = URL.createObjectURL(new Blob([COLLECTOR], { type: 'text/javascript' }));
    try {
      await this.context.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const source = new MediaStreamAudioSourceNode(this.context, { mediaStream: this.stream });
    const collector = new AudioWorkletNode(this.context, 'collector', {
      numberOfOutputs: 0,
      channelCount: 1,
    });
    collector.port.onmessage = ({ data }: MessageEvent<Float32Array>) =>
      onChunk(encode(resample(data, this.context.sampleRate, rate)));
    source.connect(this.meter);
    source.connect(collector);
  }

  setMuted(muted: boolean): void {
    for (const track of this.stream?.getTracks() ?? []) track.enabled = !muted;
  }

  /** How loud the microphone is now, 0 to 1. */
  level(): number {
    this.meter.getFloatTimeDomainData(this.samples);
    return Math.min(1, Math.sqrt(this.samples.reduce((sum, value) => sum + value * value, 0) / 256) * 6);
  }

  async speak(audio: string, rate: number): Promise<void> {
    const { experimental_decodeRealtimeAudio: decode } = await this.sdk;
    const samples = decode(audio);
    if (samples.length === 0 || this.context.state === 'closed') return;
    const buffer = this.context.createBuffer(1, samples.length, rate);
    buffer.getChannelData(0).set(samples);
    const source = new AudioBufferSourceNode(this.context, { buffer });
    source.connect(this.context.destination);
    if (this.playing.size === 0) this.onSpeaking(true);
    this.playing.add(source);
    source.onended = () => {
      if (this.playing.delete(source) && this.playing.size === 0) this.onSpeaking(false);
    };
    // Pieces arrive faster than they play, so each starts where the one before ends.
    this.playedUntil = Math.max(this.playedUntil, this.context.currentTime + 0.05);
    source.start(this.playedUntil);
    this.playedUntil += buffer.duration;
  }

  /** Stops the voice at once, because the person began to talk. */
  hush(): void {
    if (this.playing.size === 0) return;
    for (const source of this.playing) source.stop();
    this.playing.clear();
    this.playedUntil = 0;
    this.onSpeaking(false);
  }

  close(): void {
    this.hush();
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
    if (audioSession) audioSession.type = 'playback';
    if (this.context.state !== 'closed') void this.context.close();
  }
}
