import {
  AuthResult,
  ChangePasswordDto,
  EmployeeView,
  env,
  JwtPayload,
  LoginDto,
  PATTERNS,
  rpcCall,
  SERVICES,
} from '@app/common';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ClientProxy } from '@nestjs/microservices';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { CurrentUser, Public } from './security';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(SERVICES.AUTH) private readonly auth: ClientProxy,
    @Inject(SERVICES.EMPLOYEE) private readonly employees: ClientProxy,
    private readonly jwt: JwtService,
  ) {}

  @Public()
  @UseGuards(ThrottlerGuard)
  @ApiTooManyRequestsResponse({
    description: 'More than 5 attempts per minute',
  })
  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return rpcCall<AuthResult>(this.auth, PATTERNS.AUTH_LOGIN, dto);
  }

  /** Profile of the signed-in user. */
  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: JwtPayload) {
    return rpcCall<EmployeeView>(
      this.employees,
      PATTERNS.EMPLOYEE_FIND_ONE,
      user.sub,
    );
  }

  /** Changing the password ends other sessions; this one continues with the new token returned here. */
  @ApiBearerAuth()
  @Patch('me/password')
  async changePassword(
    @CurrentUser() user: JwtPayload,
    @Body() dto: ChangePasswordDto,
  ) {
    const result = await rpcCall<{ id: number }>(
      this.employees,
      PATTERNS.EMPLOYEE_CHANGE_PASSWORD,
      { id: user.sub, dto },
    );
    const { sub, email, role, name } = user;
    const accessToken = await this.jwt.signAsync(
      { sub, email, role, name } satisfies JwtPayload,
      { expiresIn: env('JWT_EXPIRES_IN', '8h') as `${number}h` },
    );
    return { ...result, accessToken };
  }
}
