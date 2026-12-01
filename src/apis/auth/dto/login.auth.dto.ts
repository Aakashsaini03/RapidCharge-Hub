import{IsNotEmpty, IsString, IsEmail} from 'class-validator';

export class LoginDto {
   @IsNotEmpty()
   @IsString()
   role:string

    @IsNotEmpty()
    @IsEmail()
    email: string;

    @IsNotEmpty()
    @IsString()
    password: string;
}