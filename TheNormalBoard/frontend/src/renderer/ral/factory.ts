/**
 * RAL 工厂 — 探测 + 创建实例
 * 设计来源：04-渲染引擎 §2-4
 *
 * 后端选择优先级：
 *   WebGPU → WebGL2 → Canvas2D（兜底，永不失败）
 *
 * 降级条件：
 *   - WebGPU: !('gpu' in navigator) || 设备不支持
 *   - WebGL2: canvas.getContext('webgl2') === null
 *   - Canvas2D: 永远可用（HTMLCanvasElement.getContext('2d')）
 */

import type {
  RalBackendName,
  RalBackendCapability,
  RendererAbstraction,
  RalFactory,
} from './types.js';

// 后端实现 import（lazy，探测到才加载）
type BackendCtor = () => Promise<RendererAbstraction>;

interface BackendEntry {
  name: RalBackendName;
  priority: number;
  ctor: BackendCtor;
  detect: () => Promise<RalBackendCapability>;
}

const backends: BackendEntry[] = [
  {
    name: 'webgpu',
    priority: 1,
    ctor: async () => {
      const { WebGPURenderer } = await import('./webgpu/renderer.js');
      return new WebGPURenderer();
    },
    detect: async () => {
      const gpu = globalThis.navigator?.gpu;
      if (!gpu) {
        return { name: 'webgpu', available: false, quality: 0, reason: 'navigator.gpu 不存在' };
      }
      try {
        const adapter = await gpu.requestAdapter();
        if (!adapter) {
          return { name: 'webgpu', available: false, quality: 0, reason: 'adapter not found' };
        }
        const info = adapter.info ?? {};
        return {
          name: 'webgpu',
          available: true,
          quality: 98, // 最强
          maxTextureSize: info.maxTextureDimension2D ?? 16384,
          maxColorAttachments: info.maxColorAttachments ?? 8,
        };
      } catch (err) {
        return { name: 'webgpu', available: false, quality: 0, reason: String(err) };
      }
    },
  },
  {
    name: 'webgl2',
    priority: 2,
    ctor: async () => {
      const { WebGL2Renderer } = await import('./webgl2/renderer.js');
      return new WebGL2Renderer();
    },
    detect: async () => {
      try {
        // 用 OffscreenCanvas 探测（worker / 主线程都可用）
        const canvas = typeof OffscreenCanvas !== 'undefined'
          ? new OffscreenCanvas(1, 1)
          : document.createElement('canvas');
        const gl = canvas.getContext('webgl2', { antialias: true });
        if (!gl) {
          return { name: 'webgl2', available: false, quality: 0, reason: 'webgl2 context failed' };
        }
        return {
          name: 'webgl2',
          available: true,
          quality: 85, // 主力后端
          maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
          maxColorAttachments: gl.getParameter(gl.MAX_COLOR_ATTACHMENTS),
        };
      } catch (err) {
        return { name: 'webgl2', available: false, quality: 0, reason: String(err) };
      }
    },
  },
  {
    name: 'canvas2d',
    priority: 3,
    ctor: async () => {
      const { Canvas2DRenderer } = await import('./canvas2d/renderer.js');
      return new Canvas2DRenderer();
    },
    detect: async () => {
      // 兜底 — 永远可用
      return { name: 'canvas2d', available: true, quality: 55, reason: 'fallback' };
    },
  },
];

export function createRalFactory(): RalFactory {
  return {
    async detectBest(): Promise<RalBackendCapability> {
      const caps = await this.listCapabilities();
      const available = caps.filter((c) => c.available);
      if (available.length === 0) {
        // canvas2d 永远可用，这不应发生
        return caps.find((c) => c.name === 'canvas2d')!;
      }
      return available.sort((a, b) => b.quality - a.quality)[0];
    },

    async create(backend: RalBackendName): Promise<RendererAbstraction> {
      const entry = backends.find((b) => b.name === backend);
      if (!entry) throw new Error(`Unknown RAL backend: ${backend}`);
      const cap = await entry.detect();
      if (!cap.available) {
        throw new Error(`RAL backend "${backend}" not available: ${cap.reason}`);
      }
      return entry.ctor();
    },

    async listCapabilities(): Promise<RalBackendCapability[]> {
      return Promise.all(backends.map((b) => b.detect()));
    },
  };
}

/** 便捷函数：探测 + 创建最优后端 */
export async function createOptimalRal(): Promise<{ ral: RendererAbstraction; capability: RalBackendCapability }> {
  const factory = createRalFactory();
  const cap = await factory.detectBest();
  const ral = await factory.create(cap.name);
  return { ral, capability: cap };
}
