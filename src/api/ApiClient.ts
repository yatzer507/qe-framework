import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';

/**
 * Cliente base para pruebas de API. Centraliza headers, token y validaciones comunes.
 * Extiéndelo por dominio (ej. ProductsApi, UsersApi) en lugar de llamar a request directamente.
 */
export class ApiClient {
  private token?: string;

  constructor(protected readonly request: APIRequestContext) {}

  setToken(token: string): void {
    this.token = token;
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      ...extra,
    };
  }

  get(url: string, params?: Record<string, string | number | boolean>): Promise<APIResponse> {
    return this.request.get(url, { headers: this.headers(), params });
  }

  post(url: string, data?: unknown): Promise<APIResponse> {
    return this.request.post(url, { headers: this.headers(), data });
  }

  put(url: string, data?: unknown): Promise<APIResponse> {
    return this.request.put(url, { headers: this.headers(), data });
  }

  patch(url: string, data?: unknown): Promise<APIResponse> {
    return this.request.patch(url, { headers: this.headers(), data });
  }

  delete(url: string): Promise<APIResponse> {
    return this.request.delete(url, { headers: this.headers() });
  }

  /** Valida el status y devuelve el cuerpo JSON tipado. */
  async json<T>(response: APIResponse, expectedStatus = 200): Promise<T> {
    expect(response.status(), `Status inesperado en ${response.url()}`).toBe(expectedStatus);
    return (await response.json()) as T;
  }
}
