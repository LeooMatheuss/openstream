import { Controller, Get, Query, StreamableFile } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { RequirePermissions } from '../identity/http/auth.decorators.js';
import { csvFile } from '../../platform/http/csv.js';
import { AUDIT_EXPORT_MAX, AuditService } from './audit.service.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class AuditQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() actorUserId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) entityType?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) entityId?: string;
  @ApiPropertyOptional({ example: 'auth.login_failed' })
  @IsOptional()
  @Matches(/^[a-z_]+(\.[a-z_]+)+$/)
  action?: string;
  @ApiPropertyOptional({ example: '2026-12-01', description: 'Desde (dia local, inclusive)' })
  @IsOptional()
  @Matches(DATE, { message: 'Use o formato AAAA-MM-DD.' })
  from?: string;
  @ApiPropertyOptional({ example: '2026-12-31', description: 'Até (dia local, inclusive)' })
  @IsOptional()
  @Matches(DATE, { message: 'Use o formato AAAA-MM-DD.' })
  to?: string;
  @ApiPropertyOptional({ description: 'Cursor retornado em nextCursor.' })
  @IsOptional()
  @IsUUID()
  before?: string;
  @ApiPropertyOptional({ default: 50, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit: number = 50;
}

export class AuditLogDto {
  @ApiProperty() id: string;
  @ApiProperty() occurredAt: Date;
  @ApiPropertyOptional({ nullable: true, type: String }) actorUserId: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) actorEmail: string | null;
  @ApiProperty() action: string;
  @ApiProperty() entityType: string;
  @ApiPropertyOptional({ nullable: true, type: String }) entityId: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) ip: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) userAgent: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) requestId: string | null;
  @ApiProperty({ type: 'object', additionalProperties: true }) metadata: Record<string, unknown>;
}

export class AuditLogPageDto {
  @ApiProperty({ type: [AuditLogDto] }) items: AuditLogDto[];
  @ApiPropertyOptional({ nullable: true, type: String }) nextCursor: string | null;
}

@ApiTags('admin')
@Controller('admin/audit-logs')
@RequirePermissions('admin.access', 'audit.read')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get('export')
  @ApiOperation({
    summary: `Exportar a trilha filtrada em CSV (até ${AUDIT_EXPORT_MAX} linhas, mais recentes primeiro)`,
  })
  @ApiProduces('text/csv')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async export(@Query() query: AuditQueryDto): Promise<StreamableFile> {
    const page = await this.audit.list({ ...query, before: undefined, limit: AUDIT_EXPORT_MAX });
    return csvFile(
      'auditoria.csv',
      [
        'occurred_at',
        'action',
        'entity_type',
        'entity_id',
        'actor_user_id',
        'actor_email',
        'ip',
        'request_id',
        'metadata',
      ],
      page.items.map((r) => [
        r.occurred_at,
        r.action,
        r.entity_type,
        r.entity_id,
        r.actor_user_id,
        r.actor_email,
        r.ip,
        r.request_id,
        r.metadata,
      ]),
    );
  }

  @Get()
  @ApiOperation({ summary: 'Trilha de auditoria (mais recentes primeiro)' })
  @ApiOkResponse({ type: AuditLogPageDto })
  async list(@Query() query: AuditQueryDto): Promise<AuditLogPageDto> {
    const page = await this.audit.list(query);
    return {
      nextCursor: page.nextCursor,
      items: page.items.map((r) => ({
        id: r.id,
        occurredAt: r.occurred_at,
        actorUserId: r.actor_user_id,
        actorEmail: r.actor_email,
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        ip: r.ip,
        userAgent: r.user_agent,
        requestId: r.request_id,
        metadata: r.metadata,
      })),
    };
  }
}
