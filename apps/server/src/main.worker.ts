import 'reflect-metadata';
import { createServer } from 'node:http';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { loadEnvFile, parseConfig } from './platform/config/config.js';
import { WorkerModule } from './worker.module.js';

loadEnvFile();
const config = parseConfig();

const app = await NestFactory.createApplicationContext(WorkerModule.forRoot(config), {
  bufferLogs: true,
});
app.useLogger(app.get(Logger));
app.enableShutdownHooks();
await app.init();

// Endpoint mínimo de saúde: o worker não atende HTTP, mas orquestradores precisam saber se está vivo.
const health = createServer((req, res) => {
  const ok = req.url === '/health/live';
  res.writeHead(ok ? 200 : 404, { 'content-type': 'application/json' });
  res.end(ok ? '{"status":"ok"}' : '{}');
}).listen(config.WORKER_HEALTH_PORT, '127.0.0.1');
app
  .get(Logger)
  .log(`Worker iniciado (outbox, tarefas e manutenção); saúde em :${config.WORKER_HEALTH_PORT}`);
process.once('SIGTERM', () => health.close());
process.once('SIGINT', () => health.close());
