export type ErrorCode =
  | "missing_url"
  | "invalid_url"
  | "unsupported_scheme"
  | "blocked_address"
  | "unreachable"
  | "timeout"
  | "too_many_redirects"
  | "http_error"
  | "not_html"
  | "too_large";

const STATUS: Record<ErrorCode, number> = {
  missing_url: 400,
  invalid_url: 400,
  unsupported_scheme: 400,
  blocked_address: 400,
  unreachable: 502,
  timeout: 504,
  too_many_redirects: 502,
  http_error: 502,
  not_html: 415,
  too_large: 413,
};

export class InspectError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly upstreamStatus?: number;

  constructor(code: ErrorCode, message: string, upstreamStatus?: number) {
    super(message);
    this.name = "InspectError";
    this.code = code;
    this.status = STATUS[code];
    this.upstreamStatus = upstreamStatus;
  }
}
