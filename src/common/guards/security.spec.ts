import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';

describe('Security Guards (JwtAuthGuard & RolesGuard)', () => {
  const mockContext = (headers: any = {}, user: any = null): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ headers, user }),
      }),
      getHandler: () => ({}),
      getClass: () => ({}),
    }) as any;

  it('JwtAuthGuard rejects missing Authorization header', async () => {
    const guard = new JwtAuthGuard({ verifyAsync: jest.fn() } as any, { get: () => 'secret' } as any);
    await expect(guard.canActivate(mockContext({}))).rejects.toThrow(UnauthorizedException);
  });

  it('RolesGuard blocks CUSTOMER from ADMIN route', () => {
    const reflector = { getAllAndOverride: () => [UserRole.ADMIN, UserRole.SUPER_ADMIN] } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(() => guard.canActivate(mockContext({}, { role: UserRole.CUSTOMER }))).toThrow(ForbiddenException);
  });

  it('RolesGuard allows ADMIN on ADMIN route', () => {
    const reflector = { getAllAndOverride: () => [UserRole.ADMIN, UserRole.SUPER_ADMIN] } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(mockContext({}, { role: UserRole.ADMIN }))).toBe(true);
  });
});
