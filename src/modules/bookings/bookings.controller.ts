import { Controller, Get, Post, Param, Body, Query, UseGuards } from '@nestjs/common';
import { BookingsService } from './bookings.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('Bookings')
@ApiBearerAuth('JWT-auth')
@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'List all bookings with search and status filters' })
  findAll(@Query() query: any) {
    return this.bookingsService.findAll(query);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Get single booking with job, customer, invoices and payments' })
  findOne(@Param('id') id: string) {
    return this.bookingsService.findOne(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Create new confirmed booking from approved quotation and auto-generate work order' })
  createBooking(@Body() body: CreateBookingDto) {
    return this.bookingsService.createBooking(body);
  }

  @Post(':id/cancel')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer App: Cancel booking with documented reason' })
  cancelBooking(@Param('id') id: string, @Body() body: { customerId: string; reason: string }) {
    return this.bookingsService.cancelBooking(id, body.customerId, body.reason);
  }

  @Post(':id/reschedule')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer App: Reschedule booking to another date or time slot' })
  rescheduleBooking(@Param('id') id: string, @Body() body: { customerId: string; scheduledDate: string; scheduledSlot: string }) {
    return this.bookingsService.rescheduleBooking(id, body.customerId, body.scheduledDate, body.scheduledSlot);
  }

  @Get(':id/milestones')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer App: Get 30-40-30 payment milestones for booking' })
  getMilestones(@Param('id') id: string) {
    return this.bookingsService.getCustomerMilestones(id);
  }

  @Post(':id/pay-milestone')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer App: Process verified milestone payment (Stage 1: 30%, Stage 2: 40%, Stage 3: 30%)' })
  payMilestone(@Param('id') id: string, @Body() body: { stage: 1 | 2 | 3; customerId: string; paymentMethod?: string; transactionRef?: string }) {
    return this.bookingsService.payCustomerMilestone(id, body);
  }

  @Post(':id/razorpay/create-order')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer App / Gateway: Create official Razorpay Order for unlocked milestone' })
  createRazorpayOrder(@Param('id') id: string, @Body() body: { stage: 1 | 2 | 3; customerId: string }) {
    return this.bookingsService.createRazorpayOrder(id, body.stage, body.customerId);
  }

  @Post(':id/razorpay/verify-payment')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Customer App / Gateway: Cryptographically verify Razorpay signature and settle milestone' })
  verifyRazorpayPayment(@Param('id') id: string, @Body() body: {
    stage: 1 | 2 | 3;
    customerId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }) {
    return this.bookingsService.verifyRazorpayPayment(id, body);
  }

  @Post('razorpay/webhook')
  @ApiOperation({ summary: 'Server-to-Server Razorpay Webhook Handler (Idempotent)' })
  handleRazorpayWebhook(@Body() body: any) {
    return this.bookingsService.handleRazorpayWebhook(body);
  }

}
