/**
 * WebGPU 类型最小声明（W3C WebGPU API 子集）
 * TS 5.x 内置 lib.dom 可能没有完整 WebGPU
 */

declare global {
  interface Navigator {
    readonly gpu?: GPU;
  }

  interface GPU {
    requestAdapter(): Promise<GPUAdapter | null>;
    getPreferredCanvasFormat?(): GPUTextureFormat;
  }

  interface GPUAdapter {
    readonly info?: GPUAdapterInfo;
    requestDevice(params?: GPUDeviceDescriptor): Promise<GPUDevice>;
  }

  interface GPUAdapterInfo {
    readonly maxTextureDimension2D?: number;
    readonly maxColorAttachments?: number;
  }

  interface GPUDevice {
    readonly queue: GPUQueue;
    destroy(): void;
  }

  interface GPUQueue {
    submit(commands: GPUCommandBuffer[]): void;
  }

  type GPUTextureFormat =
    | 'bgra8unorm' | 'rgba8unorm' | 'rgba8unorm-srgb'
    | 'r8unorm' | 'rg8unorm';

  type GPUFeatureName =
    | 'texture-compression-bc' | 'texture-compression-astc'
    | 'timestamp-query' | 'shader-f16';

  interface GPUDeviceDescriptor {
    requiredFeatures?: GPUFeatureName[];
    requiredLimits?: Record<string, number>;
  }
}

export {};
