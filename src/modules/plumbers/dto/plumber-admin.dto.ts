import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
} from 'class-validator';
import { VerificationStatus } from '@prisma/client';

export class UpdatePlumberVerificationDto {
  @ApiProperty({ enum: VerificationStatus })
  @IsEnum(VerificationStatus)
  status: VerificationStatus;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  reason?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  requestedDocuments?: string[];
}

export class UpdatePlumberAccountStatusDto {
  @ApiProperty({ enum: ['ACTIVE', 'SUSPENDED', 'INACTIVE'] })
  @IsIn(['ACTIVE', 'SUSPENDED', 'INACTIVE'])
  status: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  reason?: string;
}

export class UpdatePlumberBlacklistDto {
  @ApiProperty()
  @IsBoolean()
  isBlacklisted: boolean;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  reason?: string;
}

export class UpdatePlumberNotesDto {
  @ApiProperty()
  @IsString()
  internalNotes: string;
}

export class VerifyPlumberDocumentDto {
  @ApiProperty()
  @IsBoolean()
  verified: boolean;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  remarks?: string;
}
