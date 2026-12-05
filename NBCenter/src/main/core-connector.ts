/**
 * Core Service 连接器 — NBCenter <-> Core Service
 * 设计来源：02-NBCenter §4 / 总设计 §7
 *
 * 功能：
 *  - HTTP REST 调用（健康检查、配置读写、启动白板）
 *  - WebSocket 事件订阅（core.status / task.progress / host.switching）
 *  - 自动重连（30s 心跳 + 指数退避）
 */

import { WebSocket } from 'ws';
import { EventEmitter } from 'node:events';
import { createLogger } from './logger.js';

const logger = createLogger('nbcenter/core-connector');

export interface CoreConnectorEvents {
  'core.status': { status: 'ok' | 'down' | 'syncing' | 'warning' };
  'task.progress': { taskId: string; priority: string; progress: number; message: string };
  'metrics.update': { [key: string]: unknown };
  'host.switching': { target: string };
  'host.ready': { host: string };
  'plugin.downgraded': { pluginId: string; reason: string };
}

export class CoreConnector extends EventEmitter {
  public connected = false;
  public host: string;
  public port: number;
  private token: string;
  private ws: WebSocket | null = null;
  private reconnectDelay = 1000;
  private maxReconnectDelay = 30000;
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(host: string, port: number, token: string) {
    super();
    this.host = host;
    this.port = port;
    this.token = token;
  }

  /** HTTP 健康检查 */
  async healthCheck(): Promise<boolean> {
    try {
      const res = await fetch(`http://${this.host}:${this.port}/v1/health`, {
        headers: { 'X-NBC-Token': this.token },
      });
      if (res.ok) {
        this.connected = true;
        return true;
      }
      return false;
    } catch {
      this.connected = false;
      return false;
    }
  }

  /** 启动 WebSocket 事件通道 */
  connect(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return;

    const url = `ws://${this.host}:${this.port}/ws/events?token=${this.token}`;
    logger.info(`Connecting WS to ${url.replace(this.token, '****')}`);

    try {
      this.ws = new WebSocket(url);
    } catch (err) {
      logger.error(`WS connect failed: ${err instanceof Error ? err.message : err}`);
      this.scheduleReconnect();
      return;
    }

    this.ws.on('open', () => {
      logger.info('WebSocket connected');
      this.connected = true;
      this.reconnectDelay = 1000;
      this.startHeartbeat();
      this.emit('core.status', { status: 'ok' });
    });

    this.ws.on('message', (raw) => {
      try {
        const data = JSON.parse(raw.toString());
        if (data.event) {
          this.emit(data.event, data.data ?? {});
        }
      } catch (err) {
        logger.debug(`WS parse error: ${err}`);
      }
    });

    this.ws.on('close', (code, reason) => {
      logger.warn(`WS closed: code=${code} reason=${reason.toString()}`);
      this.connected = false;
      this.stopHeartbeat();
      this.emit('core.status', { status: 'down' });
      this.scheduleReconnect();
    });

    this.ws.on('error', (err) => {
      logger.error(`WS error: ${err.message}`);
      this.connected = false;
    });
  }

  /** 调用 Core Service /v1/shutdown */
  async shutdown(): Promise<void> {
    try {
      await fetch(`http://${this.host}:${this.port}/v1/shutdown`, {
        method: 'POST',
        headers: { 'X-NBC-Token': this.token },
      });
      logger.info('Shutdown request sent');
    } catch {
      // 忽略 — Core 可能已经退出
    }
  }

  /** 关闭连接（不触发重连） */
  close(): void {
    this.stopHeartbeat();
    if (this.ws) {
      this.ws.removeAllListeners();
      try { this.ws.close(); } catch { /* ignore */ }
      this.ws = null;
    }
    this.connected = false;
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(async () => {
      const ok = await this.healthCheck();
      if (!ok) {
        logger.warn('Heartbeat failed — triggering reconnect');
        this.emit('core.status', { status: 'down' });
      }
    }, 30000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxReconnectDelay);
    logger.info(`Reconnecting in ${delay}ms... (backoff)`);
    setTimeout(() => this.connect(), delay);
  }
}

/** 创建并连接 CoreConnector */
export async function createCoreConnector(
  host: string,
  port: number,
  token: string,
): Promise<CoreConnector> {
  const connector = new CoreConnector(host, port, token);
  const ok = await connector.healthCheck();
  if (ok) {
    connector.connect();
  }
  return connector;
}
