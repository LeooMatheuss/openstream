import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { PageQueryDto } from '../../../../platform/http/pagination.dto.js';
import { ANIME_LINK_STATUSES } from '../../application/anime-admin.service.js';
import { AdminTitleRefDto } from './catalog-curation.dto.js';
import { TITLE_FORMATS } from './catalog.dto.js';

const ANILIST_FORMATS = ['TV', 'TV_SHORT', 'MOVIE', 'SPECIAL', 'OVA', 'ONA', 'MUSIC'];
const ANIME_SEASONS = ['winter', 'spring', 'summer', 'fall'];
const LINK_METHODS = ['admin', 'wikidata', 'search', 'sequel'];
const ANILIST_RELATIONS = [
  'SEQUEL',
  'PREQUEL',
  'SIDE_STORY',
  'PARENT',
  'SPIN_OFF',
  'SUMMARY',
  'ALTERNATIVE',
  'COMPILATION',
];

export class AnimeListQueryDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional({ enum: ANIME_LINK_STATUSES })
  @IsOptional()
  @IsIn(ANIME_LINK_STATUSES)
  status?: (typeof ANIME_LINK_STATUSES)[number];
}

export class AnimeListItemDto {
  @ApiProperty({ type: AdminTitleRefDto }) title: AdminTitleRefDto;
  @ApiPropertyOptional({ enum: TITLE_FORMATS, nullable: true, type: String }) format: string | null;
  @ApiProperty({ enum: ANIME_LINK_STATUSES }) status: string;
  @ApiPropertyOptional({ enum: ANIME_SEASONS, nullable: true, type: String }) season: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) seasonYear: number | null;
  @ApiProperty() mediaCount: number;
  @ApiPropertyOptional({ nullable: true, type: String }) anilistUrl: string | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) checkedAt: Date | null;
}

export class AnimeListDto {
  @ApiProperty({ type: [AnimeListItemDto] }) items: AnimeListItemDto[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() pageSize: number;
  @ApiProperty({ description: 'A fonte AniList está ligada' }) enabled: boolean;
}

export class AnimeMediaDto {
  @ApiProperty() anilistId: number;
  @ApiProperty() url: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) malId: number | null;
  @ApiProperty({ enum: ANILIST_FORMATS }) format: string;
  @ApiPropertyOptional({ nullable: true, type: String }) status: string | null;
  @ApiPropertyOptional({ enum: ANIME_SEASONS, nullable: true, type: String }) season: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) seasonYear: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) startDate: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) episodes: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) seasonNumber: number | null;
  @ApiProperty() isMain: boolean;
  @ApiProperty({ enum: LINK_METHODS }) linkMethod: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) score: number | null;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) nativeName: string | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) fetchedAt: Date | null;
}

export class AnimeCandidateDto {
  @ApiProperty() id: string;
  @ApiProperty() anilistId: number;
  @ApiProperty() url: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) englishName: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) nativeName: string | null;
  @ApiProperty({ enum: ANILIST_FORMATS }) format: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) year: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) episodes: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) score: number | null;
  @ApiPropertyOptional({
    nullable: true,
    type: AdminTitleRefDto,
    description: 'Título que já tem esta obra (possível duplicata)',
  })
  conflictTitle: AdminTitleRefDto | null;
}

export class AnimeMissingDto {
  @ApiProperty() anilistId: number;
  @ApiProperty() url: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ANILIST_FORMATS }) format: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) year: number | null;
  @ApiProperty({ enum: ANILIST_RELATIONS, description: 'O que a obra é da obra ligada' })
  relation: string;
  @ApiProperty() fromAnilistId: number;
}

export class AnimeDetailDto {
  @ApiProperty({ type: AdminTitleRefDto }) title: AdminTitleRefDto;
  @ApiProperty() isAnime: boolean;
  @ApiProperty() enabled: boolean;
  @ApiPropertyOptional({ nullable: true, type: Date }) checkedAt: Date | null;
  @ApiPropertyOptional({ enum: ANIME_SEASONS, nullable: true, type: String }) season: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) seasonYear: number | null;
  @ApiProperty({ type: [Number] }) seasonNumbers: number[];
  @ApiProperty({ type: [AnimeMediaDto] }) media: AnimeMediaDto[];
  @ApiProperty({ type: [AnimeCandidateDto] }) candidates: AnimeCandidateDto[];
  @ApiProperty({ type: [AnimeMissingDto] }) missing: AnimeMissingDto[];
}

export class AnimeRefreshDto {
  @ApiProperty({ enum: ['linked', 'updated', 'review', 'unmatched', 'conflict', 'skipped'] })
  outcome: string;
  @ApiProperty({ type: AnimeDetailDto }) detail: AnimeDetailDto;
}

export class LinkAnimeDto {
  @ApiProperty({ description: 'Id da obra no AniList (anilist.co/anime/{id})' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2_000_000_000)
  anilistId: number;

  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Temporada (só séries)' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(500)
  seasonNumber?: number | null;
}

export class SetAnimeSeasonDto {
  @ApiProperty({ nullable: true, type: Number })
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(500)
  seasonNumber: number | null;
}

export class ResolveAnimeCandidateDto {
  @ApiProperty({ enum: ['accept', 'reject'] }) @IsIn(['accept', 'reject']) action:
    'accept' | 'reject';
}
