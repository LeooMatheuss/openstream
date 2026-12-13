import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, IsUUID, Max, Min } from 'class-validator';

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
}

export class HeartbeatDto {
  @ApiProperty({ description: 'Posição atual em segundos' })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(6 * 3600)
  positionSeconds: number;
}

export class StopPlaybackDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(6 * 3600)
  positionSeconds?: number;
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

export class PlaybackSessionDto extends PlaybackTokenDto {
  @ApiProperty() sessionId: string;
  @ApiProperty() heartbeatIntervalSeconds: number;
  @ApiProperty({ type: ManifestsDto }) manifests: ManifestsDto;
  @ApiPropertyOptional({ nullable: true, type: String }) posterUrl: string | null;
  @ApiProperty() durationSeconds: number;
  @ApiProperty() startPositionSeconds: number;
  @ApiProperty({ type: [PlaybackTextTrackDto] }) textTracks: PlaybackTextTrackDto[];
  @ApiProperty({ type: PlaybackTitleDto }) title: PlaybackTitleDto;
  @ApiProperty({ type: PlaybackLicenseDto }) license: PlaybackLicenseDto;
}

export class StartLivePlaybackDto {
  @ApiProperty() @IsUUID('7') channelId: string;
}

export class LiveManifestsDto {
  @ApiProperty() hls: string;
}

export class PlaybackChannelDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) logoUrl: string | null;
}

export class LivePlaybackSessionDto extends PlaybackTokenDto {
  @ApiProperty() sessionId: string;
  @ApiProperty() heartbeatIntervalSeconds: number;
  @ApiProperty({ type: LiveManifestsDto }) manifests: LiveManifestsDto;
  @ApiProperty({ type: PlaybackChannelDto }) channel: PlaybackChannelDto;
  @ApiProperty({ type: PlaybackLicenseDto }) license: PlaybackLicenseDto;
}
