import { Controller, Get, Post, Put, Patch, Delete, Body, Param, Query, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { OperationsService } from './operations.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';
import {
  CreatePurchaseOrderDto,
  CreateRefundDto,
  CreateSupplierDto,
  ReceivePurchaseOrderDto,
} from './dto/procurement.dto';
import {
  CreateExpenseDto,
  CreateSystemUserDto,
  UpdateExpenseDto,
  UpdateUserRoleDto,
  UpdateUserStatusDto,
} from './dto/admin-users-expenses.dto';

@ApiTags('Operations & Enterprise Hub')
@ApiBearerAuth('JWT-auth')
@Controller('operations')
export class OperationsController {
  constructor(private readonly opsService: OperationsService) {}

  @Get('supervisors')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'List all supervisors with assigned plumbers' })
  getSupervisors() { return this.opsService.getSupervisors(); }

  @Post('supervisors')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin: Create a new Supervisor account + profile + salary config' })
  createSupervisor(
    @Body() body: {
      firstName: string;
      lastName?: string;
      email: string;
      phone: string;
      password?: string;
      department?: string;
      assignedArea?: string;
      monthlySalary?: number;
    },
  ) {
    return this.opsService.createSupervisor(body);
  }

  @Patch('supervisors/:id/assign-plumbers')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Admin: Assign plumbers to a supervisor' })
  assignPlumbersToSupervisor(
    @Param('id') id: string,
    @Body() body: { plumberIds: string[] },
  ) {
    return this.opsService.assignPlumbersToSupervisor(id, body.plumberIds || []);
  }

  @Get('supervisors/:id/dashboard')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR)
  @ApiOperation({ summary: 'Supervisor App: Full live dashboard (team, jobs, inspections, complaints, payroll)' })
  getSupervisorDashboard(@Param('id') id: string) {
    return this.opsService.getSupervisorDashboard(id);
  }

  @Patch('supervisors/:id/profile')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR)
  @ApiOperation({ summary: 'Supervisor App: Update supervisor profile photo, phone, or assigned area' })
  updateSupervisorProfile(
    @Param('id') id: string,
    @Body() body: { avatarUrl?: string; phone?: string; assignedArea?: string },
  ) {
    return this.opsService.updateSupervisorProfile(id, body);
  }

  @Get('supervisors/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR)
  @ApiOperation({ summary: 'Get supervisor details' })
  getSupervisorById(@Param('id') id: string) { return this.opsService.getSupervisorById(id); }

  @Get('categories')
  @ApiOperation({ summary: 'List service categories' })
  getCategories() { return this.opsService.getCategories(); }

  @Post('categories')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin: Create new service category' })
  createCategory(@Body() body: { name: string; description?: string; icon?: string; code?: string }) {
    return this.opsService.createCategory(body);
  }

  @Put('categories/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin: Update service category' })
  updateCategory(@Param('id') id: string, @Body() body: any) {
    return this.opsService.updateCategory(id, body);
  }

  @Get('services')
  @ApiOperation({ summary: 'List all plumbing services' })
  getServices() { return this.opsService.getServices(); }

  @Post('services')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin: Create new plumbing service' })
  createService(@Body() body: {
    name: string;
    description: string;
    categoryId: string;
    basePrice: number;
    code?: string;
    estimatedMinutes?: number;
    isPopular?: boolean;
    isActive?: boolean;
    warrantyDays?: number;
  }) {
    return this.opsService.createService(body);
  }

  @Put('services/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin: Update existing plumbing service' })
  updateService(@Param('id') id: string, @Body() body: any) {
    return this.opsService.updateService(id, body);
  }

  @Patch('services/:id/publish')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin: Publish or unpublish service to Customer App' })
  togglePublishService(@Param('id') id: string, @Body() body: { isPublished: boolean }) {
    return this.opsService.togglePublishService(id, body.isPublished);
  }

  @Post('services/:id/reviews')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer App: Submit service & plumber rating, comment, and work photo' })
  submitServiceReview(
    @Param('id') id: string,
    @Body() body: {
      customerId?: string;
      customerName: string;
      customerLocation?: string;
      bookingId?: string;
      plumberId?: string;
      plumberName?: string;
      serviceRating: number;
      plumberRating?: number;
      comment: string;
      photos?: string[];
    },
  ) {
    return this.opsService.submitServiceReview(id, body);
  }

  @Get('suppliers')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'List suppliers & PO history' })
  getSuppliers() { return this.opsService.getSuppliers(); }

  @Post('suppliers')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Create a new plumbing vendor / supplier' })
  createSupplier(@Body() dto: CreateSupplierDto, @Req() req: any) {
    return this.opsService.createSupplier(dto, req?.user?.userId || req?.user?.sub);
  }

  @Post('purchase-orders')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Create a purchase order for a supplier' })
  createPurchaseOrder(@Body() dto: CreatePurchaseOrderDto, @Req() req: any) {
    return this.opsService.createPurchaseOrder(dto, req?.user?.userId || req?.user?.sub);
  }

  @Post('purchase-orders/:id/receive')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Receive goods (partial/full GRN) for a purchase order' })
  receivePurchaseOrder(@Param('id') id: string, @Body() dto: ReceivePurchaseOrderDto, @Req() req: any) {
    return this.opsService.receivePurchaseOrder(id, dto, req?.user?.email || req?.user?.userId || 'Admin', req?.user?.userId || req?.user?.sub);
  }

  @Get('material-requests')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'List plumber material requests' })
  getMaterialRequests() { return this.opsService.getMaterialRequests(); }

  @Get('invoices')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'List customer invoices' })
  getInvoices() { return this.opsService.getInvoices(); }

  @Get('payments')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'List payments and transaction records' })
  getPayments() { return this.opsService.getPayments(); }

  @Get('refunds')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'List customer refunds' })
  getRefunds() { return this.opsService.getRefunds(); }

  @Post('payments/:id/refund')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Process partial or full refund for a paid payment' })
  createRefund(@Param('id') id: string, @Body() dto: CreateRefundDto, @Req() req: any) {
    return this.opsService.createRefund(id, dto, req?.user?.userId || req?.user?.sub);
  }

  @Get('expenses')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'List operational expenses' })
  getExpenses() { return this.opsService.getExpenses(); }

  @Post('expenses')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Create operational expense' })
  createExpense(@Body() dto: CreateExpenseDto, @Req() req: any) {
    return this.opsService.createExpense(dto, req?.user?.email || req?.user?.userId, req?.user?.userId || req?.user?.sub);
  }

  @Patch('expenses/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update operational expense' })
  updateExpense(@Param('id') id: string, @Body() dto: UpdateExpenseDto, @Req() req: any) {
    return this.opsService.updateExpense(id, dto, req?.user?.userId || req?.user?.sub);
  }

  @Delete('expenses/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Delete operational expense' })
  deleteExpense(@Param('id') id: string, @Req() req: any) {
    return this.opsService.deleteExpense(id, req?.user?.userId || req?.user?.sub);
  }

  @Get('inspections')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR)
  @ApiOperation({ summary: 'List QA inspections & audit scores' })
  getInspections() { return this.opsService.getInspections(); }

  @Get('complaints')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'List customer complaints and resolution state' })
  getComplaints() { return this.opsService.getComplaints(); }

  @Patch('complaints/:id/respond')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Admin: Respond to customer complaint and update resolution status' })
  respondToComplaintPatch(
    @Param('id') id: string,
    @Body() body: { status: 'OPEN' | 'UNDER_INVESTIGATION' | 'RESOLVED' | 'CLOSED'; resolutionNotes: string },
  ) {
    return this.opsService.respondToComplaint(id, body);
  }

  @Post('complaints/:id/respond')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Admin: Respond to customer complaint (POST)' })
  respondToComplaintPost(
    @Param('id') id: string,
    @Body() body: { status: 'OPEN' | 'UNDER_INVESTIGATION' | 'RESOLVED' | 'CLOSED'; resolutionNotes: string },
  ) {
    return this.opsService.respondToComplaint(id, body);
  }

  @Get('warranties')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'List warranty and AMC contracts' })
  getWarranties() { return this.opsService.getWarranties(); }

  @Patch('material-requests/:id/review')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Admin: Approve & issue or reject technician material requisition' })
  reviewMaterialRequest(
    @Param('id') id: string,
    @Body() body: { action: 'APPROVE' | 'REJECT'; notes?: string },
  ) {
    return this.opsService.reviewMaterialRequest(id, body.action, body.notes);
  }

  @Get('attendances')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'List workforce daily attendance records' })
  getAttendances() { return this.opsService.getAttendances(); }

  @Get('audit-logs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'List security and administrative audit logs' })
  getAuditLogs() { return this.opsService.getAuditLogs(); }

  @Get('settings')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'List system configuration settings' })
  getSettings() { return this.opsService.getSettings(); }

  @Patch('settings')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update system configuration settings' })
  updateSettings(@Body() body: Record<string, any>) {
    return this.opsService.updateSettings(body);
  }

  @Get('users')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'List all system users and administrative roles' })
  getUsers() { return this.opsService.getUsers(); }

  @Post('users')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'SUPER_ADMIN: Create a new system user' })
  createUser(@Body() dto: CreateSystemUserDto, @Req() req: any) {
    return this.opsService.createUser(dto, req?.user?.userId || req?.user?.sub);
  }

  @Patch('users/:id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'SUPER_ADMIN: Update user account status' })
  updateUserStatus(@Param('id') id: string, @Body() dto: UpdateUserStatusDto, @Req() req: any) {
    return this.opsService.updateUserStatus(id, dto.status, req?.user?.userId || req?.user?.sub);
  }

  @Patch('users/:id/role')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'SUPER_ADMIN: Update user role' })
  updateUserRole(@Param('id') id: string, @Body() dto: UpdateUserRoleDto, @Req() req: any) {
    return this.opsService.updateUserRole(id, dto.role, req?.user?.userId || req?.user?.sub);
  }

  @Get('payouts')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'List technician daily payout batches' })
  getPayouts() { return this.opsService.getPayouts(); }

  @Post('supervisors/:id/salary')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin: Set supervisor monthly remuneration' })
  setSupervisorSalary(
    @Param('id') id: string,
    @Body() body: { monthlySalary: number; configuredById?: string },
  ) {
    return this.opsService.setSupervisorSalary(id, body.monthlySalary, body.configuredById);
  }

  @Post('supervisors/:id/calculate-payroll')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin: Calculate supervisor monthly payroll for specified month' })
  calculateSupervisorMonthlyPayroll(
    @Param('id') id: string,
    @Body() body: { payrollMonth: string; bonus?: number; deductions?: number; remarks?: string },
  ) {
    return this.opsService.calculateSupervisorMonthlyPayroll(id, body.payrollMonth, body);
  }

  @Post('payroll/:id/approve')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin: Approve supervisor payroll' })
  approveSupervisorPayroll(
    @Param('id') id: string,
    @Body() body: { adminUserId?: string },
  ) {
    return this.opsService.approveSupervisorPayroll(id, body.adminUserId);
  }

  @Post('payroll/:id/process-payout')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin: Process payout disbursement for approved payroll' })
  processSupervisorSalaryPayout(@Param('id') id: string) {
    return this.opsService.processSupervisorSalaryPayout(id);
  }

  @Get('payroll')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Admin: List all supervisor monthly payroll records' })
  getSupervisorPayrolls() {
    return this.opsService.getSupervisorPayrolls();
  }

  @Get('payroll/:id/payslip')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR)
  @ApiOperation({ summary: 'Admin / Supervisor: View detailed payslip breakdown' })
  getSupervisorPayslip(@Param('id') id: string) {
    return this.opsService.getSupervisorPayslip(id);
  }

  @Get('finance/summary')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Admin Dashboard: Real-time payment, plumber earnings, and supervisor payroll summary' })
  getPaymentAndEarningsSummary() {
    return this.opsService.getPaymentAndEarningsSummary();
  }


  @Get('sites/:addressId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR)
  @ApiOperation({ summary: 'Supervisor Mobile App: Detailed site profile & lifetime plumbing history' })
  getSiteProfile(@Param('addressId') addressId: string) {
    return this.opsService.getSiteProfile(addressId);
  }

  @Post('sites/visit-review')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR)
  @ApiOperation({ summary: 'Supervisor Mobile App: Submit physical site visit QA audit & review' })
  submitSiteVisitReview(@Body() body: any) {
    return this.opsService.submitSiteVisitReview(body);
  }

  @Post('supervisors/:id/attendance')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR)
  @ApiOperation({ summary: 'Supervisor Mobile App: Record daily check-in / check-out with GPS' })
  recordSupervisorAttendance(
    @Param('id') id: string,
    @Body() body: { type: 'CHECK_IN' | 'CHECK_OUT'; location?: { latitude?: number; longitude?: number } },
  ) {
    return this.opsService.recordSupervisorAttendance(id, body.type, body.location);
  }

  @Get('supervisors/:id/attendance')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR)
  @ApiOperation({ summary: 'Supervisor Mobile App: Get attendance history logs' })
  getSupervisorAttendanceHistory(@Param('id') id: string) {
    return this.opsService.getSupervisorAttendanceHistory(id);
  }

  @Get('notifications')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR, UserRole.PLUMBER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Get real in-app notifications for a recipient' })
  getNotifications(@Query('recipient') recipient?: string) {
    return this.opsService.getNotifications(recipient || 'CUSTOMER');
  }

  @Patch('notifications/:id/read')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR, UserRole.PLUMBER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Mark a single notification as read' })
  markNotificationRead(@Param('id') id: string) {
    return this.opsService.markNotificationRead(id);
  }

  @Patch('notifications/read-all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR, UserRole.PLUMBER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Mark all notifications for a recipient as read' })
  markAllNotificationsRead(@Body() body: { recipient?: string }) {
    return this.opsService.markAllNotificationsRead(body?.recipient || 'CUSTOMER');
  }

  @Patch('notifications/mark-all-read')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR, UserRole.PLUMBER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Mark all notifications for a recipient as read (alias)' })
  markAllNotificationsReadAlias(@Body() body: { recipient?: string }) {
    return this.opsService.markAllNotificationsRead(body?.recipient || 'ALL');
  }

}
