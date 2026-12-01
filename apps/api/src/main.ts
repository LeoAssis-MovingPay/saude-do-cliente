import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { carregarEnvLocal } from '@saude/db';
import { AppModule } from './app.module';
import { CONFIG, type Config } from './config/config';

async function bootstrap() {
  carregarEnvLocal();
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    // lotes do Grok podem ser grandes: até 50 MB por chamada
    new FastifyAdapter({ bodyLimit: 50 * 1024 * 1024, trustProxy: true }),
  );
  const config = app.get<Config>(CONFIG);
  app.setGlobalPrefix('api/v1');
  app.enableCors({ origin: config.PAINEL_URL });
  app.enableShutdownHooks();
  await app.listen(config.PORT, '0.0.0.0');
  new Logger('api').log(`ouvindo na porta ${config.PORT}`);
}

void bootstrap();
