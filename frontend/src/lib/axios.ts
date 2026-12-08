// frontend/src/lib/axios.ts

import axios, {
  AxiosError,
  AxiosResponse,
  InternalAxiosRequestConfig,
} from 'axios';

/**
 * API base URL (including the /api prefix). Inlined at BUILD time by Next.js.
 * It may be absolute (local dev: http://localhost:3001/api) or relative
 * ("/api" in production, where App Platform serves frontend and backend on
 * the same domain): a relative URL keeps working when the domain changes,
 * without rebuilding.
 */
export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

/**
 * Backend origin for Socket.IO (browser only). The "/api" path must NOT be
 * passed: socket.io would read it as the "/api" namespace and fail. With a
 * relative API_URL the socket goes to the page's own origin, so it uses
 * wss:// automatically on https.
 */
export function getSocketUrl(): string {
  const base =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
  try {
    return new URL(API_URL, base).origin;
  } catch {
    return 'http://localhost:3001';
  }
}

export const TOKEN_STORAGE_KEY = 'token';
export const USER_STORAGE_KEY = 'user';
export const AUTH_LOGOUT_EVENT = 'auth:logout';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function clearStoredSession() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
  } catch {
    // almacenamiento no disponible (modo privado / bloqueado)
  }
}

const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const token = getStoredToken();
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error: unknown) => Promise.reject(error),
);

api.interceptors.response.use(
  (response: AxiosResponse) => response,
  (error: AxiosError) => {
    if (error.response?.status === 401 && typeof window !== 'undefined') {
      clearStoredSession();
      // AuthContext escucha este evento y hace logout vía router (sin recargar
      // la página completa ni perder el estado de React innecesariamente).
      window.dispatchEvent(new Event(AUTH_LOGOUT_EVENT));
    }
    return Promise.reject(error);
  },
);

/** Extrae un mensaje legible del error de NestJS (message puede ser string[]). */
export function getApiErrorMessage(error: unknown, fallback: string): string {
  const err = error as AxiosError<{ message?: string | string[] }>;
  const message = err?.response?.data?.message;
  if (Array.isArray(message)) return message.join(' · ');
  if (typeof message === 'string' && message.trim()) return message;
  return fallback;
}

export default api;
