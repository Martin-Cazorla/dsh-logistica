import { assertRequiredEnv } from './env';

describe('assertRequiredEnv', () => {
  const secret = 'x'.repeat(32);

  it('does nothing outside production', () => {
    expect(() => assertRequiredEnv({ NODE_ENV: 'development' })).not.toThrow();
  });

  it('fails in production when variables are missing', () => {
    expect(() => assertRequiredEnv({ NODE_ENV: 'production' })).toThrow(
      /DATABASE_URL, CORS_ORIGINS, JWT_SECRET/,
    );
  });

  it('fails in production with a short JWT_SECRET', () => {
    expect(() =>
      assertRequiredEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://h/db',
        CORS_ORIGINS: 'https://app',
        JWT_SECRET: 'short',
      }),
    ).toThrow(/32/);
  });

  it('passes in production with everything set', () => {
    expect(() =>
      assertRequiredEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://h/db',
        CORS_ORIGINS: 'https://app',
        JWT_SECRET: secret,
      }),
    ).not.toThrow();
  });
});
