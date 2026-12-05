import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { OAuth2Client } from 'google-auth-library';
import { GoogleProfileInput, UsersService } from '../users/users.service';
import { AuthProvider, getEffectiveUserStatus, User } from '../users/schemas/user.schema';

export interface PublicAuthUser {
  id: string;
  username: string;
  email?: string;
  displayName?: string;
  avatarUrl?: string;
  authProvider: AuthProvider;
}

export interface AuthLoginResponse {
  access_token: string;
  user: PublicAuthUser;
}

export function toPublicAuthUser(user: User): PublicAuthUser {
  return {
    id: String(user._id),
    username: user.username,
    ...(user.email ? { email: user.email } : {}),
    ...(user.displayName ? { displayName: user.displayName } : {}),
    ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
    authProvider: user.authProvider || 'local',
  };
}

@Injectable()
export class AuthService {
  private readonly googleClient = new OAuth2Client();

  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
  ) {}

  getPublicAuthConfig(): { googleClientId: string | null } {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || null;
    return { googleClientId: clientId };
  }

  async validateUser(username: string, pass: string): Promise<User | null> {
    if (!username || !pass) {
      return null;
    }

    const user = await this.usersService.findOne(username);
    if (!user || !user.password) {
      return null;
    }

    const matches = await bcrypt.compare(pass, user.password);
    if (!matches) {
      return null;
    }

    const status = getEffectiveUserStatus(user);
    if (status === 'pending') {
      throw new ForbiddenException({
        code: 'ACCOUNT_PENDING_APPROVAL',
        message: 'Tu cuenta está pendiente de activación manual.',
      });
    }
    if (status !== 'active') {
      throw new ForbiddenException({
        code: 'ACCOUNT_DISABLED',
        message: 'Tu cuenta está desactivada.',
      });
    }

    if (user._id) {
      await this.usersService.touchLastLogin(String(user._id));
    }

    const { password: _password, ...result } = user;
    return result as User;
  }

  async verifyGoogleIdToken(credential: string): Promise<GoogleProfileInput> {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    if (!clientId) {
      throw new ServiceUnavailableException({
        code: 'GOOGLE_AUTH_NOT_CONFIGURED',
        message: 'El acceso con Google no está configurado en el servidor.',
      });
    }

    let payload: any;
    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken: credential,
        audience: clientId,
      });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedException({
        code: 'INVALID_GOOGLE_TOKEN',
        message: 'No se pudo verificar tu sesión de Google. Inténtalo de nuevo.',
      });
    }

    if (!payload?.sub || !payload?.email || payload.email_verified !== true) {
      throw new UnauthorizedException({
        code: 'UNVERIFIED_GOOGLE_ACCOUNT',
        message: 'La cuenta de Google debe tener el correo verificado.',
      });
    }

    return {
      googleId: String(payload.sub),
      email: String(payload.email).trim().toLowerCase(),
      displayName: payload.name ? String(payload.name) : undefined,
      avatarUrl: payload.picture ? String(payload.picture) : undefined,
    };
  }

  async verifyGoogleAccessToken(accessToken: string): Promise<GoogleProfileInput> {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    if (!clientId) {
      throw new ServiceUnavailableException({
        code: 'GOOGLE_AUTH_NOT_CONFIGURED',
        message: 'El acceso con Google no está configurado en el servidor.',
      });
    }

    try {
      const tokenInfo = await this.googleClient.getTokenInfo(accessToken);
      if (!tokenInfo || tokenInfo.aud !== clientId) {
        throw new UnauthorizedException({
          code: 'INVALID_GOOGLE_TOKEN',
          message: 'El token de Google no corresponde a esta aplicación.',
        });
      }
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      throw new UnauthorizedException({
        code: 'INVALID_GOOGLE_TOKEN',
        message: 'No se pudo verificar tu sesión de Google. Inténtalo de nuevo.',
      });
    }

    let userInfo: any;
    try {
      const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) {
        throw new Error(`Google userinfo HTTP ${response.status}`);
      }
      userInfo = await response.json();
    } catch {
      throw new UnauthorizedException({
        code: 'INVALID_GOOGLE_TOKEN',
        message: 'No se pudo obtener tu perfil de Google. Inténtalo de nuevo.',
      });
    }

    if (!userInfo?.sub || !userInfo?.email || userInfo.email_verified !== true) {
      throw new UnauthorizedException({
        code: 'UNVERIFIED_GOOGLE_ACCOUNT',
        message: 'La cuenta de Google debe tener el correo verificado.',
      });
    }

    return {
      googleId: String(userInfo.sub),
      email: String(userInfo.email).trim().toLowerCase(),
      displayName: userInfo.name ? String(userInfo.name) : undefined,
      avatarUrl: userInfo.picture ? String(userInfo.picture) : undefined,
    };
  }

  async authenticateWithGoogle(
    tokenInput: string | { credential?: string; accessToken?: string },
    rememberMe: boolean = false,
  ): Promise<AuthLoginResponse> {
    let profile: GoogleProfileInput;
    if (typeof tokenInput === 'string') {
      profile = await this.verifyGoogleIdToken(tokenInput);
    } else if (tokenInput?.credential) {
      profile = await this.verifyGoogleIdToken(tokenInput.credential);
    } else if (tokenInput?.accessToken) {
      profile = await this.verifyGoogleAccessToken(tokenInput.accessToken);
    } else {
      throw new UnauthorizedException({
        code: 'INVALID_GOOGLE_TOKEN',
        message: 'Falta el token de autenticación de Google.',
      });
    }

    const existingUser =
      (await this.usersService.findByGoogleId(profile.googleId)) ||
      (await this.usersService.findByEmail(profile.email));

    if (!existingUser) {
      await this.usersService.createPendingGoogleUser(profile);
      throw new ForbiddenException({
        code: 'ACCOUNT_PENDING_APPROVAL',
        isNewRequest: true,
        message:
          'Solicitud registrada. Tu cuenta está pendiente de activación manual antes de poder entrar.',
      });
    }

    const status = getEffectiveUserStatus(existingUser);

    if (status === 'pending') {
      if (existingUser._id) {
        await this.usersService.syncGoogleProfile(String(existingUser._id), profile, false);
      }
      throw new ForbiddenException({
        code: 'ACCOUNT_PENDING_APPROVAL',
        isNewRequest: false,
        message: 'Tu cuenta sigue pendiente de activación manual.',
      });
    }

    if (status !== 'active') {
      throw new ForbiddenException({
        code: 'ACCOUNT_DISABLED',
        message: 'Esta cuenta no tiene permiso de acceso.',
      });
    }

    const syncedUser = existingUser._id
      ? (await this.usersService.syncGoogleProfile(String(existingUser._id), profile, true)) ||
        existingUser
      : existingUser;

    return this.login(syncedUser, rememberMe);
  }

  async login(user: User, rememberMe: boolean = false): Promise<AuthLoginResponse> {
    const publicUser = toPublicAuthUser(user);
    const payload = {
      sub: publicUser.id,
      username: publicUser.username,
      authProvider: publicUser.authProvider,
    };
    const expiresIn = rememberMe ? '365d' : '1d';
    return {
      access_token: this.jwtService.sign(payload, { expiresIn }),
      user: publicUser,
    };
  }
}
