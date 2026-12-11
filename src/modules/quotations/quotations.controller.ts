import { Controller, Get, Post, Put, Patch, Param, Body, Query, UseGuards } from '@nestjs/common';
import { QuotationsService } from './quotations.service';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('Quotations')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('quotations')
export class QuotationsController {
  constructor(private readonly quotationsService: QuotationsService) {}

  @Get()
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'List all quotations with search and status filters' })
  findAll(@Query() query: any) {
    return this.quotationsService.findAll(query);
  }

  @Get(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Get complete itemized quotation' })
  findOne(@Param('id') id: string) {
    return this.quotationsService.findOne(id);
  }

  @Post()
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Create new itemized quotation (as DRAFT or SENT)' })
  create(@Body() body: any) {
    return this.quotationsService.create(body);
  }

  @Post(':id/send')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Admin Portal: Send a drafted quotation to customer' })
  sendQuotation(@Param('id') id: string) {
    return this.quotationsService.sendQuotation(id);
  }

  @Post(':id/approve')
  @Roles(UserRole.CUSTOMER, UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Customer App: Approve quotation and calculate advance payment due' })
  approve(@Param('id') id: string, @Body('customerId') customerId: string) {
    return this.quotationsService.approveQuotation(id, customerId);
  }

  @Post(':id/request-changes')
  @Roles(UserRole.CUSTOMER, UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Customer App: Disagree or request changes on quotation with reason' })
  requestChanges(@Param('id') id: string, @Body('notes') notes: string) {
    return this.quotationsService.requestChanges(id, notes);
  }

  @Put(':id/revise')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Admin Portal: Revise items/price and re-send quotation to customer' })
  reviseQuotation(@Param('id') id: string, @Body() body: any) {
    return this.quotationsService.reviseQuotation(id, body);
  }
}