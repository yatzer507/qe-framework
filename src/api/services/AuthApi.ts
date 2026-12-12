import type { APIResponse } from '@playwright/test';
import { ApiClient } from '../ApiClient';
import { LoginResponseSchema, type LoginResponse } from '../schemas';

export class AuthApi extends ApiClient {
  login(username: string, password: string): Promise<APIResponse> {
    return this.post('/auth/login', { username, password, expiresInMins: 30 });
  }

  /** Inicia sesión, valida el contrato y deja el token puesto en el cliente. */
  async loginAndStoreToken(username: string, password: string): Promise<LoginResponse> {
    const body = LoginResponseSchema.parse(await this.json(await this.login(username, password)));
    this.setToken(body.accessToken);
    return body;
  }

  me(): Promise<APIResponse> {
    return this.get('/auth/me');
  }
}
