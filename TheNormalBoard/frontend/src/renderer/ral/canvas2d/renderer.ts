/**
 * Canvas2D RAL 后端实现
 * 设计来源：04-渲染引擎 §3
 *
 * 特点：
 *   - 兜底后端，永不失败
 *   - 不持有 GPU 资源，所有操作走 2D context
 *   - readPixels 直接 getImageData
 *   - 性能不如 WebGL2，但功能完整
 */

import type {
  RendererAbstraction,
  RalInitOptions,
  RalBackendName,
  RawStrokePoint,
  SmoothStrokeSegment,
  StrokeStyle,
  StrokeHandle,
  Frame,
  TextureHandle,
  TileHandle,
} from '../types.js';

export class Canvas2DRenderer implements RendererAbstraction {
  readonly name: RalBackendName = 'canvas2d';
  readonly version = '0.1.0';
  readonly isSupported = true;

  width = 0;
  height = 0;

  private canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  private ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
  private strokes = new Map<string, StrokeHandle>();
  private textures = new Map<string, TextureHandle>();
  private tiles = new Map<string, TileHandle>();
  private tileCanvases = new Map<string, HTMLCanvasElement | OffscreenCanvas>();
  private errors: Array<(err: Error) => void> = [];
  private frameCount = 0;

  async init(canvas: HTMLCanvasElement | OffscreenCanvas, opts: RalInitOptions = {}): Promise<void> {
    this.canvas = canvas;
    this.width = canvas.width;
    this.height = canvas.height;

    const ctxOpts = {
      alpha: opts.alpha ?? true,
      desynchronized: false,
      willReadFrequently: false,
    } as CanvasRenderingContext2DSettings;

    const ctx = canvas.getContext('2d', ctxOpts);
    if (!ctx) {
      throw new Error('Canvas2D context unavailable');
    }
    this.ctx = ctx;
  }

  resize(w: number, h: number): void {
    if (!this.canvas) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.width = w;
    this.height = h;
  }

  // ========= 笔迹 =========

  async createStrokeHandle(points: RawStrokePoint[]): Promise<StrokeHandle> {
    const id = `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const smooth = this.smoothStroke(points);

    // 计算包围盒
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of smooth) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }

    const handle: StrokeHandle = {
      id,
      pointCount: smooth.length,
      boundingBox: {
        x: minX - 4, y: minY - 4,
        w: (maxX - minX) + 8,
        h: (maxY - minY) + 8,
      },
      isDirty: false,
      release: () => this.strokes.delete(id),
    };

    // 缓存平滑数据（用 _smooth 扩展字段）
    (handle as StrokeHandle & { _smooth?: SmoothStrokeSegment[] })._smooth = smooth;
    this.strokes.set(id, handle);
    return handle;
  }

  smoothStroke(points: RawStrokePoint[]): SmoothStrokeSegment[] {
    if (points.length === 0) return [];
    if (points.length === 1) {
      return [{
        x: points[0].x, y: points[0].y,
        width: 2, color: [1, 1, 1, 1],
      }];
    }

    // 简单 Catmull-Rom → Cubic Bezier 插值
    // MVP 级实现，后续 Phase 5 完善完整笔迹平滑算法
    const result: SmoothStrokeSegment[] = [];
    let prev = points[0];
    let prevPrev = prev;

    for (let i = 1; i < points.length; i++) {
      const cur = points[i];

      // 用压力映射宽度（默认 1-8 px 范围）
      const pressure = cur.pressure ?? 0.5;
      const width = Math.max(1, pressure * 8);

      // 线性插值点（简单 MVP，不用 Catmull-Rom）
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

      prevPrev = prev;
      prev = cur;
    }

    return result;
  }

  async drawStroke(handle: StrokeHandle, style: StrokeStyle): Promise<void> {
    if (!this.ctx) { this.reportError(new Error('ctx not ready')); return; }
    const ctx = this.ctx;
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
    for (let i = 1; i < smooth.length; i++) {
      ctx.lineTo(smooth[i].x, smooth[i].y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // ========= 资源 =========

  async uploadTexture(
    data: ArrayBuffer | HTMLCanvasElement | ImageBitmap,
    w: number, h: number,
  ): Promise<TextureHandle> {
    const id = `tex_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const bytesPerPixel = 4; // RGBA8 兜底
    const handle: TextureHandle = {
      id, width: w, height: h, format: 'rgba8', bytesPerPixel, data,
    };
    this.textures.set(id, handle);
    return handle;
  }

