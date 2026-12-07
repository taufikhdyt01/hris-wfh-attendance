import {
  EmployeeView,
  isRpcError,
  JwtPayload,
  PATTERNS,
  Role,
  rpcCall,
  SERVICES,
} from '@app/common';
import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  HttpStatus,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ClientProxy, RpcException } from '@nestjs/microservices';
import { Request } from 'express';

export type AuthedRequest = Request & { user?: JwtPayload };

const IS_PUBLIC = 'isPublic';
const ROLES = 'roles';
// ponytail: per-gateway in-memory cache; a deactivated user (or a token from before a password change) keeps access for up to 30 s.
// Move to a shared cache (e.g. Redis) when running more than one gateway.
const ACCOUNT_CACHE_MS = 30_000;

/** Skips the global JWT guard. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Restricts a route to the given roles (checked after the JWT guard). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): JwtPayload =>
    ctx.switchToHttp().getRequest<AuthedRequest>().user!,
);

/**
 * Verifies the bearer token, then checks the account is still active and refreshes the role,
 * so deactivating, deleting or demoting an employee takes effect without waiting for the token to expire.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly accounts = new Map<
    number,
    { account: EmployeeView | null; expires: number }
  >();

  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @Inject(SERVICES.EMPLOYEE) private readonly employees: ClientProxy,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const [scheme, token] = req.headers.authorization?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Missing bearer token');
    }
    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    const account = await this.account(payload.sub);
    if (!account?.isActive) {
      throw new UnauthorizedException('Your account is no longer active');
    }
    // A password change ends every session started before it (within the cache window above).
    const changedAt = account.passwordChangedAt
      ? Math.floor(+new Date(account.passwordChangedAt) / 1000)
      : 0;
    if ((payload.iat ?? 0) < changedAt) {
      throw new UnauthorizedException(
        'Your password was changed, please sign in again',
      );
    }
    req.user = { ...payload, role: account.role, name: account.fullName };
    return true;
  }

  private async account(id: number): Promise<EmployeeView | null> {
    const cached = this.accounts.get(id);
    if (cached && cached.expires > Date.now()) return cached.account;
    let account: EmployeeView | null = null;
    try {
      account = await rpcCall<EmployeeView>(
        this.employees,
        PATTERNS.EMPLOYEE_FIND_ONE,
        id,
      );
    } catch (err) {
      const error = err instanceof RpcException ? err.getError() : null;
      const notFound =
        isRpcError(error) && error.statusCode === Number(HttpStatus.NOT_FOUND);
      if (!notFound) throw err;
    }
    const now = Date.now();
    if (this.accounts.size >= 1000) {
      for (const [key, entry] of this.accounts)
        if (entry.expires <= now) this.accounts.delete(key);
    }
    this.accounts.set(id, { account, expires: now + ACCOUNT_CACHE_MS });
    return account;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!roles?.length) return true;
    const { user } = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!user || !roles.includes(user.role))
      throw new ForbiddenException('You do not have access to this resource');
    return true;
  }
}
