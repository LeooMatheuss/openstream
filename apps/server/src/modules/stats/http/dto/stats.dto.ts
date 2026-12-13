import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class StreamsNowDto {
  @ApiProperty() titles: number;
  @ApiProperty() channels: number;
}

export class UsersSummaryDto {
  @ApiProperty({ description: 'Contas ativas (não excluídas)' }) total: number;
  @ApiProperty({ description: 'Cadastros no período' }) newInPeriod: number;
}

export class DayPointDto {
  @ApiProperty({ example: '2026-12-12' }) day: string;
  @ApiProperty() plays: number;
  @ApiProperty({ description: 'Contas que deram play no dia' }) activeUsers: number;
  @ApiProperty() newUsers: number;
  @ApiProperty() watchSeconds: number;
}

export class TopItemDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty() plays: number;
  @ApiProperty() watchSeconds: number;
}

export class QualitySummaryDto {
  @ApiProperty() days: number;
  @ApiProperty() plays: number;
  @ApiPropertyOptional({ nullable: true, type: Number }) avgStartupMs: number | null;
  @ApiProperty({ description: 'Fração das reproduções com travamento' }) rebufferRatio: number;
  @ApiProperty({ description: 'Fração das reproduções com erro' }) errorRatio: number;
}

export class LicensePendingCountsDto {
  @ApiProperty() expiring: number;
  @ApiProperty() reviewOverdue: number;
  @ApiProperty() suspended: number;
  @ApiProperty() inReview: number;
}

export class ChannelAttentionDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['offline', 'unstable'] }) health: string;
  @ApiPropertyOptional({ nullable: true, type: Date }) since: Date | null;
}

export class ModerationCountsDto {
  @ApiProperty() pending: number;
  @ApiProperty() overdue: number;
  @ApiProperty({ description: 'Retiradas cautelares em vigor' }) interim: number;
}

export class DashboardDto {
  @ApiProperty() today: string;
  @ApiProperty() timeZone: string;
  @ApiProperty() days: number;
  @ApiProperty({ type: StreamsNowDto }) streamsNow: StreamsNowDto;
  @ApiProperty({ type: UsersSummaryDto }) users: UsersSummaryDto;
  @ApiProperty({ type: [DayPointDto], description: 'Atualizado de hora em hora' })
  series: DayPointDto[];
  @ApiProperty({ type: [TopItemDto] }) topTitles: TopItemDto[];
  @ApiProperty({ type: [TopItemDto] }) topChannels: TopItemDto[];
  @ApiProperty({ type: QualitySummaryDto }) quality: QualitySummaryDto;
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'number' },
    description: 'Licenças por estado efetivo',
  })
  licensesByState: Record<string, number>;
  @ApiProperty({ type: LicensePendingCountsDto }) licensePending: LicensePendingCountsDto;
  @ApiProperty({ type: [ChannelAttentionDto] }) channelsAttention: ChannelAttentionDto[];
  @ApiProperty({ type: ModerationCountsDto }) moderation: ModerationCountsDto;
}

export class MonitorSubjectDto {
  @ApiProperty({ enum: ['title', 'channel'] }) kind: string;
  @ApiProperty() id: string;
  @ApiProperty() name: string;
}

export class MonitorSessionDto {
  @ApiProperty() id: string;
  @ApiProperty({ type: MonitorSubjectDto }) subject: MonitorSubjectDto;
  @ApiPropertyOptional({ nullable: true, type: Number }) seasonNumber: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) episodeNumber: number | null;
  @ApiProperty() startedAt: Date;
  @ApiProperty() lastHeartbeatAt: Date;
  @ApiPropertyOptional({ nullable: true, type: Number }) startupMs: number | null;
  @ApiProperty() rebufferCount: number;
  @ApiProperty() rebufferMs: number;
  @ApiPropertyOptional({ nullable: true, type: Number }) bitrateKbps: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) height: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) errorCode: string | null;
}

export class MonitorErrorDto {
  @ApiProperty() code: string;
  @ApiProperty() count: number;
  @ApiProperty() lastAt: Date;
}

export class MonitoringDto {
  @ApiProperty({ type: [MonitorSessionDto] }) sessions: MonitorSessionDto[];
  @ApiProperty({ type: [MonitorErrorDto], description: 'Últimas 24 h' }) errors: MonitorErrorDto[];
}
