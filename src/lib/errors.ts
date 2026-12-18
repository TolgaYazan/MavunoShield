export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, options: { statusCode?: number; code?: string } = {}) {
    super(message);
    this.name = new.target.name;
    this.statusCode = options.statusCode ?? 500;
    this.code = options.code ?? "APP_ERROR";
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, { statusCode: 400, code: "VALIDATION_ERROR" });
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Not found") {
    super(message, { statusCode: 404, code: "NOT_FOUND" });
  }
}

export class ConflictError extends AppError {
  constructor(message: string) {
    super(message, { statusCode: 409, code: "CONFLICT" });
  }
}

export class FiberUnavailableError extends AppError {
  constructor(message: string) {
    super(message, { statusCode: 503, code: "FIBER_UNAVAILABLE" });
  }
}

export class FiberRpcError extends AppError {
  readonly rpcCode: number | undefined;
  readonly rpcData: unknown;
  readonly method: string;

  constructor(
    message: string,
    options: { method: string; rpcCode?: number; rpcData?: unknown; statusCode?: number },
  ) {
    super(message, { statusCode: options.statusCode ?? 502, code: "FIBER_RPC_ERROR" });
    this.method = options.method;
    this.rpcCode = options.rpcCode;
    this.rpcData = options.rpcData;
  }
}

export class WeatherDataError extends AppError {
  constructor(message: string) {
    super(message, { statusCode: 502, code: "WEATHER_DATA_ERROR" });
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "Unexpected error";
}

export function errorStatus(error: unknown): number {
  if (error instanceof AppError) return error.statusCode;
  return 500;
}
