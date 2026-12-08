import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import { AttemptFailureResult } from './util.interface';
import { JwtService } from '@nestjs/jwt';
import { randomInt, randomUUID } from 'crypto';
import { resolve } from 'path';
import { readFileSync } from 'fs';
import * as nodemailer from 'nodemailer';
import { ApplicationSettingsEnum } from 'src/core/constant/app.constant';
import { User } from 'src/apis/users/entities/users.entity';
import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import * as crypto from 'crypto';
@Injectable()
export class UtilsService {
  private readonly MAX_ATTEMPT: number;
  private readonly LOCKOUT_DURATION: number;
  encryptionService: any;
private readonly logger =  new Logger(UtilsService.name);
private transporter: nodemailer.Transporter;
  constructor(
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
    private readonly configService: ConfigService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,

  ) {
    // If using ConfigService:
    this.MAX_ATTEMPT = Number(this.configService.get('MAX_ATTEMPTS'));
    this.LOCKOUT_DURATION = Number(this.configService.get('LOCKOUT_DURATION_IN_MIN'));

    this.transporter = nodemailer.createTransport({
      host: this.configService.get<string>('SMTP_HOST'),
      port: Number(this.configService.get<number>('SMTP_PORT')) || 587,
      secure: this.configService.get<string>('SMTP_SECURE') === 'true',
      auth: {
        user: this.configService.get<string>('SMTP_USER'),
        pass: this.configService.get<string>('SMTP_PASS'),
      },
    });

    // OR if reading directly from process.env:
    // this.MAX_ATTEMPT = Number(process.env.MAX_ATTEMPT ?? 5);
    // this.LOCKOUT_DURATION = Number(process.env.LOCKOUT_DURATION ?? 300);
  }


    async matchPassword(hash: string, password: string): Promise<boolean> {
    return await bcrypt.compare(password, hash);
  }

  generateSixDigitOtp(): string {
  return randomInt(100000, 1000000).toString();
}

  async recordFailedAttempt(
    identifier: string,
    purpose: string,
  ): Promise<AttemptFailureResult> {
    const attemptsKey = this.getAttemptsKey(identifier, purpose);
    const attemptsStr = await this.cacheManager.get(attemptsKey);
    let attempts: number = attemptsStr ? parseInt(attemptsStr as string, 10) : 0;
    attempts++;
    await this.cacheManager.set(attemptsKey, attempts.toString(), this.LOCKOUT_DURATION);
    if (attempts >= this.MAX_ATTEMPT) {
      return { locked: true, attempts, remaining: this.LOCKOUT_DURATION };
    }
    return { locked: false, attempts, remaining: this.MAX_ATTEMPT- attempts };
  }

