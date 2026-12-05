import {
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';
import { getEffectiveUserStatus, User } from '../users/schemas/user.schema';

describe('AuthService & JwtStrategy (local + Google manual approval)', () => {
  let authService: AuthService;
  let jwtStrategy: JwtStrategy;
  let usersServiceMock: any;
  let jwtService: JwtService;
  const originalGoogleClientId = process.env.GOOGLE_CLIENT_ID;

  beforeEach(() => {
    process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';

    usersServiceMock = {
      findOne: jest.fn(),
      findById: jest.fn(),
      findByGoogleId: jest.fn(),
      findByEmail: jest.fn(),
      createPendingGoogleUser: jest.fn(),
      syncGoogleProfile: jest.fn(),
      touchLastLogin: jest.fn().mockResolvedValue(undefined),
    };

    jwtService = new JwtService({ secret: 'test-secret' });
    authService = new AuthService(usersServiceMock, jwtService);
    jwtStrategy = new JwtStrategy(usersServiceMock);
  });

  afterEach(() => {
    if (originalGoogleClientId === undefined) {
      delete process.env.GOOGLE_CLIENT_ID;
    } else {
      process.env.GOOGLE_CLIENT_ID = originalGoogleClientId;
    }
    jest.restoreAllMocks();
  });

  describe('getEffectiveUserStatus', () => {
    it('treats legacy local accounts without status as active', () => {
      expect(getEffectiveUserStatus({} as User)).toBe('active');
      expect(getEffectiveUserStatus({ authProvider: 'local' })).toBe('active');
    });

    it('fails closed to pending for Google accounts missing an explicit status', () => {
      expect(getEffectiveUserStatus({ authProvider: 'google' })).toBe('pending');
    });
  });

  describe('Legacy local username/password authentication', () => {
    it('allows the existing general Mongo account (no status/provider fields) to log in', async () => {
      const passwordHash = await bcrypt.hash('secret123', 4);
      const legacyUser: User = {
        _id: '507f1f77bcf86cd799439011',
        username: 'mythera-general',
        password: passwordHash,
      };
      usersServiceMock.findOne.mockResolvedValue(legacyUser);

      const validated = await authService.validateUser('mythera-general', 'secret123');
      expect(validated).toBeTruthy();
      expect(validated?.username).toBe('mythera-general');
      expect((validated as any).password).toBeUndefined();
      expect(usersServiceMock.touchLastLogin).toHaveBeenCalledWith('507f1f77bcf86cd799439011');

      const loginResult = await authService.login(validated!, true);
      expect(loginResult.access_token).toBeTruthy();
      expect(loginResult.user).toEqual({
        id: '507f1f77bcf86cd799439011',
        username: 'mythera-general',
        authProvider: 'local',
      });
    });

    it('returns null safely when attempting password login on a Google-only account without password', async () => {
      usersServiceMock.findOne.mockResolvedValue({
        _id: '507f1f77bcf86cd799439012',
        username: 'friend.google',
        authProvider: 'google',
        status: 'active',
      });

      const result = await authService.validateUser('friend.google', 'any-password');
      expect(result).toBeNull();
    });

    it('blocks a disabled local account with ForbiddenException', async () => {
      const passwordHash = await bcrypt.hash('secret123', 4);
      usersServiceMock.findOne.mockResolvedValue({
        _id: '507f1f77bcf86cd799439013',
        username: 'blocked-local',
        password: passwordHash,
        status: 'disabled',
      });

      await expect(authService.validateUser('blocked-local', 'secret123')).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('Google authentication with manual MongoDB activation', () => {
    const mockProfile = {
      googleId: 'google-sub-12345',
      email: 'amigo@gmail.com',
      displayName: 'Amigo Jugador',
      avatarUrl: 'https://example.com/avatar.png',
    };

    beforeEach(() => {
      jest.spyOn(authService, 'verifyGoogleIdToken').mockResolvedValue(mockProfile);
    });

    it('creates a pending user on first Google login and refuses access without issuing a token', async () => {
      usersServiceMock.findByGoogleId.mockResolvedValue(null);
      usersServiceMock.findByEmail.mockResolvedValue(null);
      usersServiceMock.createPendingGoogleUser.mockResolvedValue({
        _id: '507f1f77bcf86cd799439020',
        username: 'amigo',
        ...mockProfile,
        authProvider: 'google',
        status: 'pending',
      });

      await expect(authService.authenticateWithGoogle('fake-id-token', true)).rejects.toMatchObject({
        response: expect.objectContaining({
          code: 'ACCOUNT_PENDING_APPROVAL',
          isNewRequest: true,
        }),
      });
      expect(usersServiceMock.createPendingGoogleUser).toHaveBeenCalledWith(mockProfile);
    });

    it('does not duplicate an existing pending Google account and keeps blocking access', async () => {
      usersServiceMock.findByGoogleId.mockResolvedValue({
        _id: '507f1f77bcf86cd799439020',
        username: 'amigo',
        ...mockProfile,
        authProvider: 'google',
        status: 'pending',
      });
      usersServiceMock.syncGoogleProfile.mockResolvedValue(null);

      await expect(authService.authenticateWithGoogle('fake-id-token', false)).rejects.toMatchObject(
        {
          response: expect.objectContaining({
            code: 'ACCOUNT_PENDING_APPROVAL',
            isNewRequest: false,
          }),
        },
      );
      expect(usersServiceMock.createPendingGoogleUser).not.toHaveBeenCalled();
    });

    it('blocks rejected or disabled Google accounts with ACCOUNT_DISABLED', async () => {
      usersServiceMock.findByGoogleId.mockResolvedValue({
        _id: '507f1f77bcf86cd799439021',
        username: 'amigo',
        ...mockProfile,
        authProvider: 'google',
        status: 'rejected',
      });

      await expect(authService.authenticateWithGoogle('fake-id-token', false)).rejects.toMatchObject(
        {
          response: expect.objectContaining({
            code: 'ACCOUNT_DISABLED',
          }),
        },
      );
    });

    it('issues JWT and user profile once the account status is manually set to active in Mongo', async () => {
      const activeUser: User = {
        _id: '507f1f77bcf86cd799439022',
        username: 'amigo',
        ...mockProfile,
        authProvider: 'google',
        status: 'active',
      };
      usersServiceMock.findByGoogleId.mockResolvedValue(activeUser);
      usersServiceMock.syncGoogleProfile.mockResolvedValue(activeUser);

      const res = await authService.authenticateWithGoogle('fake-id-token', true);
      expect(res.access_token).toBeTruthy();
      expect(res.user).toEqual({
        id: '507f1f77bcf86cd799439022',
        username: 'amigo',
        email: 'amigo@gmail.com',
        displayName: 'Amigo Jugador',
        avatarUrl: 'https://example.com/avatar.png',
        authProvider: 'google',
      });
      expect(usersServiceMock.syncGoogleProfile).toHaveBeenCalledWith(
        '507f1f77bcf86cd799439022',
        mockProfile,
        true,
      );
    });

    it('links googleId automatically for a pre-approved Mongo account matched by email', async () => {
      const preApproved: User = {
        _id: '507f1f77bcf86cd799439023',
        username: 'amigo',
        email: 'amigo@gmail.com',
        authProvider: 'google',
        status: 'active',
      };
      usersServiceMock.findByGoogleId.mockResolvedValue(null);
      usersServiceMock.findByEmail.mockResolvedValue(preApproved);
      usersServiceMock.syncGoogleProfile.mockResolvedValue({
        ...preApproved,
        ...mockProfile,
      });

      const res = await authService.authenticateWithGoogle('fake-id-token', false);
      expect(res.access_token).toBeTruthy();
      expect(res.user.id).toBe('507f1f77bcf86cd799439023');
      expect(usersServiceMock.createPendingGoogleUser).not.toHaveBeenCalled();
    });

    it('supports OAuth2 accessToken popup flow and enforces manual activation identically', async () => {
      jest.spyOn(authService, 'verifyGoogleAccessToken').mockResolvedValue(mockProfile);
      const activeUser: User = {
        _id: '507f1f77bcf86cd799439024',
        username: 'amigo',
        ...mockProfile,
        authProvider: 'google',
        status: 'active',
      };
      usersServiceMock.findByGoogleId.mockResolvedValue(activeUser);
      usersServiceMock.syncGoogleProfile.mockResolvedValue(activeUser);

      const res = await authService.authenticateWithGoogle({ accessToken: 'ya29.fake' }, true);
      expect(res.access_token).toBeTruthy();
      expect(res.user.email).toBe('amigo@gmail.com');
    });
  });

  describe('Google configuration guard', () => {
    it('throws ServiceUnavailableException when GOOGLE_CLIENT_ID is missing', async () => {
      delete process.env.GOOGLE_CLIENT_ID;
      expect(authService.getPublicAuthConfig()).toEqual({ googleClientId: null });
      await expect(authService.verifyGoogleIdToken('token')).rejects.toThrow(
        ServiceUnavailableException,
      );
    });
  });

  describe('JwtStrategy active-account enforcement', () => {
    it('accepts active and legacy users and returns normalized user identity', async () => {
      usersServiceMock.findById.mockResolvedValue({
        _id: '507f1f77bcf86cd799439011',
        username: 'mythera-general',
      });

      const reqUser = await jwtStrategy.validate({
        sub: '507f1f77bcf86cd799439011',
        username: 'mythera-general',
      });
      expect(reqUser).toEqual({
        userId: '507f1f77bcf86cd799439011',
        id: '507f1f77bcf86cd799439011',
        username: 'mythera-general',
        authProvider: 'local',
      });
    });

    it('immediately revokes JWT access when user status is changed to disabled or pending in Mongo', async () => {
      usersServiceMock.findById.mockResolvedValue({
        _id: '507f1f77bcf86cd799439022',
        username: 'amigo',
        authProvider: 'google',
        status: 'disabled',
      });

      await expect(
        jwtStrategy.validate({ sub: '507f1f77bcf86cd799439022', username: 'amigo' }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});
