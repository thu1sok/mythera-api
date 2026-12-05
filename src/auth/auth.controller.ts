import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { Public } from './public.decorator';
import { GoogleAuthDto } from './dto/google-auth.dto';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Public()
  @Get('config')
  getAuthConfig() {
    return this.authService.getPublicAuthConfig();
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(@Body() signInDto: Record<string, any>) {
    const user = await this.authService.validateUser(signInDto.username, signInDto.password);
    if (!user) {
      throw new UnauthorizedException();
    }
    return this.authService.login(user, Boolean(signInDto.rememberMe));
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('google')
  async loginWithGoogle(@Body() googleAuthDto: GoogleAuthDto) {
    return this.authService.authenticateWithGoogle(
      {
        credential: googleAuthDto.credential,
        accessToken: googleAuthDto.accessToken,
      },
      Boolean(googleAuthDto.rememberMe),
    );
  }

  @Get('me')
  getCurrentUser(@Req() req: any) {
    return req.user;
  }
}
