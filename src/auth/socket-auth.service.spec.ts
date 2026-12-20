import { JwtService } from '@nestjs/jwt';
import { SocketAuthService } from './socket-auth.service';

describe('SocketAuthService: el socket autentica igual que REST', () => {
  const jwt = new JwtService({ secret: 'test-secret' });
  const active = { _id: 'u1', username: 'ana', status: 'active', authProvider: 'local' };
  const blocked = { _id: 'u2', username: 'bea', status: 'disabled', authProvider: 'local' };
  const users: any = { findById: jest.fn(async (id: string) => (id === 'u1' ? active : id === 'u2' ? blocked : null)) };
  const service = new SocketAuthService(jwt, users);

  it('token válido de un usuario activo: devuelve el usuario con userId', async () => {
    const token = await jwt.signAsync({ sub: 'u1' });
    await expect(service.authenticate(token)).resolves.toEqual(expect.objectContaining({ userId: 'u1', username: 'ana' }));
  });

  it('usuario bloqueado, inexistente, token firmado con otro secreto, caducado o ausente: null', async () => {
    await expect(service.authenticate(await jwt.signAsync({ sub: 'u2' }))).resolves.toBeNull();
    await expect(service.authenticate(await jwt.signAsync({ sub: 'nadie' }))).resolves.toBeNull();
    await expect(service.authenticate(await new JwtService({ secret: 'otro' }).signAsync({ sub: 'u1' }))).resolves.toBeNull();
    await expect(service.authenticate(await jwt.signAsync({ sub: 'u1' }, { expiresIn: -10 }))).resolves.toBeNull();
    await expect(service.authenticate(await jwt.signAsync({ foo: 1 }))).resolves.toBeNull();
    await expect(service.authenticate(null)).resolves.toBeNull();
  });

  it('el token sale de auth.token del handshake, con o sin «Bearer», o de la cabecera Authorization', () => {
    expect(SocketAuthService.tokenFromHandshake({ auth: { token: 'abc' } })).toBe('abc');
    expect(SocketAuthService.tokenFromHandshake({ auth: { token: 'Bearer abc' } })).toBe('abc');
    expect(SocketAuthService.tokenFromHandshake({ headers: { authorization: 'Bearer xyz' } })).toBe('xyz');
    expect(SocketAuthService.tokenFromHandshake({ auth: {}, headers: {} })).toBeNull();
  });
});
