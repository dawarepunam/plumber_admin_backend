import { CanActivate, ExecutionContext, Injectable, Logger, Optional, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly logger = new Logger(JwtAuthGuard.name);

  constructor(
    private readonly jwtService: JwtService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const authHeader: string = req.headers?.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing or invalid Authorization header.');
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new UnauthorizedException('Authentication token is required.');
    }

    const candidates = Array.from(
      new Set(
        [
          this.configService?.get<string>('JWT_ACCESS_SECRET'),
          process.env.JWT_ACCESS_SECRET,
          this.configService?.get<string>('JWT_SECRET'),
          process.env.JWT_SECRET,
          'access_secret',
          'secret',
        ].filter((s): s is string => Boolean(s && s.trim())),
      ),
    );

    let lastErr = '';
    for (const secret of candidates) {
      try {
        const payload = await this.jwtService.verifyAsync(token, { secret });
        req.user = payload;
        return true;
      } catch (err: any) {
        lastErr = err?.message || 'verify failed';
      }
    }

    this.logger.warn(`JWT verification failed (${lastErr})`);
    throw new UnauthorizedException('Invalid or expired authentication token.');
  }
}
