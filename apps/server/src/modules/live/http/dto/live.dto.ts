import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsDate,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PageQueryDto } from '../../../../platform/http/pagination.dto.js';
import { LIVE_CATEGORIES } from '../../domain/channel-rules.js';

const STATUSES = ['draft', 'published', 'suspended'] as const;
const SOURCES = ['push', 'pull'] as const;
const HEALTH = ['unknown', 'online', 'unstable', 'offline'] as const;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

// ---------- Painel ----------

export class ChannelInputDto {
  @ApiProperty({ maxLength: 120 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiProperty({ enum: LIVE_CATEGORIES })
  @IsIn(LIVE_CATEGORIES)
  category: (typeof LIVE_CATEGORIES)[number];

  @ApiProperty({ example: 'BR' })
  @Matches(/^[A-Z]{2}$/, { message: 'Use o código ISO do país (ex.: BR).' })
  country: string;

  @ApiProperty({ example: 'pt-BR' })
  @Matches(/^[a-z]{2,3}(-[A-Z]{2})?$/, { message: 'Use o código do idioma (ex.: pt-BR).' })
  language: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  maturityRatingId?: string | null;

  @ApiProperty({
    enum: SOURCES,
    description: 'push: o parceiro envia o sinal; pull: captar um HLS oficial',
  })
  @IsIn(SOURCES)
  sourceKind: (typeof SOURCES)[number];

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'HLS oficial (https), só para pull',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  sourceUrl?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, description: 'Guia XMLTV (http/https)' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  epgUrl?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Identificador do canal no XMLTV',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  epgChannelId?: string | null;
}

export class ChannelQueryDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional({ enum: STATUSES })
  @IsOptional()
  @IsIn(STATUSES)
  status?: (typeof STATUSES)[number];
}

export class SuspendChannelDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(2000) reason: string;
}

export class ChannelSummaryDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: LIVE_CATEGORIES }) category: string;
  @ApiProperty({ enum: STATUSES }) status: string;
  @ApiProperty({ enum: SOURCES }) sourceKind: string;
  @ApiProperty({ enum: HEALTH }) health: string;
  @ApiPropertyOptional({ nullable: true, type: Date }) healthCheckedAt: Date | null;
  @ApiProperty({ description: 'Tem licença aprovada e válida agora' }) licensed: boolean;
  @ApiPropertyOptional({ nullable: true, type: String }) logoUrl: string | null;
}

export class ChannelPageDto {
  @ApiProperty({ type: [ChannelSummaryDto] }) items: ChannelSummaryDto[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() pageSize: number;
}

export class IngestDto {
  @ApiProperty({ description: 'Modelo do endereço SRT; CHAVE é substituída pela chave gerada' })
  srt: string;
  @ApiProperty({ description: 'Modelo do endereço RTMP' }) rtmp: string;
}

export class ChannelLicenseRefDto {
  @ApiProperty() id: string;
  @ApiProperty() status: string;
  @ApiProperty() licensor: string;
  @ApiProperty() validFrom: string;
  @ApiPropertyOptional({ nullable: true, type: String }) validUntil: string | null;
}

export class HealthCheckDto {
  @ApiProperty() checkedAt: Date;
  @ApiProperty({ enum: HEALTH }) health: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) bitrateKbps: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) width: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) height: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) detail: string | null;
}

export class UpcomingProgramDto {
  @ApiProperty() startsAt: Date;
  @ApiProperty() endsAt: Date;
  @ApiProperty() title: string;
}

