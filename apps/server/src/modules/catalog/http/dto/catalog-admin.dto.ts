import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { OFFER_TYPES, TITLE_KINDS } from './catalog.dto.js';

export const TITLE_STATUSES = ['published', 'hidden'] as const;
export const MATCH_STATUSES = ['pending', 'accepted', 'rejected', 'created'] as const;
export const SYNC_KINDS = [
  'tmdb-lists',
  'tmdb-changes',
  'tmdb-reference',
  'internet-archive',
  'wikidata',
  'search-reindex',
] as const;
const TMDB_ID = /^(movie|tv)\/\d{1,10}$/;

class PageQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page: number = 1;

  @ApiPropertyOptional({ default: 25, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 25;
}

export class AdminTitleQueryDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional({ enum: TITLE_STATUSES })
  @IsOptional()
  @IsIn(TITLE_STATUSES)
  status?: (typeof TITLE_STATUSES)[number];
  @ApiPropertyOptional({ enum: TITLE_KINDS })
  @IsOptional()
  @IsIn(TITLE_KINDS)
  kind?: (typeof TITLE_KINDS)[number];
}

export class AdminTitleSummaryDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: TITLE_KINDS }) kind: string;
  @ApiProperty({ enum: TITLE_STATUSES }) status: string;
  @ApiProperty() title: string;
  @ApiProperty() originalTitle: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) year: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) posterUrl: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) maturityRatingId: string | null;
  @ApiProperty() popularity: number;
  @ApiPropertyOptional({ nullable: true, type: Date }) lastSyncedAt: Date | null;
}

export class AdminTitlePageDto {
  @ApiProperty({ type: [AdminTitleSummaryDto] }) items: AdminTitleSummaryDto[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() pageSize: number;
}

export class AdminExternalIdDto {
  @ApiProperty() source: string;
  @ApiProperty() externalId: string;
  @ApiPropertyOptional({ nullable: true, type: String }) url: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) licenseUrl: string | null;
}

export class CopyrightHintDto {
  @ApiProperty({ description: 'Item do Wikidata (ex.: Q19652 = domínio público).' }) id: string;
  @ApiProperty() label: string;
}

export class AdminOfferDto {
  @ApiProperty() provider: string;
  @ApiProperty({ enum: OFFER_TYPES }) type: string;
  @ApiProperty() region: string;
  @ApiProperty() source: string;
  @ApiProperty() link: string;
}

export class AdminTitleDetailDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: TITLE_KINDS }) kind: string;
  @ApiProperty({ enum: TITLE_STATUSES }) status: string;
  @ApiPropertyOptional({ nullable: true, type: String }) hiddenReason: string | null;
  @ApiProperty() title: string;
  @ApiProperty() originalTitle: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) year: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) maturityRatingId: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) posterUrl: string | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) lastSyncedAt: Date | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty({ type: [AdminExternalIdDto] }) externalIds: AdminExternalIdDto[];
  @ApiProperty({
    type: [CopyrightHintDto],
    description: 'Situação de direitos segundo o Wikidata. Apenas indício para revisão humana.',
  })
  copyrightHints: CopyrightHintDto[];
  @ApiProperty({ type: [AdminOfferDto] }) offers: AdminOfferDto[];
}

export class SetTitleStatusDto {
  @ApiProperty({ enum: TITLE_STATUSES })
  @IsIn(TITLE_STATUSES)
  status: (typeof TITLE_STATUSES)[number];

  @ApiPropertyOptional({ description: 'Obrigatório para ocultar.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class TmdbSearchQueryDto {
  @ApiProperty({ enum: TITLE_KINDS }) @IsIn(TITLE_KINDS) kind: (typeof TITLE_KINDS)[number];
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(200) q: string;
}

export class TmdbSearchResultDto {
  @ApiProperty({ example: 'movie/653' }) tmdbId: string;
  @ApiProperty() title: string;
  @ApiProperty() originalTitle: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) year: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) posterUrl: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) overview: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Já está no catálogo.' })
  titleId: string | null;
}

