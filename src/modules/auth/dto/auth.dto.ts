import { IsEmail, IsNotEmpty, IsString, MinLength, IsOptional, IsNumber, IsArray, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class LoginDto {
  @ApiProperty({ example: 'admin@plumbing.com', description: 'Admin user email' })
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @ApiProperty({ example: 'Admin@123456', description: 'User password' })
  @IsString()
  @MinLength(6)
  @IsNotEmpty()
  password: string;
}

export class GoogleLoginDto {
  @ApiProperty({ description: 'Google ID Token from Google Identity Services' })
  @IsString()
  @IsNotEmpty()
  idToken: string;
}

export class RefreshTokenDto {
  @ApiProperty({ description: 'Refresh token' })
  @IsString()
  @IsNotEmpty()
  refreshToken: string;
}

export class CustomerRegisterDto {
  @ApiProperty({ example: 'Rahul Sharma', description: 'Customer full name' })
  @IsString()
  @IsNotEmpty()
  fullName: string;

  @ApiProperty({ example: 'rahul.sharma@example.com', description: 'Customer email' })
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @ApiProperty({ example: '+91 98765 43210', description: 'Customer mobile number' })
  @IsString()
  @IsNotEmpty()
  phone: string;

  @ApiProperty({ example: 'Password@123', description: 'Customer login password' })
  @IsString()
  @MinLength(6)
  @IsNotEmpty()
  password: string;

  @ApiProperty({ example: 'Pune', description: 'City' })
  @IsString()
  @IsNotEmpty()
  city: string;

  @ApiProperty({ example: 'Viman Nagar', description: 'Area / Locality' })
  @IsString()
  @IsNotEmpty()
  area: string;

  @ApiProperty({ example: '411014', description: '6-digit Indian PIN code', required: false })
  @IsString()
  @Matches(/^[1-9][0-9]{5}$/, { message: 'PIN code must be a valid 6-digit Indian postal PIN code' })
  @IsOptional()
  pinCode?: string;

  @ApiProperty({ example: 'Maharashtra', description: 'State name', required: false })
  @IsString()
  @IsOptional()
  state?: string;

  @ApiProperty({ example: 'Flat 402, Rohan Mithila', required: false })
  @IsString()
  @IsOptional()
  addressLine?: string;
}

export class PlumberRegisterDto {
  @ApiProperty({ example: 'Sandeep Pawar', description: 'Plumber full name' })
  @IsString()
  @IsNotEmpty()
  fullName: string;

  @ApiProperty({ example: '+91 87654 32109', description: 'Plumber mobile phone' })
  @IsString()
  @IsNotEmpty()
  phone: string;

  @ApiProperty({ example: 'sandeep.plumber@example.com', required: false })
  @IsEmail()
  @IsOptional()
  email?: string;

  @ApiProperty({ example: 'Plumber@123', description: 'Account password' })
  @IsString()
  @MinLength(6)
  @IsNotEmpty()
  password: string;

  @ApiProperty({ example: 6, description: 'Years of professional experience', required: false })
  @IsNumber()
  @IsOptional()
  experienceYears?: number;

  @ApiProperty({ example: ['Pipe Repair', 'Drain Cleaning', 'Tap Installation'], isArray: true, required: false })
  @IsArray()
  @IsOptional()
  skills?: string[];

  @ApiProperty({ example: 1000, required: false })
  @IsNumber()
  @IsOptional()
  serviceRadiusMeters?: number;

  @ApiProperty({ example: '1234 5678 9012', required: false })
  @IsString()
  @IsOptional()
  aadhaarNumber?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  aadhaarDocUrl?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  bankAccountHolder?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  bankAccountNumber?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  bankIfscCode?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  upiId?: string;

  @ApiProperty({ required: false })
  @IsNumber()
  @IsOptional()
  currentLatitude?: number;

  @ApiProperty({ required: false })
  @IsNumber()
  @IsOptional()
  currentLongitude?: number;

  @ApiProperty({ example: ['Viman Nagar', 'Kalyani Nagar'], isArray: true, required: false })
  @IsArray()
  @IsOptional()
  serviceAreas?: string[];

  @ApiProperty({ example: 65, description: 'Hourly service charge', required: false })
  @IsNumber()
  @IsOptional()
  hourlyRate?: number;
}

export class CustomerLoginDto {
  @ApiProperty({ example: 'rahul.sharma@example.com', description: 'Customer email' })
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @ApiProperty({ example: 'Password@123', description: 'Customer login password' })
  @IsString()
  @IsNotEmpty()
  password: string;
}

export class SendOtpDto {
  @ApiProperty({ example: '9876543210', description: '10-digit Indian Mobile Number' })
  @IsString()
  @IsNotEmpty()
  phone: string;
}

export class VerifyOtpDto {
  @ApiProperty({ example: '9876543210', description: '10-digit Indian Mobile Number' })
  @IsString()
  @IsNotEmpty()
  phone: string;

  @ApiProperty({ example: '123456', description: '6-digit OTP' })
  @IsString()
  @IsNotEmpty()
  otp: string;
}

export class CustomerGoogleLoginDto {
  @ApiProperty({ description: 'Google ID token from Google Sign-In' })
  @IsString()
  @IsNotEmpty()
  idToken: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ example: 'customer@example.com' })
  @IsEmail()
  @IsNotEmpty()
  email: string;
}

export class ResetPasswordDto {
  @ApiProperty({ example: 'customer@example.com' })
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @ApiProperty({ example: '123456', description: '6-digit OTP or Reset Token' })
  @IsString()
  @IsNotEmpty()
  token: string;

  @ApiProperty({ example: 'NewPassword@123' })
  @IsString()
  @MinLength(6)
  @IsNotEmpty()
  newPassword: string;
}


export class PlumberLoginDto {
  @ApiProperty({ example: 'marcus.plumber@plumbing.com', description: 'Plumber email or registered phone' })
  @IsNotEmpty()
  identifier: string;

  @ApiProperty({ example: 'Plumber@123', description: 'Plumber password' })
  @IsString()
  @IsNotEmpty()
  password: string;
}