export class ChannelAdminDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) description: string | null;
  @ApiProperty({ enum: LIVE_CATEGORIES }) category: string;
  @ApiProperty() country: string;
  @ApiProperty() language: string;
  @ApiPropertyOptional({ nullable: true, type: String }) maturityRatingId: string | null;
  @ApiProperty({ enum: STATUSES }) status: string;
  @ApiProperty({ enum: SOURCES }) sourceKind: string;
  @ApiPropertyOptional({ nullable: true, type: String }) sourceUrl: string | null;
  @ApiProperty() hasStreamKey: boolean;
  @ApiPropertyOptional({ nullable: true, type: Date }) streamKeyRotatedAt: Date | null;
  @ApiPropertyOptional({ nullable: true, type: IngestDto }) ingest: IngestDto | null;
  @ApiPropertyOptional({ nullable: true, type: String }) epgUrl: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) epgChannelId: string | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) epgSyncedAt: Date | null;
  @ApiPropertyOptional({ nullable: true, type: String }) epgError: string | null;
  @ApiProperty({ type: [UpcomingProgramDto] }) upcoming: UpcomingProgramDto[];
  @ApiProperty({ enum: HEALTH }) health: string;
  @ApiPropertyOptional({ nullable: true, type: Date }) healthCheckedAt: Date | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) healthChangedAt: Date | null;
  @ApiPropertyOptional({ nullable: true, type: String }) videoCodec: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) width: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) height: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) bitrateKbps: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) logoUrl: string | null;
  @ApiProperty() licensed: boolean;
  @ApiProperty({ type: [ChannelLicenseRefDto] }) licenses: ChannelLicenseRefDto[];
  @ApiProperty({ type: [HealthCheckDto] }) recentChecks: HealthCheckDto[];
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
}

export class StreamKeyDto {
  @ApiProperty({ description: 'Mostrada uma única vez; guardamos só o hash' }) streamKey: string;
  @ApiProperty() srtUrl: string;
  @ApiProperty() rtmpUrl: string;
}

export class GuideImportDto {
  @ApiProperty() imported: number;
  @ApiPropertyOptional({ nullable: true, type: Date }) from: Date | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) to: Date | null;
}

// ---------- App ----------

export class LiveListQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional({ enum: LIVE_CATEGORIES })
  @IsOptional()
  @IsIn(LIVE_CATEGORIES)
  category?: string;
}

export class GuideQueryDto {
  @ApiPropertyOptional({ description: 'Início da janela (ISO 8601); padrão: agora' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @ApiPropertyOptional({ default: 6, minimum: 1, maximum: 24 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  hours: number = 6;
}

export class ProgramDto {
  @ApiProperty() title: string;
  @ApiPropertyOptional({ nullable: true, type: String }) subtitle: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) description: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) category: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) rating: string | null;
  @ApiProperty() startsAt: Date;
  @ApiProperty() endsAt: Date;
}

export class LiveChannelCardDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) logoUrl: string | null;
  @ApiProperty({ enum: LIVE_CATEGORIES }) category: string;
  @ApiProperty() country: string;
  @ApiProperty() language: string;
  @ApiPropertyOptional({ nullable: true, type: String }) maturityRatingId: string | null;
  @ApiProperty({ enum: HEALTH }) health: string;
  @ApiProperty() favorite: boolean;
}

export class LiveChannelDto extends LiveChannelCardDto {
  @ApiPropertyOptional({ nullable: true, type: ProgramDto }) now: ProgramDto | null;
  @ApiPropertyOptional({ nullable: true, type: ProgramDto }) next: ProgramDto | null;
}

export class LiveLicenseDto {
  @ApiProperty() kind: string;
  @ApiPropertyOptional({ nullable: true, type: String }) ccVariant: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) attribution: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) sourceUrl: string | null;
}

export class LiveChannelDetailDto extends LiveChannelDto {
  @ApiPropertyOptional({ nullable: true, type: String }) description: string | null;
  @ApiProperty({ type: [ProgramDto], description: 'Programação das próximas 24 horas' })
  schedule: ProgramDto[];
  @ApiProperty({ type: LiveLicenseDto }) license: LiveLicenseDto;
}

export class GuideChannelDto extends LiveChannelCardDto {
  @ApiProperty({ type: [ProgramDto] }) programs: ProgramDto[];
}

export class GuideDto {
  @ApiProperty() from: Date;
  @ApiProperty() to: Date;
  @ApiProperty({ type: [GuideChannelDto] }) channels: GuideChannelDto[];
}
