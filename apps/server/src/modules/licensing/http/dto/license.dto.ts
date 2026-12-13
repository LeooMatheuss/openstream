import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PageQueryDto } from '../../../../platform/http/pagination.dto.js';

export const LICENSE_KINDS = [
  'public_domain',
  'creative_commons',
  'contract',
  'own_production',
] as const;
export const LICENSE_STATUSES = [
  'draft',
  'in_review',
  'approved',
  'suspended',
  'rejected',
  'revoked',
] as const;
/** Estado nos termos do briefing (ADR 0024). */
export const EFFECTIVE_STATUSES = [
  'draft',
  'in_review',
  'approved',
  'approved_with_restrictions',
  'expired',
  'suspended',
  'rejected',
  'removed',
] as const;
export const CC_VARIANTS = [
  'cc0',
  'by',
  'by-sa',
  'by-nd',
  'by-nc',
  'by-nc-sa',
  'by-nc-nd',
] as const;
export const PLAYABILITY_PROBLEMS = [
  'not_approved',
  'suspended',
  'streaming_not_allowed',
  'hosting_not_allowed',
  'not_started',
  'expired',
  'territory',
] as const;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class LicenseInputDto {
  @ApiProperty({ enum: LICENSE_KINDS }) @IsIn(LICENSE_KINDS) kind: (typeof LICENSE_KINDS)[number];

  @ApiPropertyOptional({ enum: CC_VARIANTS, nullable: true })
  @IsOptional()
  @IsIn(CC_VARIANTS)
  ccVariant?: (typeof CC_VARIANTS)[number] | null;

  @ApiProperty({ description: 'Quem concede a licença (titular dos direitos ou acervo)' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  licensor: string;

  @ApiProperty({ type: [String], example: ['BR'], description: 'Códigos ISO 3166-1 ou WW (mundo)' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(250)
  @Matches(/^(WW|[A-Z]{2})$/, { each: true, message: 'Use códigos de país ISO (ex.: BR) ou WW.' })
  territories: string[];

  @ApiProperty({ example: '2026-01-01' })
  @Matches(DATE, { message: 'Use o formato AAAA-MM-DD.' })
  validFrom: string;

  @ApiPropertyOptional({ example: '2027-12-31', nullable: true, type: String })
  @IsOptional()
  @Matches(DATE, { message: 'Use o formato AAAA-MM-DD.' })
  validUntil?: string | null;

  @ApiProperty() @IsBoolean() allowsStreaming: boolean;

  @ApiPropertyOptional({
    default: true,
    description: 'Hospedar o arquivo aqui (exigido para vídeos)',
  })
  @IsOptional()
  @IsBoolean()
  allowsHosting?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allowsRedistribution?: boolean;

  @ApiPropertyOptional({ default: false, description: 'Exibição/transmissão pública' })
  @IsOptional()
  @IsBoolean()
  allowsPublicPerformance?: boolean;

  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean() allowsCommercialUse?: boolean;

  @ApiPropertyOptional({
    type: [String],
    example: ['US'],
    description: 'Fora da licença mesmo com WW',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(250)
  @Matches(/^[A-Z]{2}$/, { each: true, message: 'Use códigos de país ISO (ex.: US).' })
  excludedTerritories?: string[];

  @ApiPropertyOptional({ nullable: true, type: String, description: 'Restrições de uso' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  restrictions?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    example: '2027-06-30',
    description: 'Próxima revisão',
  })
  @IsOptional()
  @Matches(DATE, { message: 'Use o formato AAAA-MM-DD.' })
  reviewDueOn?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Crédito exibido junto do player',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  attribution?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, example: 'https://archive.org/details/...' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Matches(/^https:\/\/[^\s]+$/, { message: 'A fonte deve ser um endereço https.' })
  sourceUrl?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string | null;
}

export class CreateLicenseDto extends LicenseInputDto {
  @ApiPropertyOptional({ description: 'Título licenciado (ou channelId)' })
  @IsOptional()
  @IsUUID('7')
  titleId?: string;

  @ApiPropertyOptional({ description: 'Canal ao vivo licenciado (ou titleId)' })
  @IsOptional()
  @IsUUID('7')
  channelId?: string;
}

export class LicenseQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: LICENSE_STATUSES })
  @IsOptional()
  @IsIn(LICENSE_STATUSES)
  status?: (typeof LICENSE_STATUSES)[number];

  @ApiPropertyOptional() @IsOptional() @IsUUID('7') titleId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('7') channelId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
}

export class ReviewLicenseDto {
  @ApiProperty({ enum: ['approve', 'reject'] }) @IsIn(['approve', 'reject']) decision:
    'approve' | 'reject';

  @ApiPropertyOptional({ description: 'Obrigatório ao recusar' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class RevokeLicenseDto {
  @ApiProperty() @Transform(trim) @IsString() @MinLength(3) @MaxLength(2000) reason: string;
}

export class SuspendLicenseDto {
  @ApiProperty() @Transform(trim) @IsString() @MinLength(3) @MaxLength(2000) reason: string;
}

export class ReinstateLicenseDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

export class LicenseCalendarDto {
  @ApiProperty({ example: '2026-12-12', description: 'Hoje no fuso da instância' }) today: string;
  @ApiProperty({ example: 'America/Sao_Paulo' }) timeZone: string;
  @ApiProperty({ example: 'BR' }) region: string;
}

export class PendingSubjectDto {
  @ApiProperty({ enum: ['title', 'channel'] }) kind: string;
  @ApiProperty() id: string;
  @ApiProperty() name: string;
}

export class PendingLicenseDto {
  @ApiProperty() id: string;
  @ApiProperty({ type: PendingSubjectDto }) subject: PendingSubjectDto;
  @ApiProperty() licensor: string;
  @ApiProperty({ enum: LICENSE_STATUSES }) status: string;
  @ApiPropertyOptional({ nullable: true, type: String }) validUntil: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) reviewDueOn: string | null;
}

export class LicensePendingDto {
  @ApiProperty() today: string;
  @ApiProperty() expiringWithinDays: number;
  @ApiProperty({ type: [PendingLicenseDto] }) expiring: PendingLicenseDto[];
  @ApiProperty({ type: [PendingLicenseDto] }) reviewOverdue: PendingLicenseDto[];
  @ApiProperty({ type: [PendingLicenseDto] }) suspended: PendingLicenseDto[];
  @ApiProperty({ type: [PendingLicenseDto] }) inReview: PendingLicenseDto[];
}

export class DocumentUploadQueryDto {
  @ApiProperty({ description: 'Nome original do arquivo' })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  fileName: string;
}

export class LicenseTitleRefDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) year: number | null;
}

export class LicenseChannelRefDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
}

export class LicenseSummaryDto {
  @ApiProperty() id: string;
  @ApiPropertyOptional({ type: LicenseTitleRefDto, nullable: true })
  title: LicenseTitleRefDto | null;
  @ApiPropertyOptional({ type: LicenseChannelRefDto, nullable: true })
  channel: LicenseChannelRefDto | null;
  @ApiProperty({ enum: LICENSE_KINDS }) kind: string;
  @ApiPropertyOptional({ enum: CC_VARIANTS, nullable: true }) ccVariant: string | null;
  @ApiProperty() licensor: string;
  @ApiProperty({ type: [String] }) territories: string[];
  @ApiProperty() validFrom: string;
  @ApiPropertyOptional({ nullable: true, type: String }) validUntil: string | null;
  @ApiProperty({ enum: LICENSE_STATUSES }) status: string;
  @ApiProperty({ enum: EFFECTIVE_STATUSES }) effectiveStatus: string;
  @ApiPropertyOptional({ nullable: true, type: String }) reviewDueOn: string | null;
  @ApiProperty({ description: 'Autoriza reprodução agora' }) playable: boolean;
  @ApiProperty() updatedAt: Date;
}

export class LicensePageDto {
  @ApiProperty({ type: [LicenseSummaryDto] }) items: LicenseSummaryDto[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() pageSize: number;
}

export class PersonRefDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
}

export class LicenseDocumentDto {
  @ApiProperty() id: string;
  @ApiProperty() fileName: string;
  @ApiProperty() contentType: string;
  @ApiProperty() sizeBytes: number;
  @ApiProperty({ description: 'SHA-256 em hexadecimal' }) sha256: string;
  @ApiPropertyOptional({ nullable: true, type: String }) uploadedBy: string | null;
  @ApiProperty() createdAt: Date;
}

export class ArchiveHintDto {
  @ApiProperty() identifier: string;
  @ApiProperty() url: string;
  @ApiPropertyOptional({ nullable: true, type: String }) licenseUrl: string | null;
}

export class CopyrightHintDto {
  @ApiProperty() id: string;
  @ApiProperty() label: string;
}

export class LicenseHintsDto {
  @ApiProperty({ type: [ArchiveHintDto] }) archive: ArchiveHintDto[];
  @ApiProperty({ type: [CopyrightHintDto] }) copyright: CopyrightHintDto[];
}

export class LicenseTitleDto extends LicenseTitleRefDto {
  @ApiProperty({ enum: ['movie', 'series'] }) kind: string;
}

export class LicenseDetailDto {
  @ApiProperty() id: string;
  @ApiPropertyOptional({ type: LicenseTitleDto, nullable: true }) title: LicenseTitleDto | null;
  @ApiPropertyOptional({ type: LicenseChannelRefDto, nullable: true })
  channel: LicenseChannelRefDto | null;
  @ApiProperty({ enum: LICENSE_KINDS }) kind: string;
  @ApiPropertyOptional({ enum: CC_VARIANTS, nullable: true }) ccVariant: string | null;
  @ApiProperty() licensor: string;
  @ApiProperty({ type: [String] }) territories: string[];
  @ApiProperty() validFrom: string;
  @ApiPropertyOptional({ nullable: true, type: String }) validUntil: string | null;
  @ApiProperty() allowsStreaming: boolean;
  @ApiProperty() allowsHosting: boolean;
  @ApiProperty() allowsRedistribution: boolean;
  @ApiProperty() allowsPublicPerformance: boolean;
  @ApiProperty() allowsCommercialUse: boolean;
  @ApiProperty({ type: [String] }) excludedTerritories: string[];
  @ApiPropertyOptional({ nullable: true, type: String }) restrictions: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) reviewDueOn: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) attribution: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) sourceUrl: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) notes: string | null;
  @ApiProperty({ enum: LICENSE_STATUSES }) status: string;
  @ApiProperty({ enum: EFFECTIVE_STATUSES }) effectiveStatus: string;
  @ApiProperty() playable: boolean;
  @ApiPropertyOptional({ enum: PLAYABILITY_PROBLEMS, nullable: true }) playabilityProblem:
    string | null;
  @ApiPropertyOptional({ type: PersonRefDto, nullable: true }) createdBy: PersonRefDto | null;
  @ApiPropertyOptional({ type: PersonRefDto, nullable: true }) submittedBy: PersonRefDto | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) submittedAt: Date | null;
  @ApiPropertyOptional({ type: PersonRefDto, nullable: true }) reviewedBy: PersonRefDto | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) reviewedAt: Date | null;
  @ApiPropertyOptional({ nullable: true, type: String }) reviewNote: string | null;
  @ApiPropertyOptional({ type: PersonRefDto, nullable: true }) revokedBy: PersonRefDto | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) revokedAt: Date | null;
  @ApiPropertyOptional({ nullable: true, type: String }) revokeReason: string | null;
  @ApiPropertyOptional({ type: PersonRefDto, nullable: true }) suspendedBy: PersonRefDto | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) suspendedAt: Date | null;
  @ApiPropertyOptional({ nullable: true, type: String }) suspendReason: string | null;
  @ApiPropertyOptional({
    nullable: true,
    type: Date,
    description: 'Documentos expurgados (retenção)',
  })
  documentsPurgedAt: Date | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
  @ApiProperty({ type: [LicenseDocumentDto] }) documents: LicenseDocumentDto[];
  @ApiProperty({
    type: LicenseHintsDto,
    description: 'O que as fontes dizem; não aprova nada sozinho',
  })
  hints: LicenseHintsDto;
}
