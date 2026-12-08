import { IsEmail, IsNotEmpty, IsString, Length, Matches, MinLength } from 'class-validator';

export class ForgotPasswordDto {
  @IsString()
  @IsEmail({},{message:'Please provide a valid email address.'})
  @IsNotEmpty()
  email: string;
}

export class VerifyForgotPasswordDto {
  @IsNotEmpty()
  @IsEmail({}, { message: 'Please provide a valid email address.' })
  email: string;

  @IsNotEmpty()
  @IsString()
  @Length(6, 6, { message: 'Verification code must be exactly 6 digits.' })
  @Matches(/^\d{6}$/, { message: 'Verification code must contain only digits.' })
  otp: string;

}

export class ResetPasswordDto {
  @IsNotEmpty()
  @IsString()
  resetSessionToken: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters long.' })
  newPassword: string;
}
  
