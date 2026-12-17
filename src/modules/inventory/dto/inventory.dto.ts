import { IsString, IsNotEmpty, IsOptional, IsInt, Min, IsNumber, IsIn, NotEquals } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateMaterialDto {
  @ApiProperty({ description: 'Material name' })
  @IsString()
  @IsNotEmpty({ message: 'Material name is required' })
  name: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  category?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  unit?: string;

  @ApiPropertyOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  physicalStock?: number;

  @ApiPropertyOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @IsOptional()
  purchasePrice?: number;

  @ApiPropertyOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @IsOptional()
  sellingPrice?: number;

  @ApiPropertyOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  minStockAlert?: number;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  locationBin?: string;
}

export class AdjustStockDto {
  @ApiProperty({ enum: ['PURCHASE_RECEIPT', 'ADJUSTMENT', 'WRITE_OFF'] })
  @IsIn(['PURCHASE_RECEIPT', 'ADJUSTMENT', 'WRITE_OFF'])
  type: 'PURCHASE_RECEIPT' | 'ADJUSTMENT' | 'WRITE_OFF';

  @ApiProperty({ description: 'Non-zero integer stock change (positive adds stock, negative deducts stock)' })
  @Type(() => Number)
  @IsInt()
  @NotEquals(0, { message: 'Stock adjustment quantity cannot be zero' })
  quantityDelta: number;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  notes?: string;
}
