/**
 * RAL 公共类型 — 渲染器抽象层所有后端共享的接口定义
 * 设计来源：04-渲染引擎 §2-4
 *
 * 架构：
 *   ┌────────────────────────────────────────────────────┐
 *   │  RendererAbstraction (统一接口)                      │
 *   │  ├── createStrokeHandle()   笔迹句柄                │
 *   │  ├── createFrame()          帧命令                  │
 *   │  ├── uploadTexture()        资源上传                │
 *   │  └── flush()                提交渲染               │
 *   ├────────────┬──────────────┬─────────────────────────┤
 *   │ WebGPU     │ WebGL2       │ Canvas2D (兜底)         │
 *   │ (优先)     │ (主力)       │                         │
 *   └────────────┴──────────────┴─────────────────────────┘
 */

// =============== 后端标识 ===============

export type RalBackendName = 'webgpu' | 'webgl2' | 'canvas2d';

/** 后端探测结果 */
export interface RalBackendCapability {
  name: RalBackendName;
  available: boolean;
  quality: number; // 0-100 分（越高越好）
  reason?: string; // 不可用时的原因
  maxTextureSize?: number;
  maxColorAttachments?: number;
}

// =============== 笔迹 ===============

/** 原始笔迹点（采集层输出） */
export interface RawStrokePoint {
  x: number;
  y: number;
  timestamp: number; // ms
  pressure: number;   // 0-1
  tiltX?: number;
  tiltY?: number;
  penType?: 'pen' | 'eraser' | 'mouse';
}

/** 平滑后的笔迹段（插值结果） */
export interface SmoothStrokeSegment {
  x: number;
  y: number;
  width: number;
  color: [number, number, number, number]; // RGBA 0-1
}

/** 笔迹句柄 — 后端渲染管线持有 */
export interface StrokeHandle {
  id: string;
  pointCount: number;
  boundingBox: { x: number; y: number; w: number; h: number };
  isDirty: boolean;
  release(): void;
}

/** 笔迹样式 */
export interface StrokeStyle {
  color: string;        // CSS color 或 rgba()
  width: number;        // 像素
  widthVariance: number; // 0-1，压力影响宽度的程度
  smoothing: number;    // 0-1，平滑强度
  caps: 'butt' | 'round' | 'square';
  joins: 'miter' | 'round' | 'bevel';
  opacity: number;      // 0-1
  texturePattern?: string; // 未来扩展
}

// =============== 帧与渲染命令 ===============

export type FrameCommand =
  | { type: 'clear'; color?: [number, number, number, number] }
  | { type: 'draw-stroke'; strokeId: string; style?: StrokeStyle }
  | { type: 'draw-rect'; x: number; y: number; w: number; h: number; color: string; strokeWidth?: number }
  | { type: 'draw-text'; text: string; x: number; y: number; font: string; color: string }
  | { type: 'draw-image'; textureId: string; x: number; y: number; w: number; h: number; opacity?: number }
  | { type: 'copy-tile'; fromTileId: string; toX: number; toY: number }
  | { type: 'draw-to-tile'; tileId: string; commands: FrameCommand[] };

/** 帧对象 */
export interface Frame {
  commands: FrameCommand[];
  dirtyRect?: { x: number; y: number; w: number; h: number };
  backendHint?: RalBackendName;
}

// =============== 纹理与瓦片 ===============

export interface TextureHandle {
  id: string;
  width: number;
  height: number;
  format: 'rgba8' | 'rg8' | 'r8';
  bytesPerPixel: number;
  data?: ArrayBuffer | ImageBitmap | HTMLCanvasElement;
}

export interface TileHandle {
  id: string;
  x: number;
  y: number;
  size: number;
  /** 瓦片当前版本号（脏时 +1） */
  version: number;
  /** 瓦片最后一次使用时间戳（LRU） */
  lastUsed: number;
}

/** 默认瓦片大小 */
export const TILE_SIZE = 256;

// =============== RAL 接口 ===============

export interface RendererAbstraction {
  readonly name: RalBackendName;
  readonly version: string;
  readonly isSupported: boolean;

  /** 画布尺寸 */
  width: number;
  height: number;

  // —— 初始化 ——
  init(canvas: HTMLCanvasElement | OffscreenCanvas, opts?: RalInitOptions): Promise<void>;
  resize(w: number, h: number): void;

  // —— 笔迹 ——
  createStrokeHandle(points: RawStrokePoint[]): Promise<StrokeHandle>;
  smoothStroke(points: RawStrokePoint[]): SmoothStrokeSegment[];
  drawStroke(handle: StrokeHandle, style: StrokeStyle): Promise<void>;

  // —— 资源 ——
  uploadTexture(data: ArrayBuffer | HTMLCanvasElement | ImageBitmap, w: number, h: number): Promise<TextureHandle>;
  createTile(x: number, y: number, size?: number): Promise<TileHandle>;

  // —— 帧控制 ——
  beginFrame(): void;
  executeFrame(frame: Frame): Promise<void>;
  flush(): Promise<void>;
  readPixels(x: number, y: number, w: number, h: number): Promise<Uint8ClampedArray>;

  // —— 生命周期 ——
  release(): Promise<void>;
  onError(cb: (err: Error) => void): void;
}

export interface RalInitOptions {
  /** 是否开启抗锯齿（默认 true） */
  antialias?: boolean;
  /** 是否开启 alpha 背景（默认 true） */
  alpha?: boolean;
  /** 瓦片大小覆盖（默认 256） */
  tileSize?: number;
  /** 最大同时持有瓦片数（默认 64，LRU 淘汰） */
  maxTiles?: number;
  /** 调试日志 */
  debug?: boolean;
}

// =============== 工厂 ===============

export interface RalFactory {
  /** 探测最优后端（自动降级） */
  detectBest(): Promise<RalBackendCapability>;
  /** 创建指定后端的 RAL 实例 */
  create(backend: RalBackendName): Promise<RendererAbstraction>;
  /** 列出所有可用后端 */
  listCapabilities(): Promise<RalBackendCapability[]>;
}
