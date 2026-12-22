import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../users/users.service';
import { AuthenticatedUser, resolveActiveUser } from './active-user';

/** Autentica la conexión del socket con el mismo token y el mismo criterio que las rutas REST. */
@Injectable()
export class SocketAuthService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
  ) {}

  /** El token llega en `auth.token` del handshake (o, por compatibilidad, en la cabecera Authorization). */
  static tokenFromHandshake(handshake: {
    auth?: Record<string, unknown>;
    headers?: Record<string, string | string[] | undefined>;
  }): string | null {
    const fromAuth = handshake.auth?.['token'];
    if (typeof fromAuth === 'string' && fromAuth.trim()) return fromAuth.trim().replace(/^Bearer\s+/i, '');
    const header = handshake.headers?.['authorization'];
    const value = Array.isArray(header) ? header[0] : header;
    if (typeof value === 'string' && /^Bearer\s+/i.test(value)) return value.replace(/^Bearer\s+/i, '').trim();
    return null;
  }

  /** Devuelve el usuario si el token es válido y el usuario está activo; si no, null. Nunca lanza. */
  async authenticate(token: string | null): Promise<AuthenticatedUser | null> {
    if (!token) return null;
    try {
      const payload = await this.jwtService.verifyAsync<{ sub?: string }>(token);
      return await resolveActiveUser(this.usersService, payload);
    } catch {
      return null;
    }
  }
}
