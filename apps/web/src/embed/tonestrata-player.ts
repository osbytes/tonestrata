import { thickness } from '@tonestrata/core/cover';
import { findPreset } from '@tonestrata/core/presets';
import { layerLabel, Scene } from '@tonestrata/core/scene';
import { decodeScene, hashFor, ShareError } from '@tonestrata/core/share';
import { ScenePlayer } from '../audio/player.ts';
import { prefersLessMotion, StrataPainter } from '../strata.ts';

const VOLUME_KEY = 'tonestrata.volume';
const PLAY = 'M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z';
const PAUSE = 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z';

const STYLE = `
:host{--paper:var(--tonestrata-paper,#f3f5f1);--ink:var(--tonestrata-ink,#16211e);--muted:var(--tonestrata-muted,#4c5a55);display:block;height:152px;min-width:240px;font-family:var(--tonestrata-font,ui-sans-serif,system-ui,sans-serif);color:var(--ink)}
@media (prefers-color-scheme:dark){:host{--paper:var(--tonestrata-paper,#18211e);--ink:var(--tonestrata-ink,#e8eeea);--muted:var(--tonestrata-muted,#a9b7b1)}}
*{box-sizing:border-box}
.card{position:relative;height:100%;overflow:hidden;border-radius:12px;background:var(--paper)}
canvas{position:absolute;inset:0;width:100%;height:100%}
.plate{position:absolute;left:12px;bottom:12px;max-width:calc(100% - 24px);display:flex;align-items:center;gap:12px;padding:8px 12px 8px 8px;border-radius:8px;background:var(--paper)}
button{flex:none;width:48px;height:48px;display:grid;place-items:center;border:0;border-radius:6px;background:var(--ink);color:var(--paper);cursor:pointer}
button:focus-visible,a:focus-visible,input:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
svg{width:24px;height:24px;fill:currentColor}
.text{min-width:0}
.title{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:16px;font-weight:600;line-height:1.3;color:inherit;text-decoration:none}
a.title:hover{text-decoration:underline}
.detail{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:1.4;color:var(--muted)}
/* Mostly solid, so the words stay readable over any rock while a little of it shows through. */
.open{position:absolute;top:12px;right:12px;display:flex;align-items:center;min-height:32px;padding:0 12px;border-radius:8px;background:color-mix(in srgb,var(--paper) 88%,transparent);color:var(--ink);font-size:14px;font-weight:600;text-decoration:none}
.open:hover{background:var(--paper);text-decoration:underline}
@media (pointer:coarse){.open{min-height:44px}}
/* Players that start alone are mostly stream overlays, where nobody can press a link. */
:host([autoplay]) .open{display:none}
input{flex:none;width:80px;height:44px;margin:0;accent-color:var(--ink);cursor:pointer}
@media (max-width:379px){input{display:none}}
`;

/**
 * `<tonestrata-player scene="…">`: plays one scene, with no framework and no requests. `preset` takes a preset id
 * instead, `autoplay` starts at once where the browser allows it, and `home` links to the scene in a studio.
 */
export class TonestrataPlayerElement extends HTMLElement {
  static observedAttributes = ['scene', 'preset'];

  private player: ScenePlayer | undefined;
  private scene: Scene = Scene.parse({});
  private painter: StrataPainter | undefined;
  private frame = 0;
  private phase = 0;
  /** What is on show, so the once-a-second progress of the player changes nothing. */
  private shown: unknown[] = [];
  private resize: ResizeObserver | undefined;
  private parts!: {
    button: HTMLButtonElement;
    icon: SVGPathElement;
    title: HTMLElement;
    detail: HTMLElement;
    volume: HTMLInputElement;
    canvas: HTMLCanvasElement;
  };

  connectedCallback(): void {
    if (!this.shadowRoot) this.build();
    this.load();
    this.resize = new ResizeObserver(() => this.paint());
    this.resize.observe(this);
    if (this.hasAttribute('autoplay')) void this.player?.play();
  }

  disconnectedCallback(): void {
    cancelAnimationFrame(this.frame);
    this.resize?.disconnect();
    void this.player?.destroy();
    this.player = undefined;
  }

  attributeChangedCallback(_name: string, before: string | null, after: string | null): void {
    if (before !== after && this.isConnected && this.shadowRoot) this.load();
  }

  play(): Promise<void> {
    return this.player?.play() ?? Promise.resolve();
  }

