// dsh-logistica/src/inventory/stock-comparison/stock-comparison.service.ts

import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CompareStockDto } from './stock-comparison.dto';
import {
  compareStock,
  summarizeComparison,
  SystemStockRow,
} from './stock-comparison.logic';

/**
 * Compares the other program's stock (already parsed from its file) against
 * Log Fred's PHYSICAL stock summed across all active warehouses. Nothing is
 * stored: it is a read-only check.
 */
@Injectable()
export class StockComparisonService {
  constructor(private readonly prisma: PrismaService) {}

  async compare(dto: CompareStockDto) {
    const totals = await this.prisma.inventory.groupBy({
      by: ['productId'],
      where: { quantity: { gt: 0 }, warehouse: { isActive: true } },
      _sum: { quantity: true },
    });

    const products = await this.prisma.product.findMany({
      where: { id: { in: totals.map((t) => t.productId) } },
      select: { id: true, sku: true, name: true, unitsPerBox: true },
    });
    const byId = new Map(products.map((p) => [p.id, p]));

    const systemRows: SystemStockRow[] = totals.flatMap((t) => {
      const p = byId.get(t.productId);
      return p
        ? [
            {
              sku: p.sku,
              name: p.name,
              unitsPerBox: p.unitsPerBox,
              bultos: t._sum.quantity ?? 0,
            },
          ]
        : [];
    });

    const items = compareStock(dto.rows, systemRows);
    return { items, summary: summarizeComparison(items) };
  }
}