    async resetAttempts(identifier: string, purpose: string): Promise<void> {
    await this.cacheManager.del(this.getAttemptsKey(identifier, purpose));
  }
   private getAttemptsKey(identifier: string, purpose: string): string {
    return `lockout:attempts:${purpose}:${identifier}`;
  }
  async createForgotPasswordToken(payload: any): Promise<{ encryptedToken: string; jwtToken: string } | null> {
   try{
    const jwtServiceClient = new JwtService({ secret: this.configService.get<string>('AUTH_TEMP_TOKEN_SECRET'),});
    const expiry = this.configService.get<string>('AUTH_TEMP_TOKEN_EXPIRY');
    const jwtToken =  await jwtServiceClient.signAsync(payload,{
     expiresIn: 10*60, // 10 minutes in seconds
      
    });
    // console.log('JWT token created successfully:', jwtToken); // Debug log
    const publicKeyPath = this.configService.get<string>('RSA_PUBLIC_KEY_PATH');
      const encryptionEnabled = this.configService.get<boolean>('AES_ENCRYPTION_ENABLE');

      if (!publicKeyPath) {
        throw new Error('ERROR_RSA_PUBLIC_KEY_NOT_CONFIGURED');
      }
      const publicKey = readFileSync(resolve(publicKeyPath), 'utf8');
      const dataToEncrypt = {
        token: jwtToken,
        expiretime: Date.now() + Number(expiry) * 60 * 1000,
        publicKey: publicKey,
        encryptionEnabled: encryptionEnabled,
      };
      const encryptionKey = this.configService.get<string>('AES_ENCRYPTION_KEY'); // or your env variable name

// Pass guaranteed string (or guard if missing)
if (!encryptionKey) {
  throw new Error('Encryption key is not configured');
}

const encryptedToken = await this.encryptData(dataToEncrypt, encryptionKey);
    console.log('Encrypted token created successfully:', encryptedToken); 
    // console.log('JWT token created successfully:', jwtToken); // Debug log
    return { encryptedToken, jwtToken };
  
   }
   catch(error){
    console.error('Error creating forgot password token:', error);
    return null;
   }
}



async encryptData(data: object | string, key: string): Promise<string> {
  try {
    const plainText = typeof data === 'string' ? data : JSON.stringify(data);
    // Derive a guaranteed 32-byte key for AES-256
    const derivedKey = crypto.createHash('sha256').update(key).digest();
    const iv = crypto.randomBytes(12);

    const cipher = crypto.createCipheriv('aes-256-gcm', derivedKey, iv);
    let encrypted = cipher.update(plainText, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag().toString('hex');

    const token = Buffer.from(
      `${iv.toString('hex')}:${authTag}:${encrypted}`,
    ).toString('base64');

    return encodeURIComponent(token);
  } catch (error) {
    this.logger.error(
      `[UtilsService] Error in encryptData: ${error instanceof Error ? error.message : error}`,
      'encryptData',
    );
    throw error;
  }
}
  async getApplicationSettingValue(
    keys: Array<ApplicationSettingsEnum | string>,
  ): Promise<Record<string, string>> {
    const settings: Record<string, string> = {};

    for (const key of keys) {
      settings[key] = this.configService.get<string>(key) ?? '';
    }

    return settings;
  }

  createResetPasswordLink(basePath: string, encodedStr: string): string {
    return `${basePath}/createPass?token=${encodedStr}`;
  }
  generateMessageIdForNotification(): string {
    return randomUUID();
  }

async sendForgotPasswordMail(
    email: string,
  userName: string,
  otp: string,
  expiryMinutes = 10,
  ): Promise<void> {
    const user = await this.userRepository.findOne({ where: { email } });
    const supportEmail =
      this.configService.get<string>('SMTP_FROM') ||
      this.configService.get<string>('SUPPORT_EMAIL') ||
      'support@rapidchargehub.com';

    const id = user?.GUID;
    const messageId = this.generateMessageIdForNotification();

    const parameters = {
      userName: user?.name ?? 'RapidCharge User',
      username: email,
      role: user?.role ? [user.role] : [],
      supportEmail,
      otp
    };

    

    try {
      await this.transporter.sendMail({
  from: `"RapidCharge Hub" <${this.configService.get<string>('SMTP_FROM')}>`,
  to: email,
  subject: `RapidCharge Hub- Your Password Reset Code (${otp})`,

  html: `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 480px; margin: auto;">
      <h2 style="color: #0f172a;">Password Reset Code - RapidCharge Hub</h2>
      <p>Hello <strong>${userName || 'User'}</strong>,</p>
      <p>Use the following 6-digit verification code to reset your password:</p>
      <div style="margin: 20px 0; padding: 14px; background-color: #f1f5f9; border-radius: 8px; text-align: center; font-size: 28px; font-weight: 700; letter-spacing: 8px; color: #059669;">
        ${otp}
      </div>
      <p>This code is valid for <strong>${expiryMinutes} minutes</strong>. Do not share it with anyone.</p>
      <p style="font-size: 12px; color: #64748b;">
        If you did not request a password reset, please ignore this email or contact 
        <a href="mailto:${supportEmail}">${supportEmail}</a>.
      </p>
    </div>
  `,
  headers: {
    'X-Message-ID': messageId,
  },
});

      this.logger.log(
        `Forgot password email sent to ${email} (UserGUID: ${id}, MessageID: ${messageId})`,
      );
    } catch (error: any) {
      this.logger.error(
        `Failed to send forgot password email to ${email}: ${error?.message}`,
        error?.stack,
      );
      throw error;
    }
  }
  extractTokenFromHeader(bearerToken: string): string | undefined {
    const [type, token] = bearerToken?.split(' ') ?? [];
    return type === 'Bearer' ? token : undefined;
  }

   async tokenClaimsExtractForgotPassword(token: string): Promise<any> {
    try {
      const jwtService = new JwtService({
        secret: this.configService.get<string>('AUTH_TEMP_TOKEN_SECRET'),
      });
      const tokenData = await jwtService.verifyAsync(token);
      return tokenData;
    } catch (error) {
      return null;
    }
  }

 

}