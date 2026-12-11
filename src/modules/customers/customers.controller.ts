import { Controller, Get, Post, Put, Patch, Param, Body, Query, UseGuards, Req } from '@nestjs/common';
import { CustomersService } from './customers.service';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CreateCustomerAddressDto, UpdateCustomerAddressDto } from './dto/customer-address.dto';

@ApiTags('Customers')
@ApiBearerAuth('JWT-auth')
@Controller('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) { }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'List all customers with filters, pagination and search' })
  findAll(@Query() query: any) {
    return this.customersService.findAll(query);
  }

  @Get('summary-stats')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Get Customer Directory 3 compact statistics' })
  getSummaryStats() {
    return this.customersService.getSummaryStats();
  }

  @Get('pincode/search')
  @ApiOperation({ summary: 'Search Indian Post Offices & PIN codes by City or Area / Locality name' })
  searchPincode(@Query('q') query: string) {
    return this.customersService.searchPostOffices(query);
  }

  @Get('pincode/:pincode')
  @ApiOperation({ summary: 'Lookup Indian 6-digit postal PIN code to fetch verified Post Offices, City, and State' })
  lookupPincode(@Param('pincode') pincode: string) {
    return this.customersService.lookupPincode(pincode);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Get complete customer profile and all related modules' })
  findOne(@Param('id') id: string, @Req() req: any) {
    return this.customersService.findOne(id, req.user);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Create new customer' })
  create(@Body() body: any) {
    return this.customersService.create(body);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Update customer personal and address details' })
  update(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    return this.customersService.update(id, body, req.user);
  }

  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Activate, Deactivate, or toggle VIP for customer' })
  updateStatus(@Param('id') id: string, @Body() body: { status?: string; isBlacklisted?: boolean; isVip?: boolean }) {
    return this.customersService.updateStatus(id, body);
  }

  @Patch(':id/toggle-blacklist')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Toggle customer blacklist status' })
  toggleBlacklist(@Param('id') id: string) {
    return this.customersService.toggleBlacklist(id);
  }

  @Post(':id/notes')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Add or update internal notes for customer' })
  updateNotes(@Param('id') id: string, @Body() body: { notes: string }) {
    return this.customersService.updateNotes(id, body.notes);
  }

  @Post(':id/delete-account')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Customer App: Safely anonymize/deactivate account while preserving financial records' })
  deleteAccount(@Param('id') id: string, @Body() body: { confirmText?: string }, @Req() req: any) {
    return this.customersService.deleteAccount(id, body?.confirmText, req.user);
  }

  // --- Customer Address APIs (Mobile App - Authenticated + Customer Ownership Enforced) ---
  @Get(':id/addresses')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get all saved addresses for customer' })
  getAddresses(@Param('id') id: string, @Req() req: any) {
    return this.customersService.getCustomerAddresses(id, req.user);
  }

  @Post(':id/addresses')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Add new service address for customer' })
  addAddress(@Param('id') id: string, @Body() body: CreateCustomerAddressDto, @Req() req: any) {
    return this.customersService.addCustomerAddress(id, body, req.user);
  }

  @Put(':id/addresses/:addressId')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Update customer service address' })
  updateAddress(@Param('id') id: string, @Param('addressId') addressId: string, @Body() body: UpdateCustomerAddressDto, @Req() req: any) {
    return this.customersService.updateCustomerAddress(addressId, id, body, req.user);
  }

  @Patch(':id/addresses/:addressId/default')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Set address as primary default' })
  setDefaultAddress(@Param('id') id: string, @Param('addressId') addressId: string, @Req() req: any) {
    return this.customersService.updateCustomerAddress(addressId, id, { isDefault: true }, req.user);
  }

  @Post(':id/addresses/:addressId/delete')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Delete customer service address' })
  deleteAddress(@Param('id') id: string, @Param('addressId') addressId: string, @Req() req: any) {
    return this.customersService.deleteCustomerAddress(addressId, id, req.user);
  }

  @Get(':id/warranties')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Get all active and past warranties / AMC for customer' })
  getWarranties(@Param('id') id: string) {
    return this.customersService.getCustomerWarranties(id);
  }

  @Get(':id/service-history')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer App: Complete lifetime service history, bookings, invoices, warranties' })
  getLifetimeServiceHistory(@Param('id') id: string, @Query('phone') phone?: string, @Query('email') email?: string) {
    return this.customersService.getLifetimeServiceHistory(id, phone, email);
  }

  @Get(':id/complaints')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer App: List customer complaints and grievance status' })
  getCustomerComplaints(@Param('id') id: string, @Query('phone') phone?: string, @Query('email') email?: string) {
    return this.customersService.getCustomerComplaints(id, phone, email);
  }

  @Post(':id/complaints')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer App: Submit new grievance ticket' })
  createComplaint(@Param('id') id: string, @Body() body: any) {
    return this.customersService.createComplaint(id, body);
  }

  @Get(':id/payments')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer App: List customer payment transactions and gateway receipts' })
  getCustomerPayments(@Param('id') id: string, @Query('phone') phone?: string, @Query('email') email?: string) {
    return this.customersService.getCustomerPayments(id, phone, email);
  }

  @Post(':id/payments')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer App: Verify and record customer payment transaction' })
  recordCustomerPayment(@Param('id') id: string, @Body() body: any) {
    return this.customersService.recordCustomerPayment(id, body);
  }

}
