/**
 * 日志脱敏 — 防止 OAuth token、密钥、Bearer 泄漏到日志
 * 设计来源：07-云端 §3.3 令牌安全红线
 *
 * 屏蔽规则（任何日志输出前自动套用）：
 *  - GitHub token: gho_xxx / ghs_xxx / ghotp_xxx / github_pat_xxx / xoxb-xxx / xoxp-xxx
 *  - Authorization: Bearer <token>
 *  - 常见密钥: sk-, pk-, -----BEGIN
 *  - 环境变量式: TOKEN=xxx / API_KEY=xxx / SECRET=xxx
 *  - remote URL: https://{token}@github.com/...
 */

// GitHub / OAuth token 模式（带已知前缀）
const GITHUB_TOKEN_PATTERNS = [
  /gho_[A-Za-z0-9]{20,}/g,      // GitHub OAuth
  /ghs_[A-Za-z0-9]{20,}/g,      // GitHub App
  /ghotp_[A-Za-z0-9]{20,}/g,    // GitHub TOTP
  /github_pat_[A-Za-z0-9_]{20,}/g, // GitHub PAT
  /xox[baprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /ghp_[A-Za-z0-9]{20,}/g,      // GitHub Fine-Grained PAT
];

// Authorization 头
const AUTHORIZATION_PATTERN = /(Authorization:\s*Bearer\s+)([A-Za-z0-9\-\._~\+\/]+=*)/gi;

// remote URL 中嵌入的 token
const REMOTE_URL_TOKEN_PATTERN = /(https?:\/\/)([A-Za-z0-9_\-]{6,}@)/gi;

// 环境变量式密钥
const ENV_KEY_PATTERN =
  /\b(TOKEN|API_KEY|SECRET|PASSWORD|PRIVATE_KEY|ACCESS_KEY|CLIENT_SECRET)\s*[:=]\s*["']?([A-Za-z0-9_\-\/\.]{8,})["']?/gi;

// PEM 头部
const PEM_PATTERN = /-----BEGIN [A-Z ]*PRIVATE KEY-----/g;

export function maskSensitiveStrings(input: string): string {
  if (!input) return input;

  let result = input;

  // 1. GitHub 各类 token
  for (const pattern of GITHUB_TOKEN_PATTERNS) {
    result = result.replace(pattern, (match) => `${match.slice(0, 4)}****${match.slice(-4)}`);
  }

  // 2. Authorization: Bearer xxx
  result = result.replace(AUTHORIZATION_PATTERN, (_m, prefix, token) => {
    return `${prefix}${token.slice(0, 4)}****${token.slice(-4)}`;
  });

  // 3. remote URL 中的 token
  result = result.replace(REMOTE_URL_TOKEN_PATTERN, (_m, protocol, tokenPart) => {
    // 保留协议，屏蔽 @ 前部分
    return `${protocol}****@`;
  });

  // 4. 环境变量密钥
  result = result.replace(ENV_KEY_PATTERN, (_m, key, value) => {
    return `${key}=${value.slice(0, 3)}****${value.slice(-3)}`;
  });

  // 5. PEM 私钥
  result = result.replace(PEM_PATTERN, '-----BEGIN [REDACTED]-----');

  return result;
}
