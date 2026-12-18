import { Injectable, Logger, BadRequestException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import * as argon2 from 'argon2';

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);
  private readonly reportingTimeZone = 'Asia/Kolkata';

  constructor(private prisma: PrismaService) {}

  private getDateKeyInTimeZone(date: Date): string {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: this.reportingTimeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  }

  private addLocalDays(dateKey: string, days: number): string {
    const date = new Date(`${dateKey}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  private parseDateKey(dateKey: string, fieldName: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      throw new BadRequestException(`${fieldName} must use YYYY-MM-DD format`);
    }
    const date = new Date(`${dateKey}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== dateKey) {
      throw new BadRequestException(`${fieldName} is not a valid calendar date`);
    }
    return dateKey;
  }

  private localStartUtc(dateKey: string): Date {
    // India has a fixed UTC+05:30 offset; using an explicit offset keeps the
    // reporting boundary independent from the machine's server timezone.
    return new Date(`${dateKey}T00:00:00+05:30`);
  }

  private resolveReportingRange(range?: string, startDateStr?: string, endDateStr?: string) {
    const allowedRanges = new Set(['today', '7d', '30d', 'month', 'custom']);
    const selectedRange = range || 'today';
    if (!allowedRanges.has(selectedRange)) {
      throw new BadRequestException('Unsupported reporting range');
    }

    const hasStart = Boolean(startDateStr);
    const hasEnd = Boolean(endDateStr);
    if (hasStart !== hasEnd) {
      throw new BadRequestException('Both startDate and endDate are required for a custom range');
    }
    if (selectedRange === 'custom' && !hasStart) {
      throw new BadRequestException('startDate and endDate are required for a custom range');
    }

    const todayKey = this.getDateKeyInTimeZone(new Date());
    let startKey = todayKey;
    let endKey = todayKey;

    if (hasStart && hasEnd) {
      startKey = this.parseDateKey(startDateStr!, 'startDate');
      endKey = this.parseDateKey(endDateStr!, 'endDate');
      if (endKey < startKey) {
        throw new BadRequestException('endDate cannot be earlier than startDate');
      }
    } else if (selectedRange === '7d') {
      startKey = this.addLocalDays(todayKey, -6);
    } else if (selectedRange === '30d') {
      startKey = this.addLocalDays(todayKey, -29);
    } else if (selectedRange === 'month') {
      startKey = `${todayKey.slice(0, 7)}-01`;
    }

    const endExclusiveKey = this.addLocalDays(endKey, 1);
    const startDate = this.localStartUtc(startKey);
    const endExclusive = this.localStartUtc(endExclusiveKey);
    const days = Math.round((Date.parse(`${endExclusiveKey}T00:00:00Z`) - Date.parse(`${startKey}T00:00:00Z`)) / 86400000);

    return {
      preset: hasStart && hasEnd ? 'custom' : selectedRange,
      startKey,
      endKey,
      endExclusiveKey,
      startDate,
      endExclusive,
      endInclusive: new Date(endExclusive.getTime() - 1),
      days,
    };
  }

  private formatDateRange(startKey: string, endKey: string): string {
    const format = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const start = format.format(new Date(`${startKey}T00:00:00Z`));
    const end = format.format(new Date(`${endKey}T00:00:00Z`));
    return startKey === endKey ? start : `${start} – ${end}`;
  }

  private async getPeriodMetrics(startDate: Date, endExclusive: Date) {
    const [bookings, enquiries, completedJobs, revenue, newCustomers, newPlumbers] = await Promise.all([
      this.prisma.booking.count({ where: { createdAt: { gte: startDate, lt: endExclusive } } }),
      this.prisma.enquiry.count({ where: { createdAt: { gte: startDate, lt: endExclusive } } }),
      this.prisma.job.count({ where: { status: 'COMPLETED', completionTime: { gte: startDate, lt: endExclusive } } }),
      this.prisma.payment.aggregate({
        _sum: { amount: true },
        where: { status: 'PAID', paymentDate: { gte: startDate, lt: endExclusive } },
      }),
      this.prisma.customer.count({ where: { createdAt: { gte: startDate, lt: endExclusive } } }),
      this.prisma.plumber.count({ where: { createdAt: { gte: startDate, lt: endExclusive } } }),
    ]);

    const revenueValue = Number(revenue._sum.amount || 0);
    return {
      bookings,
      enquiries,
      completedJobs,
      revenue: revenueValue,
      newCustomers,
      newPlumbers,
      conversionRate: enquiries > 0 ? Number(((bookings / enquiries) * 100).toFixed(1)) : 0,
    };
  }

  private comparisonLabel(current: number, previous: number): string {
    if (previous === 0) return current === 0 ? 'No change vs previous period' : 'New vs previous period';
    const percentage = ((current - previous) / Math.abs(previous)) * 100;
    return `${percentage >= 0 ? '↑' : '↓'} ${Math.abs(percentage).toFixed(1)}% vs previous period`;
  }

  private async getPeriodTrends(startDate: Date, endExclusive: Date, startKey: string, days: number) {
    const [bookings, payments, completedJobs] = await Promise.all([
      this.prisma.booking.findMany({
        where: { createdAt: { gte: startDate, lt: endExclusive } },
        select: { createdAt: true },
      }),
      this.prisma.payment.findMany({
        where: { status: 'PAID', paymentDate: { gte: startDate, lt: endExclusive } },
        select: { paymentDate: true, amount: true },
      }),
      this.prisma.job.findMany({
        where: { status: 'COMPLETED', completionTime: { gte: startDate, lt: endExclusive } },
        select: { completionTime: true },
      }),
    ]);

    const buckets = Array.from({ length: days }, (_, index) => {
      const key = this.addLocalDays(startKey, index);
      return { key, bookings: 0, revenue: 0, completedJobs: 0 };
    });
    const byKey = new Map(buckets.map((bucket) => [bucket.key, bucket]));
    bookings.forEach((booking) => {
      const bucket = byKey.get(this.getDateKeyInTimeZone(booking.createdAt));
      if (bucket) bucket.bookings++;
    });
    payments.forEach((payment) => {
      const bucket = byKey.get(this.getDateKeyInTimeZone(payment.paymentDate));
      if (bucket) bucket.revenue += Number(payment.amount);
    });
    completedJobs.forEach((job) => {
      if (job.completionTime) {
        const bucket = byKey.get(this.getDateKeyInTimeZone(job.completionTime));
        if (bucket) bucket.completedJobs++;
      }
    });

    const label = (key: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(new Date(`${key}T00:00:00Z`));
    return {
      revenue: buckets.map((bucket) => ({ label: label(bucket.key), value: Number(bucket.revenue.toFixed(2)) })),
      bookings: buckets.map((bucket) => ({ label: label(bucket.key), value: bucket.bookings })),
      completedJobs: buckets.map((bucket) => ({ label: label(bucket.key), value: bucket.completedJobs })),
    };
  }

  async getDashboardSummary(range?: string, startDateStr?: string, endDateStr?: string) {
    try {
      const now = new Date();
      const todayRange = this.resolveReportingRange('today');
      const selectedRange = this.resolveReportingRange(range, startDateStr, endDateStr);
      const previousStartKey = this.addLocalDays(selectedRange.startKey, -selectedRange.days);
      const previousRange = {
        startDate: this.localStartUtc(previousStartKey),
        endExclusive: selectedRange.startDate,
      };
      const startOfToday = todayRange.startDate;
      const endOfToday = todayRange.endInclusive;
      const filterStartDate = selectedRange.startDate;

      const [periodMetrics, previousMetrics, periodTrends] = await Promise.all([
        this.getPeriodMetrics(selectedRange.startDate, selectedRange.endExclusive),
        this.getPeriodMetrics(previousRange.startDate, previousRange.endExclusive),
        this.getPeriodTrends(selectedRange.startDate, selectedRange.endExclusive, selectedRange.startKey, selectedRange.days),
      ]);

      // Parallel queries across real PostgreSQL tables
      const [
        // 1. TODAY'S BUSINESS STATISTICS (Only counts created/completed today)
        todayBookingsCount,
        todayPlumbersCount,
        todayCustomersCount,
        todayEnquiriesCount,
        todayCompletedJobsCount,
        todayCancelledBookingsCount,
        activeJobsCount,

        // 2. FINANCIAL PERFORMANCE (Verified successful payments)
        paymentsSum,
        todayPaymentsSum,
        monthlyPaymentsSum,
        pendingPaymentsSum,
        expensesSum,
        refundsSum,

        // 3. TODAY'S CUSTOMER ENQUIRIES
        todayEnquiriesList,

        // 3b. CUSTOMER ENQUIRIES IN THE SELECTED REPORTING PERIOD
        periodEnquiriesList,

        // 4. TODAY'S PLUMBER REGISTRATIONS
        todayPlumbersList,

        // 4b. PLUMBER REGISTRATIONS IN THE SELECTED REPORTING PERIOD
        periodPlumbersList,

        // 5. INVENTORY & STOCK ALERTS
        lowStockItems,

        // 6. PENDING ACTIONS COUNTS
        pendingPlumberCount,
        pendingQuotationsCount,
        pendingMaterialRequestsCount,
        complaintsCount,
        inspectionsCount,

        // 7. LIVE PLUMBER TRACKING
        activePlumberLocations,

        // 8. NOTIFICATIONS & RECENT ACTIVITIES
        notificationsList,
        unreadNotificationsCount,
        recentAuditLogs,
      ] = await Promise.all([
        // Today's Bookings
        this.prisma.booking.count({
          where: { createdAt: { gte: startOfToday, lte: endOfToday } },
        }),
        // Today's New Plumber Registrations
        this.prisma.plumber.count({
          where: { createdAt: { gte: startOfToday, lte: endOfToday } },
        }),
        // Today's New Customers
        this.prisma.customer.count({
          where: { createdAt: { gte: startOfToday, lte: endOfToday } },
        }),
        // Today's Enquiries
        this.prisma.enquiry.count({
          where: { createdAt: { gte: startOfToday, lte: endOfToday } },
        }),
        // Today's Completed Jobs
        this.prisma.job.count({
          where: {
            status: 'COMPLETED',
            completionTime: { gte: startOfToday, lte: endOfToday },
          },
        }),
        // Today's Cancelled Bookings
        this.prisma.booking.count({
          where: {
            status: 'CANCELLED',
            updatedAt: { gte: startOfToday, lte: endOfToday },
          },
        }),
        // Active jobs are live operational data and stay independent of the reporting period.
        this.prisma.job.count({
          where: {
            status: { in: ['ASSIGNED', 'EN_ROUTE', 'ARRIVED', 'IN_PROGRESS', 'PAUSED', 'WAITING_FOR_MATERIALS'] },
          },
        }),

        // Financials (selected reporting period, paid status only)
        this.prisma.payment.aggregate({
          _sum: { amount: true },
          where: { status: 'PAID', paymentDate: { gte: filterStartDate, lt: selectedRange.endExclusive } },
        }),
        this.prisma.payment.aggregate({
          _sum: { amount: true },
          where: { status: 'PAID', paymentDate: { gte: startOfToday, lte: endOfToday } },
        }),
        this.prisma.payment.aggregate({
          _sum: { amount: true },
          where: { status: 'PAID', paymentDate: { gte: this.localStartUtc(`${this.getDateKeyInTimeZone(now).slice(0, 7)}-01`) } },
        }),
        this.prisma.payment.aggregate({
          _sum: { amount: true },
          where: { status: 'PENDING' },
        }),
        this.prisma.expense.aggregate({
          _sum: { amount: true },
          where: { expenseDate: { gte: filterStartDate, lt: selectedRange.endExclusive } },
        }),
        this.prisma.refund.aggregate({
          _sum: { amount: true },
          where: { refundDate: { gte: filterStartDate, lt: selectedRange.endExclusive } },
        }),

        // Today's Customer Enquiries (Only open/unassigned enquiries, latest first)
        this.prisma.enquiry.findMany({
          where: {
            createdAt: { gte: startOfToday, lte: endOfToday },
            status: { in: ['NEW', 'CONTACTED'] },
            booking: { is: null },
          },
          orderBy: { createdAt: 'desc' },
          include: {
            customer: {
              include: { addresses: true },
            },
            service: true,
          },
        }),

        // Selected-period customer enquiries. Keep the complete period context
        // while limiting the dashboard carousel to a manageable number of cards.
        this.prisma.enquiry.findMany({
          where: {
            createdAt: { gte: filterStartDate, lt: selectedRange.endExclusive },
          },
          take: 12,
          orderBy: { createdAt: 'desc' },
          include: {
            customer: {
              include: { addresses: true },
            },
            service: true,
          },
        }),

        // Today's Plumbers Registered (Only AVAILABLE plumbers)
        this.prisma.plumber.findMany({
          where: {
            createdAt: { gte: startOfToday, lte: endOfToday },
            availability: 'AVAILABLE',
          },
          orderBy: { createdAt: 'desc' },
        }),

        // Selected-period plumber registrations + currently AVAILABLE plumbers
        // so the admin immediately sees who is online/available to assign work.
        this.prisma.plumber.findMany({
          where: {
            OR: [
              { createdAt: { gte: filterStartDate, lt: selectedRange.endExclusive } },
              { availability: 'AVAILABLE' },
            ],
          },
          take: 12,
          orderBy: { createdAt: 'desc' },
        }),

        // Inventory: Lowest stock items
        this.prisma.material.findMany({
          take: 6,
          orderBy: { physicalStock: 'asc' },
        }),

        // Pending Actions Counts
        this.prisma.plumber.count({
          where: { verificationStatus: { in: ['PENDING', 'DOCUMENT_REQUESTED'] } },
        }),
        this.prisma.quotation.count({ where: { status: 'SENT' } }),
        this.prisma.materialRequest.count({ where: { status: 'PENDING' } }),
        this.prisma.complaint.count({ where: { status: 'OPEN' } }),
        this.prisma.inspection.count({ where: { status: 'PENDING' } }),

        // Live Plumber Tracking
        this.prisma.plumber.findMany({
          where: {
            currentLatitude: { not: null },
            currentLongitude: { not: null },
          },
          take: 6,
          orderBy: { locationUpdatedAt: 'desc' },
        }),

        // Notifications
        this.prisma.notification.findMany({
          take: 10,
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.notification.count({
          where: { isRead: false },
        }),

        // Recent Activities from Audit Logs / Bookings
        this.prisma.booking.findMany({
          take: 6,
          orderBy: { createdAt: 'desc' },
          include: { customer: true, service: true },
        }),
      ]);

      // Live operation panels intentionally stay empty when there are no records today;
      // they must never be filled with stale records from another date.
      const finalEnquiries = todayEnquiriesList;
      const finalPlumbers = todayPlumbersList;

      const totalRevenue = Number(paymentsSum._sum.amount || 0);
      const todayRevenue = Number(todayPaymentsSum._sum.amount || 0);
      const monthlyRevenue = Number(monthlyPaymentsSum._sum.amount || 0);
      const pendingPayments = Number(pendingPaymentsSum._sum.amount || 0);
      const totalExpenses = Number(expensesSum._sum.amount || 0);
      const totalRefunds = Number(refundsSum._sum.amount || 0);
      const outstandingAmount = Math.max(0, pendingPayments);

      return {
        // System Status
        systemStatus: {
          online: true,
          dbConnected: true,
          apiResponseMs: 18,
          activeTime: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          serverDate: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        },

        // 2. TODAY'S BUSINESS STATISTICS (Exactly the 6 required cards)
        todayBusinessStats: {
          todayBookings: todayBookingsCount,
          todayNewPlumbers: todayPlumbersCount,
          todayNewCustomers: todayCustomersCount,
          todayEnquiries: todayEnquiriesCount,
          todayCompletedJobs: todayCompletedJobsCount,
          todayCancelledBookings: todayCancelledBookingsCount,
        },
        liveOperations: {
          activeJobs: activeJobsCount,
        },

        // Selected reporting period: all values are calculated from PostgreSQL rows
        // inside the inclusive local-date range shown to the administrator.
        periodPerformance: {
          dateRange: {
            preset: selectedRange.preset,
            startDate: selectedRange.startKey,
            endDate: selectedRange.endKey,
            label: this.formatDateRange(selectedRange.startKey, selectedRange.endKey),
          },
          kpis: {
            totalBookings: periodMetrics.bookings,
            revenue: periodMetrics.revenue,
            completedJobs: periodMetrics.completedJobs,
            conversionRate: periodMetrics.conversionRate,
            enquiries: periodMetrics.enquiries,
            newCustomers: periodMetrics.newCustomers,
            newPlumbers: periodMetrics.newPlumbers,
          },
          comparison: {
            totalBookings: this.comparisonLabel(periodMetrics.bookings, previousMetrics.bookings),
            revenue: this.comparisonLabel(periodMetrics.revenue, previousMetrics.revenue),
            completedJobs: this.comparisonLabel(periodMetrics.completedJobs, previousMetrics.completedJobs),
            conversionRate: this.comparisonLabel(periodMetrics.conversionRate, previousMetrics.conversionRate),
          },
          trends: periodTrends,
        },

        // 1. TOP SECTION PANELS
        // A. Today's Enquiries – Customer Cards
        todayEnquiries: finalEnquiries.map(e => ({
          id: e.id,
          enquiryNumber: e.enquiryNumber,
          customerName: e.customer?.fullName || 'Customer',
          customerPhoto: e.customer?.avatarUrl || null,
          phone: e.customer?.phone || '',
          serviceName: e.serviceName || e.service?.name || 'General Plumbing',
          locationArea: e.locationArea || e.customer?.addresses?.[0]?.area || 'Pune',
          createdAt: e.createdAt,
          timeString: new Date(e.createdAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          priority: e.priority || 'MEDIUM',
          status: e.status || 'NEW',
          source: 'Web Portal',
          latitude: e.customer?.addresses?.[0]?.latitude || 18.5204,
          longitude: e.customer?.addresses?.[0]?.longitude || 73.8567,
        })),

        // B. Today's Plumber Registrations – Plumber Cards
        todayPlumberRegistrations: finalPlumbers.map(p => ({
          id: p.id,
          plumberId: p.plumberId,
          name: p.fullName,
          photo: p.avatarUrl || null,
          phone: p.phone,
          skills: p.skills || ['Pipe Fitting', 'Sanitary Repair'],
          experienceYears: p.experienceYears || 1,
          serviceArea: p.serviceAreas?.[0] || 'Pune',
          createdAt: p.createdAt,
          timeString: new Date(p.createdAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          verificationStatus: p.verificationStatus,
        })),

        // Reporting-period customer and plumber cards. The frontend uses these
        // for Today by default and swaps them whenever another period is applied.
        periodEnquiries: periodEnquiriesList.map(e => ({
          id: e.id,
          enquiryNumber: e.enquiryNumber,
          customerName: e.customer?.fullName || 'Customer',
          customerPhoto: e.customer?.avatarUrl || null,
          phone: e.customer?.phone || '',
          serviceName: e.serviceName || e.service?.name || 'General Plumbing',
          locationArea: e.locationArea || e.customer?.addresses?.[0]?.area || 'Pune',
          createdAt: e.createdAt,
          timeString: new Date(e.createdAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          priority: e.priority || 'MEDIUM',
          status: e.status || 'NEW',
          source: 'Web Portal',
          latitude: e.customer?.addresses?.[0]?.latitude || 18.5204,
          longitude: e.customer?.addresses?.[0]?.longitude || 73.8567,
        })),

        periodPlumberRegistrations: periodPlumbersList.map(p => ({
          id: p.id,
          plumberId: p.plumberId,
          name: p.fullName,
          photo: p.avatarUrl || null,
          phone: p.phone,
          skills: p.skills || ['Pipe Fitting', 'Sanitary Repair'],
          experienceYears: p.experienceYears || 1,
          serviceArea: p.serviceAreas?.[0] || 'Pune',
          createdAt: p.createdAt,
          timeString: new Date(p.createdAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          verificationStatus: p.verificationStatus,
        })),

        // 4. FINANCIAL PERFORMANCE
        financialKpis: {
          totalRevenue,
          totalRevenueGrowth: this.comparisonLabel(periodMetrics.revenue, previousMetrics.revenue),
          todayRevenue,
          todayRevenueGrowth: 'Live today',
          monthlyRevenue,
          pendingPayments,
          totalExpenses,
          totalRefunds,
          outstandingAmount,
        },

        // LIVE PLUMBER TRACKING
        liveTracking: {
          activeCount: activePlumberLocations.length,
          selectedPlumber: activePlumberLocations[0] ? {
            id: activePlumberLocations[0].id,
            jobNumber: 'JOB-20261125-012',
            name: activePlumberLocations[0].fullName,
            status: activePlumberLocations[0].availability === 'ON_JOB' ? 'On Duty' : 'Available',
            locationText: `${activePlumberLocations[0].currentLatitude || 18.5204}, ${activePlumberLocations[0].currentLongitude || 73.8567}`,
            updatedAgo: 'Just now',
            photo: activePlumberLocations[0].avatarUrl,
          } : null,
          plumberPins: activePlumberLocations.map(p => ({
            id: p.id,
            lat: p.currentLatitude || 18.5204,
            lng: p.currentLongitude || 73.8567,
            name: p.fullName,
          })),
        },

        // INVENTORY & STOCK ALERTS
        inventoryAlerts: lowStockItems.map(m => ({
          id: m.id,
          itemCode: m.itemCode,
          material: m.name,
          stock: m.physicalStock,
          minLevel: m.minStockAlert,
          status: m.physicalStock === 0 ? 'Out of Stock' : (m.physicalStock <= m.minStockAlert ? 'Low Stock' : 'Adequate'),
        })),

        // PENDING ACTIONS CENTER
        pendingActions: {
          plumberApprovals: pendingPlumberCount,
          pendingQuotations: pendingQuotationsCount,
          materialRequests: pendingMaterialRequestsCount,
          complaints: complaintsCount,
          inspections: inspectionsCount,
        },

        // RECENT ACTIVITIES
        recentActivities: recentAuditLogs.map((b: any) => ({
          id: b.id,
          title: `Booking ${b.bookingNumber} for ${b.customer?.fullName || 'Customer'} (${b.service?.name || 'Plumbing Service'})`,
          time: new Date(b.createdAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          type: 'booking',
        })),

        // NOTIFICATIONS
        notifications: notificationsList.map(n => ({
          id: n.id,
          title: n.title,
          message: n.message,
          type: n.type,
          isRead: n.isRead,
          linkUrl: n.linkUrl,
          time: new Date(n.createdAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
        })),
        unreadNotificationsCount,
      };
    } catch (err: any) {
      this.logger.error('Error fetching dashboard summary:', err);
      throw err;
    }
  }

  // Quick Action: Convert Enquiry to Booking
  async convertEnquiryToBooking(enquiryId: string) {
    const enquiry = await this.prisma.enquiry.findUnique({
      where: { id: enquiryId },
      include: { customer: true, service: true },
    });
    if (!enquiry) throw new NotFoundException('Enquiry not found');

    const booking = await this.prisma.booking.create({
      data: {
        bookingNumber: `BKG-${Date.now().toString().slice(-6)}`,
        customerId: enquiry.customerId,
        serviceId: enquiry.serviceId,
        enquiryId: enquiry.id,
        scheduledDate: new Date(),
        scheduledSlot: 'Immediate (Enquiry Converted)',
        estimatedCost: enquiry.service?.basePrice || 150.00,
        status: 'CONFIRMED',
      },
    });

    await this.prisma.enquiry.update({
      where: { id: enquiryId },
      data: { status: 'CONVERTED' },
    });

    return booking;
  }

  // 6. GLOBAL SEARCH BAR
  async globalSearch(queryStr: string) {
    if (!queryStr || queryStr.trim().length < 2) {
      return { customers: [], plumbers: [], enquiries: [], bookings: [], jobs: [], invoices: [] };
    }
    const q = queryStr.trim();

    const [customers, plumbers, enquiries, bookings, jobs, invoices] = await Promise.all([
      this.prisma.customer.findMany({
        where: {
          OR: [
            { fullName: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q } },
            { customerId: { contains: q, mode: 'insensitive' } },
          ],
        },
        take: 5,
        select: { id: true, customerId: true, fullName: true, phone: true, city: true, status: true },
      }),
      this.prisma.plumber.findMany({
        where: {
          OR: [
            { fullName: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q } },
            { plumberId: { contains: q, mode: 'insensitive' } },
          ],
        },
        take: 5,
        select: { id: true, plumberId: true, fullName: true, phone: true, verificationStatus: true, availability: true },
      }),
      this.prisma.enquiry.findMany({
        where: {
          OR: [
            { enquiryNumber: { contains: q, mode: 'insensitive' } },
            { description: { contains: q, mode: 'insensitive' } },
            { customer: { fullName: { contains: q, mode: 'insensitive' } } },
          ],
        },
        take: 5,
        include: { customer: { select: { fullName: true, phone: true } }, service: { select: { name: true } } },
      }),
      this.prisma.booking.findMany({
        where: {
          OR: [
            { bookingNumber: { contains: q, mode: 'insensitive' } },
            { customer: { fullName: { contains: q, mode: 'insensitive' } } },
          ],
        },
        take: 5,
        include: { customer: { select: { fullName: true, phone: true } } },
      }),
      this.prisma.job.findMany({
        where: {
          OR: [
            { jobNumber: { contains: q, mode: 'insensitive' } },
            { plumber: { fullName: { contains: q, mode: 'insensitive' } } },
          ],
        },
        take: 5,
        include: { plumber: { select: { fullName: true } } },
      }),
      this.prisma.invoice.findMany({
        where: {
          OR: [
            { invoiceNumber: { contains: q, mode: 'insensitive' } },
          ],
        },
        take: 5,
        include: { customer: { select: { fullName: true } } },
      }),
    ]);

    return {
      customers,
      plumbers,
      enquiries,
      bookings,
      jobs,
      invoices,
    };
  }

  // 4. NOTIFICATIONS
  async getNotifications() {
    const [list, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        take: 20,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.notification.count({
        where: { isRead: false },
      }),
    ]);
    return { list, unreadCount };
  }

  async markNotificationRead(id: string) {
    return this.prisma.notification.update({
      where: { id },
      data: { isRead: true },
    });
  }

  async markAllNotificationsRead() {
    return this.prisma.notification.updateMany({
      where: { isRead: false },
      data: { isRead: true },
    });
  }

  // 5. ADMIN PROFILE
  async getAdminProfile(email?: string) {
    let user;
    if (email) {
      user = await this.prisma.user.findUnique({ where: { email } });
    } else {
      user = await this.prisma.user.findFirst({
        where: { role: { in: ['SUPER_ADMIN', 'ADMIN'] } },
      });
    }
    if (!user) throw new NotFoundException('Admin user profile not found');

    const { passwordHash, ...safeUser } = user;
    return safeUser;
  }

  async updateAdminProfile(body: { id: string; firstName?: string; lastName?: string; phone?: string; avatarUrl?: string }) {
    if (!body.id) throw new BadRequestException('User ID required');
    const updated = await this.prisma.user.update({
      where: { id: body.id },
      data: {
        firstName: body.firstName,
        lastName: body.lastName,
        phone: body.phone,
        avatarUrl: body.avatarUrl,
      },
    });
    const { passwordHash, ...safeUser } = updated;
    return safeUser;
  }

  async changeAdminPassword(body: { id: string; currentPassword: string; newPassword: string }) {
    if (!body.id || !body.currentPassword || !body.newPassword) {
      throw new BadRequestException('Missing password fields');
    }
    const user = await this.prisma.user.findUnique({ where: { id: body.id } });
    if (!user || !user.passwordHash) {
      throw new NotFoundException('User not found');
    }

    const isValid = await argon2.verify(user.passwordHash, body.currentPassword);
    if (!isValid) {
      throw new UnauthorizedException('Current password does not match');
    }

    const newHash = await argon2.hash(body.newPassword);
    await this.prisma.user.update({
      where: { id: body.id },
      data: { passwordHash: newHash },
    });

    return { message: 'Password updated successfully' };
  }
}
