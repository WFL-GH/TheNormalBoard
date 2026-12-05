/**
 * 五级渲染调度器 R0-R4
 * 设计来源：04-渲染引擎 §5
 *
 * 优先级从高到低：
 *   R0 交互层      — 实时笔迹 + pointer 事件  帧预算 8ms / 60fps
 *   R1 活动内容层  — 正在编辑的对象           帧预算 16ms
 *   R2 瓦片缓存层  — 静态内容分块缓存          帧预算 4ms（每 4 帧跑一次）
 *   R3 静态背景层  — 背景/水印/参考线          帧预算 0ms（只在 dirty 时）
 *   R4 后台同步层  — 不显示但需更新的计算       完全让路（有 R0-R1 时暂停）
 *
 * 调度策略：
 *   - requestAnimationFrame 驱动
 *   - 每帧先跑 R0 → R1 → R2（如果预算剩）
 *   - R3/R4 按需触发（dirty flag / 空闲时）
 *   - 让路：R4 在 R0-R1 活跃时 yield
 */

export type RenderLevel = 'R0' | 'R1' | 'R2' | 'R3' | 'R4';

export interface LevelFrameBudget {
  /** 允许占用每帧的最大时间（ms） */
  maxMsPerFrame: number;
  /** 刷新频率（每 N 帧跑 1 次，1 = 每帧） */
  everyNFrames: number;
  /** 让路时的降级行为 */
  yieldBehavior: 'skip' | 'defer' | 'partial';
}

/** 五级预算表 */
export const LEVEL_BUDGETS: Record<RenderLevel, LevelFrameBudget> = {
  R0: { maxMsPerFrame: 8,  everyNFrames: 1, yieldBehavior: 'skip' },
  R1: { maxMsPerFrame: 16, everyNFrames: 1, yieldBehavior: 'skip' },
  R2: { maxMsPerFrame: 4,  everyNFrames: 4, yieldBehavior: 'defer' },
  R3: { maxMsPerFrame: 0,  everyNFrames: 0, yieldBehavior: 'skip' }, // 只 dirty 时
  R4: { maxMsPerFrame: 0,  everyNFrames: 0, yieldBehavior: 'skip' }, // 完全让路
};

export interface LevelHandler {
  level: RenderLevel;
  /** 执行一次渲染/计算，返回用时 ms */
  tick: () => Promise<number> | number;
  /** 标记 dirty（R3/R4 用） */
  dirty?: () => void;
  /** 是否 dirty（R3/R4 用） */
  isDirty?: () => boolean;
}

export interface SchedulerStats {
  totalFrames: number;
  levelTime: Record<RenderLevel, number>; // ms 累计
  levelFrames: Record<RenderLevel, number>; // 跑过的帧数
  fps: number;
  droppedFrames: number;
}

export class RenderScheduler {
  private handlers = new Map<RenderLevel, LevelHandler>();
  private rafId: number | null = null;
  private frameCount = 0;
  private lastFrameTs = 0;
  private running = false;

  // 统计
  private levelTime: Record<RenderLevel, number> = { R0: 0, R1: 0, R2: 0, R3: 0, R4: 0 };
  private levelFrames: Record<RenderLevel, number> = { R0: 0, R1: 0, R2: 0, R3: 0, R4: 0 };
  private droppedFrames = 0;
  private lastFpsReport = 0;
  private fps = 0;

  /** R0/R1 是否活跃（R4 让路条件） */
  private interactiveActive = false;

  register(handler: LevelHandler): void {
    this.handlers.set(handler.level, handler);
  }

  /** 设置交互层活跃状态（R0 笔迹中） */
  setInteractiveActive(active: boolean): void {
    this.interactiveActive = active;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrameTs = performance.now();
    this.lastFpsReport = performance.now();
    this.loop();
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  getStats(): SchedulerStats {
    return {
      totalFrames: this.frameCount,
      levelTime: { ...this.levelTime },
      levelFrames: { ...this.levelFrames },
      fps: this.fps,
      droppedFrames: this.droppedFrames,
    };
  }

  /** 主调度循环 */
  private loop = (): void => {
    if (!this.running) return;

    this.rafId = requestAnimationFrame(this.loop);
    this.frameCount++;

    // FPS 计算（每秒一次）
    const now = performance.now();
    if (now - this.lastFpsReport >= 1000) {
      this.fps = Math.round((this.frameCount - (this.lastFrameTs ? 0 : this.frameCount)));
      this.lastFrameTs = now;
      this.frameCount = 0;
      // 重置帧率
    }

    this.lastFrameTs = now;
    const frameStart = performance.now();
    const frameBudgetMs = 16.67; // 60fps 目标

    // R0 交互层（永远跑，最高优先级）
    this.runLevel('R0', frameStart, frameBudgetMs);

    // R1 活动内容层
    this.runLevel('R1', frameStart, frameBudgetMs);

    // R2 瓦片缓存层（每 4 帧跑一次）
    if (this.frameCount % LEVEL_BUDGETS.R2.everyNFrames === 0) {
      this.runLevel('R2', frameStart, frameBudgetMs);
    }

    // R3 静态背景层（只在 dirty 时）
    const r3 = this.handlers.get('R3');
    if (r3?.isDirty?.()) {
      this.runLevel('R3', frameStart, frameBudgetMs);
    }

    // R4 后台同步层（完全让路，R0/R1 活跃时跳过）
    if (!this.interactiveActive) {
      const r4 = this.handlers.get('R4');
      if (r4?.isDirty?.()) {
        this.runLevel('R4', frameStart, frameBudgetMs);
      }
    }

    // 超预算统计
    const frameMs = performance.now() - frameStart;
    if (frameMs > frameBudgetMs) {
      this.droppedFrames++;
    }
  };

  private runLevel(level: RenderLevel, frameStart: number, frameBudgetMs: number): void {
    const handler = this.handlers.get(level);
    if (!handler) return;

    const budget = LEVEL_BUDGETS[level];
    const elapsedInFrame = performance.now() - frameStart;

    // 预算检查
    if (elapsedInFrame + budget.maxMsPerFrame > frameBudgetMs) {
      if (budget.yieldBehavior === 'skip') {
        // 跳过本层
        return;
      }
      if (budget.yieldBehavior === 'defer') {
        // 延后 — 下一帧再说
        return;
      }
      // partial — 继续（放弃预算）
    }

    const t0 = performance.now();
    try {
      const result = handler.tick();
      if (result && typeof (result as Promise<number>).then === 'function') {
        // Phase 9 支持异步，这里 fire-and-forget 不阻塞主循环
        (result as Promise<number>).catch(() => {});
      }
    } catch (err) {
      console.warn(`[Scheduler] ${level} tick error: ${err instanceof Error ? err.message : err}`);
    }
    const dt = performance.now() - t0;
    this.levelTime[level] += dt;
    this.levelFrames[level]++;
  }
}
