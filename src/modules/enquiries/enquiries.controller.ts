import { Controller, Get, Post, Put, Patch, Param, Body, Query, UseGuards } from '@nestjs/common';
import { EnquiriesService } from './enquiries.service';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('Enquiries')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('enquiries')
export class EnquiriesController {
  constructor(private readonly enquiriesService: EnquiriesService) {}

  @Get()
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'List all enquiries with status, priority and search filters' })
  findAll(@Query() query: any) {
    return this.enquiriesService.findAll(query);
  }

  @Get(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Get single enquiry details with customer and history' })
  findOne(@Param('id') id: string) {
    return this.enquiriesService.findOne(id);
  }

  @Post('request')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer Mobile App: Submit new plumbing service request' })
  createCustomerRequest(@Body() dto: any) {
    return this.enquiriesService.createCustomerRequest(dto);
  }

  @Patch(':id/status')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Update enquiry status and add optional follow-up note' })
  updateStatus(
    @Param('id') id: string,
    @Body() body: { status: any; internalNote?: string },
  ) {
    return this.enquiriesService.updateStatus(id, body.status, body.internalNote);
  }

  @Post(':id/convert')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Convert enquiry directly into confirmed booking' })
  convertToBooking(@Param('id') id: string) {
    return this.enquiriesService.convertToBooking(id);
  }
}