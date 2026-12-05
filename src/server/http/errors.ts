export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const errors = {
  badRequest: (message = "请求参数无效", details?: unknown) =>
    new AppError(400, "BAD_REQUEST", message, details),
  unauthorized: (message = "请先登录管理员账号") =>
    new AppError(401, "UNAUTHORIZED", message),
  forbidden: (message = "无权限执行该操作") =>
    new AppError(403, "FORBIDDEN", message),
  notFound: (message = "目标资源不存在") =>
    new AppError(404, "NOT_FOUND", message),
  conflict: (message = "资源冲突", details?: unknown) =>
    new AppError(409, "CONFLICT", message, details),
  payloadTooLarge: (message = "请求体或上传文件过大") =>
    new AppError(413, "PAYLOAD_TOO_LARGE", message),
  validation: (message = "参数校验失败", details?: unknown) =>
    new AppError(422, "VALIDATION_ERROR", message, details),
  rateLimited: (message = "请求过于频繁，请稍后重试", retryAfterMs?: number) =>
    new AppError(
      429,
      "RATE_LIMITED",
      message,
      retryAfterMs === undefined ? undefined : { retryAfterMs },
    ),
  internal: (message = "服务器内部错误") =>
    new AppError(500, "INTERNAL_ERROR", message),
  upstream: (message = "上游服务调用失败", details?: unknown) =>
    new AppError(502, "UPSTREAM_ERROR", message, details),
  readOnly: (message = "站点当前处于只读维护模式，暂不支持写入") =>
    new AppError(503, "READ_ONLY", message),
};
