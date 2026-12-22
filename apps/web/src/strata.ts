import { boundary, hatch, inkOn, layerColor } from '@tonestrata/core/cover';
import type { Scene } from '@tonestrata/core/scene';

export interface Row {
  top: number;
  height: number;
}

interface Stratum {
  color: string;
  ink: string;
  hatching: Path2D;
  line: number;
  seed: number;
}

/** Hatching is made in steps of this height, so dragging a level does not remake it on every move. */
const HATCH_STEP = 400;
/** The boundary below a stratum can swing this far past the end of its row. */
const OVERHANG = 32;

/** Draws a scene's strata on a canvas, with boundaries that swell as each sound gets louder. */
export class StrataPainter {
  private strata: Stratum[] = [];
  private key = '';

  constructor(private canvas: HTMLCanvasElement) {}

  /** `phase` moves the boundaries sideways; keep it still for people who prefer less motion. */
  draw(scene: Scene, rows: readonly Row[], meters: readonly number[], phase: number): void {
    const { canvas } = this;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
    }
    const context = canvas.getContext('2d');
    if (!context || width === 0) return;
    this.prepare(scene, width, rows);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, width, height);
    context.lineCap = 'round';
    rows.forEach((row, index) => {
      const stratum = this.strata[index];
      const layer = scene.layers[index];
      if (!stratum || !layer) return;
      const swell = 7 + (meters[index] ?? 0) * 9;
      const outline = new Path2D();
      outline.moveTo(0, height);
      for (let x = 0; x <= width + 8; x += 8) {
        outline.lineTo(x, index === 0 ? row.top : row.top + boundary(stratum.seed, x, swell, phase));
      }
      outline.lineTo(width, height);
      outline.closePath();
      context.save();
      context.fillStyle = stratum.color;
      context.fill(outline);
      context.clip(outline);
      context.translate(0, row.top - 8);
      context.strokeStyle = stratum.ink;
      context.globalAlpha = layer.mute ? 0.08 : 0.2;
      context.lineWidth = stratum.line;
      context.stroke(stratum.hatching);
      context.restore();
    });
  }

  private prepare(scene: Scene, width: number, rows: readonly Row[]): void {
    const heights = scene.layers.map(
      (_layer, index) => Math.ceil(((rows[index]?.height ?? 0) + OVERHANG) / HATCH_STEP) * HATCH_STEP,
    );
    const key = `${width}|${heights.join()}|${scene.seed}|${scene.layers.map((layer) => `${layer.kind}${layerColor(layer)}`).join()}`;
    if (key === this.key) return;
    this.key = key;
    this.strata = scene.layers.map((layer, index) => {
      const seed = (scene.seed + index * 7919) >>> 0;
      const color = layerColor(layer);
      const { path, line } = hatch(layer, width, heights[index]!, seed);
      return { color, ink: inkOn(color), hatching: new Path2D(path), line, seed };
    });
  }
}

export function prefersLessMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
