import { Controller, Get, Post, Patch, Param, Query, Body, UseGuards, Req } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('Dashboard')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Get comprehensive live Dashboard KPIs, financials, and operational data with date filter' })
  getSummary(@Query('range') range?: string, @Query('startDate') startDate?: string, @Query('endDate') endDate?: string) {
    return this.dashboardService.getDashboardSummary(range, startDate, endDate);
  }

  @Post('enquiries/:id/convert')
  @ApiOperation({ summary: 'Convert an enquiry to a live confirmed booking' })
  convertEnquiry(@Param('id') id: string) {
    return this.dashboardService.convertEnquiryToBooking(id);
  }

  @Get('search')
  @ApiOperation({ summary: 'Global search across Customers, Plumbers, Supervisors, Enquiries, Bookings, Jobs, Quotations, Invoices' })
  globalSearch(@Query('q') query: string) {
    return this.dashboardService.globalSearch(query);
  }

  @Get('notifications')
  @ApiOperation({ summary: 'Get notifications list and unread count from database' })
  getNotifications() {
    return this.dashboardService.getNotifications();
  }

  @Patch('notifications/:id/read')
  @ApiOperation({ summary: 'Mark single notification as read' })
  markNotificationRead(@Param('id') id: string) {
    return this.dashboardService.markNotificationRead(id);
  }

  @Patch('notifications/mark-all-read')
  @ApiOperation({ summary: 'Mark all notifications as read' })
  markAllNotificationsRead() {
    return this.dashboardService.markAllNotificationsRead();
  }

  @Get('profile')
  @ApiOperation({ summary: 'Get current admin profile info' })
  getAdminProfile(@Query('email') email?: string) {
    return this.dashboardService.getAdminProfile(email);
  }

  @Patch('profile')
  @ApiOperation({ summary: 'Update admin profile details' })
  updateAdminProfile(@Body() body: any) {
    return this.dashboardService.updateAdminProfile(body);
  }

  @Post('profile/change-password')
  @ApiOperation({ summary: 'Change admin password securely' })
  changeAdminPassword(@Body() body: any) {
    return this.dashboardService.changeAdminPassword(body);
  }
}
