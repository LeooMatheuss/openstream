import { Global, Module } from '@nestjs/common';
import { JobsService } from './jobs.service.js';

/** Enfileirar tarefas está disponível para a API e o worker; executá-las, só no worker. */
@Global()
@Module({ providers: [JobsService], exports: [JobsService] })
export class JobsModule {}