export class ImportTitleDto {
  @ApiProperty({ example: 'movie/653', description: 'Tipo e id do TMDB (movie/ID ou tv/ID).' })
  @Matches(TMDB_ID)
  tmdbId: string;
}

export class ImportResultDto {
  @ApiProperty() titleId: string;
  @ApiProperty() created: boolean;
}

export class TriggerSyncDto {
  @ApiProperty({ enum: SYNC_KINDS }) @IsIn(SYNC_KINDS) kind: (typeof SYNC_KINDS)[number];
}

export class TriggerSyncResultDto {
  @ApiProperty({
    description: 'Falso se uma execução igual já foi enfileirada há menos de 1 minuto.',
  })
  queued: boolean;
}

export class SyncRunDto {
  @ApiProperty() id: string;
  @ApiProperty() kind: string;
  @ApiProperty({ enum: ['running', 'succeeded', 'failed'] }) status: string;
  @ApiProperty() startedAt: Date;
  @ApiPropertyOptional({ nullable: true, type: Date }) finishedAt: Date | null;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'number' } })
  stats: Record<string, number>;
  @ApiPropertyOptional({ nullable: true, type: String }) error: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) triggeredBy: string | null;
}

export class QueueStatDto {
  @ApiProperty() type: string;
  @ApiProperty({ enum: ['queued', 'running', 'succeeded', 'failed'] }) status: string;
  @ApiProperty() count: number;
}

export class JobFailureDto {
  @ApiProperty() id: string;
  @ApiProperty() type: string;
  @ApiProperty({ type: 'object', additionalProperties: true }) payload: Record<string, unknown>;
  @ApiProperty() attempts: number;
  @ApiPropertyOptional({ nullable: true, type: String }) error: string | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) finishedAt: Date | null;
}

export class SyncOverviewDto {
  @ApiProperty() tmdbConfigured: boolean;
  @ApiProperty({ type: [SyncRunDto] }) runs: SyncRunDto[];
  @ApiProperty({ type: [QueueStatDto] }) queue: QueueStatDto[];
  @ApiProperty({ type: [JobFailureDto] }) failures: JobFailureDto[];
}

export class MatchQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: MATCH_STATUSES, default: 'pending' })
  @IsOptional()
  @IsIn(MATCH_STATUSES)
  status: (typeof MATCH_STATUSES)[number] = 'pending';
}

export class MatchSuggestionDto {
  @ApiPropertyOptional({ nullable: true, type: String }) titleId: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) tmdbId: string | null;
  @ApiProperty() title: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) year: number | null;
}

export class MatchCandidateDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: ['internet_archive'] }) source: string;
  @ApiProperty() externalId: string;
  @ApiProperty() url: string;
  @ApiProperty() title: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) year: number | null;
  @ApiProperty() licenseUrl: string;
  @ApiPropertyOptional({ nullable: true, type: String }) description: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) posterUrl: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) score: number | null;
  @ApiProperty({ enum: MATCH_STATUSES }) status: string;
  @ApiPropertyOptional({ nullable: true, type: MatchSuggestionDto })
  suggestion: MatchSuggestionDto | null;
  @ApiPropertyOptional({ nullable: true, type: String }) resolvedTitleId: string | null;
  @ApiProperty() createdAt: Date;
}

export class MatchPageDto {
  @ApiProperty({ type: [MatchCandidateDto] }) items: MatchCandidateDto[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() pageSize: number;
}

export class ResolveMatchDto {
  @ApiProperty({
    enum: ['link', 'create', 'reject'],
    description:
      'link: ligar a um título; create: criar título com os dados do acervo; reject: descartar.',
  })
  @IsIn(['link', 'create', 'reject'])
  action: 'link' | 'create' | 'reject';

  @ApiPropertyOptional({ description: 'Título do catálogo (para link).' })
  @IsOptional()
  @IsUUID()
  titleId?: string;

  @ApiPropertyOptional({
    example: 'movie/653',
    description: 'Importar do TMDB e ligar (para link).',
  })
  @IsOptional()
  @Matches(TMDB_ID)
  tmdbId?: string;
}

export class ResolveMatchResultDto {
  @ApiPropertyOptional({ nullable: true, type: String }) titleId: string | null;
}
