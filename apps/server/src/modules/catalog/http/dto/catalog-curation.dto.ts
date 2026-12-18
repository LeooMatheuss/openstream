import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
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
  ValidateNested,
} from 'class-validator';
import { RELATIONS, type Relation } from '../../domain/relations.js';
import { TAG_KINDS, TITLE_FORMATS, TITLE_KINDS } from './catalog.dto.js';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export class AdminTitleRefDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: TITLE_KINDS }) kind: string;
  @ApiProperty({ enum: ['published', 'hidden'] }) status: string;
  @ApiProperty() title: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) year: number | null;
}

export class AdminCollectionRefDto {
  @ApiProperty() id: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) tmdbId: number | null;
  @ApiProperty() name: string;
}

export class AdminTitleTagDto {
  @ApiProperty() id: string;
  @ApiProperty() slug: string;
  @ApiProperty({ enum: TAG_KINDS }) kind: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['admin', 'anilist'] }) source: string;
}

export class AdminRelationDto {
  @ApiProperty({ enum: RELATIONS, description: 'O que o outro título é deste' })
  relation: Relation;
  @ApiProperty({ enum: ['admin', 'anilist'] }) source: string;
  @ApiProperty({ type: AdminTitleRefDto }) title: AdminTitleRefDto;
}

export class AdminFranchiseRefDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
}

export class TitleCurationDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: TITLE_KINDS }) kind: string;
  @ApiProperty() isAnime: boolean;
  @ApiPropertyOptional({ enum: TITLE_FORMATS, nullable: true, type: String })
  format: string | null;
  @ApiProperty({ description: 'Anime e formato decididos no painel (o AniList não muda mais)' })
  attributesCurated: boolean;
  @ApiProperty({ description: 'Tags decididas no painel (o AniList não muda mais)' })
  tagsCurated: boolean;
  @ApiPropertyOptional({ nullable: true, type: AdminCollectionRefDto })
  collection: AdminCollectionRefDto | null;
  @ApiProperty({ type: [AdminTitleTagDto] }) tags: AdminTitleTagDto[];
  @ApiProperty({ type: [AdminRelationDto] }) relations: AdminRelationDto[];
  @ApiProperty({ type: [AdminFranchiseRefDto] }) franchises: AdminFranchiseRefDto[];
}

export class SetTitleAttributesDto {
  @ApiProperty() @IsBoolean() isAnime: boolean;
  @ApiPropertyOptional({ enum: TITLE_FORMATS, nullable: true, type: String })
  @IsOptional()
  @IsIn(TITLE_FORMATS)
  format: (typeof TITLE_FORMATS)[number] | null = null;
}

export class SetTitleTagsDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  tagIds: string[];
}

export class AddRelationDto {
  @ApiProperty() @IsUUID() otherTitleId: string;
  @ApiProperty({ enum: RELATIONS, description: 'O que o outro título é deste' })
  @IsIn(RELATIONS)
  relation: Relation;
}

export class TagDto {
  @ApiProperty() id: string;
  @ApiProperty() slug: string;
  @ApiProperty({ enum: TAG_KINDS }) kind: string;
  @ApiProperty() namePt: string;
  @ApiPropertyOptional({ nullable: true, type: String }) nameEn: string | null;
  @ApiProperty() titleCount: number;
}

export class TagInputDto {
  @ApiPropertyOptional({ description: 'Gerado a partir do nome quando vazio' })
  @IsOptional()
  @Matches(SLUG)
  @MaxLength(80)
  slug?: string;
  @ApiProperty({ enum: TAG_KINDS }) @IsIn(TAG_KINDS) kind: (typeof TAG_KINDS)[number];
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(80) namePt: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) nameEn?: string;
}

export class FranchiseSummaryDto {
  @ApiProperty() id: string;
  @ApiProperty() slug: string;
  @ApiProperty() name: string;
  @ApiProperty() titleCount: number;
  @ApiProperty() updatedAt: Date;
}

export class FranchiseEntryDto {
  @ApiProperty({ type: AdminTitleRefDto }) title: AdminTitleRefDto;
  @ApiProperty() releaseOrder: number;
  @ApiProperty() chronologicalOrder: number;
  @ApiPropertyOptional({ nullable: true, type: Number }) recommendedOrder: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) note: string | null;
}

export class AdminFranchiseDto {
  @ApiProperty() id: string;
  @ApiProperty() slug: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) overview: string | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
  @ApiProperty({ type: [FranchiseEntryDto] }) entries: FranchiseEntryDto[];
}

export class FranchiseInputDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(200) name: string;
  @ApiPropertyOptional({ description: 'Gerado a partir do nome quando vazio' })
  @IsOptional()
  @Matches(SLUG)
  @MaxLength(120)
  slug?: string;
  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  overview?: string | null;
}

export class FranchiseEntryInputDto {
  @ApiProperty() @IsUUID() titleId: string;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) @Max(999) releaseOrder: number;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) @Max(999) chronologicalOrder: number;
  @ApiPropertyOptional({ nullable: true, type: Number })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(999)
  recommendedOrder: number | null = null;
  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note: string | null = null;
}

export class SetFranchiseTitlesDto {
  @ApiProperty({ type: [FranchiseEntryInputDto] })
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => FranchiseEntryInputDto)
  entries: FranchiseEntryInputDto[];
}

export class CollectionSummaryDto {
  @ApiProperty() id: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) tmdbId: number | null;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) posterUrl: string | null;
  @ApiProperty() titleCount: number;
}

export class ImportCollectionResultDto {
  @ApiProperty({ description: 'Filmes importados agora' }) imported: number;
  @ApiProperty({ description: 'Filmes da coleção que já estavam no catálogo' })
  alreadyPresent: number;
  @ApiProperty({ description: 'Filmes que o TMDB não devolveu' }) failed: number;
}
