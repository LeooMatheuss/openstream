import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  Equals,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PageQueryDto } from '../../../../platform/http/pagination.dto.js';
import {
  MODERATION_ACTIONS,
  MODERATION_REASONS,
  MODERATION_STATUSES,
} from '../../domain/moderation-rules.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const KINDS = ['report', 'takedown'] as const;

// ---------- App e página pública ----------

export class CreateReportDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID('7') titleId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('7') channelId?: string;
  @ApiProperty({ enum: MODERATION_REASONS })
  @IsIn(MODERATION_REASONS)
  reason: (typeof MODERATION_REASONS)[number];

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  details?: string | null;
}

export class ReportCreatedDto {
  @ApiProperty() id: string;
  @ApiProperty({ description: 'Já havia uma denúncia sua em análise sobre este conteúdo' })
  duplicate: boolean;
}

export class TakedownRequestDto {
  @ApiProperty({ description: 'Endereço da página do título ou do canal no Open Stream' })
  @IsString()
  @MaxLength(2000)
  contentUrl: string;

  @ApiProperty() @Transform(trim) @IsString() @MinLength(2) @MaxLength(200) claimantName: string;
  @ApiProperty() @Transform(trim) @IsEmail() @MaxLength(320) claimantEmail: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  claimantOrganization?: string | null;

  @ApiProperty({ description: 'Obra protegida e direito que você detém ou representa' })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  workDescription: string;

  @ApiPropertyOptional({ nullable: true, type: String, description: 'Comprovação (https)' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Matches(/^https?:\/\/[^\s]+$/, { message: 'Informe um endereço http(s).' })
  evidenceUrl?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  details?: string | null;

  @ApiProperty({ description: 'Declaração de boa-fé: as informações são verdadeiras' })
  @IsBoolean()
  @Equals(true, { message: 'Confirme a declaração de boa-fé.' })
  goodFaith: boolean;
}

export class ConfirmTakedownDto {
  @ApiProperty() @IsString() @MinLength(20) @MaxLength(200) token: string;
}

// ---------- Painel ----------

export class ModerationQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: [...MODERATION_STATUSES, 'pending'] })
  @IsOptional()
  @IsIn([...MODERATION_STATUSES, 'pending'])
  status?: (typeof MODERATION_STATUSES)[number] | 'pending';

  @ApiPropertyOptional({ enum: KINDS }) @IsOptional() @IsIn(KINDS) kind?: (typeof KINDS)[number];
  @ApiPropertyOptional() @IsOptional() @IsUUID('7') titleId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('7') channelId?: string;
}

export class NoteDto {
  @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(4000) body: string;
}

export class ApplyActionDto {
  @ApiProperty({ enum: MODERATION_ACTIONS })
  @IsIn(MODERATION_ACTIONS)
  action: (typeof MODERATION_ACTIONS)[number];
  @ApiProperty() @Transform(trim) @IsString() @MinLength(3) @MaxLength(2000) reason: string;
  @ApiPropertyOptional({
    default: false,
    description: 'Retirada cautelar, enquanto a análise não termina',
  })
  @IsOptional()
  @IsBoolean()
  interim?: boolean;
}

export class LiftActionDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

export class ResolveDto {
  @ApiProperty({ enum: ['upheld', 'dismissed'] }) @IsIn(['upheld', 'dismissed']) decision:
    'upheld' | 'dismissed';
  @ApiProperty() @Transform(trim) @IsString() @MinLength(3) @MaxLength(4000) note: string;
}

export class SubjectRefDto {
  @ApiProperty({ enum: ['title', 'channel'] }) kind: string;
  @ApiProperty() id: string;
  @ApiProperty() name: string;
}

export class PersonRefDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
}

export class ModerationSummaryDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: KINDS }) kind: string;
  @ApiProperty({ enum: MODERATION_REASONS }) reason: string;
  @ApiProperty({ enum: MODERATION_STATUSES }) status: string;
  @ApiProperty({ type: SubjectRefDto }) subject: SubjectRefDto;
  @ApiPropertyOptional({ nullable: true, type: Date }) dueAt: Date | null;
  @ApiProperty() overdue: boolean;
  @ApiPropertyOptional({ enum: MODERATION_ACTIONS, nullable: true }) action: string | null;
  @ApiProperty() interim: boolean;
  @ApiPropertyOptional({ type: PersonRefDto, nullable: true }) assignedTo: PersonRefDto | null;
  @ApiProperty() createdAt: Date;
}

export class ModerationPageDto {
  @ApiProperty({ type: [ModerationSummaryDto] }) items: ModerationSummaryDto[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() pageSize: number;
}

export class ModerationSubjectDto extends SubjectRefDto {
  @ApiProperty({ description: 'published, hidden, draft, suspended ou removed' }) status: string;
  @ApiPropertyOptional({ nullable: true, type: String }) playableLicenseId: string | null;
}

export class ClaimantDto {
  @ApiProperty() name: string;
  @ApiProperty() email: string;
  @ApiPropertyOptional({ nullable: true, type: String }) organization: string | null;
  @ApiProperty() workDescription: string;
  @ApiPropertyOptional({ nullable: true, type: String }) evidenceUrl: string | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) confirmedAt: Date | null;
}

export class ModerationEventDto {
  @ApiProperty() id: string;
  @ApiProperty() kind: string;
  @ApiPropertyOptional({ nullable: true, type: String }) body: string | null;
  @ApiPropertyOptional({ type: PersonRefDto, nullable: true }) actor: PersonRefDto | null;
  @ApiProperty() createdAt: Date;
}

export class ModerationDetailDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: KINDS }) kind: string;
  @ApiProperty({ enum: MODERATION_REASONS }) reason: string;
  @ApiProperty({ enum: MODERATION_STATUSES }) status: string;
  @ApiProperty({ type: ModerationSubjectDto }) subject: ModerationSubjectDto;
  @ApiPropertyOptional({ nullable: true, type: String }) details: string | null;
  @ApiPropertyOptional({ type: PersonRefDto, nullable: true }) reporter: PersonRefDto | null;
  @ApiPropertyOptional({ type: ClaimantDto, nullable: true }) claimant: ClaimantDto | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) dueAt: Date | null;
  @ApiPropertyOptional({ type: PersonRefDto, nullable: true }) assignedTo: PersonRefDto | null;
  @ApiPropertyOptional({ enum: MODERATION_ACTIONS, nullable: true }) action: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) actionLicenseId: string | null;
  @ApiProperty() interim: boolean;
  @ApiPropertyOptional({ nullable: true, type: String }) resolutionNote: string | null;
  @ApiPropertyOptional({ type: PersonRefDto, nullable: true }) resolvedBy: PersonRefDto | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) resolvedAt: Date | null;
  @ApiProperty({ description: 'Outras denúncias em aberto sobre o mesmo conteúdo' })
  otherOpenReports: number;
  @ApiProperty({ type: [ModerationEventDto] }) events: ModerationEventDto[];
  @ApiProperty() createdAt: Date;
}
