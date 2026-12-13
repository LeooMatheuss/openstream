import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, Matches } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class PlaysReportQueryDto {
  @ApiProperty({ example: '2026-12' })
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Use AAAA-MM.' })
  month: string;
  @ApiProperty({ enum: ['title', 'channel'] }) @IsIn(['title', 'channel']) kind:
    'title' | 'channel';
}

export class PeriodQueryDto {
  @ApiProperty({ example: '2026-12-01' })
  @Matches(DATE, { message: 'Use AAAA-MM-DD.' })
  from: string;
  @ApiProperty({ example: '2026-12-31' }) @Matches(DATE, { message: 'Use AAAA-MM-DD.' }) to: string;
}

export class LastRunDto {
  @ApiProperty() kind: string;
  @ApiProperty({ enum: ['running', 'succeeded', 'failed'] }) status: string;
  @ApiProperty() startedAt: Date;
  @ApiPropertyOptional({ nullable: true, type: Date }) finishedAt: Date | null;
  @ApiPropertyOptional({ nullable: true, type: String }) error: string | null;
}

export class IntegrationDto {
  @ApiProperty({
    enum: ['tmdb', 'wikidata', 'internet_archive', 'search', 'storage', 'smtp', 'mediamtx'],
  })
  key: string;
  @ApiProperty({ enum: ['ok', 'degraded', 'down', 'not_configured'] }) state: string;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Sem credenciais' }) endpoint:
    string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) detail: string | null;
  @ApiPropertyOptional({ type: LastRunDto, nullable: true }) lastRun: LastRunDto | null;
}
