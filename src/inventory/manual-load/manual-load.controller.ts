// dsh-logistica/src/inventory/manual-load/manual-load.controller.ts

import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator';
import { Permission } from '../../auth/permissions';
import { GetUser } from '../../auth/decorators/get-user.decorator';
import type { AuthenticatedUser } from '../../auth/interfaces/authenticated-user.interface';
import { ManualLoadService } from './manual-load.service';
import {
  ManualLoadSummaryQueryDto,
  ProductLookupQueryDto,
  QuickLoadLocationDto,
  ResolveLocationQueryDto,
  UpdateProductMeasuresDto,
} from './manual-load.dto';

/**
 * "Carga manual": quick stock load rack by rack. Admin and Warehouse Manager
 * only (INVENTORY_MODIFY); stock is added directly, without approval.
 */
@Controller('manual-load')
@RequirePermissions(Permission.INVENTORY_MODIFY)
export class ManualLoadController {
  constructor(private readonly manualLoadService: ManualLoadService) {}

  @Get('locations')
  resolveLocation(@Query() query: ResolveLocationQueryDto) {
    return this.manualLoadService.resolveLocation(query.warehouseId, query.code);
  }

  @Get('locations/:locationId')
  getLocationContents(
    @Param('locationId', new ParseUUIDPipe()) locationId: string,
  ) {
    return this.manualLoadService.getLocationContents(locationId);
  }

  @Post('locations/:locationId')
  loadLocation(
    @Param('locationId', new ParseUUIDPipe()) locationId: string,
    @Body() dto: QuickLoadLocationDto,
    @GetUser() user: AuthenticatedUser,
  ) {
    return this.manualLoadService.loadLocation(locationId, dto, user);
  }

  @Get('summary')
  getSummary(@Query() query: ManualLoadSummaryQueryDto) {
    return this.manualLoadService.getSummary(
      query.warehouseId,
      query.search,
      query.missingMeasures,
    );
  }

  @Get('products')
  findProduct(@Query() query: ProductLookupQueryDto) {
    return this.manualLoadService.findProduct(query.sku);
  }

  /** Per-bulto weight, sides and units per box, filled in later. */
  @Patch('products/:productId')
  updateProductMeasures(
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body() dto: UpdateProductMeasuresDto,
    @GetUser() user: AuthenticatedUser,
  ) {
    return this.manualLoadService.updateProductMeasures(productId, dto, user);
  }
}
