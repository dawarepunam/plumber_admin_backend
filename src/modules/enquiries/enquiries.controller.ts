import { Controller, Get, Post, Put, Patch, Param, Body, Query } from '@nestjs/common';
import { EnquiriesService } from './enquiries.service';
import { ApiTags, ApiOperation } from '@nestjs/swagger';

@ApiTags('Enquiries')
@Controller('enquiries')
export class EnquiriesController {
  constructor(private readonly enquiriesService: EnquiriesService) {}

  @Get()
  @ApiOperation({ summary: 'List all enquiries with status, priority and search filters' })
  findAll(@Query() query: any) {
    return this.enquiriesService.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get single enquiry details with customer and history' })
  findOne(@Param('id') id: string) {
    return this.enquiriesService.findOne(id);
  }

  @Post('request')
  @ApiOperation({ summary: 'Customer Mobile App: Submit new plumbing service request' })
  createCustomerRequest(@Body() dto: any) {
    return this.enquiriesService.createCustomerRequest(dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update enquiry status and add optional follow-up note' })
  updateStatus(
    @Param('id') id: string,
    @Body() body: { status: any; internalNote?: string },
  ) {
    return this.enquiriesService.updateStatus(id, body.status, body.internalNote);
  }

  @Post(':id/convert')
  @ApiOperation({ summary: 'Convert enquiry directly into confirmed booking' })
  convertToBooking(@Param('id') id: string) {
    return this.enquiriesService.convertToBooking(id);
  }
}