  pause(): Promise<void> {
    return this.player?.pause() ?? Promise.resolve();
  }

  private build(): void {
    const root = this.attachShadow({ mode: 'open' });
    const link = this.hasAttribute('home');
    root.innerHTML = `<style>${STYLE}</style><div class="card"><canvas aria-hidden="true"></canvas><div class="plate"><button type="button" aria-label="Play"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${PLAY}"/></svg></button><div class="text"><${link ? 'a target="_blank" rel="noopener"' : 'span'} class="title"></${link ? 'a' : 'span'}><span class="detail" role="status"></span></div><input type="range" min="0" max="1" step="0.01" aria-label="Volume"></div>${link ? '<a class="open" target="_blank" rel="noopener">Open in Tonestrata</a>' : ''}</div>`;
    const find = <T extends Element>(selector: string) => root.querySelector<T>(selector)!;
    this.parts = {
      button: find('button'),
      icon: find<SVGPathElement>('path'),
      title: find('.title'),
      detail: find('.detail'),
      volume: find('input'),
      canvas: find('canvas'),
    };
    this.painter = new StrataPainter(this.parts.canvas);
    this.parts.button.addEventListener('click', () => void this.player?.toggle());
    this.parts.volume.value = readVolume();
    this.parts.volume.addEventListener('input', () => {
      const { value } = this.parts.volume;
      this.player?.setListener({ volume: Number(value) });
      try {
        localStorage.setItem(VOLUME_KEY, value);
      } catch {
        // Storage is off in some frames; the volume then lasts for this visit.
      }
    });
  }

  private load(): void {
    try {
      this.scene = this.read();
      this.parts.button.disabled = false;
    } catch (error) {
      this.parts.title.textContent = 'This soundscape cannot be opened';
      this.parts.detail.textContent = error instanceof ShareError ? error.message : 'Its link is damaged.';
      this.parts.button.disabled = true;
      void this.player?.pause();
      this.shown = [];
      return;
    }
    this.parts.title.textContent = this.scene.title;
    const home = this.getAttribute('home');
    if (home !== null)
      for (const link of this.shadowRoot!.querySelectorAll('a'))
        link.href = `${home || '/'}${hashFor(this.scene)}`;
    if (this.player) {
      this.player.setScene(this.scene);
    } else {
      this.player = new ScenePlayer(this.scene);
      this.player.setListener({ volume: Number(this.parts.volume.value) });
      this.player.subscribe(() => this.show());
    }
    this.show();
    this.paint();
  }

  private read(): Scene {
    const payload = this.getAttribute('scene');
    if (payload) return decodeScene(payload);
    const preset = findPreset(this.getAttribute('preset') ?? '');
    if (!preset) throw new ShareError('There is no preset with this name.');
    return preset.scene;
  }

  private show(): void {
    const { status, error } = this.player!.getState();
    const next = [this.scene, status, error];
    if (next.every((item, index) => item === this.shown[index])) {
      if (status !== 'playing') this.paint();
      return;
    }
    this.shown = next;
    const playing = status === 'playing' || status === 'loading';
    this.parts.icon.setAttribute('d', playing ? PAUSE : PLAY);
    this.parts.button.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    this.parts.detail.textContent =
      error ??
      this.scene.layers
        .filter((layer) => !layer.mute)
        .map(layerLabel)
        .join(', ');
    cancelAnimationFrame(this.frame);
    if (status === 'playing' && !prefersLessMotion()) this.runFrame();
    else this.paint();
    this.dispatchEvent(new CustomEvent('statechange', { detail: { status } }));
  }

  private runFrame = (): void => {
    this.phase += 0.008;
    this.paint();
    this.frame = requestAnimationFrame(this.runFrame);
  };

  private paint(): void {
    const height = this.clientHeight;
    let top = 0;
    const rows = thickness(this.scene.layers).map((share) => {
      const row = { top, height: share * height };
      top += row.height;
      return row;
    });
    this.painter?.draw(this.scene, rows, this.player?.getMeters() ?? [], this.phase);
  }
}

function readVolume(): string {
  try {
    return localStorage.getItem(VOLUME_KEY) ?? '0.8';
  } catch {
    return '0.8';
  }
}

if (!customElements.get('tonestrata-player'))
  customElements.define('tonestrata-player', TonestrataPlayerElement);
