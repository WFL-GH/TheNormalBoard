/**
 * 统一错误码 — HTTP + JSON-RPC
 * 设计来源：05-计算服务 §4.2
 *
 * JSON-RPC 2.0 标准错误码：-32700/-32600/-32601/-32602/-32603
 * 自定义扩展码：-32001 ~ -32099（Core Service 范围）
 */

export interface ErrorCode {
  code: number;
  message: string;
  httpStatus: number;
  retryable: boolean;
}

export interface ErrorCodeRegistry {
  get(code: number): ErrorCode;
  all(): ErrorCode[];
}

// ===== JSON-RPC 2.0 标准 =====
export const JSONRPC_PARSE_ERROR: ErrorCode = {
  code: -32700,
  message: 'Parse error',
  httpStatus: 400,
  retryable: false,
};

export const JSONRPC_INVALID_REQUEST: ErrorCode = {
  code: -32600,
  message: 'Invalid Request',
  httpStatus: 400,
  retryable: false,
};

export const JSONRPC_METHOD_NOT_FOUND: ErrorCode = {
  code: -32601,
  message: 'Method not found',
  httpStatus: 404,
  retryable: false,
};

export const JSONRPC_INVALID_PARAMS: ErrorCode = {
  code: -32602,
  message: 'Invalid params',
  httpStatus: 400,
  retryable: false,
};

export const JSONRPC_INTERNAL_ERROR: ErrorCode = {
  code: -32603,
  message: 'Internal error',
  httpStatus: 500,
  retryable: true,
};

// ===== Core Service 自定义扩展码 (-32001 ~ -32099) =====
export const AUTH_INVALID_TOKEN: ErrorCode = {
  code: -32001,
  message: 'Invalid or missing auth token',
  httpStatus: 403,
  retryable: false,
};

export const AUTH_TOKEN_EXPIRED: ErrorCode = {
  code: -32002,
  message: 'Auth token expired — Core Service restart required',
  httpStatus: 403,
  retryable: false,
};

export const PERMISSION_DENIED: ErrorCode = {
  code: -32003,
  message: 'Permission denied',
  httpStatus: 403,
  retryable: false,
};

export const INSTANCE_CONFLICT: ErrorCode = {
  code: -32004,
  message: 'Another Core Service instance is running',
  httpStatus: 409,
  retryable: false,
};

export const QUEUE_FULL: ErrorCode = {
  code: -32005,
  message: 'Task queue full — backpressure triggered',
  httpStatus: 429,
  retryable: true,
};

export const TASK_NOT_FOUND: ErrorCode = {
  code: -32006,
  message: 'Task not found',
  httpStatus: 404,
  retryable: false,
};

export const TASK_CANCELLED: ErrorCode = {
  code: -32007,
  message: 'Task cancelled by user',
  httpStatus: 409,
  retryable: false,
};

export const HOST_UNAVAILABLE: ErrorCode = {
  code: -32008,
  message: 'Requested host unavailable',
  httpStatus: 503,
  retryable: true,
};

export const WORKER_CRASHED: ErrorCode = {
  code: -32009,
  message: 'Worker process crashed and could not be restarted',
  httpStatus: 500,
  retryable: true,
};

export const CONFIG_VALIDATION_FAILED: ErrorCode = {
  code: -32010,
  message: 'Config validation failed',
  httpStatus: 400,
  retryable: false,
};

export const DOC_NOT_FOUND: ErrorCode = {
  code: -32011,
  message: 'Document not found',
  httpStatus: 404,
  retryable: false,
};

export const DOC_CORRUPT: ErrorCode = {
  code: -32012,
  message: 'Document data corrupt',
  httpStatus: 422,
  retryable: false,
};

export const GIT_REPO_BOUND: ErrorCode = {
  code: -32013,
  message: 'Git repository already bound — unbind first',
  httpStatus: 409,
  retryable: false,
};

export const GIT_AUTH_FAILED: ErrorCode = {
  code: -32014,
  message: 'Git authentication failed',
  httpStatus: 401,
  retryable: false,
};

export const PLUGIN_INVALID_MANIFEST: ErrorCode = {
  code: -32015,
  message: 'Plugin manifest validation failed',
  httpStatus: 422,
  retryable: false,
};

export const PLUGIN_INCOMPATIBLE_HOST: ErrorCode = {
  code: -32016,
  message: 'Plugin incompatible with current host',
  httpStatus: 409,
  retryable: false,
};

/** 构建错误码注册表 */
export function createErrorCodeRegistry(): ErrorCodeRegistry {
  const codes: ErrorCode[] = [
    JSONRPC_PARSE_ERROR,
    JSONRPC_INVALID_REQUEST,
    JSONRPC_METHOD_NOT_FOUND,
    JSONRPC_INVALID_PARAMS,
    JSONRPC_INTERNAL_ERROR,
    AUTH_INVALID_TOKEN,
    AUTH_TOKEN_EXPIRED,
    PERMISSION_DENIED,
    INSTANCE_CONFLICT,
    QUEUE_FULL,
    TASK_NOT_FOUND,
    TASK_CANCELLED,
    HOST_UNAVAILABLE,
    WORKER_CRASHED,
    CONFIG_VALIDATION_FAILED,
    DOC_NOT_FOUND,
    DOC_CORRUPT,
    GIT_REPO_BOUND,
    GIT_AUTH_FAILED,
    PLUGIN_INVALID_MANIFEST,
    PLUGIN_INCOMPATIBLE_HOST,
  ];

  const map = new Map<number, ErrorCode>();
  for (const c of codes) map.set(c.code, c);

  return {
    get(code) {
      return map.get(code) ?? JSONRPC_INTERNAL_ERROR;
    },
    all() {
      return codes;
    },
  };
}

/** 标准异常类（Fastify handler 使用） */
export class TNBError extends Error {
  constructor(
    public readonly errorCode: ErrorCode,
    message?: string,
    public readonly details?: unknown,
  ) {
    super(message ?? errorCode.message);
    this.name = 'TNBError';
  }

  toJSON() {
    return {
      error: {
        code: this.errorCode.code,
        message: this.message,
        data: this.details,
      },
    };
  }
}
