import {
  BadRequestException,
  ForbiddenException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import * as bcrypt from 'bcrypt';
import { authenticator } from 'otplib';
import * as QRCode from 'qrcode';
import Redis from 'ioredis';

import { User } from '../users/entities/users.entity';
import { LoginDto } from './dto/login.auth.dto';
import { ForgotPasswordDto, VerifyForgotPasswordDto ,ResetPasswordDto} from './dto/forgetPassword.dto';
import { UtilsService } from 'src/common/util/util.service';
import { UsersService } from '../users/users.service';
import {
  ApplicationSettingsEnum,
  UserStatus,
} from 'src/core/constant/app.constant';
import {
  ACCOUNT_LOCKED_MESSAGE,
  ERROR_FORGOT_PASS_TOKEN_ALREADY_USED,
  INCORRECT_EMAIL_OR_PASSWORD,
  INVALID_TOKEN,
  INVALID_USER,
  SUCCESS,
} from 'src/core/constant/response.constant';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly utilsService: UtilsService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
    private readonly userService: UsersService,
  ) {
    // Allows +/- 1 time-step (~90-second total validity window)
    authenticator.options = { window: 1 };
  }

  private getAuthSecret(): string {
    return (
      this.configService.get<string>('AUTH_TOKEN_SECRET') ||
      'ekyn17rr3100939yqnic93dy3ibbxpd23w0wm0cmoxlsy39d26xusd68r0j0ku9r43fngtt1wmtuj'
    );
  }

  // -------------------------------------------------------------
  // 1. PRIMARY LOGIN (Email + Password)
  // -------------------------------------------------------------
  async login(logindto: LoginDto): Promise<any> {
    const { email, password } = logindto;
    const user = await this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.email = :email', { email })
      .getOne();

    if (!user) {
      throw new ForbiddenException(INVALID_USER);
    }

    if (user.status === UserStatus.SUSPENDED) {
      throw new ForbiddenException('Your account is suspended. Contact support.');
    }

    if (user.isBlacklisted) {
      throw new ForbiddenException('Your account is blacklisted.');
    }

    const passwordCorrect: boolean = await this.utilsService.matchPassword(
      user.password,
      password,
    );

    if (!passwordCorrect) {
      const fail = await this.utilsService.recordFailedAttempt(email, 'login');
      let msg = INCORRECT_EMAIL_OR_PASSWORD;
      if (fail.locked) {
        msg = ACCOUNT_LOCKED_MESSAGE(Math.ceil(fail.remaining / 60));
      }
      return {
        userId: user.GUID,
        resp: {
          statusCode: fail.locked ? HttpStatus.FORBIDDEN : HttpStatus.UNAUTHORIZED,
          message: msg,
          data: null,
          status: fail.locked ? HttpStatus.FORBIDDEN : HttpStatus.UNAUTHORIZED,
        },
      };
    }

    await this.utilsService.resetAttempts(email, 'login');

    // Sign MFA session token using AUTH_TOKEN_SECRET (consistent across all MFA endpoints)
    const authSecret = this.getAuthSecret();
    const mfaSessionToken = this.jwtService.sign(
      {
        sub: user.id,
        guid: user.GUID,
        email: user.email,
        mfaPending: true,
      },
      {
        secret: authSecret,
        expiresIn: '10m',
      },
    );

    // Always enter 2FA flow:
    // - If user.isMfaEnabled is false -> mfaSetupRequired: true (shows QR code)
    // - If user.isMfaEnabled is true  -> mfaSetupRequired: false (prompts 6-digit code)
    return {
      statusCode: HttpStatus.OK,
      message: user.isMfaEnabled
        ? 'MFA code required.'
        : 'MFA setup required. Scan the QR code to continue.',
      data: {
        mfaRequired: true,
        mfaSetupRequired: !user.isMfaEnabled,
        mfaSessionToken,
      },
    };
  }

  // -------------------------------------------------------------
  // 2. SETUP MFA (Step A: Generate Secret & QR Code)
  // -------------------------------------------------------------
  async generateMfaSecret(userId: number | string) {
    const isGuid = typeof userId === 'string' && userId.includes('-');
    const user = await this.userRepository.findOne({
      where: isGuid ? { GUID: userId as string } : { id: Number(userId) },
    });

    if (!user) {
      throw new UnauthorizedException('User not found.');
    }

    const secret = authenticator.generateSecret();
    const otpAuthUrl = authenticator.keyuri(user.email, 'RapidCharge Hub', secret);
    const qrCodeDataUrl = await QRCode.toDataURL(otpAuthUrl);

    await this.userRepository.update(user.id, {
      mfaSecret: secret,
      isMfaEnabled: false,
    });

    return {
      statusCode: HttpStatus.OK,
      message: 'MFA setup initiated. Scan the QR code to enroll.',
      data: {
        secret,
        qrCodeDataUrl,
      },
    };
  }

  // -------------------------------------------------------------
  // 3. SETUP MFA (Step B: Confirm initial code and activate)
  // -------------------------------------------------------------
  async verifyAndEnableMfa(userId: number | string, code: string) {
    const isGuid = typeof userId === 'string' && userId.includes('-');
    const query = this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.mfaSecret');

    if (isGuid) {
      query.where('user.GUID = :guid', { guid: userId });
    } else {
      query.where('user.id = :id', { id: Number(userId) });
    }

    const user = await query.getOne();

    if (!user || !user.mfaSecret) {
      throw new BadRequestException('MFA enrollment has not been started.');
    }

    const isValid = authenticator.verify({
      token: code?.trim(),
      secret: user.mfaSecret,
    });

    if (!isValid) {
      throw new BadRequestException('Invalid 6-digit verification code.');
    }

    await this.userRepository.update(user.id, { isMfaEnabled: true });
    user.isMfaEnabled = true;

    // Return full accessToken & user payload immediately after activating 2FA
    return this.buildAuthResponse(user);
  }

  // -------------------------------------------------------------
  // 4. VERIFY MFA LOGIN (Step 2 of 2FA Login Flow)
  // -------------------------------------------------------------
  async loginWithMfa(mfaSessionToken: string, code: string) {
    if (!mfaSessionToken || typeof mfaSessionToken !== 'string') {
      throw new UnauthorizedException('MFA session token is missing or malformed.');
    }

    const cleanedToken = mfaSessionToken
      .trim()
      .replace(/^Bearer\s+/i, '')
      .replace(/^["']|["']$/g, '')
      .trim();

    if (cleanedToken.split('.').length !== 3) {
      throw new UnauthorizedException('MFA session token is not a valid JWT format.');
    }

    const authSecret = this.getAuthSecret();

    let payload: any;
    try {
      payload = this.jwtService.verify(cleanedToken, { secret: authSecret });
    } catch (err: any) {
      this.logger.error(`JWT Verification Failed: ${err?.name} - ${err?.message}`);
      throw new UnauthorizedException('MFA session expired or invalid. Please log in again.');
    }

    if (!payload.mfaPending) {
      throw new UnauthorizedException('Invalid MFA token.');
    }

    const user = await this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.mfaSecret')
      .where('user.id = :id', { id: payload.sub })
      .getOne();

    if (!user || !user.mfaSecret || !user.isMfaEnabled) {
      throw new UnauthorizedException('User not found or MFA is not active.');
    }

    if (user.status === UserStatus.SUSPENDED) {
      throw new ForbiddenException('Your account is suspended.');
    }

    if (user.isBlacklisted) {
      throw new ForbiddenException('Your account is blacklisted.');
    }

    const isValid = authenticator.verify({
      token: code?.trim(),
      secret: user.mfaSecret,
    });

    if (!isValid) {
      throw new UnauthorizedException('Invalid 6-digit MFA code.');
    }

    return this.buildAuthResponse(user);
  }

  // -------------------------------------------------------------
  // 5. HELPER: Build Final Auth Response & Access Tokens
  // -------------------------------------------------------------
  private async buildAuthResponse(user: User) {
    const payload = {
      sub: user.id,
      guid: user.GUID,
      email: user.email,
      role: user.role,
    };

    const authSecret = this.getAuthSecret();
    const refreshSecret =
      this.configService.get<string>('REFRESH_TOKEN_KEY') || authSecret;

    const accessToken = this.jwtService.sign(payload, {
      secret: authSecret,
      expiresIn: '1d',
    });

    const refreshToken = this.jwtService.sign(payload, {
      secret: refreshSecret,
      expiresIn: '7d',
    });

    await this.userRepository.update(user.id, { updatedAt: new Date() });

    return {
      statusCode: HttpStatus.OK,
      message: 'Login successful.',
      data: {
        mfaRequired: false,
        accessToken,
        refreshToken,
        user: {
          id: user.id,
          guid: user.GUID,
          email: user.email,
          name: user.name,
          role: user.role,
        },
      },
    };
  }

  // =============================================================
  // STEP 1: SEND 6-DIGIT OTP TO REGISTERED EMAIL
  // =============================================================
  async forgotPassword(dto: ForgotPasswordDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.userRepository.findOne({ where: { email } });

    // Prevent user enumeration: return 200 OK even if user does not exist
    if (!user) {
      this.logger.log(`Forgot password requested for non-existent email: ${email}`);
      return {
        statusCode: HttpStatus.OK,
        message: 'If this email is registered, a 6-digit verification code has been sent.',
      };
    }

    if (user.status === UserStatus.SUSPENDED || user.isBlacklisted) {
      throw new ForbiddenException('Your account is restricted. Contact support.');
    }

    const otp = this.utilsService.generateSixDigitOtp();
    const expiryMinutes = Number(this.configService.get<string>('FORGET_PASSWORD_TOKEN_EXPIRE_IN_MIN')) || 10;
const ttl = expiryMinutes * 60 * 1000; 

// Store OTP and attempt counter in Redis/Cache (TTL in ms for cache-manager v5)
const otpCacheKey = `forgot_otp:${email}`;
await this.cacheManager.set(
  otpCacheKey,
  JSON.stringify({ otp, attempts: 0, userId: user.id, guid: user.GUID }),
  ttl,
);

    await this.utilsService.sendForgotPasswordMail(
      user.email, user.name, otp, expiryMinutes
    );

    return {
      statusCode: HttpStatus.OK,
      message: 'A 6-digit verification code has been sent to your registered email.',
    };
  }

  async verifyResetOtp(dto: VerifyForgotPasswordDto) {
    const email = dto.email.trim().toLowerCase();
    const otpCacheKey = `forgot_otp:${email}`;
    const rawCached = await this.cacheManager.get<string>(otpCacheKey);

    if (!rawCached) {
      throw new BadRequestException('Verification code has expired or was not requested.');
    }

    const cached = typeof rawCached === 'string' ? JSON.parse(rawCached) : rawCached;

    // Limit OTP brute-force guesses to 5 attempts
    if (cached.attempts >= 5) {
      await this.cacheManager.del(otpCacheKey);
      throw new ForbiddenException('Too many invalid attempts. Please request a new code.');
    }

    if (cached.otp !== dto.otp.trim()) {
      cached.attempts += 1;
      await this.cacheManager.set(otpCacheKey, JSON.stringify(cached), 10 * 60 * 1000);
      throw new BadRequestException('Invalid 6-digit verification code.');
    }

    // OTP is valid -> delete OTP key immediately so it cannot be reused
    await this.cacheManager.del(otpCacheKey);

    const secret =
      this.configService.get<string>('VERIFY_OTP_TOKEN_SECRET') ||
      this.configService.get<string>('AUTH_TOKEN_SECRET');

    const resetSessionToken = this.jwtService.sign(
      {
        sub: cached.userId,
        guid: cached.guid,
        email,
        purpose: 'RESET_PASSWORD_VERIFIED',
      },
      {
        secret,
        expiresIn: '10m',
      },
    );

    // Store token reference in Redis to enforce single-use password update
    await this.cacheManager.set(
      `reset_session:${cached.guid}`,
      resetSessionToken,
      10 * 60 * 1000,
    );

    return {
      statusCode: HttpStatus.OK,
      message: 'Code verified. You can now set your new password.',
      data: {
        resetSessionToken,
      },
    };
  }


  // =============================================================
  // STEP 3: SET NEW PASSWORD
  // =============================================================
  async resetPassword(dto: ResetPasswordDto) {
    const cleanedToken = dto.resetSessionToken
      ?.trim()
      .replace(/^Bearer\s+/i, '')
      .replace(/^["']|["']$/g, '')
      .trim();

    if (!cleanedToken || cleanedToken.split('.').length !== 3) {
      throw new UnauthorizedException('Reset session token is missing or malformed.');
    } 
    const secret =
      this.configService.get<string>('VERIFY_OTP_TOKEN_SECRET'); 
    let payload: any;
    try {
      payload = this.jwtService.verify(cleanedToken, { secret });
      
    } catch (err: any) {
      this.logger.warn(`Reset JWT verification failed: ${err?.name} - ${err?.message}`);
      throw new UnauthorizedException('Reset session expired or invalid. Please start over.');
    }

    if (payload.purpose !== 'RESET_PASSWORD_VERIFIED') {
      throw new UnauthorizedException('Invalid reset session token.');
    }

    const sessionKey = `reset_session:${payload.guid}`;
    const storedToken = await this.cacheManager.get<string>(sessionKey);

    if (!storedToken || storedToken !== dto.resetSessionToken) {
      throw new UnauthorizedException('This reset session has already been used or expired.');
    }

    const user = await this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.id = :id', { id: payload.sub })
      .getOne();

    if (!user) {
      throw new UnauthorizedException('User not found.');
    }

    if (user.password) {
      const isSamePassword = await bcrypt.compare(dto.newPassword, user.password);
      if (isSamePassword) {
        throw new BadRequestException('New password must be different from your old password.');
      }
    }

    const hashedPassword = await bcrypt.hash(dto.newPassword, 10);

    await this.userRepository.update(user.id, {
      password: hashedPassword,
      updatedAt: new Date(),
    });

    // Clear reset session and any login lockout attempts
    await this.cacheManager.del(sessionKey);
    await this.utilsService.resetAttempts(user.email, 'login');

    return {
      statusCode: HttpStatus.OK,
      message: 'Password updated successfully. Please log in with your new password.',
    };
  }
}