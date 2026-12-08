// backend/src/common/env.ts

/**
 * Fails fast at startup when production is missing required configuration,
 * instead of starting and failing on the first request (or, for CORS,
 * silently falling back to localhost).
 */
export function assertRequiredEnv(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV !== 'production') return;

  const missing: string[] = [];
  if (!env.DATABASE_URL) missing.push('DATABASE_URL');
  if (!env.CORS_ORIGINS?.trim()) missing.push('CORS_ORIGINS');
  if (!env.JWT_SECRET) missing.push('JWT_SECRET');

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables in production: ${missing.join(', ')}.`,
    );
  }
  if (env.JWT_SECRET!.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters long.');
  }
}
