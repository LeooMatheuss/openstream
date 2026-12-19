import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { HomeRowDto, TitleCardDto } from '../../../catalog/http/dto/catalog.dto.js';

export class ContinueItemDto {
  @ApiProperty({ type: TitleCardDto }) title: TitleCardDto;
  @ApiProperty({
    enum: ['resume', 'next'],
    description: 'Retomar de onde parou ou próximo episódio',
  })
  kind: 'resume' | 'next';
  @ApiPropertyOptional({ nullable: true, type: Number }) seasonNumber: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) episodeNumber: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) episodeName: string | null;
  @ApiProperty() positionSeconds: number;
  @ApiPropertyOptional({ nullable: true, type: Number }) durationSeconds: number | null;
}

export class HomeDto {
  @ApiProperty({ type: [ContinueItemDto] }) continueWatching: ContinueItemDto[];
  @ApiProperty({ type: [HomeRowDto] }) rows: HomeRowDto[];
}

export const RATINGS = ['love', 'like', 'dislike'] as const;
type RatingValue = (typeof RATINGS)[number];

export class TitleStateDto {
  @ApiProperty() inMyList: boolean;
  @ApiPropertyOptional({ enum: RATINGS, nullable: true }) rating: RatingValue | null;
  @ApiProperty({ description: '"Não me interessa": fora das recomendações do perfil' })
  notInterested: boolean;
}

export class RateDto {
  @ApiProperty({ enum: RATINGS, description: 'amei, gostei ou não gostei' })
  @IsIn(RATINGS)
  rating: RatingValue;
}

export const BROWSE_SIGNALS = ['view', 'trailer', 'search_click'] as const;

export class BrowseSignalDto {
  @ApiProperty() @IsUUID('7') titleId: string;
  @ApiProperty({
    enum: BROWSE_SIGNALS,
    description: 'Abriu a página, o trailer ou um resultado de busca do título',
  })
  @IsIn(BROWSE_SIGNALS)
  kind: (typeof BROWSE_SIGNALS)[number];
}

export class BrowseSignalResultDto {
  @ApiProperty({ description: 'false quando o perfil não consentiu (nada é guardado)' })
  recorded: boolean;
}

export class HistoryEntryDto {
  @ApiProperty() id: string;
  @ApiProperty({ type: TitleCardDto }) title: TitleCardDto;
  @ApiPropertyOptional({ nullable: true, type: Number }) seasonNumber: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) episodeNumber: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) episodeName: string | null;
  @ApiProperty() positionSeconds: number;
  @ApiProperty() durationSeconds: number;
  @ApiProperty() completed: boolean;
  @ApiProperty() watchedAt: Date;
}

export class HistoryPageDto {
  @ApiProperty({ type: [HistoryEntryDto] }) items: HistoryEntryDto[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() pageSize: number;
}

export class SearchHistoryEntryDto {
  @ApiProperty() id: string;
  @ApiProperty() query: string;
  @ApiProperty() searchedAt: Date;
}

export class RecordSearchDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(200) query: string;
}
