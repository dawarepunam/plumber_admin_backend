import { Controller, Post, Body, HttpCode, HttpStatus } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import {
  LoginDto,
  GoogleLoginDto,
  RefreshTokenDto,
  CustomerRegisterDto,
  PlumberRegisterDto,
  PlumberLoginDto,
  CustomerLoginDto,
  SendOtpDto,
  VerifyOtpDto,
  CustomerGoogleLoginDto,
  ForgotPasswordDto,
  ResetPasswordDto,
} from './dto/auth.dto';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Email & Password Admin Login' })
  @ApiResponse({ status: 200, description: 'JWT tokens generated successfully.' })
  async login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto);
  }

  @Post('google')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Google OAuth 2.0 Admin Authentication' })
  async loginWithGoogle(@Body() dto: GoogleLoginDto) {
    return this.authService.loginWithGoogle(dto);
  }

  @Post('refresh')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Refresh Access Token' })
  async refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refresh(dto);
  }

  @Post('register/customer')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Customer Self-Registration (Mobile App)' })
  @ApiResponse({ status: 201, description: 'Customer registered and token generated.' })
  async registerCustomer(@Body() dto: CustomerRegisterDto) {
    return this.authService.registerCustomer(dto);
  }

  @Post('login/plumber')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Plumber Email/Phone & Password Login' })
  @ApiResponse({ status: 200, description: 'Plumber authenticated and profile returned.' })
  async loginPlumber(@Body() dto: PlumberLoginDto) {
    return this.authService.loginPlumber(dto);
  }

  @Post('login/supervisor')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Supervisor Email/Phone & Password Login' })
  async loginSupervisor(@Body() dto: { identifier?: string; email?: string; password?: string }) {
    return this.authService.loginSupervisor(dto);
  }

  @Post('register/plumber')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Plumber Self-Registration (Mobile App)' })
  @ApiResponse({ status: 201, description: 'Plumber registered with PENDING_VERIFICATION status.' })
  async registerPlumber(@Body() dto: PlumberRegisterDto) {
    return this.authService.registerPlumber(dto);
  }

  // --- Customer Mobile App Specific Endpoints ---

  @Post('login/customer')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Customer Email & Password Login' })
  async loginCustomer(@Body() dto: CustomerLoginDto) {
    return this.authService.loginCustomer(dto);
  }

  @Post('otp/send')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send 6-digit OTP to Customer Mobile' })
  async sendOtp(@Body() dto: SendOtpDto) {
    return this.authService.sendOtp(dto);
  }

  @Post('otp/verify')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify Mobile/Email OTP & Authenticate Customer' })
  async verifyOtp(@Body() dto: VerifyOtpDto) {
    return this.authService.verifyOtp(dto);
  }

  @Post('otp/verify-plumber')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify Email/Mobile OTP & Authenticate Plumber' })
  async verifyPlumberOtp(@Body() dto: VerifyOtpDto) {
    return this.authService.verifyPlumberOtp(dto);
  }

  @Post('google/customer')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Customer Google OAuth Sign-In & Self-Registration' })
  async loginCustomerWithGoogle(@Body() dto: CustomerGoogleLoginDto) {
    return this.authService.loginCustomerWithGoogle(dto);
  }

  @Post('google/plumber')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Plumber Google OAuth Sign-In & Self-Registration' })
  async loginPlumberWithGoogle(@Body() dto: CustomerGoogleLoginDto) {
    return this.authService.loginPlumberWithGoogle(dto);
  }

  @Post('forgot-password')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request password reset token' })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Post('reset-password')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reset customer password with token' })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

}
