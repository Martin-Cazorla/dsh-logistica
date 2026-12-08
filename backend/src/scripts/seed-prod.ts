// backend/src/scripts/seed-prod.ts

/**
 * Production seed. Creates ONLY:
 *  - one ADMIN user, from ADMIN_EMAIL / ADMIN_PASSWORD;
 *  - the 5 warehouses and the sales zones (reference data, not test data).
 *
 * Idempotent: every write is an upsert / skipDuplicates, so it can run any
 * number of times. An existing admin is left untouched (its password is not
 * reset), so rerunning it never overwrites a password changed from the app.
 *
 * Compiled with the app (dist/scripts/seed-prod.js) so it runs with plain
 * node in production, without ts-node:
 *   npm run seed:prod
 */
import { PrismaClient, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { seedSalesZones } from '../sales-zones/sales-zones.seed';
import { WAREHOUSES_SEED } from '../warehouses/warehouses.seed-data';

const BCRYPT_ROUNDS = 10;
const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{12,72}$/;

export function readAdminCredentials(env: NodeJS.ProcessEnv) {
  const email = env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = env.ADMIN_PASSWORD;

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('ADMIN_EMAIL is missing or is not a valid email address.');
  }
  if (!password || !PASSWORD_RULE.test(password)) {
    throw new Error(
      'ADMIN_PASSWORD is missing or weak: use 12-72 characters with letters and numbers.',
    );
  }
  return { email, password };
}

async function main() {
  const { email, password } = readAdminCredentials(process.env);
  const prisma = new PrismaClient();

  try {
    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existing) {
      console.log(`Admin ${email} already exists: left unchanged.`);
    } else {
      await prisma.user.upsert({
        where: { email },
        update: {},
        create: {
          email,
          password: await bcrypt.hash(password, BCRYPT_ROUNDS),
          firstName: 'Administrador',
          lastName: 'Log Fred',
          role: UserRole.ADMIN,
          isActive: true,
        },
      });
      console.log(`Admin ${email} created.`);
    }

    for (const wh of WAREHOUSES_SEED) {
      await prisma.warehouse.upsert({
        where: { code: wh.code },
        update: {},
        create: { code: wh.code, name: wh.name, isActive: true },
      });
    }
    console.log(`Warehouses: ${WAREHOUSES_SEED.length} ensured.`);

    const zones = await seedSalesZones(prisma);
    console.log(
      `Sales zones: ${zones.zones} zones, ${zones.localitiesCreated} new localities.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(
      'Production seed failed:',
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  });
}
