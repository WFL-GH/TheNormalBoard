/**
 * WebGL2 RAL 后端（MVP 简化实现）
 * 设计来源：04-渲染引擎 §3
 *
 * Phase 3 目标：跑通接口契约，MVP 级 MVP 实现
 * Phase 9 完善：真 WebGL2 shader program + vertex buffer + 瓦片 FBO
 */

import type {
  RendererAbstraction, RalInitOptions, RalBackendName,
  RawStrokePoint, StrokeStyle, StrokeHandle, Frame,
  TextureHandle, TileHandle, SmoothStrokeSegment,
} from '../types.js';

export class WebGL2Renderer implements RendererAbstraction {
  readonly name: RalBackendName = 'webgl2';
  readonly version = '0.1.0-mvp';
  readonly isSupported = true;

  width = 0;
  height = 0;

  private canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private canvas2dFallback: CanvasRenderingContext2D | null = null;
  private strokes = new Map<string, StrokeHandle>();
  private errors: Array<(err: Error) => void> = [];

  async init(canvas: HTMLCanvasElement | OffscreenCanvas, opts: RalInitOptions = {}): Promise<void> {
    this.canvas = canvas;
    this.width = canvas.width;
    this.height = canvas.height;

    const glOpts: WebGLContextAttributes = {
      antialias: opts.antialias ?? true,
      alpha: opts.alpha ?? true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    };

    const gl = canvas.getContext('webgl2', glOpts) as WebGL2RenderingContext | null;
    if (!gl) {
      throw new Error('WebGL2 context unavailable');
    }
    this.gl = gl;

    // MVP 先用 2D context 真正做渲染，WebGL2 仅作为接口占位
    // Phase 9 换为纯 WebGL2 shader pipeline
    const ctx2d = canvas.getContext('2d');
    if (ctx2d) this.canvas2dFallback = ctx2d as CanvasRenderingContext2D;

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  resize(w: number, h: number): void {
    if (!this.canvas || !this.gl) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.width = w;
    this.height = h;
    this.gl.viewport(0, 0, w, h);
  }

  async createStrokeHandle(points: RawStrokePoint[]): Promise<StrokeHandle> {
    const id = `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const smooth = this.smoothStroke(points);
    const bb = boundingBox(smooth);

    const handle: StrokeHandle = {
      id,
      pointCount: smooth.length,
      boundingBox: bb,
      isDirty: false,
      release: () => this.strokes.delete(id),
    };
    (handle as StrokeHandle & { _smooth?: SmoothStrokeSegment[] })._smooth = smooth;
    this.strokes.set(id, handle);
    return handle;
  }

  smoothStroke(points: RawStrokePoint[]): SmoothStrokeSegment[] {
    if (points.length === 0) return [];
    const result: SmoothStrokeSegment[] = [];
    let prev = points[0];

    for (let i = 1; i < points.length; i++) {
      const cur = points[i];
      const pressure = cur.pressure ?? 0.5;
      const width = Math.max(1, pressure * 8);
      const steps = Math.max(1, Math.ceil(Math.hypot(cur.x - prev.x, cur.y - prev.y) / 2));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        result.push({
          x: prev.x + (cur.x - prev.x) * t,
          y: prev.y + (cur.y - prev.y) * t,
          width,
          color: [1, 1, 1, 1],
        });
      }
      prev = cur;
    }
    return result;
  }

  async drawStroke(handle: StrokeHandle, style: StrokeStyle): Promise<void> {
    // MVP 用 Canvas2D 真正绘制，WebGL2 shader 等 Phase 9
    if (this.canvas2dFallback) {
      const ctx = this.canvas2dFallback;
      const smooth = (handle as StrokeHandle & { _smooth?: SmoothStrokeSegment[] })._smooth;
      if (!smooth || smooth.length === 0) return;

      ctx.save();
      ctx.strokeStyle = style.color;
      ctx.lineWidth = style.width;
      ctx.lineCap = style.caps;
      ctx.lineJoin = style.joins;
      ctx.globalAlpha = style.opacity;
      ctx.beginPath();
      ctx.moveTo(smooth[0].x, smooth[0].y);
      for (let i = 1; i < smooth.length; i++) ctx.lineTo(smooth[i].x, smooth[i].y);
      ctx.stroke();
      ctx.restore();
    }
  }

  async uploadTexture(data: ArrayBuffer | HTMLCanvasElement | ImageBitmap, w: number, h: number): Promise<TextureHandle> {
    return {
      id: `tex_${Date.now()}`, width: w, height: h, format: 'rgba8', bytesPerPixel: 4, data,
    };
  }

  async createTile(x: number, y: number, size = 256): Promise<TileHandle> {
    return { id: `tile_${x}_${y}`, x, y, size, version: 0, lastUsed: Date.now() };
  }

  beginFrame(): void {
    if (this.gl) this.gl.clearColor(0, 0, 0, 0);
  }

  async executeFrame(frame: Frame): Promise<void> {
    for (const cmd of frame.commands) {
      if (cmd.type === 'clear' && this.gl) {
        const [r, g, b, a] = cmd.color ?? [0, 0, 0, 0];
        this.gl.clearColor(r, g, b, a);
        this.gl.clear(this.gl.COLOR_BUFFER_BIT);
      } else if (cmd.type === 'draw-stroke') {
        const h = this.strokes.get(cmd.strokeId);
        if (h) await this.drawStroke(h, cmd.style ?? defaultStyle());
      }
    }
  }

  async flush(): Promise<void> { /* WebGL2 立即执行 */ }

  async readPixels(x: number, y: number, w: number, h: number): Promise<Uint8ClampedArray> {
    if (this.gl) {
      const buf = new Uint8Array(w * h * 4);
      this.gl.readPixels(x, y, w, h, this.gl.RGBA, this.gl.UNSIGNED_BYTE, buf);
      return new Uint8ClampedArray(buf);
    }
    return new Uint8ClampedArray(w * h * 4);
  }

  async release(): Promise<void> {
    this.strokes.clear();
    this.canvas2dFallback = null;
    this.gl = null;
    this.canvas = null;
  }

  onError(cb: (err: Error) => void): void { this.errors.push(cb); }
  private reportError(err: Error): void { for (const cb of this.errors) try { cb(err); } catch {} }
}

function boundingBox(smooth: SmoothStrokeSegment[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of smooth) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX - 4, y: minY - 4, w: (maxX - minX) + 8, h: (maxY - minY) + 8 };
}

function defaultStyle(): StrokeStyle {
  return { color: '#ffffff', width: 2, widthVariance: 0.5, smoothing: 0.7, caps: 'round', joins: 'round', opacity: 1 };
}
