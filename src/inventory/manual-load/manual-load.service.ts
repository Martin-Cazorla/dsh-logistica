// dsh-logistica/src/inventory/manual-load/manual-load.service.ts

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { AuditAction, AuditEntity } from '../../audit/audit.actions';
import { InventoryGateway } from '../inventory.gateway';
import { AuthenticatedUser } from '../../auth/interfaces/authenticated-user.interface';
import { MANUAL_LOT } from '../inventory.service';
import {
  QuickLoadLocationDto,
  UpdateProductMeasuresDto,
} from './manual-load.dto';
import {
  buildSummary,
  isMissingMeasures,
  matchLocations,
  MergedLine,
  mergeLines,
  planMeasuresFill,
  StoredMeasures,
  volumeFromCm,
} from './manual-load.logic';

type Tx = Prisma.TransactionClient;

const REFERENCE_PREFIX = 'CARGA_RAPIDA:';

const PRODUCT_SELECT = {
  id: true,
  sku: true,
  name: true,
  unitsPerBox: true,
  weightKg: true,
  volumeM3: true,
  lengthCm: true,
  widthCm: true,
  heightCm: true,
} satisfies Prisma.ProductSelect;

type ProductRow = Prisma.ProductGetPayload<{ select: typeof PRODUCT_SELECT }>;

/** Product measures as plain numbers for the API. */
function toMeasures(p: ProductRow) {
  const stored: StoredMeasures = {
    weightKg: Number(p.weightKg),
    lengthCm: p.lengthCm === null ? null : Number(p.lengthCm),
    widthCm: p.widthCm === null ? null : Number(p.widthCm),
    heightCm: p.heightCm === null ? null : Number(p.heightCm),
  };
  return {
    ...stored,
    volumeM3: Number(p.volumeM3),
    missingMeasures: isMissingMeasures(stored),
  };
}

export interface QuickLoadWarning {
  sku: string;
  message: string;
}

/**
 * Quick manual stock load for sweeping a warehouse rack by rack with a phone.
 * Stock is added (never replaced) to the location, so the same code found in
 * several locations ends up summed in the warehouse total.
 */
