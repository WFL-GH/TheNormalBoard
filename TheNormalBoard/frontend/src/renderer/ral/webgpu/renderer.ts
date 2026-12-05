/**
 * WebGPU RAL 后端（MVP stub）
 * Phase 3 目标：接口占位 + 基本探测
 * Phase 9 完善：完整 WGSL shader 管线
 */

import type {
  RendererAbstraction, RalInitOptions, RalBackendName,
  RawStrokePoint, StrokeStyle, StrokeHandle, Frame,
  TextureHandle, TileHandle, SmoothStrokeSegment,
} from '../types.js';

export class WebGPURenderer implements RendererAbstraction {
  readonly name: RalBackendName = 'webgpu';
  readonly version = '0.1.0-stub';
  readonly isSupported = typeof navigator !== 'undefined' && !!navigator.gpu;

  width = 0;
  height = 0;

  private adapter: GPUAdapter | null = null;
  private device: GPUDevice | null = null;
  private canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  private textureFormat: GPUTextureFormat = 'bgra8unorm';

  async init(canvas: HTMLCanvasElement | OffscreenCanvas, opts: RalInitOptions = {}): Promise<void> {
    if (!navigator.gpu) throw new Error('WebGPU not available');

    this.canvas = canvas;
    this.width = canvas.width;
    this.height = canvas.height;

    this.adapter = await navigator.gpu.requestAdapter();
    if (!this.adapter) throw new Error('No GPU adapter found');

    const requiredFeatures = [] as GPUFeatureName[];
    const requiredLimits = {} as Record<string, number>;

    this.device = await this.adapter.requestDevice({ requiredFeatures, requiredLimits });
    this.textureFormat = navigator.gpu.getPreferredCanvasFormat?.() ?? 'bgra8unorm';
  }

  resize(w: number, h: number): void { this.width = w; this.height = h; }

  async createStrokeHandle(points: RawStrokePoint[]): Promise<StrokeHandle> {
    const id = `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const smooth: SmoothStrokeSegment[] = points.map((p) => ({
      x: p.x, y: p.y, width: 2, color: [1, 1, 1, 1],
    }));
    return {
      id, pointCount: points.length,
      boundingBox: { x: 0, y: 0, w: 0, h: 0 },
      isDirty: false, release: () => {},
    };
  }

  smoothStroke(points: RawStrokePoint[]): SmoothStrokeSegment[] {
    return points.map((p) => ({ x: p.x, y: p.y, width: 2, color: [1, 1, 1, 1] }));
  }

  async drawStroke(_handle: StrokeHandle, _style: StrokeStyle): Promise<void> { /* stub */ }
  async uploadTexture(data: ArrayBuffer | HTMLCanvasElement | ImageBitmap, w: number, h: number): Promise<TextureHandle> {
    return { id: `tex_${Date.now()}`, width: w, height: h, format: 'rgba8', bytesPerPixel: 4, data };
  }
  async createTile(x: number, y: number, size = 256): Promise<TileHandle> {
    return { id: `tile_${x}_${y}`, x, y, size, version: 0, lastUsed: Date.now() };
  }

  beginFrame(): void { /* stub */ }
  async executeFrame(_frame: Frame): Promise<void> { /* stub */ }
  async flush(): Promise<void> { /* stub */ }
  async readPixels(_x: number, _y: number, _w: number, _h: number): Promise<Uint8ClampedArray> {
    return new Uint8ClampedArray(0);
  }

  async release(): Promise<void> {
    this.device = null; this.adapter = null; this.canvas = null;
  }
  onError(_cb: (err: Error) => void): void { /* stub */ }
}
