import { Body, Controller, Get, Inject, Param, Put } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsDefined } from 'class-validator';
import { AuditService } from '../../modules/audit/audit.service.js';
import {
  CurrentAuth,
  RequirePermissions,
  type AuthContext,
} from '../../modules/identity/http/auth.decorators.js';
import { KYSELY, type Db } from '../database/database.js';
import { ReqMeta, type RequestMeta } from '../http/request-meta.js';
import { SettingsService } from './settings.service.js';

const SETTING_VALUE_SCHEMA = [{ type: 'boolean' }, { type: 'number' }, { type: 'string' }];

export class SettingDto {
  @ApiProperty() key: string;
  @ApiProperty({ description: 'Valor JSON.', oneOf: SETTING_VALUE_SCHEMA })
  value: boolean | number | string;
  @ApiPropertyOptional({ nullable: true, type: String }) description: string | null;
  @ApiProperty() updatedAt: Date;
  @ApiPropertyOptional({ nullable: true, type: String }) updatedBy: string | null;
}

export class UpdateSettingDto {
  @ApiProperty({
    description: 'Novo valor, validado conforme a configuração.',
    oneOf: SETTING_VALUE_SCHEMA,
  })
  @IsDefined()
  value: boolean | number | string;
}

type SettingRow = Awaited<ReturnType<SettingsService['list']>>[number];
const toDto = (r: SettingRow): SettingDto => ({
  key: r.key,
  value: r.value as SettingDto['value'],
  description: r.description,
  updatedAt: r.updated_at,
  updatedBy: r.updated_by,
});

@ApiTags('admin')
@Controller('admin/settings')
@RequirePermissions('admin.access', 'settings.manage')
export class SettingsController {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Configurações do sistema',
    description:
      'Só as de valor simples; as estruturadas (pesos das recomendações) têm página própria no painel.',
  })
  @ApiOkResponse({ type: [SettingDto] })
  async list(): Promise<SettingDto[]> {
    return (await this.settings.list())
      .filter((r) => typeof r.value !== 'object' || r.value === null)
      .map(toDto);
  }

  @Put(':key')
  @ApiOperation({ summary: 'Alterar uma configuração' })
  @ApiOkResponse({ type: SettingDto })
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('key') key: string,
    @Body() dto: UpdateSettingDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<SettingDto> {
    return this.db.transaction().execute(async (trx) => {
      const row = await this.settings.set(key, dto.value, auth.userId, trx);
      await this.audit.record(
        {
          actorUserId: auth.userId,
          action: 'admin.setting_changed',
          entityType: 'system_setting',
          entityId: key,
          metadata: { value: row.value },
          meta,
        },
        trx,
      );
      return toDto(row);
    });
  }
}
