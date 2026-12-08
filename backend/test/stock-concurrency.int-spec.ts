/**
 * Integration: many users moving stock of the SAME SKU at the SAME position
 * at the same time, against a REAL Postgres test database.
 *
 *   DATABASE_URL=postgresql://.../wms_db_test npm run test:int
 *
 * Only runs when the database name ends in _test: it truncates every table.
 *
 * Checks, after each burst of concurrent operations:
 *  - the final balance equals initial + inbound - outbound (from the ledger);
 *  - no negative quantity and never reserved > quantity;
 *  - no duplicated inventory rows for (location, product, lot);
 *  - operations that cannot be served fail with a clean 400, never with a
 *    raw database error (500).
 */
import { BadRequestException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuditService } from '../src/audit/audit.service';
import { InventoryService, MANUAL_LOT } from '../src/inventory/inventory.service';
import { InventoryGateway } from '../src/inventory/inventory.gateway';
import { reserveStock } from '../src/orders/services/pick-reservations';
import { AuthenticatedUser } from '../src/auth/interfaces/authenticated-user.interface';

const DB_URL = process.env.DATABASE_URL ?? '';
const isTestDb = /\/[^/?]+_test(\?|$)/.test(DB_URL);
const describeDb = isTestDb ? describe : describe.skip;

jest.setTimeout(120000);

const SKU = 'CONC-001';

