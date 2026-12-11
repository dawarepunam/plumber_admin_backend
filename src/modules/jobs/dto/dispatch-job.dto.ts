import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class AssignMaterialItemDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  materialId: string;

  @ApiProperty()
  @IsNumber()
  @Min(1)
  quantity: number;
}

export class AssignJobPlumberDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  plumberId: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  instructions?: string;

  @ApiPropertyOptional({ type: [AssignMaterialItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AssignMaterialItemDto)
  @IsOptional()
  materials?: AssignMaterialItemDto[];

  @ApiPropertyOptional()
  @IsNumber()
  @Min(1)
  @IsOptional()
  agreedAmount?: number;

  @ApiPropertyOptional({ enum: ['SMART_DISPATCH', 'MANUAL'] })
  @IsIn(['SMART_DISPATCH', 'MANUAL'])
  @IsOptional()
  dispatchMode?: 'SMART_DISPATCH' | 'MANUAL';
}
