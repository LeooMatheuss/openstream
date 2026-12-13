import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { HomeRowDto, TitleCardDto } from '../../../catalog/http/dto/catalog.dto.js';
import { LiveChannelDto } from '../../../live/http/dto/live.dto.js';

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
  @ApiProperty({ type: [LiveChannelDto], description: 'Canais no ar agora (favoritos primeiro)' })
  liveNow: LiveChannelDto[];
}

export const RATINGS = ['like', 'dislike'] as const;

export class TitleStateDto {
  @ApiProperty() inMyList: boolean;
  @ApiPropertyOptional({ enum: RATINGS, nullable: true }) rating: 'like' | 'dislike' | null;
}

export class RateDto {
  @ApiProperty({ enum: RATINGS }) @IsIn(RATINGS) rating: 'like' | 'dislike';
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
