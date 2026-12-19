import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsBoolean,
  IsIn,
  IsNumber,
  ValidateNested,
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

export const MEDIA_STATUSES = [
  'uploading',
  'queued',
  'processing',
  'ready',
  'failed',
  'archived',
] as const;

export class MediaTargetDto {
  @ApiProperty() @IsUUID('7') titleId: string;

  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Só para séries' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(500)
  seasonNumber?: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Só para séries' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(5000)
  episodeNumber?: number | null;
}

export class CreateUploadDto extends MediaTargetDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(255) fileName: string;

  @ApiProperty({ description: 'Tamanho total do arquivo em bytes' })
  @IsInt()
  @Min(1)
  sizeBytes: number;
}

export class ArchiveImportDto extends MediaTargetDto {
  @ApiProperty({ description: 'Identificador do item no Internet Archive (já ligado ao título)' })
  @IsString()
  @Matches(/^[A-Za-z0-9._-]{1,100}$/)
  identifier: string;
}

export class MediaListQueryDto {
  @ApiProperty() @IsUUID('7') titleId: string;
}

export class TextTrackQueryDto {
  @ApiProperty({ example: 'pt-BR' }) @Matches(/^[a-z]{2,3}(-[A-Z]{2})?$/) language: string;
  @ApiProperty({ example: 'Português' }) @IsString() @MinLength(1) @MaxLength(60) label: string;
}

export class RenditionDto {
  @ApiProperty() width: number;
  @ApiProperty() height: number;
  @ApiProperty() videoBitrate: number;
}

export class TextTrackDto {
  @ApiProperty() id: string;
  @ApiProperty() language: string;
  @ApiProperty() label: string;
}

export const MARKER_KINDS = ['intro', 'recap', 'credits'] as const;

export class AudioTrackDto {
  @ApiProperty({ description: 'Ordem no manifesto (0 = primeira)' }) position: number;
  @ApiProperty({
    example: 'pt',
    description: 'ISO 639-1/2, ou `und` quando o arquivo não informou',
  })
  language: string;
  @ApiPropertyOptional({ nullable: true, type: String }) label: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) channels: number | null;
  @ApiProperty() isDefault: boolean;
}

export class MarkerDto {
  @ApiProperty({ enum: MARKER_KINDS }) kind: (typeof MARKER_KINDS)[number];
  @ApiProperty() startSeconds: number;
  @ApiProperty() endSeconds: number;
}

export class AudioTrackUpdateDto {
  @ApiProperty() @IsInt() @Min(0) @Max(7) position: number;

  @ApiProperty({ example: 'ja' })
  @Matches(/^([a-z]{2,3}|und)$/)
  language: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  label?: string | null;

  @ApiProperty() @IsBoolean() isDefault: boolean;
}

export class UpdateAudioTracksDto {
  @ApiProperty({ type: [AudioTrackUpdateDto] })
  @ValidateNested({ each: true })
  @Type(() => AudioTrackUpdateDto)
  @ArrayMaxSize(8)
  tracks: AudioTrackUpdateDto[];
}

export class MarkerInputDto {
  @ApiProperty({ enum: MARKER_KINDS }) @IsIn(MARKER_KINDS) kind: (typeof MARKER_KINDS)[number];
  @ApiProperty() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) startSeconds: number;
  @ApiProperty() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) endSeconds: number;
}

export class UpdateMarkersDto {
  @ApiProperty({ type: [MarkerInputDto], description: 'Lista completa (substitui as marcações)' })
  @ValidateNested({ each: true })
  @Type(() => MarkerInputDto)
  @ArrayMaxSize(3)
  markers: MarkerInputDto[];
}

export class MediaAssetDto {
  @ApiProperty() id: string;
  @ApiProperty() titleId: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) seasonNumber: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) episodeNumber: number | null;
  @ApiProperty({ enum: MEDIA_STATUSES }) status: string;
  @ApiProperty({ enum: ['upload', 'internet_archive'] }) source: string;
  @ApiPropertyOptional({ nullable: true, type: String }) sourceRef: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) originalFilename: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) sizeBytes: number | null;
  @ApiProperty() uploadedBytes: number;
  @ApiProperty() uploadedParts: number;
  @ApiPropertyOptional({ nullable: true, type: Number }) durationSeconds: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) width: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) height: number | null;
  @ApiPropertyOptional({ nullable: true, type: Boolean }) hasAudio: boolean | null;
  @ApiProperty({ type: [RenditionDto] }) renditions: RenditionDto[];
  @ApiProperty({ minimum: 0, maximum: 100 }) progress: number;
  @ApiPropertyOptional({ nullable: true, type: String }) error: string | null;
  @ApiProperty() hasPoster: boolean;
  @ApiProperty({ type: [TextTrackDto] }) textTracks: TextTrackDto[];
  @ApiProperty({ type: [AudioTrackDto] }) audioTracks: AudioTrackDto[];
  @ApiProperty({ type: [MarkerDto] }) markers: MarkerDto[];
  @ApiProperty({ description: 'Pode ser reprocessado a partir do original guardado' })
  canReprocess: boolean;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
  @ApiPropertyOptional({ nullable: true, type: Date }) readyAt: Date | null;
}

export class UploadSessionDto {
  @ApiProperty({ type: MediaAssetDto }) asset: MediaAssetDto;
  @ApiProperty({ description: 'Tamanho de cada parte (a última pode ser menor)' }) partSize: number;
}

export class UploadPartResultDto {
  @ApiProperty() partNumber: number;
  @ApiProperty() receivedParts: number;
  @ApiProperty() totalParts: number;
}
