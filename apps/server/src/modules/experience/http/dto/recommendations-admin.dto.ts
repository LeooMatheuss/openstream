import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/* Limites iguais aos de recommendationWeightsSchema (domain/recommendation-weights.ts). */

function SignalWeight(description: string) {
  return function (target: object, key: string) {
    ApiProperty({ minimum: -10, maximum: 10, description })(target, key);
    IsNumber({ allowNaN: false, allowInfinity: false })(target, key);
    Min(-10)(target, key);
    Max(10)(target, key);
  };
}

function FeatureWeight(description: string) {
  return function (target: object, key: string) {
    ApiProperty({ minimum: 0, maximum: 5, description })(target, key);
    IsNumber({ allowNaN: false, allowInfinity: false })(target, key);
    Min(0)(target, key);
    Max(5)(target, key);
  };
}

export class SignalWeightsDto {
  @SignalWeight('Amei') loved: number;
  @SignalWeight('Gostei') liked: number;
  @SignalWeight('Não gostei (negativo afasta)') disliked: number;
  @SignalWeight('Na minha lista') listed: number;
  @SignalWeight('Assistido até o fim') completed: number;
  @SignalWeight('Começado') started: number;
  @SignalWeight('Página aberta (só com consentimento)') viewed: number;
  @SignalWeight('Trailer aberto (só com consentimento)') trailer: number;
  @SignalWeight('Resultado de busca aberto (só com consentimento)') searchClick: number;
}

export class FeatureWeightsDto {
  @FeatureWeight('Gênero em comum') genre: number;
  @FeatureWeight('Pessoa em comum (elenco principal, direção, criação)') person: number;
  @FeatureWeight('Estúdio de animação em comum') studio: number;
  @FeatureWeight('Tag em comum') tag: number;
  @FeatureWeight('Mesma franquia') franchise: number;
  @FeatureWeight('Mesma coleção') collection: number;
  @FeatureWeight('Mesmo idioma original') language: number;
  @FeatureWeight('Ambos são anime') anime: number;
}

export class RecommendationWeightsDto {
  @ApiProperty({ type: SignalWeightsDto })
  @ValidateNested()
  @Type(() => SignalWeightsDto)
  signals: SignalWeightsDto;

  @ApiProperty({ type: FeatureWeightsDto })
  @ValidateNested()
  @Type(() => FeatureWeightsDto)
  features: FeatureWeightsDto;

  @ApiProperty({ minimum: 7, maximum: 730, description: 'Meia-vida dos sinais, em dias' })
  @IsInt()
  @Min(7)
  @Max(730)
  halfLifeDays: number;

  @ApiProperty({ minimum: 0, maximum: 1, description: 'Bônus para lançamentos (0,3 = +30%)' })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1)
  noveltyBoost: number;

  @ApiProperty({ minimum: 7, maximum: 365, description: 'Dias em que um lançamento é novidade' })
  @IsInt()
  @Min(7)
  @Max(365)
  noveltyDays: number;

  @ApiProperty({
    minimum: 1,
    maximum: 20,
    description: 'Máximo de títulos do mesmo grupo (gêneros, franquia, coleção) por fileira',
  })
  @IsInt()
  @Min(1)
  @Max(20)
  maxPerGroup: number;
}

export class RecommendationProfilesDto {
  @ApiProperty() total: number;
  @ApiProperty({ description: 'Perfis já calculados (com ou sem recomendação)' }) computed: number;
  @ApiProperty({ description: 'Perfis com ao menos uma recomendação guardada' })
  withRecommendations: number;
  @ApiProperty({ description: 'Aguardando recálculo' }) stale: number;
  @ApiProperty({ description: 'Com consentimento para sinais de navegação' }) consenting: number;
  @ApiPropertyOptional({ nullable: true, type: Date }) lastComputedAt: Date | null;
}

export class RecommendationCoverageDto {
  @ApiProperty({ description: 'Títulos diferentes recomendados a algum perfil' })
  recommendedTitles: number;
  @ApiProperty() publishedTitles: number;
}

export class PlaybackOriginDto {
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Fileira da home (null = começou fora da home)',
  })
  origin: string | null;
  @ApiProperty() plays: number;
  @ApiProperty() profiles: number;
}

export class RecommendationExclusionDto {
  @ApiProperty() titleId: string;
  @ApiProperty() title: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) year: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) reason: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) createdBy: string | null;
  @ApiProperty() createdAt: Date;
}

export class RecommendationsOverviewDto {
  @ApiProperty({ type: RecommendationProfilesDto }) profiles: RecommendationProfilesDto;
  @ApiProperty({ type: RecommendationCoverageDto }) coverage: RecommendationCoverageDto;
  @ApiProperty({ type: [PlaybackOriginDto] }) origins: PlaybackOriginDto[];
  @ApiProperty() originDays: number;
  @ApiProperty({ type: [RecommendationExclusionDto] }) exclusions: RecommendationExclusionDto[];
  @ApiProperty({ type: RecommendationWeightsDto }) weights: RecommendationWeightsDto;
  @ApiProperty({ type: RecommendationWeightsDto }) defaults: RecommendationWeightsDto;
}

export class ExcludeTitleDto {
  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}
