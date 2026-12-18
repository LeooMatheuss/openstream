import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Max, Min, ValidateIf } from 'class-validator';
import { OFFER_TYPES } from './catalog.dto.js';

export class AdminProviderDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) logoUrl: string | null;
  @ApiProperty({ description: 'Menor aparece primeiro.' }) displayPriority: number;
  @ApiProperty({ description: 'Exibido no site (onde assistir, filtros e home).' })
  enabled: boolean;
  @ApiProperty({ description: 'Ordem decidida no painel (a sincronização não muda).' })
  priorityCurated: boolean;
  @ApiProperty({ description: 'Títulos disponíveis no serviço, na região da instância.' })
  titles: number;
}

export class AdminProvidersDto {
  @ApiProperty() region: string;
  @ApiProperty({ type: [AdminProviderDto] }) items: AdminProviderDto[];
}

export class UpdateProviderDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Ordem de exibição (0–10000). null volta a seguir o TMDB.',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(10_000)
  displayPriority?: number | null;
}

export class TitleOfferStateDto {
  @ApiProperty() providerId: string;
  @ApiProperty() provider: string;
  @ApiProperty() providerEnabled: boolean;
  @ApiProperty({ enum: OFFER_TYPES }) type: string;
  @ApiProperty() region: string;
  @ApiProperty({ enum: ['tmdb', 'internet_archive'] }) source: string;
  @ApiProperty() link: string;
  @ApiProperty({ enum: ['available', 'unconfirmed', 'unavailable'] }) state: string;
  @ApiProperty() checkedAt: string;
  @ApiProperty({ description: 'Desde quando está no estado atual.' }) since: string;
}

export class OfferHistoryEntryDto {
  @ApiProperty() providerId: string;
  @ApiProperty() provider: string;
  @ApiProperty({ enum: OFFER_TYPES }) type: string;
  @ApiProperty() region: string;
  @ApiProperty({ enum: ['added', 'removed'] }) change: string;
  @ApiProperty() at: string;
}

export class TitleAvailabilityDto {
  @ApiProperty() titleId: string;
  @ApiProperty() region: string;
  @ApiPropertyOptional({ nullable: true, type: String }) checkedAt: string | null;
  @ApiProperty({ description: 'Título do TMDB, com o TMDB configurado.' }) canCheck: boolean;
  @ApiProperty({ type: [TitleOfferStateDto] }) offers: TitleOfferStateDto[];
  @ApiProperty({ type: [OfferHistoryEntryDto] }) history: OfferHistoryEntryDto[];
}

export class OfferCheckResultDto {
  @ApiProperty({ description: 'Alguma oferta entrou ou saiu.' }) changed: boolean;
  @ApiProperty({ type: TitleAvailabilityDto }) availability: TitleAvailabilityDto;
}
