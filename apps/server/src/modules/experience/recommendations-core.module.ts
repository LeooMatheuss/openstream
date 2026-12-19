import { Module } from '@nestjs/common';
import { RecommendationService } from './application/recommendations.service.js';

/**
 * Cálculo das recomendações (ADR 0040), sem HTTP: usado pela API (home, sinais, reprodução) e pelo
 * worker (recálculo). Depende só de módulos globais (banco, fila, configurações).
 */
@Module({ providers: [RecommendationService], exports: [RecommendationService] })
export class RecommendationsCoreModule {}
