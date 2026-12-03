import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import type { ApiErrorResponse, ApiSuccessResponse, LoginResponseData } from '../types/api';

let accessToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function registerUnauthorizedHandler(handler: () => void): void {
  onUnauthorizedCallback = handler;
}

export function resolveApiBaseUrl(rawUrl?: string): string {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return '/api/v1';
  }
  const withoutTrailingSlashes = trimmed.replace(/\/+$/, '');
  if (!withoutTrailingSlashes) {
    return '/api/v1';
  }
  return withoutTrailingSlashes.endsWith('/api/v1')
    ? withoutTrailingSlashes
    : `${withoutTrailingSlashes}/api/v1`;
}

export const API_BASE_URL = resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL);

export const http = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

http.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = axios
      .post<ApiSuccessResponse<LoginResponseData>>(
        `${API_BASE_URL}/auth/refresh`,
        {},
        { withCredentials: true }
      )
      .then((res) => {
        const nextToken = res.data.data.accessToken;
        setAccessToken(nextToken);
        return nextToken;
      })
      .catch(() => {
        setAccessToken(null);
        return null;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

interface RetriableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

const AUTH_SKIP_RETRY_PATHS = ['/auth/login', '/auth/refresh', '/auth/logout'];

http.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ApiErrorResponse>) => {
    const originalRequest = error.config as RetriableConfig | undefined;
    const status = error.response?.status;
    const url = originalRequest?.url ?? '';

    const shouldSkip = AUTH_SKIP_RETRY_PATHS.some((p) => url.includes(p));

    if (status === 401 && originalRequest && !originalRequest._retry && !shouldSkip) {
      originalRequest._retry = true;
      const nextToken = await refreshAccessToken();
      if (nextToken) {
        originalRequest.headers.Authorization = `Bearer ${nextToken}`;
        return http(originalRequest);
      }
      onUnauthorizedCallback?.();
    }

    return Promise.reject(error);
  }
);

export function extractApiErrorMessage(err: unknown, fallback = 'Something went wrong'): string {
  if (axios.isAxiosError<ApiErrorResponse>(err)) {
    const data = err.response?.data;
    const isValidationCode =
      data?.code === 'VALIDATION_ERROR' || data?.code === 'MONGOOSE_VALIDATION_ERROR';
    const fieldError = data?.errors?.find((e) => e.field !== 'existingId');

    if (isValidationCode && fieldError?.message) {
      return fieldError.message;
    }
    if (data?.message) {
      return data.message;
    }
    if (fieldError?.message) {
      return fieldError.message;
    }
    if (err.code === 'ERR_NETWORK') {
      return 'Unable to reach the server. Please verify the backend is running.';
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}
