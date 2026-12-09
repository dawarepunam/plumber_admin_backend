import { Controller, Get, Post, Param, Patch, Body, Query } from '@nestjs/common';
import { PlumbersService } from './plumbers.service';
import { ApiTags, ApiOperation } from '@nestjs/swagger';

@ApiTags('Plumbers')
@Controller('plumbers')
export class PlumbersController {
  constructor(private readonly plumbersService: PlumbersService) {}

  @Get()
  @ApiOperation({ summary: 'List plumbers with availability filter and search' })
  findAll(@Query() query: any) {
    return this.plumbersService.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get full plumber profile with 19 tab details' })
  findOne(@Param('id') id: string) {
    return this.plumbersService.findOne(id);
  }

  @Get(':id/dashboard-stats')
  @ApiOperation({ summary: 'Plumber Mobile App: Dynamic live metrics & workload summary' })
  getDashboardStats(@Param('id') id: string) {
    return this.plumbersService.getDashboardStats(id);
  }

  @Patch(':id/verification')
  @ApiOperation({ summary: 'Approve or reject plumber verification status' })
  updateStatus(@Param('id') id: string, @Body('status') status: string) {
    return this.plumbersService.updateStatus(id, status);
  }

  @Post(':id/attendance')
  @ApiOperation({ summary: 'Plumber Mobile App: Record daily check-in / check-out with GPS' })
  recordAttendance(
    @Param('id') id: string,
    @Body() body: { type: 'CHECK_IN' | 'CHECK_OUT'; latitude?: number; longitude?: number },
  ) {
    return this.plumbersService.recordAttendance(id, body.type, body.latitude, body.longitude);
  }

  @Get(':id/attendance')
  @ApiOperation({ summary: 'Plumber Mobile App: Get attendance history & monthly logs' })
  getAttendance(@Param('id') id: string) {
    return this.plumbersService.getAttendanceHistory(id);
  }

  @Post(':id/support')
  @ApiOperation({ summary: 'Plumber Mobile App: Raise field issue or technical support ticket' })
  createSupportTicket(
    @Param('id') id: string,
    @Body() body: { subject: string; description: string; priority?: any },
  ) {
    return this.plumbersService.createSupportTicket(id, body);
  }

  // --- WORKFLOW 3: Leave Management ---
  @Post(':id/leave')
  @ApiOperation({ summary: 'Plumber Mobile App: Submit formal leave application' })
  applyLeave(
    @Param('id') id: string,
    @Body() body: { startDate: string; endDate: string; reason: string; leaveType?: string },
  ) {
    return this.plumbersService.applyLeave(id, body);
  }

  @Get(':id/leaves')
  @ApiOperation({ summary: 'Plumber Mobile App & Admin Web: Get plumber leave application history' })
  getLeaves(@Param('id') id: string) {
    return this.plumbersService.getLeaves(id);
  }

  @Patch('leaves/:leaveId/review')
  @ApiOperation({ summary: 'Admin Web: Approve or reject leave application with remarks' })
  reviewLeave(
    @Param('leaveId') leaveId: string,
    @Body() body: { status: 'APPROVED' | 'REJECTED'; remarks?: string },
  ) {
    return this.plumbersService.reviewLeave(leaveId, body.status, body.remarks);
  }

  // --- Availability Toggle (Go Online / Go Offline) ---
  @Patch(':id/availability')
  @ApiOperation({ summary: 'Plumber Mobile App: Explicitly go Online, Available, Busy or Offline' })
  updateAvailability(
    @Param('id') id: string,
    @Body('availability') availability: any,
  ) {
    return this.plumbersService.updateAvailability(id, availability);
  }

  @Patch(':id/profile')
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
  @ApiOperation({ summary: 'Plumber Mobile App: Live daily, approved, and pending earnings' })
  getEarnings(@Param('id') id: string) {
    return this.plumbersService.getEarnings(id);
  }

  @Get(':id/payouts')
  @ApiOperation({ summary: 'Plumber Mobile App: Daily payout batch transaction history' })
  getPayouts(@Param('id') id: string) {
    return this.plumbersService.getPayouts(id);
  }

  @Post(':id/payouts/process-daily')
  @ApiOperation({ summary: 'Admin Web / Backend: Trigger automated daily payout consolidation batch' })
  processDailyPayout(
    @Param('id') id: string,
    @Body('bankAccountMask') bankAccountMask?: string,
  ) {
    return this.plumbersService.processDailyPayout(id, bankAccountMask);
  }
}
