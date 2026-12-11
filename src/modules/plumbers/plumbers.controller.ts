import { Controller, Get, Post, Param, Patch, Body, Query, UseGuards, Req } from '@nestjs/common';
import { PlumbersService } from './plumbers.service';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';
import {
  UpdatePlumberAccountStatusDto,
  UpdatePlumberBlacklistDto,
  UpdatePlumberNotesDto,
  UpdatePlumberVerificationDto,
  VerifyPlumberDocumentDto,
} from './dto/plumber-admin.dto';

@ApiTags('Plumbers')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('plumbers')
export class PlumbersController {
  constructor(private readonly plumbersService: PlumbersService) {}

  @Get()
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'List plumbers with search, filters, sorting and pagination' })
  findAll(@Query() query: any) {
    return this.plumbersService.findAll(query);
  }

  @Get(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Get full plumber profile with jobs, attendance, earnings, performance, and masked KYC' })
  findOne(@Param('id') id: string, @Req() req: any) {
    return this.plumbersService.findOne(id, req.user);
  }

  @Get(':id/performance')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Get real database-computed plumber performance metrics' })
  getPerformance(@Param('id') id: string, @Req() req: any) {
    return this.plumbersService.getPerformanceMetrics(id, req.user);
  }

  @Get(':id/documents')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Get plumber KYC documents, verification requests, and verification audit history' })
  getDocuments(@Param('id') id: string, @Req() req: any) {
    return this.plumbersService.getDocuments(id, req.user);
  }

  @Get(':id/sensitive-info')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin Only (Audited): Reveal full KYC document URLs and unmasked bank account details' })
  getSensitiveInfo(@Param('id') id: string, @Req() req: any) {
    return this.plumbersService.getSensitiveInfo(id, req.user?.sub);
  }

  @Get(':id/location')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Admin Only (Audited): View authorized live GPS location and location history' })
  getAuthorizedLocation(@Param('id') id: string, @Req() req: any) {
    return this.plumbersService.getAuthorizedLocation(id, req.user?.sub);
  }

  @Get(':id/dashboard-stats')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Dynamic live metrics & workload summary' })
  getDashboardStats(@Param('id') id: string) {
    return this.plumbersService.getDashboardStats(id);
  }

  @Patch(':id/verification')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Approve, reject, or request missing verification documents for plumber' })
  updateStatus(
    @Param('id') id: string,
    @Body() body: UpdatePlumberVerificationDto,
    @Req() req: any,
  ) {
    return this.plumbersService.updateStatus(id, body, req.user?.sub);
  }

  @Patch(':id/documents/:docId/verify')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Verify or unverify an uploaded plumber KYC document' })
  verifyDocument(
    @Param('id') id: string,
    @Param('docId') docId: string,
    @Body() body: VerifyPlumberDocumentDto,
    @Req() req: any,
  ) {
    return this.plumbersService.verifyDocument(id, docId, body, req.user?.sub);
  }

  @Patch(':id/account-status')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Activate, suspend, or deactivate plumber account' })
  updateAccountStatus(
    @Param('id') id: string,
    @Body() body: UpdatePlumberAccountStatusDto,
    @Req() req: any,
  ) {
    return this.plumbersService.updateAccountStatus(id, body, req.user?.sub);
  }

  @Patch(':id/blacklist')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Blacklist or remove blacklist for a plumber' })
  updateBlacklist(
    @Param('id') id: string,
    @Body() body: UpdatePlumberBlacklistDto,
    @Req() req: any,
  ) {
    return this.plumbersService.updateBlacklist(id, body, req.user?.sub);
  }

  @Patch(':id/notes')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Save admin internal notes for plumber' })
  updateInternalNotes(
    @Param('id') id: string,
    @Body() body: UpdatePlumberNotesDto,
    @Req() req: any,
  ) {
    return this.plumbersService.updateInternalNotes(id, body, req.user?.sub);
  }

  @Post(':id/attendance')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Record daily check-in / check-out with GPS' })
  recordAttendance(
    @Param('id') id: string,
    @Body() body: { type: 'CHECK_IN' | 'CHECK_OUT'; latitude?: number; longitude?: number },
  ) {
    return this.plumbersService.recordAttendance(id, body.type, body.latitude, body.longitude);
  }

  @Get(':id/attendance')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Get attendance history & monthly logs' })
  getAttendance(@Param('id') id: string) {
    return this.plumbersService.getAttendanceHistory(id);
  }

  @Post(':id/support')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Raise field issue or technical support ticket' })
  createSupportTicket(
    @Param('id') id: string,
    @Body() body: { subject: string; description: string; priority?: any },
  ) {
    return this.plumbersService.createSupportTicket(id, body);
  }

  // --- WORKFLOW 3: Leave Management ---
  @Post(':id/leave')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Submit formal leave application' })
  applyLeave(
    @Param('id') id: string,
    @Body() body: { startDate: string; endDate: string; reason: string; leaveType?: string },
  ) {
    return this.plumbersService.applyLeave(id, body);
  }

  @Get(':id/leaves')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App & Admin Web: Get plumber leave application history' })
  getLeaves(@Param('id') id: string) {
    return this.plumbersService.getLeaves(id);
  }

  @Patch('leaves/:leaveId/review')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Admin Web: Approve or reject leave application with remarks' })
  reviewLeave(
    @Param('leaveId') leaveId: string,
    @Body() body: { status: 'APPROVED' | 'REJECTED'; remarks?: string },
  ) {
    return this.plumbersService.reviewLeave(leaveId, body.status, body.remarks);
  }

  // --- Availability Toggle (Go Online / Go Offline) ---
  @Patch(':id/availability')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Explicitly go Online, Available, Busy or Offline' })
  updateAvailability(
    @Param('id') id: string,
    @Body('availability') availability: any,
  ) {
    return this.plumbersService.updateAvailability(id, availability);
  }

  @Patch(':id/profile')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Update profile photo, skills, areas, and bank/UPI payout settings' })
  updateProfile(
    @Param('id') id: string,
    @Body() body: {
      fullName?: string;
      phone?: string;
      email?: string;
      avatarUrl?: string;
      experienceYears?: number;
      skills?: string[];
      serviceAreas?: string[];
      bankAccountHolder?: string;
      bankAccountNumber?: string;
      bankIfscCode?: string;
      upiId?: string;
      docType?: string;
      docUrl?: string;
    },
  ) {
    return this.plumbersService.updateProfile(id, body);
  }

  // --- Financials: Earnings & Daily Payouts ---
  @Get(':id/earnings')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Live daily, approved, and pending earnings' })
  getEarnings(@Param('id') id: string) {
    return this.plumbersService.getEarnings(id);
  }

  @Get(':id/payouts')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Daily payout batch transaction history' })
  getPayouts(@Param('id') id: string) {
    return this.plumbersService.getPayouts(id);
  }

  @Post(':id/payouts/process-daily')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Admin Web / Backend: Trigger automated daily payout consolidation batch' })
  processDailyPayout(
    @Param('id') id: string,
    @Body('bankAccountMask') bankAccountMask?: string,
  ) {
    return this.plumbersService.processDailyPayout(id, bankAccountMask);
  }
}
