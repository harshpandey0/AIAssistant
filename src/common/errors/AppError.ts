export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly isOperational: boolean;
  public readonly details?: unknown;

  constructor(
    message: string,
    statusCode = 500,
    code = 'INTERNAL_ERROR',
    details?: unknown,
    isOperational = true,
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = isOperational;
    this.details = details;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'Bad request', code = 'BAD_REQUEST', details?: unknown) {
    super(message, 400, code, details);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details?: unknown) {
    super(message, 400, 'VALIDATION_ERROR', details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required', code = 'UNAUTHORIZED') {
    super(message, 401, code);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Access denied', code = 'FORBIDDEN', details?: unknown) {
    super(message, 403, code, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found', code = 'NOT_FOUND') {
    super(message, 404, code);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource conflict', code = 'CONFLICT') {
    super(message, 409, code);
  }
}

export class RateLimitError extends AppError {
  constructor(message = 'Rate limit exceeded', code = 'RATE_LIMIT_EXCEEDED', details?: unknown) {
    super(message, 429, code, details);
  }
}

export class TimeoutError extends AppError {
  constructor(message = 'Operation timed out', code = 'TIMEOUT') {
    super(message, 504, code);
  }
}

export class ProviderError extends AppError {
  public readonly provider: string;
  public readonly retryable: boolean;

  constructor(
    provider: string,
    message: string,
    statusCode = 502,
    code = 'PROVIDER_ERROR',
    retryable = false,
    details?: unknown,
  ) {
    super(message, statusCode, code, details);
    this.provider = provider;
    this.retryable = retryable;
  }
}

export class ToolExecutionError extends AppError {
  public readonly toolName: string;

  constructor(toolName: string, message: string, code = 'TOOL_EXECUTION_ERROR', details?: unknown) {
    super(message, 500, code, details);
    this.toolName = toolName;
  }
}

export class MCPConnectionError extends AppError {
  constructor(message: string, code = 'MCP_CONNECTION_ERROR', details?: unknown) {
    super(message, 502, code, details);
  }
}
