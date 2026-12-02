export interface ApiMeta {
  [key: string]: unknown;
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
  meta?: ApiMeta;
}

export interface ApiFailure {
  success: false;
  error: { code: string; message: string; details?: unknown };
}

/** Normalized result returned by every API helper. */
export interface ApiResult<T> {
  data: T;
  meta?: ApiMeta;
}

export interface RequestOptions {
  token?: string;
  headers?: HeadersInit;
  signal?: AbortSignal;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;
  readonly requestToken?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
    requestToken?: string,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestToken = requestToken;
  }
}
