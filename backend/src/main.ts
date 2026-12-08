// backend/src/main.ts

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe, Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { existsSync } from 'node:fs';
import { AppModule } from './app.module';
import { getAllowedOrigins } from './common/cors';
import { assertRequiredEnv } from './common/env';

/**
 * Carga .env de forma nativa (Node >= 20.12). Antes, JWT_SECRET nunca llegaba
 * a process.env y el backend firmaba tokens con el secreto hardcodeado.
 */
function loadEnv() {
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }
}

async function bootstrap() {
  loadEnv();
  assertRequiredEnv();

  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // The stock comparison sends the rows of a whole spreadsheet (tens of
  // thousands of rows); Express defaults to 100kb.
  app.useBodyParser('json', { limit: '10mb' });
  const logger = new Logger('Bootstrap');

  // 1. Prefijo global '/api' para todos los endpoints HTTP
  app.setGlobalPrefix('api');

  // 2. CORS restringido a los orígenes configurados (CORS_ORIGINS)
  app.enableCors({
    origin: getAllowedOrigins(),
    credentials: true,
  });

  // 3. Validación global de DTOs
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // 4. Cierre ordenado (libera conexiones Prisma y sockets)
  app.enableShutdownHooks();

  // 5. Swagger sólo fuera de producción
  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('Log Fred - WMS / ERP API')
      .setDescription(
        'Documentación de la API para el sistema de gestión logística',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  // 0.0.0.0: inside a container (App Platform) the platform's proxy reaches
  // the app through the container's network interface, not localhost.
  const port = Number(process.env.PORT) || 3001;
  await app.listen(port, '0.0.0.0');
  logger.log(`Backend corriendo en el puerto ${port} (prefijo /api)`);
  if (process.env.NODE_ENV !== 'production') {
    logger.log(`Documentación Swagger en: http://localhost:${port}/api/docs`);
  }
}

void bootstrap();
