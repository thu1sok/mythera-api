import { UsersService } from '../users/users.service';
import { getEffectiveUserStatus } from '../users/schemas/user.schema';
import { PublicAuthUser, toPublicAuthUser } from './auth.service';

export type AuthenticatedUser = PublicAuthUser & { userId: string };

/**
 * Lo que hace válido a un token: que lleve `sub` y que ese usuario exista y esté activo.
 * Es el mismo criterio para las rutas REST (JwtStrategy) y para el socket (SocketAuthService).
 */
export async function resolveActiveUser(
  usersService: UsersService,
  payload: { sub?: unknown } | null | undefined,
): Promise<AuthenticatedUser | null> {
  if (!payload?.sub) return null;
  const user = await usersService.findById(String(payload.sub));
  if (!user || getEffectiveUserStatus(user) !== 'active') return null;
  const publicUser = toPublicAuthUser(user);
  return { userId: publicUser.id, ...publicUser };
}
