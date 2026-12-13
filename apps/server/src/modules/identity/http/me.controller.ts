import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
} from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { Errors } from '../../../platform/http/problem.js';
import { ReqMeta, type RequestMeta } from '../../../platform/http/request-meta.js';
import { RateLimit } from '../../../platform/rate-limit/rate-limit.js';
import { AuditService } from '../../audit/audit.service.js';
import { AccountService } from '../application/account.service.js';
import { AuthService } from '../application/auth.service.js';
import { DataExportService } from '../application/data-export.service.js';
import { SessionService } from '../application/session.service.js';
import { clearAuthCookies } from './auth.cookies.js';
import { CurrentAuth, type AuthContext } from './auth.decorators.js';
import {
  ChangePasswordDto,
  ConfirmPasswordDto,
  MeDto,
  SessionDto,
  UpdateMeDto,
} from './dto/me.dto.js';
import { toSessionDto } from './mappers.js';

@ApiTags('me')
@Controller('me')
export class MeController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(KYSELY) private readonly db: Db,
    private readonly account: AccountService,
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly dataExport: DataExportService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Conta autenticada, funções e permissões' })
  @ApiOkResponse({ type: MeDto })
  me(@CurrentAuth() auth: AuthContext): Promise<MeDto> {
    return this.account.me(auth.userId);
  }

  @Patch()
  @ApiOperation({ summary: 'Atualizar dados da conta' })
  @ApiOkResponse({ type: MeDto })
  update(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: UpdateMeDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MeDto> {
    return this.account.update(auth.userId, dto, meta);
  }

  @Post('password')
  @HttpCode(204)
  @RateLimit({ name: 'me.password', limit: 10, windowSeconds: 3600 })
  @ApiOperation({ summary: 'Trocar a senha (encerra as outras sessões)' })
  @ApiNoContentResponse()
  async changePassword(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ChangePasswordDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.auth.changePassword(
      auth.userId,
      auth.sessionId,
      dto.currentPassword,
      dto.newPassword,
      meta,
    );
  }

  @Post('deletion')
  @HttpCode(204)
  @RateLimit({ name: 'me.deletion', limit: 5, windowSeconds: 3600 })
  @ApiOperation({ summary: 'Excluir a conta e os dados pessoais (irreversível)' })
  @ApiNoContentResponse()
  async deleteAccount(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ConfirmPasswordDto,
    @Res({ passthrough: true }) res: Response,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.account.deleteAccount(auth.userId, dto.password, meta);
    clearAuthCookies(res, this.config);
  }

  @Get('data-export')
  @RateLimit({ name: 'me.data-export', limit: 5, windowSeconds: 3600 })
  @ApiOperation({
    summary: 'Baixar uma cópia dos dados pessoais da conta (LGPD, art. 18), em JSON',
  })
  @ApiProduces('application/json')
  @ApiOkResponse({ description: 'Arquivo JSON com conta, perfis, atividade e acessos' })
  async exportData(
    @CurrentAuth() auth: AuthContext,
    @Res({ passthrough: true }) res: Response,
    @ReqMeta() meta: RequestMeta,
  ): Promise<unknown> {
    const data = await this.dataExport.export(auth.userId, meta);
    const day = data.generatedAt.slice(0, 10);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="open-stream-meus-dados-${day}.json"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    return data;
  }

  @Get('sessions')
  @ApiOperation({ summary: 'Sessões ativas da conta' })
  @ApiOkResponse({ type: [SessionDto] })
  async listSessions(@CurrentAuth() auth: AuthContext): Promise<SessionDto[]> {
    const rows = await this.sessions.listForUser(auth.userId);
    return rows.map((r) => toSessionDto(r, auth.sessionId));
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Encerrar uma sessão' })
  @ApiNoContentResponse()
  async revokeSession(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      const ok = await this.sessions.revokeForUser(trx, auth.userId, id, 'revoked_by_user');
      if (!ok) throw Errors.notFound('Sessão não encontrada.');
      await this.audit.record(
        {
          actorUserId: auth.userId,
          action: 'auth.session_revoked',
          entityType: 'session',
          entityId: id,
          meta,
        },
        trx,
      );
    });
    await this.sessions.publishRevocations([id]);
  }

  @Post('sessions/revoke-others')
  @HttpCode(204)
  @ApiOperation({ summary: 'Encerrar todas as outras sessões' })
  @ApiNoContentResponse()
  async revokeOthers(
    @CurrentAuth() auth: AuthContext,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    const ids = await this.db.transaction().execute(async (trx) => {
      const revoked = await this.sessions.revokeAllForUser(
        trx,
        auth.userId,
        'revoked_by_user',
        auth.sessionId,
      );
      await this.audit.record(
        {
          actorUserId: auth.userId,
          action: 'auth.other_sessions_revoked',
          entityType: 'user',
          entityId: auth.userId,
          metadata: { count: revoked.length },
          meta,
        },
        trx,
      );
      return revoked;
    });
    await this.sessions.publishRevocations(ids);
  }
}
