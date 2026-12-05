import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { UsersService } from '../users/users.service';
import { getEffectiveUserStatus } from '../users/schemas/user.schema';
import { getJwtSecret } from './jwt.constants';
import { toPublicAuthUser } from './auth.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private usersService: UsersService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: getJwtSecret(),
    });
  }

  async validate(payload: any) {
    if (!payload?.sub) {
      throw new UnauthorizedException();
    }

    const user = await this.usersService.findById(String(payload.sub));
    if (!user || getEffectiveUserStatus(user) !== 'active') {
      throw new UnauthorizedException();
    }

    const publicUser = toPublicAuthUser(user);
    return {
      userId: publicUser.id,
      ...publicUser,
    };
  }
}
