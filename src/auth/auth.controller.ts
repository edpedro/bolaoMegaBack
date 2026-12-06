import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { requestMeta } from '../common/utils/request-meta.util';
import {
  AuthSession,
  AuthService,
  AuthUserView,
  CpfStatusView,
  RegisteredUser,
} from './auth.service';
import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH } from './auth.constants';
import { CheckCpfDto } from './dto/check-cpf.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Cadastra um novo participante (perfil USER)' })
  register(
    @Body() dto: RegisterDto,
    @Req() request: Request,
  ): Promise<RegisteredUser> {
    return this.authService.register(dto, requestMeta(request));
  }

  @Public()
  @Post('cpf/status')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Verifica se o CPF ja possui cadastro' })
  checkCpf(@Body() dto: CheckCpfDto): Promise<CpfStatusView> {
    return this.authService.checkCpf(dto);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Autentica apenas pelo CPF' })
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ accessToken: string; user: AuthUserView }> {
    const session = await this.authService.login(dto, requestMeta(request));
    this.setRefreshCookie(response, session);
    return { accessToken: session.accessToken, user: session.user };
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Renova o access token usando o refresh cookie' })
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ accessToken: string; user: AuthUserView }> {
    const tokens = this.readRefreshCookie(request);
    let lastError: Error | undefined;

    for (const token of tokens) {
      try {
        const session = await this.authService.refresh(
          token,
          requestMeta(request),
        );
        this.setRefreshCookie(response, session);
        return { accessToken: session.accessToken, user: session.user };
      } catch (error) {
        lastError = error as Error;
      }
    }

    throw lastError ?? this.invalidRefreshToken();
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoga a sessao atual' })
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const tokens = this.readRefreshCookie(request);
    for (const token of tokens) {
      await this.authService.logout(token, requestMeta(request));
    }
    this.clearRefreshCookie(response);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Retorna o usuario autenticado' })
  me(@CurrentUser() user: AuthenticatedUser): AuthenticatedUser {
    return user;
  }

  private readRefreshCookie(request: Request): string[] {
    const cookies = request.cookies as
      | Record<string, string | string[]>
      | undefined;
    const value = cookies?.[REFRESH_COOKIE_NAME];
    return Array.isArray(value) ? value : value ? [value] : [];
  }

  private setRefreshCookie(response: Response, session: AuthSession): void {
    const secure = this.config.get<string>('NODE_ENV') === 'production';
    const sameSite: 'lax' | 'none' = secure ? 'none' : 'lax';
    const commonOptions = {
      httpOnly: true,
      secure,
      sameSite,
      expires: session.refreshTokenExpiresAt,
    };

    response.cookie(REFRESH_COOKIE_NAME, session.refreshToken, {
      ...commonOptions,
      path: REFRESH_COOKIE_PATH,
    });

    response.cookie(REFRESH_COOKIE_NAME, '', {
      ...commonOptions,
      path: '/api/v1/auth',
      expires: new Date(0),
    });
  }

  private clearRefreshCookie(response: Response): void {
    const secure = this.config.get<string>('NODE_ENV') === 'production';
    const sameSite: 'lax' | 'none' = secure ? 'none' : 'lax';
    response.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      secure,
      sameSite,
      path: REFRESH_COOKIE_PATH,
    });
    response.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      secure,
      sameSite,
      path: '/api/v1/auth',
    });
  }

  private invalidRefreshToken(): UnauthorizedException {
    return new UnauthorizedException({
      code: 'INVALID_REFRESH_TOKEN',
      message: 'Sessao invalida ou expirada',
    });
  }
}