@Injectable()
export class ManualLoadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly gateway: InventoryGateway,
  ) {}

  async resolveLocation(warehouseId: string, code: string) {
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { id: warehouseId },
      select: { id: true, isActive: true },
    });
    if (!warehouse || !warehouse.isActive) {
      throw new NotFoundException('Depósito no encontrado o inactivo.');
    }

    const term = code.trim();
    const candidates = await this.prisma.location.findMany({
      where: {
        warehouseId,
        OR: [
          { code: { equals: term, mode: 'insensitive' } },
          { code: { endsWith: `-${term}`, mode: 'insensitive' } },
        ],
      },
      select: { id: true, code: true, aisle: true, isBlocked: true },
      orderBy: { code: 'asc' },
      take: 50,
    });

    return matchLocations(term, candidates);
  }

  /** Known product for a typed code (autocompletes units per box). */
  async findProduct(sku: string) {
    const product = await this.prisma.product.findFirst({
      where: { sku: { equals: sku.trim(), mode: 'insensitive' } },
      select: PRODUCT_SELECT,
    });
    if (!product) return null;
    return {
      productId: product.id,
      sku: product.sku,
      name: product.name,
      unitsPerBox: product.unitsPerBox,
      ...toMeasures(product),
    };
  }

  async getLocationContents(locationId: string) {
    const location = await this.prisma.location.findUnique({
      where: { id: locationId },
      select: { id: true, code: true, warehouseId: true, isBlocked: true },
    });
    if (!location) throw new NotFoundException('Ubicación no encontrada.');

    const rows = await this.prisma.inventory.findMany({
      where: { locationId, quantity: { gt: 0 } },
      select: { quantity: true, product: { select: PRODUCT_SELECT } },
    });

    const products = new Map(rows.map((r) => [r.product.id, r.product]));
    const items = buildSummary(
      rows.map((r) => ({
        productId: r.product.id,
        sku: r.product.sku,
        name: r.product.name,
        unitsPerBox: r.product.unitsPerBox,
        locationId: location.id,
        locationCode: location.code,
        quantity: r.quantity,
      })),
    ).map(({ locations: _locations, ...item }) => ({
      ...item,
      ...toMeasures(products.get(item.productId)!),
    }));

    return { location, items };
  }

  async loadLocation(
    locationId: string,
    dto: QuickLoadLocationDto,
    actor: AuthenticatedUser,
  ) {
    const lines = mergeLines(dto.items);
    const reference = `${REFERENCE_PREFIX}${dto.clientBatchId}`;
    let warehouseId = '';

    const result = await this.prisma.$transaction(
      async (tx) => {
        // Serializes retries of the same batch so a duplicated request can
        // never apply the load twice.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${reference}))`;

        const location = await tx.location.findUnique({
          where: { id: locationId },
          select: {
            id: true,
            code: true,
            warehouseId: true,
            isBlocked: true,
            warehouse: { select: { isActive: true } },
          },
        });
        if (!location) throw new NotFoundException('Ubicación no encontrada.');
        if (location.isBlocked) {
          throw new BadRequestException(
            `La ubicación ${location.code} está bloqueada.`,
          );
        }
        if (!location.warehouse.isActive) {
          throw new BadRequestException(
            `La ubicación ${location.code} pertenece a un depósito inactivo.`,
          );
        }
        warehouseId = location.warehouseId;

        const alreadyApplied = await tx.stockMovement.findFirst({
          where: { referenceCode: reference },
          select: { id: true },
        });
        if (alreadyApplied) {
          return {
            locationCode: location.code,
            alreadyApplied: true,
            loadedItems: lines.length,
            warnings: [] as QuickLoadWarning[],
          };
        }

        const warnings: QuickLoadWarning[] = [];
        for (const line of lines) {
          const product = await this.findOrCreateProduct(tx, line, warnings);

          await tx.inventory.upsert({
            where: {
              locationId_productId_lotNumber: {
                locationId: location.id,
                productId: product.id,
                lotNumber: MANUAL_LOT,
              },
            },
            create: {
              warehouseId: location.warehouseId,
              locationId: location.id,
              productId: product.id,
              lotNumber: MANUAL_LOT,
              quantity: line.bultos,
            },
            update: { quantity: { increment: line.bultos } },
          });

          await tx.stockMovement.create({
            data: {
              productId: product.id,
              warehouseId: location.warehouseId,
              targetLocationId: location.id,
              userId: actor.id,
              type: 'INBOUND',
              quantity: line.bultos,
              lotNumber: MANUAL_LOT,
              referenceCode: reference,
              notes: 'Carga manual rápida',
            },
          });
        }

        await this.audit.log(
          {
            actor,
            action: AuditAction.STOCK_MANUAL_LOAD,
            entityType: AuditEntity.LOCATION,
            entityId: location.id,
            metadata: {
              warehouseId: location.warehouseId,
              mode: 'QUICK',
              clientBatchId: dto.clientBatchId,
              items: lines.map((l) => ({ sku: l.sku, bultos: l.bultos })),
            },
          },
          tx,
        );

        return {
          locationCode: location.code,
          alreadyApplied: false,
          loadedItems: lines.length,
          warnings,
        };
      },
      { timeout: 30000 },
    );

    if (!result.alreadyApplied) this.gateway.emitOccupancyChanged([warehouseId]);
    return result;
  }

  async getSummary(
    warehouseId: string,
    search?: string,
    missingMeasures = false,
  ) {
    const term = search?.trim();
    const productWhere: Prisma.ProductWhereInput[] = [];
    if (term) {
      productWhere.push({
        OR: [
          { sku: { contains: term, mode: 'insensitive' } },
          { name: { contains: term, mode: 'insensitive' } },
        ],
      });
    }
    if (missingMeasures) {
      productWhere.push({
        OR: [
          { weightKg: { lte: 0 } },
          { lengthCm: null },
          { widthCm: null },
          { heightCm: null },
        ],
      });
    }

    const rows = await this.prisma.inventory.findMany({
      where: {
        warehouseId,
        quantity: { gt: 0 },
        ...(productWhere.length ? { product: { AND: productWhere } } : {}),
      },
      select: {
        quantity: true,
        location: { select: { id: true, code: true } },
        product: { select: PRODUCT_SELECT },
      },
    });

    const products = new Map(rows.map((r) => [r.product.id, r.product]));
    const items = buildSummary(
      rows.map((r) => ({
        productId: r.product.id,
        sku: r.product.sku,
        name: r.product.name,
        unitsPerBox: r.product.unitsPerBox,
        locationId: r.location.id,
        locationCode: r.location.code,
        quantity: r.quantity,
      })),
    ).map((item) => ({
      ...item,
      ...toMeasures(products.get(item.productId)!),
    }));

    return {
      items,
      totals: {
        products: items.length,
        bultos: items.reduce((acc, i) => acc + i.totalBultos, 0),
        units: items.reduce((acc, i) => acc + i.totalUnits, 0),
        missingMeasures: items.filter((i) => i.missingMeasures).length,
      },
    };
  }

  /**
   * Explicit edit of the per-bulto measures (used later, when there is time to
   * measure). Overwrites only the values sent; the volume is recalculated when
   * the three sides are known.
   */
  async updateProductMeasures(
    productId: string,
    dto: UpdateProductMeasuresDto,
    actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.product.findUnique({
        where: { id: productId },
        select: PRODUCT_SELECT,
      });
      if (!before) throw new NotFoundException('Producto no encontrado.');

      const lengthCm = dto.lengthCm ?? numOrNull(before.lengthCm);
      const widthCm = dto.widthCm ?? numOrNull(before.widthCm);
      const heightCm = dto.heightCm ?? numOrNull(before.heightCm);
      const volume = volumeFromCm(lengthCm, widthCm, heightCm);

      const updated = await tx.product.update({
        where: { id: productId },
        data: {
          ...(dto.unitsPerBox !== undefined && { unitsPerBox: dto.unitsPerBox }),
          ...(dto.weightKg !== undefined && { weightKg: dto.weightKg }),
          ...(dto.lengthCm !== undefined && { lengthCm: dto.lengthCm }),
          ...(dto.widthCm !== undefined && { widthCm: dto.widthCm }),
          ...(dto.heightCm !== undefined && { heightCm: dto.heightCm }),
          ...(volume !== null && { volumeM3: volume }),
        },
        select: PRODUCT_SELECT,
      });

      await this.audit.log(
        {
          actor,
          action: AuditAction.PRODUCT_UPDATED,
          entityType: AuditEntity.PRODUCT,
          entityId: productId,
          metadata: {
            sku: before.sku,
            before: { unitsPerBox: before.unitsPerBox, ...toMeasures(before) },
            after: { unitsPerBox: updated.unitsPerBox, ...toMeasures(updated) },
          },
        },
        tx,
      );

      return {
        productId: updated.id,
        sku: updated.sku,
        unitsPerBox: updated.unitsPerBox,
        ...toMeasures(updated),
      };
    });
  }

  /**
   * Units per box are stored once per product: the first load sets them. If a
   * later load reports a different value the product keeps its own and the
   * operator gets a warning. Optional measures only fill what is missing.
   */
  private async findOrCreateProduct(
    tx: Tx,
    line: MergedLine,
    warnings: QuickLoadWarning[],
  ) {
    const existing = await tx.product.findFirst({
      where: { sku: { equals: line.sku, mode: 'insensitive' } },
      select: PRODUCT_SELECT,
    });

    if (!existing) {
      const volume = volumeFromCm(line.lengthCm, line.widthCm, line.heightCm);
      return tx.product.upsert({
        where: { sku: line.sku },
        create: {
          sku: line.sku,
          name: line.description || line.sku,
          unitsPerBox: line.unitsPerBox,
          weightKg: line.weightKg ?? 0,
          lengthCm: line.lengthCm ?? null,
          widthCm: line.widthCm ?? null,
          heightCm: line.heightCm ?? null,
          volumeM3: volume ?? 0,
        },
        update: {},
        select: { id: true },
      });
    }

    if (existing.unitsPerBox !== line.unitsPerBox) {
      warnings.push({
        sku: existing.sku,
        message: `${existing.sku}: se informaron ${line.unitsPerBox} u/bulto pero el producto tiene ${existing.unitsPerBox} u/bulto. Se mantuvo ${existing.unitsPerBox}.`,
      });
    }

    const { patch, conflicts } = planMeasuresFill(toMeasures(existing), line);
    if (conflicts.length) {
      warnings.push({
        sku: existing.sku,
        message: `${existing.sku}: ya tenía medidas cargadas, no se cambiaron (${conflicts.join(', ')}). Editalas desde el Resumen si corresponde.`,
      });
    }

    // A product created without a description only has its code as name.
    const rename = line.description && existing.name === existing.sku;
    if (rename || Object.keys(patch).length > 0) {
      await tx.product.update({
        where: { id: existing.id },
        data: { ...patch, ...(rename && { name: line.description }) },
      });
    }

    return existing;
  }
}

function numOrNull(v: Prisma.Decimal | null): number | null {
  return v === null ? null : Number(v);
}
