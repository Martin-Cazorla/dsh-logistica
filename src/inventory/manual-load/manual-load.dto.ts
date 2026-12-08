// dsh-logistica/src/inventory/manual-load/manual-load.dto.ts

import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

/** Optional per-bulto measures. Weight in kg, sides in cm. */
export class BoxMeasuresDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(100000)
  @IsOptional()
  weightKg?: number;

  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0.1)
  @Max(10000)
  @IsOptional()
  lengthCm?: number;

  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0.1)
  @Max(10000)
  @IsOptional()
  widthCm?: number;

  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0.1)
  @Max(10000)
  @IsOptional()
  heightCm?: number;
}

export class QuickLoadLineDto extends BoxMeasuresDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  sku: string;

  /** Optional: only used as the product name when the code is new. */
  @IsString()
  @IsOptional()
  @MaxLength(200)
  description?: string;

  @IsInt()
  @Min(1)
  @Max(100000)
  bultos: number;

  @IsInt()
  @Min(1)
  @Max(100000)
  unitsPerBox: number;
}

/** Explicit edit from the summary: overwrites the values that are sent. */
export class UpdateProductMeasuresDto extends BoxMeasuresDto {
  @IsInt()
  @Min(1)
  @Max(100000)
  @IsOptional()
  unitsPerBox?: number;
}

export class QuickLoadLocationDto {
  /**
   * Generated on the phone for each confirmed location. A retry after a lost
   * response sends the same id and the load is not applied twice.
   */
  @IsUUID()
  clientBatchId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => QuickLoadLineDto)
  items: QuickLoadLineDto[];
}

export class ResolveLocationQueryDto {
  @IsUUID()
  warehouseId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  code: string;
}

export class ManualLoadSummaryQueryDto {
  @IsUUID()
  warehouseId: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  search?: string;

  /** Only products whose weight or box sides are still missing. */
  @IsBoolean()
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  missingMeasures?: boolean;
}

export class ProductLookupQueryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  sku: string;
}
