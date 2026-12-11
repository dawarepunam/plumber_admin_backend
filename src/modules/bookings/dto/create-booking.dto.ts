import { IsString, IsNotEmpty, IsOptional, IsNumber } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateBookingDto {
  @ApiProperty({ description: 'Customer ID or User ID' })
  @IsString()
  @IsNotEmpty({ message: 'customerId is required' })
  customerId: string;

  @ApiProperty({ description: 'Scheduled date (ISO string)' })
  @IsString()
  @IsNotEmpty({ message: 'scheduledDate is required' })
  scheduledDate: string;

  @ApiPropertyOptional({ description: 'Scheduled time slot' })
  @IsString()
  @IsOptional()
  scheduledSlot?: string;

  @ApiPropertyOptional({ description: 'Estimated cost' })
  @IsNumber()
  @IsOptional()
  estimatedCost?: number;

  @ApiPropertyOptional({ description: 'Service ID' })
  @IsString()
  @IsOptional()
  serviceId?: string;

  @ApiPropertyOptional({ description: 'Enquiry ID' })
  @IsString()
  @IsOptional()
  enquiryId?: string;

  @ApiPropertyOptional({ description: 'Quotation ID' })
  @IsString()
  @IsOptional()
  quotationId?: string;

  @ApiPropertyOptional({ description: 'Additional notes' })
  @IsString()
  @IsOptional()
  notes?: string;

  @ApiPropertyOptional({ description: 'Advance payment reference' })
  @IsString()
  @IsOptional()
  advancePaymentRef?: string;

  @ApiPropertyOptional({ description: 'Advance amount paid' })
  @IsNumber()
  @IsOptional()
  advanceAmountPaid?: number;
}
