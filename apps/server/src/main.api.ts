import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { ApiModule } from './api.module.js';
import { buildOpenApi, configureApp } from './app.setup.js';
import { loadEnvFile, parseConfig } from './platform/config/config.js';

loadEnvFile();
const config = parseConfig();

const app = await NestFactory.create<NestExpressApplication>(ApiModule.forRoot(config), {
  bufferLogs: true,
});
app.useLogger(app.get(Logger));
configureApp(app, config);
if (config.SWAGGER_ENABLED) SwaggerModule.setup('docs', app, () => buildOpenApi(app));
await app.listen(config.API_PORT);
app.get(Logger).log(`API ouvindo em ${config.API_PUBLIC_URL}`);
