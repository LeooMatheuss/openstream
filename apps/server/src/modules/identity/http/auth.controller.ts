import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { Errors } from '../../../platform/http/problem.js';
import { ReqMeta, type RequestMeta } from '../../../platform/http/request-meta.js';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import { AccountService } from '../application/account.service.js';
import { AuthService } from '../application/auth.service.js';
import type { IssuedTokens } from '../application/session.service.js';
import { COOKIE_REFRESH } from '../identity.constants.js';
import { clearAuthCookies, COOKIE_DEVICE, setAuthCookies } from './auth.cookies.js';
import { CurrentAuth, Public, type AuthContext } from './auth.decorators.js';
import {
  AcceptedDto,
  AuthSessionDto,
  EmailDto,
  LoginDto,
  RefreshDto,
  RegisterDto,
  ResetPasswordDto,
  TokenDto,
} from './dto/auth.dto.js';

const HOUR = 3600;

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly auth: AuthService,
    private readonly account: AccountService,
  ) {}

  @Post('register')
  @Public()
  @HttpCode(202)
  @RateLimit({ name: 'auth.register', limit: 5, windowSeconds: HOUR })
  @ApiOperation({ summary: 'Criar conta (envia e-mail de verificação)' })
  @ApiAcceptedResponse({ type: AcceptedDto })
  async register(@Body() dto: RegisterDto, @ReqMeta() meta: RequestMeta): Promise<AcceptedDto> {
    await this.auth.register(dto, meta);
    return { message: 'Se o e-mail puder ser usado, enviaremos um link de confirmação.' };
  }

  @Post('verify-email')
  @Public()
  @HttpCode(204)
  @RateLimit({ name: 'auth.verify', limit: 20, windowSeconds: HOUR })
  @ApiOperation({ summary: 'Confirmar e-mail com o token recebido' })
  @ApiNoContentResponse()
  async verifyEmail(@Body() dto: TokenDto, @ReqMeta() meta: RequestMeta): Promise<void> {
    await this.auth.verifyEmail(dto.token, meta);
  }

  @Post('resend-verification')
  @Public()
  @HttpCode(202)
  @RateLimit({ name: 'auth.resend', limit: 5, windowSeconds: HOUR })
  @ApiOperation({ summary: 'Reenviar e-mail de verificação' })
  @ApiAcceptedResponse({ type: AcceptedDto })
  async resend(@Body() dto: EmailDto): Promise<AcceptedDto> {
    await this.auth.resendVerification(dto.email);
    return { message: 'Se a conta existir e não estiver confirmada, enviaremos um novo link.' };
  }

  @Post('login')
  @Public()
  @HttpCode(200)
  @RateLimit({ name: 'auth.login', limit: 10, windowSeconds: 60 })
  @ApiOperation({ summary: 'Entrar' })
  @ApiOkResponse({ type: AuthSessionDto })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AuthSessionDto> {
    const cookies = req.cookies as Record<string, string> | undefined;
    const tokens = await this.auth.login(
      dto.email,
      dto.password,
      {
        id: dto.deviceId ?? cookies?.[COOKIE_DEVICE],
        name: dto.deviceName,
        platform: dto.platform,
      },
      meta,
    );
    return this.respond(tokens, dto.delivery ?? 'cookie', res);
  }

  @Post('refresh')
  @Public()
  @HttpCode(200)
  @RateLimit({ name: 'auth.refresh', limit: 60, windowSeconds: 60 })
  @ApiOperation({ summary: 'Renovar tokens (rotação do refresh token)' })
  @ApiOkResponse({ type: AuthSessionDto })
  async refresh(
    @Body() dto: RefreshDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AuthSessionDto> {
    const fromCookie = (req.cookies as Record<string, string> | undefined)?.[COOKIE_REFRESH];
    const token = dto.refreshToken ?? fromCookie;
    if (!token) throw Errors.unauthorized('Sessão expirada. Entre novamente.');
    try {
      const tokens = await this.auth.refresh(token, meta);
      return await this.respond(tokens, dto.refreshToken ? 'body' : 'cookie', res);
    } catch (error) {
      if (!dto.refreshToken) clearAuthCookies(res, this.config);
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'Sair (encerra a sessão atual)' })
  @ApiNoContentResponse()
  async logout(
    @CurrentAuth() auth: AuthContext,
    @Res({ passthrough: true }) res: Response,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.auth.logout(auth.userId, auth.sessionId, meta);
    clearAuthCookies(res, this.config);
  }

  @Post('forgot-password')
  @Public()
  @HttpCode(202)
  @RateLimit({ name: 'auth.forgot', limit: 5, windowSeconds: HOUR })
  @ApiOperation({ summary: 'Solicitar redefinição de senha' })
  @ApiAcceptedResponse({ type: AcceptedDto })
  async forgot(@Body() dto: EmailDto, @ReqMeta() meta: RequestMeta): Promise<AcceptedDto> {
    await this.auth.forgotPassword(dto.email, meta);
    return { message: 'Se a conta existir, enviaremos um link para redefinir a senha.' };
  }

  @Post('reset-password')
  @Public()
  @HttpCode(204)
  @RateLimit({ name: 'auth.reset', limit: 10, windowSeconds: HOUR })
  @ApiOperation({ summary: 'Redefinir senha com o token recebido' })
  @ApiNoContentResponse()
  async reset(@Body() dto: ResetPasswordDto, @ReqMeta() meta: RequestMeta): Promise<void> {
    await this.auth.resetPassword(dto.token, dto.password, meta);
  }

  private async respond(
    tokens: IssuedTokens,
    delivery: 'cookie' | 'body',
    res: Response,
  ): Promise<AuthSessionDto> {
    if (delivery === 'cookie') setAuthCookies(res, tokens, this.config);
    return {
      user: await this.account.me(tokens.userId),
      sessionId: tokens.sessionId,
      deviceId: tokens.deviceId,
      accessTokenExpiresIn: tokens.accessTokenExpiresIn,
      ...(delivery === 'body'
        ? { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken }
        : {}),
    };
  }
}
