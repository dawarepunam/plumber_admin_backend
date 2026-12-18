import { IsString, IsNotEmpty, IsOptional, IsEmail, IsArray, ArrayMinSize, ValidateNested, IsInt, Min, IsNumber } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateSupplierDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Company name is required' })
  companyName: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Contact person is required' })
  contactPerson: string;

  @ApiProperty()
  @IsEmail({}, { message: 'Valid email is required' })
  email: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Phone number is required' })
  phone: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Address is required' })
  address: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'City is required' })
  city: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  taxNumber?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  paymentTerms?: string;
}

export class CreatePurchaseOrderItemDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Material selection is required' })
  materialId: string;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'Quantity ordered must be at least 1' })
  quantityOrdered: number;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(0, { message: 'Unit price cannot be negative' })
  unitPrice: number;
}

export class CreatePurchaseOrderDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Supplier ID is required' })
  supplierId: string;

  @ApiProperty({ type: [CreatePurchaseOrderItemDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'At least one line item is required' })
  @ValidateNested({ each: true })
  @Type(() => CreatePurchaseOrderItemDto)
  items: CreatePurchaseOrderItemDto[];

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  notes?: string;
}

export class ReceivePurchaseOrderItemDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Material ID is required' })
  materialId: string;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'Quantity received must be at least 1' })
  quantityReceived: number;
}

export class ReceivePurchaseOrderDto {
  @ApiProperty({ type: [ReceivePurchaseOrderItemDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'At least one received item is required' })
  @ValidateNested({ each: true })
  @Type(() => ReceivePurchaseOrderItemDto)
  items: ReceivePurchaseOrderItemDto[];

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  remarks?: string;
}

export class CreateRefundDto {
  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01, { message: 'Refund amount must be greater than 0' })
  amount: number;

  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Refund reason is required' })
  reason: string;
}