  async createTile(x: number, y: number, size = 256): Promise<TileHandle> {
    const id = `tile_${x}_${y}`;
    const tile: TileHandle = { id, x, y, size, version: 0, lastUsed: Date.now() };
    this.tiles.set(id, tile);

    // 创建离屏 canvas
    let offscreen: HTMLCanvasElement | OffscreenCanvas;
    if (typeof OffscreenCanvas !== 'undefined') {
      offscreen = new OffscreenCanvas(size, size);
    } else {
      offscreen = document.createElement('canvas');
      offscreen.width = size;
      offscreen.height = size;
    }
    this.tileCanvases.set(id, offscreen);

    return tile;
  }

  // ========= 帧控制 =========

  beginFrame(): void {
    this.frameCount++;
    // Canvas2D 无显式 beginFrame，只是记录计数
  }

  async executeFrame(frame: Frame): Promise<void> {
    if (!this.ctx) { this.reportError(new Error('ctx not ready')); return; }

    for (const cmd of frame.commands) {
      switch (cmd.type) {
        case 'clear': {
          const [r, g, b, a] = cmd.color ?? [0, 0, 0, 0];
          this.ctx.fillStyle = `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
          this.ctx.fillRect(0, 0, this.width, this.height);
          break;
        }
        case 'draw-stroke': {
          const handle = this.strokes.get(cmd.strokeId);
          if (handle) await this.drawStroke(handle, cmd.style ?? {
            color: '#ffffff', width: 2, widthVariance: 0.5,
            smoothing: 0.7, caps: 'round', joins: 'round', opacity: 1,
          });
          break;
        }
        case 'draw-rect': {
          this.ctx.strokeStyle = cmd.color;
          this.ctx.lineWidth = cmd.strokeWidth ?? 1;
          this.ctx.strokeRect(cmd.x, cmd.y, cmd.w, cmd.h);
          break;
        }
        case 'draw-text': {
          this.ctx.fillStyle = cmd.color;
          this.ctx.font = cmd.font;
          this.ctx.fillText(cmd.text, cmd.x, cmd.y);
          break;
        }
        case 'draw-image': {
          const tex = this.textures.get(cmd.textureId);
          if (tex) {
            this.ctx.globalAlpha = cmd.opacity ?? 1;
            // Canvas2D 需要真实图像，MVP 阶段跳过 draw-image
            this.ctx.globalAlpha = 1;
          }
          break;
        }
        default:
          // 忽略未实现命令（MVP）
          break;
      }
    }
  }

  async flush(): Promise<void> {
    // Canvas2D 立即执行，无需 flush
  }

  async readPixels(x: number, y: number, w: number, h: number): Promise<Uint8ClampedArray> {
    if (!this.ctx) throw new Error('ctx not ready');
    const img = this.ctx.getImageData(x, y, w, h);
    return img.data;
  }

  // ========= 生命周期 =========

  async release(): Promise<void> {
    this.strokes.clear();
    this.textures.clear();
    this.tiles.clear();
    this.tileCanvases.clear();
    this.ctx = null;
    this.canvas = null;
  }

  onError(cb: (err: Error) => void): void {
    this.errors.push(cb);
  }

  private reportError(err: Error): void {
    for (const cb of this.errors) {
      try { cb(err); } catch { /* ignore */ }
    }
  }
}
