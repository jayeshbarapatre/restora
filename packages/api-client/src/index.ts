import type {
  ApiErrorResponse,
  ApiResponse,
  ClientPlatform,
  ErrorCode,
} from '@restora/shared-types';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: ErrorCode;
  public readonly requestId?: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    requestId?: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

export interface RestoraApiClientOptions {
  baseUrl: string;
  platform: ClientPlatform;
  getAccessToken?: () => string | null;
  onUnauthorized?: () => Promise<string | null>;
}

export class RestoraApiClient {
  private readonly baseUrl: string;
  private readonly platform: ClientPlatform;
  private readonly getAccessToken?: () => string | null;
  private readonly onUnauthorized?: () => Promise<string | null>;

  constructor(options: RestoraApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.platform = options.platform;
    this.getAccessToken = options.getAccessToken;
    this.onUnauthorized = options.onUnauthorized;
  }

  public async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    options?: {
      body?: unknown;
      idempotencyKey?: string;
      headers?: Record<string, string>;
      retryOnUnauthorized?: boolean;
    }
  ): Promise<T> {
    const url = `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
    const headers: Record<string, string> = {
      'X-Client-Platform': this.platform,
      ...options?.headers,
    };

    if (options?.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (options?.idempotencyKey) {
      headers['X-Idempotency-Key'] = options.idempotencyKey;
    }

    const token = this.getAccessToken?.();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(url, {
      method,
      headers,
      credentials: 'include',
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    if (
      response.status === 401 &&
      options?.retryOnUnauthorized !== false &&
      this.onUnauthorized
    ) {
      const refreshedToken = await this.onUnauthorized();
      if (refreshedToken) {
        return this.request<T>(method, path, {
          ...options,
          retryOnUnauthorized: false,
          headers: {
            ...options?.headers,
            Authorization: `Bearer ${refreshedToken}`,
          },
        });
      }
    }

    const parsed = (await response.json()) as ApiResponse<T>;
    if (!response.ok || !parsed.success) {
      const errBody = parsed as ApiErrorResponse;
      throw new ApiClientError(
        response.status,
        errBody.error?.code ?? 'INTERNAL_SERVER_ERROR',
        errBody.error?.message ?? `Request failed with status ${response.status}`,
        errBody.error?.requestId,
        errBody.error?.details
      );
    }

    return parsed.data;
  }
}
