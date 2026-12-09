import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, ValidateIf } from 'class-validator';

export class CreateCustomerAddressDto {
  @ApiProperty({ example: 'HOME', description: 'Address label: Home, Work, Office, Other' })
  @IsString()
  @IsNotEmpty()
  title: string;

  @ApiPropertyOptional({ example: 'Flat 402, Sapphire Heights' })
  @IsString()
  @IsOptional()
  houseNumber?: string;

  @ApiPropertyOptional({ example: 'Datta Mandir Chowk, Symbiosis Road' })
  @IsString()
  @IsOptional()
  street?: string;

  @ApiPropertyOptional({ example: 'Flat 402, Sapphire Heights, Symbiosis Road' })
  @IsString()
  @IsOptional()
  addressLine?: string;

  @ApiProperty({ example: 'Viman Nagar' })
  @IsString()
  @IsNotEmpty()
  area: string;

  @ApiProperty({ example: 'Pune' })
  @IsString()
  @IsNotEmpty()
  city: string;

  @ApiPropertyOptional({ example: 'Maharashtra' })
  @IsString()
  @IsOptional()
  state?: string;

  @ApiProperty({ example: '411014' })
  @IsString()
  @Matches(/^[1-9][0-9]{5}$/, { message: 'PIN code must be a valid 6-digit Indian postal PIN code' })
  pinCode: string;

  @ApiPropertyOptional({ example: 'Near Reliance Mart' })
  @IsString()
  @IsOptional()
  landmark?: string;

  @ApiPropertyOptional({ example: 18.5679 })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber()
  @IsOptional()
  latitude?: number | null;

  @ApiPropertyOptional({ example: 73.9143 })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber()
  @IsOptional()
  longitude?: number | null;

  @ApiPropertyOptional({ example: true })
  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;
}

export class UpdateCustomerAddressDto {
  @ApiPropertyOptional({ example: 'HOME' })
  @IsString()
  @IsOptional()
  title?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  houseNumber?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  street?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  addressLine?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  area?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  city?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  state?: string;

  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined && v !== '')
  @IsString()
  @Matches(/^[1-9][0-9]{5}$/, { message: 'PIN code must be a valid 6-digit Indian postal PIN code' })
  @IsOptional()
  pinCode?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  landmark?: string;

  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber()
  @IsOptional()
  latitude?: number | null;

  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber()
  @IsOptional()
  longitude?: number | null;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;
}
