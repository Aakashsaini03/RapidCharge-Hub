import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.auth.dto';
import { ForgotPasswordDto, ResetPasswordDto, VerifyForgotPasswordDto } from './dto/forgetPassword.dto';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  private extractUserIdFromMfaToken(mfaSessionToken: string): number {
    if (!mfaSessionToken) {
      throw new UnauthorizedException('MFA session token is required.');
    }
    const secret =
      this.configService.get<string>('AUTH_TOKEN_SECRET') ||
      'ekyn17rr3100939yqnic93dy3ibbxpd23w0wm0cmoxlsy39d26xusd68r0j0ku9r43fngtt1wmtuj';
    try {
      const payload = this.jwtService.verify(mfaSessionToken, { secret });
      if (!payload?.mfaPending || !payload?.sub) {
        throw new UnauthorizedException('Invalid MFA session token.');
      }
      return Number(payload.sub);
    } catch {
      throw new UnauthorizedException('MFA session expired or invalid.');
    }
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Post('mfa/generate')
  @HttpCode(HttpStatus.OK)
  async generateMfa(@Body('mfaSessionToken') mfaSessionToken: string) {
    const userId = this.extractUserIdFromMfaToken(mfaSessionToken);
    return this.authService.generateMfaSecret(userId);
  }

  @Post('mfa/enable')
  @HttpCode(HttpStatus.OK)
  async enableMfa(
    @Body('mfaSessionToken') mfaSessionToken: string,
    @Body('code') code: string,
  ) {
    const userId = this.extractUserIdFromMfaToken(mfaSessionToken);
    return this.authService.verifyAndEnableMfa(userId, code);
  }

  @Post('mfa/verify-login')
  @HttpCode(HttpStatus.OK)
  async verifyMfaLogin(
    @Body('mfaSessionToken') mfaSessionToken: string,
    @Body('code') code: string,
  ) {
    return this.authService.loginWithMfa(mfaSessionToken, code);
  }

 @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }


@Post('verify-reset-otp')
  @HttpCode(HttpStatus.OK)
  async verifyResetOtp(@Body() dto: VerifyForgotPasswordDto) {
    return this.authService.verifyResetOtp(dto);
  }
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }
}