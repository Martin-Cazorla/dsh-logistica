// dsh-logistica/src/inventory/stock-comparison/stock-comparison.controller.ts

import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator';
import { Permission } from '../../auth/permissions';
import { StockComparisonService } from './stock-comparison.service';
import { CompareStockDto } from './stock-comparison.dto';

/** Read-only comparison against the other program's stock file. */
@Controller('stock-comparison')
@RequirePermissions(Permission.INVENTORY_MODIFY)
export class StockComparisonController {
  constructor(private readonly service: StockComparisonService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  compare(@Body() dto: CompareStockDto) {
    return this.service.compare(dto);
  }
}
