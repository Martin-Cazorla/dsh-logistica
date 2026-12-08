import { readAdminCredentials } from './seed-prod';

describe('readAdminCredentials', () => {
  it('normalizes the email', () => {
    expect(
      readAdminCredentials({ ADMIN_EMAIL: ' Admin@LogFred.com ', ADMIN_PASSWORD: 'clave-segura-2026' }),
    ).toEqual({ email: 'admin@logfred.com', password: 'clave-segura-2026' });
  });

  it('rejects a missing or invalid email', () => {
    expect(() => readAdminCredentials({ ADMIN_PASSWORD: 'clave-segura-2026' })).toThrow(/ADMIN_EMAIL/);
    expect(() =>
      readAdminCredentials({ ADMIN_EMAIL: 'admin', ADMIN_PASSWORD: 'clave-segura-2026' }),
    ).toThrow(/ADMIN_EMAIL/);
  });

  it('rejects weak passwords', () => {
    for (const pwd of [undefined, '123456', 'solo-letras-largas', '123456789012']) {
      expect(() => readAdminCredentials({ ADMIN_EMAIL: 'a@b.co', ADMIN_PASSWORD: pwd })).toThrow(
        /ADMIN_PASSWORD/,
      );
    }
  });
});
