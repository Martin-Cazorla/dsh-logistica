import { withPoolDefaults } from './prisma.service';

describe('withPoolDefaults', () => {
  it('adds connection_limit and pool_timeout keeping sslmode', () => {
    const url = new URL(
      withPoolDefaults('postgresql://u:p@db.host:25060/logfred?sslmode=require')!,
    );
    expect(url.searchParams.get('sslmode')).toBe('require');
    expect(url.searchParams.get('connection_limit')).toBe('15');
    expect(url.searchParams.get('pool_timeout')).toBe('20');
  });

  it('keeps values already present in the URL', () => {
    const url = new URL(
      withPoolDefaults('postgresql://u:p@h/db?connection_limit=5&pool_timeout=3')!,
    );
    expect(url.searchParams.get('connection_limit')).toBe('5');
    expect(url.searchParams.get('pool_timeout')).toBe('3');
  });

  it('leaves a missing URL alone', () => {
    expect(withPoolDefaults(undefined)).toBeUndefined();
  });
});
