// backend/src/prisma/prisma.service.ts

import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Pool defaults sized for a 2 GB managed PostgreSQL (47 backend connections)
 * and 15-30 concurrent users: one API instance keeps 15 connections, leaving
 * room for the migration job, the console seed, admin tools and a future
 * standby. Values already present in DATABASE_URL win.
 */
const DEFAULT_CONNECTION_LIMIT = 15;
const DEFAULT_POOL_TIMEOUT_S = 20;

export function withPoolDefaults(url: string | undefined): string | undefined {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    const params = parsed.searchParams;
    if (!params.has('connection_limit')) {
      params.set(
        'connection_limit',
        process.env.DB_CONNECTION_LIMIT ?? String(DEFAULT_CONNECTION_LIMIT),
      );
    }
    if (!params.has('pool_timeout')) {
      params.set(
        'pool_timeout',
        process.env.DB_POOL_TIMEOUT ?? String(DEFAULT_POOL_TIMEOUT_S),
      );
    }
    return parsed.toString();
  } catch {
    // Not a parseable URL: leave it to Prisma to report the error.
    return url;
  }
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    super({
      datasourceUrl: withPoolDefaults(process.env.DATABASE_URL),
      // Prisma's defaults (2 s to get a connection, 5 s per transaction) are
      // too tight when 15+ users share the pool: requests would fail with
      // P2028 instead of waiting their turn.
      transactionOptions: { maxWait: 5_000, timeout: 15_000 },
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
