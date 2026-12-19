import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class StartPlaybackDto {
  @ApiProperty() @IsUUID('7') titleId: string;

  @ApiPropertyOptional({ nullable: true, type: Number })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(500)
  seasonNumber?: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(5000)
  episodeNumber?: number | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    pattern: '^[a-z0-9_-]{1,40}$',
    description: 'Fileira da home de onde a reprodução começou (só para totais agregados)',
  })
  @IsOptional()
  @Matches(/^[a-z0-9_-]{1,40}$/, { message: 'Origem inválida.' })
  origin?: string | null;
}

/** Qualidade medida pelo player, acumulada na sessão (ADR 0025). Nada identifica o aparelho. */
export class PlaybackQualityDto {
  @ApiPropertyOptional({ description: 'Tempo até o primeiro quadro (ms)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(600_000)
  startupMs?: number;

  @ApiPropertyOptional({ description: 'Travamentos desde o início' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000)
  rebufferCount?: number;

  @ApiPropertyOptional({ description: 'Tempo total travado (ms)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(86_400_000)
  rebufferMs?: number;

  @ApiPropertyOptional({ description: 'Taxa da faixa em uso (kbps)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  bitrateKbps?: number;

  @ApiPropertyOptional({ description: 'Altura da imagem em uso (px)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(4320)
  height?: number;

  @ApiPropertyOptional({ description: 'Código do erro do player, se houve' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_.-]{1,40}$/)
  errorCode?: string;
}

export class HeartbeatDto {
  @ApiProperty({ description: 'Posição atual em segundos' })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(6 * 3600)
  positionSeconds: number;

  @ApiPropertyOptional({ type: PlaybackQualityDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PlaybackQualityDto)
  quality?: PlaybackQualityDto;
}

export class StopPlaybackDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(6 * 3600)
  positionSeconds?: number;

  @ApiPropertyOptional({ type: PlaybackQualityDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PlaybackQualityDto)
  quality?: PlaybackQualityDto;
}

export class ManifestsDto {
  @ApiProperty() dash: string;
  @ApiProperty() hls: string;
}

export class PlaybackTextTrackDto {
  @ApiProperty() language: string;
  @ApiProperty() label: string;
  @ApiProperty() url: string;
}

export class PlaybackTitleDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) seasonNumber: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) episodeNumber: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) episodeName: string | null;
}

export class PlaybackLicenseDto {
  @ApiProperty() kind: string;
  @ApiPropertyOptional({ nullable: true, type: String }) ccVariant: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) attribution: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) sourceUrl: string | null;
}

export class PlaybackTokenDto {
  @ApiProperty({ description: 'Substitui o token nas URLs de streaming' }) token: string;
  @ApiProperty() expiresAt: Date;
}

export class PlaybackAudioTrackDto {
  @ApiProperty({ description: 'ISO 639-1/2 ou `und`' }) language: string;
  @ApiPropertyOptional({ nullable: true, type: String }) label: string | null;
  @ApiProperty() isDefault: boolean;
}

export class PlaybackMarkerDto {
  @ApiProperty({ enum: ['intro', 'recap', 'credits'] }) kind: 'intro' | 'recap' | 'credits';
  @ApiProperty() startSeconds: number;
  @ApiProperty() endSeconds: number;
}

export class PlaybackPreferencesResolvedDto {
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Idioma de áudio a escolher (o do perfil ou o original do título)',
  })
  audioLanguage: string | null;
  @ApiProperty({ enum: ['off', 'auto', 'always'] }) subtitleMode: 'off' | 'auto' | 'always';
  @ApiProperty({ description: 'Idioma da legenda (o do perfil, quando não escolhido)' })
  subtitleLanguage: string;
  @ApiProperty() autoplayNext: boolean;
}

export class NextEpisodeDto {
  @ApiProperty() seasonNumber: number;
  @ApiProperty() episodeNumber: number;
  @ApiPropertyOptional({ nullable: true, type: String }) name: string | null;
}

export class PlaybackSessionDto extends PlaybackTokenDto {
  @ApiProperty() sessionId: string;
  @ApiProperty() heartbeatIntervalSeconds: number;
  @ApiProperty({ type: ManifestsDto }) manifests: ManifestsDto;
  @ApiPropertyOptional({ nullable: true, type: String }) posterUrl: string | null;
  @ApiProperty() durationSeconds: number;
  @ApiProperty() startPositionSeconds: number;
  @ApiProperty({ type: [PlaybackTextTrackDto] }) textTracks: PlaybackTextTrackDto[];
  @ApiProperty({ type: [PlaybackAudioTrackDto] }) audioTracks: PlaybackAudioTrackDto[];
  @ApiProperty({ type: [PlaybackMarkerDto] }) markers: PlaybackMarkerDto[];
  @ApiProperty({ type: PlaybackPreferencesResolvedDto })
  preferences: PlaybackPreferencesResolvedDto;
  @ApiPropertyOptional({
    nullable: true,
    type: NextEpisodeDto,
    description: 'Próximo episódio com vídeo (séries); null no último ou em filmes',
  })
  nextEpisode: NextEpisodeDto | null;
  @ApiProperty({ type: PlaybackTitleDto }) title: PlaybackTitleDto;
  @ApiProperty({ type: PlaybackLicenseDto }) license: PlaybackLicenseDto;
}