describeDb('Stock: concurrent operations on the same SKU (integration)', () => {
  const prisma = new PrismaService();
  const audit = new AuditService(prisma);
  const gateway = {
    emitOccupancyChanged: jest.fn(),
  } as unknown as InventoryGateway;
  const inventory = new InventoryService(prisma, gateway, audit);

  let actors: AuthenticatedUser[];
  let locA: string;
  let locB: string;
  let productId: string;

  async function createUser(i: number): Promise<AuthenticatedUser> {
    const u = await prisma.user.create({
      data: {
        email: `operario${i}@test.local`,
        password: 'x',
        firstName: `Operario${i}`,
        lastName: 'Test',
        role: UserRole.ADMIN,
      },
    });
    return {
      id: u.id,
      email: u.email,
      firstName: u.firstName,
      lastName: u.lastName,
      fullName: `${u.firstName} ${u.lastName}`,
      role: u.role,
      isActive: true,
    };
  }

  /** 15+ distinct users, as in production. */
  const actor = (i: number) => actors[i % actors.length];

  function addStock(locationId: string, quantity: number, by: AuthenticatedUser) {
    return inventory.createManualStock(
      {
        locationId,
        items: [{ productSku: SKU, productName: 'Producto concurrencia', quantityBultos: quantity }],
      },
      by,
    );
  }

  async function rowA() {
    return prisma.inventory.findUnique({
      where: {
        locationId_productId_lotNumber: { locationId: locA, productId, lotNumber: MANUAL_LOT },
      },
    });
  }

  /** Net balance of a location for the SKU according to the movement ledger. */
  async function ledgerBalance(locationId: string) {
    const [incoming, outgoing] = await Promise.all([
      prisma.stockMovement.aggregate({
        _sum: { quantity: true },
        where: { productId, targetLocationId: locationId, type: { in: ['INBOUND', 'TRANSFER_IN'] } },
      }),
      prisma.stockMovement.aggregate({
        _sum: { quantity: true },
        where: { productId, sourceLocationId: locationId, type: { in: ['ADJUSTMENT', 'TRANSFER_OUT', 'OUTBOUND'] } },
      }),
    ]);
    return (incoming._sum.quantity ?? 0) - (outgoing._sum.quantity ?? 0);
  }

  async function expectInvariants() {
    const bad = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM inventories WHERE quantity < 0 OR reserved < 0 OR reserved > quantity
    `;
    expect(bad).toHaveLength(0);

    const duplicated = await prisma.$queryRaw<Array<{ n: bigint }>>`
      SELECT COUNT(*) AS n FROM inventories
      GROUP BY location_id, product_id, lot_number HAVING COUNT(*) > 1
    `;
    expect(duplicated).toHaveLength(0);

    for (const loc of [locA, locB]) {
      const rows = await prisma.inventory.aggregate({
        _sum: { quantity: true },
        where: { locationId: loc, productId },
      });
      expect(rows._sum.quantity ?? 0).toBe(await ledgerBalance(loc));
    }
  }

  /** Every rejected operation must be a clean business error (HTTP 400). */
  function expectOnlyBusinessErrors(results: PromiseSettledResult<unknown>[]) {
    for (const r of results) {
      if (r.status === 'rejected') {
        expect(r.reason).toBeInstanceOf(BadRequestException);
      }
    }
  }

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
    `;
    // stock_movements / audit_logs are immutable (triggers): disable user
    // triggers for this transaction, only in the test database.
    await prisma.$transaction([
      prisma.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`),
      prisma.$executeRawUnsafe(
        `TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} CASCADE`,
      ),
    ]);

    actors = [];
    for (let i = 0; i < 18; i++) actors.push(await createUser(i));

    const warehouse = await prisma.warehouse.create({
      data: { code: 'CHILE-1', name: 'Chile 1' },
    });
    const [a, b] = await Promise.all([
      prisma.location.create({
        data: { warehouseId: warehouse.id, code: 'A-01-A', aisle: 'A', rack: '01', position: 'A' },
      }),
      prisma.location.create({
        data: { warehouseId: warehouse.id, code: 'A-02-A', aisle: 'A', rack: '02', position: 'A' },
      }),
    ]);
    locA = a.id;
    locB = b.id;

    await addStock(locA, 100, actor(0));
    productId = (await prisma.product.findUniqueOrThrow({ where: { sku: SKU } })).id;
  });

  it('24 mixed operations (discounts, relocations, inbound) leave the exact balance', async () => {
    const inv = (await rowA())!;

    const ops: Array<Promise<unknown>> = [];
    for (let i = 0; i < 8; i++) {
      ops.push(
        inventory.adjustStock(
          { inventoryId: inv.id, quantityBultos: 5, reason: `Rotura ${i}` },
          actor(i),
        ),
      );
      ops.push(
        inventory.transferStock(
          { inventoryId: inv.id, targetLocationId: locB, quantityBultos: 5 },
          actor(i + 8),
        ),
      );
      ops.push(addStock(locA, 3, actor(i + 4)));
    }

    const results = await Promise.allSettled(ops);
    expect(results.filter((r) => r.status === 'rejected')).toEqual([]);

    // A: 100 - 8*5 (discounts) - 8*5 (relocated) + 8*3 (inbound) = 44; B: 40.
    expect((await rowA())!.quantity).toBe(44);
    const rowsB = await prisma.inventory.findMany({ where: { locationId: locB, productId } });
    expect(rowsB).toHaveLength(1);
    expect(rowsB[0].quantity).toBe(40);

    await expectInvariants();
  });

  it('30 simultaneous discounts over 100 bultos: exactly 20 succeed, never negative', async () => {
    const inv = (await rowA())!;

    const results = await Promise.allSettled(
      Array.from({ length: 30 }, (_, i) =>
        inventory.adjustStock(
          { inventoryId: inv.id, quantityBultos: 5, reason: `Conteo ${i}` },
          actor(i),
        ),
      ),
    );

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(20);
    expectOnlyBusinessErrors(results);

    // The emptied row is purged; the ledger nets to zero.
    expect(await rowA()).toBeNull();
    expect(await ledgerBalance(locA)).toBe(0);
    await expectInvariants();
  });

  it('picker reservations racing with discounts never break reserved <= quantity', async () => {
    const inv = (await rowA())!;

    // 6 reservations of 10 + 12 discounts of 5 = 120 requested over 100.
    const reservations = Array.from({ length: 6 }, () =>
      prisma.$transaction((tx) => reserveStock(tx, inv.id, 10)),
    );
    const discounts = Array.from({ length: 12 }, (_, i) =>
      inventory.adjustStock(
        { inventoryId: inv.id, quantityBultos: 5, reason: `Descuento ${i}` },
        actor(i),
      ),
    );

    const [resResults, discResults] = await Promise.all([
      Promise.allSettled(reservations),
      Promise.allSettled(discounts),
    ]);

    expect(resResults.every((r) => r.status === 'fulfilled')).toBe(true);
    expectOnlyBusinessErrors(discResults);

    const reservedOk = resResults.filter(
      (r) => r.status === 'fulfilled' && r.value === true,
    ).length;
    const discountsOk = discResults.filter((r) => r.status === 'fulfilled').length;

    const row = (await rowA())!;
    expect(row.quantity).toBe(100 - 5 * discountsOk);
    expect(row.reserved).toBe(10 * reservedOk);
    expect(5 * discountsOk + 10 * reservedOk).toBeLessThanOrEqual(100);
    // Neither side can starve completely when there is room for both.
    expect(reservedOk + discountsOk).toBeGreaterThan(0);

    await expectInvariants();
  });
});
