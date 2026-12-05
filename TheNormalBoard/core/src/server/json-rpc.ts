/**
 * JSON-RPC 2.0 协议实现 — WebSocket 主通道 + HTTP POST 兜底
 * 设计来源：05-计算服务 §4
 *
 * 消息格式：
 *   Request:    { jsonrpc: "2.0", id, method, params? }
 *   Response:   { jsonrpc: "2.0", id, result? | error? }
 *   Notification: { jsonrpc: "2.0", method, params? }  // 无 id，不回复
 */

import type { FastifyInstance } from 'fastify';
import { createLogger } from '../log/logger.js';
import {
  JSONRPC_INVALID_REQUEST,
  JSONRPC_PARSE_ERROR,
  JSONRPC_METHOD_NOT_FOUND,
  JSONRPC_INVALID_PARAMS,
  JSONRPC_INTERNAL_ERROR,
  type ErrorCodeRegistry,
  type TNBError,
} from '../errors/codes.js';

const logger = createLogger('jsonrpc');

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export type JsonRpcHandler = (
  params: unknown,
  request: JsonRpcRequest,
) => Promise<unknown> | unknown;

export interface JsonRpcOptions {
  errorCodes: ErrorCodeRegistry;
  handlers?: Map<string, JsonRpcHandler>;
}

export class JsonRpcServer {
  private handlers = new Map<string, JsonRpcHandler>();
  private errorCodes: ErrorCodeRegistry;

  constructor(opts: JsonRpcOptions) {
    this.errorCodes = opts.errorCodes;
    opts.handlers?.forEach((handler, method) => {
      this.register(method, handler);
    });
  }

  register(method: string, handler: JsonRpcHandler): void {
    if (this.handlers.has(method)) {
      logger.warn(`Overwriting existing JSON-RPC handler for method "${method}"`);
    }
    this.handlers.set(method, handler);
  }

  has(method: string): boolean {
    return this.handlers.has(method);
  }

  /** 处理请求字符串（可能是批量） */
  async handle(input: string): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(input);
    } catch {
      return {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: JSONRPC_PARSE_ERROR.code,
          message: JSONRPC_PARSE_ERROR.message,
        },
      };
    }

    // 批量请求
    if (Array.isArray(parsed)) {
      if (parsed.length === 0) {
        return {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: JSONRPC_INVALID_REQUEST.code,
            message: JSONRPC_INVALID_REQUEST.message,
          },
        };
      }
      const results = await Promise.all(parsed.map((r) => this.handleSingle(r)));
      return results.filter((r) => r !== null) as JsonRpcResponse[];
    }

    return this.handleSingle(parsed as JsonRpcRequest);
  }

  private async handleSingle(input: unknown): Promise<JsonRpcResponse | null> {
    // 基本结构校验
    if (
      typeof input !== 'object' ||
      input === null ||
      !('jsonrpc' in (input as object)) ||
      (input as JsonRpcRequest).jsonrpc !== '2.0' ||
      typeof (input as JsonRpcRequest).method !== 'string'
    ) {
      return {
        jsonrpc: '2.0',
        id: (input as JsonRpcRequest)?.id ?? null,
        error: {
          code: JSONRPC_INVALID_REQUEST.code,
          message: JSONRPC_INVALID_REQUEST.message,
        },
      };
    }

    const req = input as JsonRpcRequest;
    const isNotification = req.id === undefined;

    // 查找 handler
    const handler = this.handlers.get(req.method);
    if (!handler) {
      if (isNotification) return null; // 通知不回复
      return {
        jsonrpc: '2.0',
        id: req.id!,
        error: {
          code: JSONRPC_METHOD_NOT_FOUND.code,
          message: JSONRPC_METHOD_NOT_FOUND.message,
        },
      };
    }

    try {
      const result = await handler(req.params, req);
      if (isNotification) return null;
      return {
        jsonrpc: '2.0',
        id: req.id!,
        result,
      };
    } catch (err) {
      // 通知也可能有错误，但标准允许忽略
      if (isNotification) {
        logger.warn(`Notification handler error for "${req.method}": ${err}`);
        return null;
      }

      if ((err as TNBError).errorCode) {
        const e = err as TNBError;
        return {
          jsonrpc: '2.0',
          id: req.id!,
          error: {
            code: e.errorCode.code,
            message: e.message,
            data: e.details,
          },
        };
      }

      const msg = err instanceof Error ? err.message : String(err);
      logger.error(`JSON-RPC handler error [${req.method}]: ${msg}`);
      return {
        jsonrpc: '2.0',
        id: req.id!,
        error: {
          code: JSONRPC_INTERNAL_ERROR.code,
          message: msg || JSONRPC_INTERNAL_ERROR.message,
        },
      };
    }
  }
}

/** 挂载到 Fastify — HTTP POST 兜底端点 /v1/rpc */
export function mountJsonRpc(
  app: FastifyInstance,
  rpc: JsonRpcServer,
  opts: { requireAuth: boolean },
): void {
  app.post('/v1/rpc', async (request, reply) => {
    if (opts.requireAuth && !(request as unknown as { authPassed?: boolean }).authPassed) {
      reply.code(403).send({ error: 'Unauthorized' });
      return;
    }

    const body = request.body;
    if (!body) {
      reply.code(400).send({ error: 'Empty body' });
      return;
    }

    let input: string;
    if (typeof body === 'string') {
      input = body;
    } else {
      input = JSON.stringify(body);
    }

    const result = await rpc.handle(input);
    if (result === null) {
      reply.code(204).send();
      return;
    }
    reply.code(200).send(result);
  });
}
