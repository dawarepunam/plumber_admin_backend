import { Controller, Get, Post, Put, Patch, Param, Body, Query, UseGuards, Req } from '@nestjs/common';
import { JobsService } from './jobs.service';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';
import { AssignJobPlumberDto } from './dto/dispatch-job.dto';

@ApiTags('Jobs')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('jobs')
export class JobsController {
  constructor(private readonly jobsService: JobsService) { }

  @Get()
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR, UserRole.PLUMBER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'List all jobs / work orders with live status' })
  findAll(@Query() query: any) {
    return this.jobsService.findAll(query);
  }

  @Get('dispatch/queue')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Smart Dispatch: List unassigned active work orders ordered by priority and schedule' })
  getDispatchQueue() {
    return this.jobsService.getDispatchQueue();
  }

  @Get(':id/dispatch-candidates')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Smart Dispatch: Search and rank plumbers using real GPS, skills, service area, and availability' })
  getDispatchCandidates(@Param('id') id: string, @Query() query: any) {
    return this.jobsService.getDispatchCandidates(id, query);
  }

  @Get(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR, UserRole.PLUMBER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Get single job with complete activity timeline, GPS tracks, and material requests' })
  findOne(@Param('id') id: string) {
    return this.jobsService.findOne(id);
  }

  @Post(':id/assign')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Assign plumber to work order (validated single-active-job + audit logged)' })
  assignPlumber(
    @Param('id') id: string,
    @Body() body: AssignJobPlumberDto,
    @Req() req: any,
  ) {
    return this.jobsService.assignPlumber(
      id,
      body.plumberId,
      body.instructions,
      body.materials,
      body.agreedAmount,
      {
        dispatchMode: body.dispatchMode || 'MANUAL',
        adminUserId: req.user?.sub,
      },
    );
  }

  @Post(':id/release-plumber-payout')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Admin: Release agreed payout to plumber after work completion' })
  releasePlumberPayout(@Param('id') id: string) {
    return this.jobsService.releasePlumberPayout(id);
  }

  @Post(':id/plumber-response')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Explicit Accept or Reject with reason' })
  handlePlumberResponse(
    @Param('id') id: string,
    @Body() body: { plumberId: string; accepted: boolean; rejectionReason?: string },
  ) {
    return this.jobsService.handlePlumberResponse(id, body.plumberId, body.accepted, body.rejectionReason);
  }

  @Patch(':id/progress')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Update job step progress (Start Travel, Reached, Check-in, Completed)' })
  updateProgress(
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.jobsService.updateProgress(id, body);
  }

  @Post('gps-location')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Ingest device GPS coordinates with speed & heading' })
  recordGpsLocation(@Body() body: { plumberId: string; latitude: number; longitude: number; jobId?: string; speed?: number; heading?: number }) {
    return this.jobsService.recordGpsLocation(body.plumberId, body);
  }

  @Post(':id/materials-request')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Submit on-site material requisition' })
  requestMaterials(
    @Param('id') id: string,
    @Body() body: { plumberId: string; items: Array<{ materialId: string; quantity: number }>; reason?: string },
  ) {
    return this.jobsService.requestMaterials(id, body.plumberId, body.items, body.reason);
  }

  // --- WORKFLOW 1: Photo Evidence ---
  @Post(':id/photos')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Upload job photo evidence (Before/During/After)' })
  uploadPhotos(
    @Param('id') id: string,
    @Body() body: { category: 'BEFORE' | 'DURING' | 'AFTER'; photoUrls: string[]; notes?: string },
  ) {
    return this.jobsService.uploadPhotoEvidence(id, body.category, body.photoUrls, body.notes);
  }

  // --- WORKFLOW 2: Material Receipt Acknowledgment & Return ---
  @Post(':id/materials/acknowledge')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Acknowledge material delivery receipt' })
  acknowledgeMaterialReceipt(
    @Param('id') id: string,
    @Body() body: { plumberId: string; materialRequestId: string },
  ) {
    return this.jobsService.acknowledgeMaterialReceipt(id, body.plumberId, body.materialRequestId);
  }

  @Post(':id/materials/return')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Return unused materials to warehouse' })
  returnMaterials(
    @Param('id') id: string,
    @Body() body: { plumberId: string; items: Array<{ materialId: string; quantity: number }>; reason?: string },
  ) {
    return this.jobsService.returnMaterials(id, body.plumberId, body.items, body.reason);
  }

  // --- WORKFLOW 4: Supervisor Inspection & Rework ---
  @Post(':id/supervisor-visit-request')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR)
  @ApiOperation({ summary: 'Supervisor: Request customer confirmation before visiting for QA inspection' })
  requestSupervisorVisit(
    @Param('id') id: string,
    @Body() body: { supervisorName?: string; message?: string; proposedSlot?: string },
  ) {
    return this.jobsService.requestSupervisorVisit(id, body);
  }

  @Post(':id/supervisor-visit-confirm')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer App: Confirm supervisor QA inspection visit' })
  confirmSupervisorVisit(
    @Param('id') id: string,
    @Body() body: { customerId?: string; customerNote?: string },
  ) {
    return this.jobsService.confirmSupervisorVisit(id, body);
  }

  @Post(':id/inspect')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.SUPERVISOR, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Supervisor: Review completion & certify PASS or FAIL with rework' })
  submitInspection(
    @Param('id') id: string,
    @Body() body: { supervisorId: string; status: 'PASS' | 'FAIL' | 'REWORK_REQUIRED'; remarks?: string; photos?: string[]; scorePercent?: number; plumberRating?: number },
  ) {
    return this.jobsService.submitInspection(id, body);
  }

  // --- WORKFLOW 5: Customer Confirmation & Warranty Generation ---
  @Post(':id/customer-confirm')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Customer App / Plumber App: Verify customer sign-off & issue warranty' })
  customerConfirmAndIssueWarranty(
    @Param('id') id: string,
    @Body() body: { customerId: string; signature?: string; rating?: number; feedback?: string },
  ) {
    return this.jobsService.customerConfirmAndIssueWarranty(id, body);
  }

  @Post(':id/earning-config')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Admin: Set agreed plumber job earning & milestone percentages (default 50/50)' })
  configureJobEarning(
    @Param('id') id: string,
    @Body() body: { agreedAmount: number; firstPercent?: number; secondPercent?: number },
  ) {
    return this.jobsService.configureJobEarning(id, body.agreedAmount, body.firstPercent, body.secondPercent);
  }

  @Post(':id/earning-adjustment')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
  @ApiOperation({ summary: 'Admin: Apply authorized deduction / adjustment with required audit reason' })
  adjustJobEarning(
    @Param('id') id: string,
    @Body() body: { adminUserId: string; adjustmentAmount: number; reason: string },
  ) {
    return this.jobsService.adjustJobEarning(id, body.adminUserId, body.adjustmentAmount, body.reason);
  }

  @Post(':id/complete-reconciliation')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Submit job completion report with photos, used materials, and returns' })
  completeJobWithReconciliation(
    @Param('id') id: string,
    @Body() body: {
      plumberId: string;
      workDescription: string;
      completionPhotos: string[];
      materialsUsed: Array<{ materialId: string; quantity: number }>;
      materialsReturned?: Array<{ materialId: string; quantity: number }>;
      remarks?: string;
    },
  ) {
    return this.jobsService.completeJobWithReconciliation(id, body);
  }


  @Post(':id/arrival-otp')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Plumber Mobile App: Reached doorstep, trigger arrival OTP to customer' })
  generateArrivalOtp(@Param('id') id: string) {
    return this.jobsService.generateArrivalOtp(id);
  }

  @Post(':id/verify-arrival-otp')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'Plumber Mobile App: Submit customer OTP to confirm arrival and start service' })
  verifyArrivalOtp(@Param('id') id: string, @Body() body: { otp: string }) {
    return this.jobsService.verifyArrivalOtp(id, body.otp);
  }

  @Post(':id/tip')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer App: Send a tip/gratuity to the assigned plumber for completed work' })
  givePlumberTip(
    @Param('id') id: string,
    @Body() body: { amount: number; customerId?: string; customerName?: string; message?: string },
  ) {
    return this.jobsService.givePlumberTip(id, body);
  }

}
