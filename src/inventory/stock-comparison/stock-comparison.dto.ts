// dsh-logistica/src/inventory/stock-comparison/stock-comparison.dto.ts

import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

/** One row read from the other program's file (parsed in the browser). */
export class FileStockRowDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  sku: string;

  @IsString()
  @IsOptional()
  @MaxLength(300)
  description?: string;

  @IsInt()
  @Min(0)
  @Max(10_000_000)
  @IsOptional()
  unitsPerBox?: number;

  /** Decimals allowed: some programs report fractional bultos. */
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(-10_000_000)
  @Max(10_000_000)
  @IsOptional()
  bultos?: number;

  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(-100_000_000)
  @Max(100_000_000)
  @IsOptional()
  units?: number;
}

export class CompareStockDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50_000)
  @ValidateNested({ each: true })
  @Type(() => FileStockRowDto)
  rows: FileStockRowDto[];
}
