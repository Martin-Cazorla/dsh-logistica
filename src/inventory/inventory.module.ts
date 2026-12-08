// dsh-logistica/src/inventory/inventory.module.ts

import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { InventoryService } from './inventory.service';
import { OccupationService } from './services/occupation.service';
import { StockRequestsService } from './services/stock-requests.service';
import { StockAvailabilityService } from './services/stock-availability.service';
import { InventoryController } from './inventory.controller';
import { OccupationController } from './controllers/occupation.controller';
import { InventoryGateway } from './inventory.gateway';
import { ManualLoadController } from './manual-load/manual-load.controller';
import { ManualLoadService } from './manual-load/manual-load.service';
import { StockComparisonController } from './stock-comparison/stock-comparison.controller';
import { StockComparisonService } from './stock-comparison/stock-comparison.service';

@Module({
  // AuthModule exporta JwtModule: el gateway verifica el token del handshake.
  imports: [PrismaModule, AuthModule],
  controllers: [
    InventoryController,
    OccupationController,
    ManualLoadController,
    StockComparisonController,
  ],
  providers: [
    InventoryService,
    OccupationService,
    StockRequestsService,
    StockAvailabilityService,
    ManualLoadService,
    StockComparisonService,
    InventoryGateway,
  ],
  exports: [InventoryService, OccupationService, InventoryGateway],
})
export class InventoryModule {}
