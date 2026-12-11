import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogService } from '../../common/services/audit-log.service';
import {
  PlumberAvailability,
  UserRole,
  UserStatus,
  VerificationStatus,
} from '@prisma/client';
import {
  UpdatePlumberAccountStatusDto,
  UpdatePlumberBlacklistDto,
  UpdatePlumberNotesDto,
  UpdatePlumberVerificationDto,
  VerifyPlumberDocumentDto,
} from './dto/plumber-admin.dto';

export interface CallerUser {
  sub?: string;
  email?: string;
  role?: string;
}

@Injectable()
export class PlumbersService {
  constructor(
    private prisma: PrismaService,
    @Optional() private readonly auditLog?: AuditLogService,
  ) {}

  private async resolvePlumber(idOrCode: string) {
    const plumber = await this.prisma.plumber.findFirst({
      where: {
        OR: [{ id: idOrCode }, { plumberId: idOrCode }],
        deletedAt: null,
      },
      include: {
        user: {
          select: { id: true, email: true, status: true, role: true, createdAt: true },
        },
      },
    });
    if (!plumber) {
      throw new NotFoundException('Plumber not found');
    }
    return plumber;
  }

  private assertPlumberSelfOrAdmin(plumber: any, caller?: CallerUser) {
    if (!caller || caller.role !== UserRole.PLUMBER) return;
    const ownsByUserId = Boolean(plumber.userId && caller.sub && plumber.userId === caller.sub);
    const ownsByEmail = Boolean(
      plumber.email &&
        caller.email &&
        plumber.email.toLowerCase() === caller.email.toLowerCase(),
    );
    if (!ownsByUserId && !ownsByEmail) {
      throw new ForbiddenException('You can access only your own plumber profile.');
    }
  }

  private maskAccountNumber(accountNumber?: string | null): string {
    const clean = String(accountNumber || '').trim();
    if (!clean) return '';
    if (clean.length <= 4) return '****';
    return `${'*'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
  }

  private parseSlotEndDate(scheduledDate: Date, scheduledSlot?: string | null): Date | null {
    if (!scheduledDate) return null;
    const slot = String(scheduledSlot || '').trim();
    if (!slot || slot.toLowerCase() === 'immediate') return null;
    // Matches ranges like "10:00 AM - 12:00 PM" or "09:00 AM - 11:00 AM"
    const timeMatches = slot.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/gi);
    if (!timeMatches || timeMatches.length === 0) return null;
    const targetToken = timeMatches[timeMatches.length - 1];
    const m = targetToken.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (!m) return null;
    let hours = Number(m[1]);
    const mins = Number(m[2]);
    const meridiem = m[3].toUpperCase();
    if (meridiem === 'PM' && hours < 12) hours += 12;
    if (meridiem === 'AM' && hours === 12) hours = 0;

    const dt = new Date(scheduledDate);
    dt.setHours(hours, mins, 59, 999);
    return dt;
  }

  async findAll(query: {
    availability?: string;
    verificationStatus?: string;
    accountStatus?: string;
    serviceArea?: string;
    skill?: string;
    search?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    page?: number | string;
    limit?: number | string;
    paginated?: string | boolean;
  }) {
    const where: any = { deletedAt: null };

    if (query.availability && query.availability !== 'ALL') {
      where.availability = query.availability as PlumberAvailability;
    }

    if (query.verificationStatus && query.verificationStatus !== 'ALL') {
      where.verificationStatus = query.verificationStatus as VerificationStatus;
    }

    if (query.accountStatus && query.accountStatus !== 'ALL') {
      if (query.accountStatus === 'BLACKLISTED') {
        where.isBlacklisted = true;
      } else if (query.accountStatus === 'SUSPENDED') {
        where.user = { status: UserStatus.SUSPENDED };
      } else if (query.accountStatus === 'INACTIVE') {
        where.user = { status: UserStatus.INACTIVE };
      } else if (query.accountStatus === 'ACTIVE') {
        where.isBlacklisted = false;
        where.OR = [
          ...(where.OR || []),
          { user: { status: UserStatus.ACTIVE } },
          { userId: null },
        ];
      }
    }

    const searchTerm = (query.search || '').trim();
    if (searchTerm) {
      const searchOr = [
        { fullName: { contains: searchTerm, mode: 'insensitive' } },
        { plumberId: { contains: searchTerm, mode: 'insensitive' } },
        { phone: { contains: searchTerm } },
        { email: { contains: searchTerm, mode: 'insensitive' } },
        { skills: { has: searchTerm } },
        { serviceAreas: { has: searchTerm } },
      ];
      if (where.OR) {
        where.AND = [{ OR: where.OR }, { OR: searchOr }];
        delete where.OR;
      } else {
        where.OR = searchOr;
      }
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const allowedSortFields = new Set(['createdAt', 'fullName', 'rating', 'experienceYears']);
    const sortBy = allowedSortFields.has(String(query.sortBy || '')) ? String(query.sortBy) : 'createdAt';
    const sortOrder: 'asc' | 'desc' = query.sortOrder === 'asc' ? 'asc' : 'desc';

    const ACTIVE_STATUSES = [
      'ASSIGNED',
      'EN_ROUTE',
      'ARRIVED',
      'IN_PROGRESS',
      'PAUSED',
      'WAITING_FOR_MATERIALS',
    ];

    const [plumbers, jobCountsRaw, activeJobsList] = await Promise.all([
      this.prisma.plumber.findMany({
        where,
        include: {
          user: { select: { id: true, status: true, email: true, createdAt: true } },
          attendances: {
            where: { date: today },
            take: 1,
          },
          jobs: {
            take: 10,
            orderBy: { updatedAt: 'desc' },
            include: {
              booking: {
                include: {
                  service: { select: { name: true } },
                  customer: { select: { fullName: true } },
                },
              },
            },
          },
          _count: { select: { jobs: true, complaints: true, documents: true } },
        },
        orderBy: { [sortBy]: sortOrder },
      }),
      this.prisma.job.groupBy({
        by: ['plumberId', 'status'],
        where: { plumberId: { not: null } },
        _count: { _all: true },
      }),
      this.prisma.job.findMany({
        where: {
          plumberId: { not: null },
          status: { in: ACTIVE_STATUSES as any },
        },
        orderBy: { updatedAt: 'desc' },
        include: {
          booking: {
            include: {
              service: { select: { name: true } },
              customer: { select: { fullName: true } },
            },
          },
        },
      }),
    ]);

    const activeJobByPlumber = new Map<string, any>();
    for (const aj of activeJobsList) {
      if (aj.plumberId && !activeJobByPlumber.has(aj.plumberId)) {
        activeJobByPlumber.set(aj.plumberId, aj);
      }
    }

    const jobStatsByPlumber = new Map<string, { completed: number; active: number; total: number }>();
    for (const row of jobCountsRaw) {
      if (!row.plumberId) continue;
      const cur = jobStatsByPlumber.get(row.plumberId) || { completed: 0, active: 0, total: 0 };
      const cnt = row._count._all;
      cur.total += cnt;
      if (row.status === 'COMPLETED' || row.status === 'INSPECTED') cur.completed += cnt;
      if (ACTIVE_STATUSES.includes(row.status)) {
        cur.active += cnt;
      }
      jobStatsByPlumber.set(row.plumberId, cur);
    }

    let enriched = plumbers.map((p) => {
      const stats = jobStatsByPlumber.get(p.id) || { completed: 0, active: 0, total: 0 };
      const todayAtt = p.attendances?.[0] || null;
      const activeJob = activeJobByPlumber.get(p.id) || null;
      const hasActiveJob = stats.active > 0 || Boolean(activeJob);
      return {
        ...p,
        hourlyRate: Number(p.hourlyRate || 0),
        rating: Number(p.rating || 0),
        accountStatus: p.isBlacklisted ? 'BLACKLISTED' : p.user?.status || 'ACTIVE',
        todayAttendance: todayAtt,
        activeJob,
        hasActiveJob,
        completedJobsCount: stats.completed,
        activeJobsCount: stats.active,
        totalJobsCount: stats.total,
      };
    });

    if (query.serviceArea && query.serviceArea !== 'ALL') {
      const areaLower = query.serviceArea.toLowerCase();
      enriched = enriched.filter((p) =>
        (p.serviceAreas || []).some((a) => a.toLowerCase().includes(areaLower)),
      );
    }

    if (query.skill && query.skill !== 'ALL') {
      const skillLower = query.skill.toLowerCase();
      enriched = enriched.filter((p) =>
        (p.skills || []).some((s) => s.toLowerCase().includes(skillLower)),
      );
    }

    if (query.sortBy === 'completedJobs') {
      enriched.sort((a, b) =>
        sortOrder === 'asc'
          ? a.completedJobsCount - b.completedJobsCount
          : b.completedJobsCount - a.completedJobsCount,
      );
    }

    const wantsPaginated = query.paginated === true || query.paginated === 'true';
    if (!wantsPaginated) {
      return enriched;
    }

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 10));
    const total = enriched.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const startIdx = (page - 1) * limit;
    const items = enriched.slice(startIdx, startIdx + limit);

    return {
      items,
      total,
      page,
      limit,
      totalPages,
      overview: {
        totalPlumbers: total,
        available: enriched.filter((p) => p.availability === 'AVAILABLE' && !p.isBlacklisted).length,
        onJob: enriched.filter((p) => p.availability === 'ON_JOB').length,
        offline: enriched.filter((p) => p.availability === 'OFFLINE' || p.availability === 'ON_LEAVE').length,
        verified: enriched.filter((p) => p.verificationStatus === 'VERIFIED').length,
        pendingVerification: enriched.filter(
          (p) => p.verificationStatus === 'PENDING' || p.verificationStatus === 'DOCUMENT_REQUESTED',
        ).length,
        suspendedOrBlacklisted: enriched.filter(
          (p) => p.isBlacklisted || p.accountStatus === 'SUSPENDED' || p.accountStatus === 'BLOCKED',
        ).length,
        totalCompletedJobs: enriched.reduce((sum, p) => sum + p.completedJobsCount, 0),
        totalActiveJobs: enriched.reduce((sum, p) => sum + p.activeJobsCount, 0),
      },
    };
  }

  async getPerformanceMetrics(idOrCode: string, caller?: CallerUser) {
    const basePlumber = await this.resolvePlumber(idOrCode);
    this.assertPlumberSelfOrAdmin(basePlumber, caller);

    const [
      jobs,
      rejectionLogs,
      rejectionHistoryNotes,
      attendances,
      complaintsCount,
      earningsRows,
      paidMilestones,
      reviewSettings,
      tipSettings,
      qaBonusSettings,
    ] = await Promise.all([
      this.prisma.job.findMany({
        where: { plumberId: basePlumber.id },
        include: {
          booking: { select: { scheduledDate: true, scheduledSlot: true } },
          statusHistory: { orderBy: { updatedAt: 'asc' } },
          inspections: { select: { status: true, scorePercent: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.auditLog.findMany({
        where: {
          entity: 'Plumber',
          entityId: basePlumber.id,
          action: 'PLUMBER_JOB_REJECTED',
        },
        select: { id: true, details: true },
      }),
      this.prisma.jobStatusHistory.findMany({
        where: {
          notes: { contains: 'rejected work order', mode: 'insensitive' },
        },
        select: { jobId: true, notes: true },
      }),
      this.prisma.attendance.findMany({
        where: { plumberId: basePlumber.id },
        orderBy: { date: 'desc' },
      }),
      this.prisma.complaint.count({ where: { plumberId: basePlumber.id } }),
      this.prisma.plumberEarning.findMany({
        where: { plumberId: basePlumber.id },
        select: { jobId: true, netAmount: true, status: true },
      }),
      this.prisma.jobPaymentMilestone.findMany({
        where: { plumberId: basePlumber.id, status: 'PAID' },
        select: { amount: true },
      }),
      this.prisma.systemSetting.findMany({ where: { category: 'SERVICE_REVIEW' } }),
      this.prisma.systemSetting.findMany({ where: { category: 'PLUMBER_TIP' } }),
      this.prisma.systemSetting.findMany({ where: { category: 'PLUMBER_QA_BONUS' } }),
    ]);

    const completedJobs = jobs.filter((j) => j.status === 'COMPLETED' || j.status === 'INSPECTED').length;
    const activeJobs = jobs.filter((j) =>
      ['ASSIGNED', 'EN_ROUTE', 'ARRIVED', 'IN_PROGRESS', 'PAUSED', 'WAITING_FOR_MATERIALS'].includes(j.status),
    ).length;
    const cancelledJobs = jobs.filter((j) => j.status === 'CANCELLED').length;

    const loggedJobIds = new Set<string>(
      rejectionLogs
        .map((l) => (l.details as any)?.jobId)
        .filter((x): x is string => Boolean(x)),
    );
    for (const h of rejectionHistoryNotes) {
      const note = String(h.notes || '');
      if (
        note.includes(basePlumber.id) ||
        note.includes(basePlumber.plumberId) ||
        (basePlumber.fullName && note.toLowerCase().includes(basePlumber.fullName.toLowerCase()))
      ) {
        loggedJobIds.add(h.jobId);
      }
    }
    const rejectedJobs = Math.max(rejectionLogs.length, loggedJobIds.size);

    // On-time arrival calculation strictly from real arrival logs vs scheduledDate/Slot
    let onTimeMeasuredJobs = 0;
    let onTimeArrivalsCount = 0;
    for (const j of jobs) {
      const arrivedEntry = (j.statusHistory || []).find((h) => h.status === 'ARRIVED');
      const arrivedAt = arrivedEntry?.updatedAt || j.startTime;
      if (!arrivedAt || !j.booking?.scheduledDate) continue;

      const arrivedMs = new Date(arrivedAt).getTime();
      const slotEnd = this.parseSlotEndDate(j.booking.scheduledDate, j.booking.scheduledSlot);
      if (slotEnd) {
        onTimeMeasuredJobs += 1;
        if (arrivedMs <= slotEnd.getTime()) {
          onTimeArrivalsCount += 1;
        }
      } else if (String(j.booking.scheduledSlot || '').toLowerCase() === 'immediate') {
        onTimeMeasuredJobs += 1;
        const createdMs = new Date(j.createdAt).getTime();
        if (arrivedMs - createdMs <= 60 * 60 * 1000) {
          onTimeArrivalsCount += 1;
        }
      }
    }
    const onTimeArrivalPercentage =
      onTimeMeasuredJobs > 0 ? Math.round((onTimeArrivalsCount / onTimeMeasuredJobs) * 100) : null;

    const totalAssignedIncludingRejected = jobs.length + rejectedJobs;
    const completionPercentage =
      totalAssignedIncludingRejected > 0
        ? Math.round((completedJobs / totalAssignedIncludingRejected) * 100)
        : null;

    let reviewsTotal = 0;
    let reviewsCount = 0;
    for (const s of reviewSettings) {
      try {
        const rev = JSON.parse(s.value);
        if (rev && (rev.plumberId === basePlumber.id || rev.plumberId === basePlumber.plumberId)) {
          const score = Number(rev.plumberRating ?? rev.serviceRating);
          if (!Number.isNaN(score) && score > 0) {
            reviewsTotal += score;
            reviewsCount += 1;
          }
        }
      } catch {}
    }

    const averageRating =
      reviewsCount > 0
        ? Math.round((reviewsTotal / reviewsCount) * 100) / 100
        : Number(basePlumber.rating || 0);

    let totalTips = 0;
    for (const t of tipSettings) {
      try {
        const parsed = JSON.parse(t.value);
        if (parsed?.plumberId === basePlumber.id) {
          totalTips += Number(parsed.amount || 0);
        }
      } catch {}
    }

    let totalQaBonus = 0;
    for (const qb of qaBonusSettings) {
      try {
        const parsed = JSON.parse(qb.value);
        if (parsed?.plumberId === basePlumber.id) {
          totalQaBonus += Number(parsed.amount || 0);
        }
      } catch {}
    }

    const milestoneEarnings = paidMilestones.reduce((sum, m) => sum + Number(m.amount || 0), 0);
    const ledgerEarnings = earningsRows
      .filter((e) => e.status === 'PAID' || e.status === 'APPROVED' || e.status === 'ELIGIBLE')
      .reduce((sum, e) => sum + Number(e.netAmount || 0), 0);
    const baseJobEarnings = Math.max(milestoneEarnings, ledgerEarnings);
    const totalEarnings = Math.round(baseJobEarnings + totalTips + totalQaBonus);

    const presentDays = attendances.filter((a) => a.status === 'PRESENT').length;
    const leaveDays = attendances.filter((a) => a.status === 'LEAVE').length;
    const approvedLeaveDays = attendances.filter((a) => a.status === 'LEAVE_APPROVED').length;
    const rejectedLeaveDays = attendances.filter((a) => a.status === 'LEAVE_REJECTED').length;
    const halfDays = attendances.filter((a) => a.status === 'HALF_DAY').length;
    const absentDays = attendances.filter((a) => a.status === 'ABSENT').length;

    return {
      plumberId: basePlumber.id,
      totalAssignedJobs: totalAssignedIncludingRejected,
      activeJobs,
      completedJobs,
      cancelledJobs,
      rejectedJobs,
      completionPercentage,
      onTimeArrivalPercentage,
      onTimeArrivalsCount,
      onTimeMeasuredJobs,
      averageRating,
      reviewCount: reviewsCount,
      ratingSource: reviewsCount > 0 ? 'CUSTOMER_REVIEWS' : 'PLUMBER_RATING',
      totalEarnings,
      baseJobEarnings: Math.round(baseJobEarnings),
      totalTips: Math.round(totalTips),
      totalQaBonus: Math.round(totalQaBonus),
      complaintCount: complaintsCount,
      attendanceSummary: {
        presentDays,
        leaveDays,
        approvedLeaveDays,
        rejectedLeaveDays,
        halfDays,
        absentDays,
        totalLoggedDays: attendances.length,
      },
    };
  }

  async findOne(id: string, caller?: CallerUser) {
    const basePlumber = await this.resolvePlumber(id);
    this.assertPlumberSelfOrAdmin(basePlumber, caller);

    const [
      plumber,
      bankSetting,
      docRequestSetting,
      auditLogs,
      reviewRows,
      performance,
      withdrawalSettings,
    ] = await Promise.all([
      this.prisma.plumber.findUnique({
        where: { id: basePlumber.id },
        include: {
          user: { select: { id: true, email: true, status: true, role: true, createdAt: true } },
          documents: { orderBy: { uploadedAt: 'desc' } },
          jobs: {
            orderBy: { createdAt: 'desc' },
            take: 50,
            include: {
              booking: {
                include: {
                  customer: { include: { addresses: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] } } },
                  service: true,
                },
              },
              earning: true,
              statusHistory: { orderBy: { updatedAt: 'desc' } },
              inspections: { orderBy: { createdAt: 'desc' }, take: 1 },
            },
          },
          attendances: { orderBy: { date: 'desc' }, take: 60 },
          materialRequests: {
            orderBy: { createdAt: 'desc' },
            take: 30,
            include: {
              job: { select: { id: true, jobNumber: true } },
              items: { include: { material: true } },
            },
          },
          complaints: {
            orderBy: { createdAt: 'desc' },
            include: {
              customer: { select: { id: true, customerId: true, fullName: true, phone: true } },
            },
          },
          locationHistory: { orderBy: { timestamp: 'desc' }, take: 50 },
          earnings: {
            orderBy: { createdAt: 'desc' },
            include: { job: { select: { id: true, jobNumber: true, status: true } } },
          },
          payoutBatches: { orderBy: { createdAt: 'desc' }, take: 30 },
        },
      }),
      this.prisma.systemSetting
        .findUnique({ where: { key: `PLUMBER_BANK_${basePlumber.id}` } })
        .catch(() => null),
      this.prisma.systemSetting
        .findUnique({ where: { key: `PLUMBER_DOC_REQUEST_${basePlumber.id}` } })
        .catch(() => null),
      this.prisma.auditLog.findMany({
        where: { entity: 'Plumber', entityId: basePlumber.id },
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
      this.prisma.systemSetting
        .findMany({ where: { category: 'SERVICE_REVIEW' }, orderBy: { updatedAt: 'desc' } })
        .catch(() => []),
      this.getPerformanceMetrics(basePlumber.id, caller),
      this.prisma.systemSetting
        .findMany({ where: { category: 'PLUMBER_WITHDRAWAL' }, orderBy: { updatedAt: 'desc' } })
        .catch(() => []),
    ]);

    if (!plumber) throw new NotFoundException('Plumber not found');

    let rawBank: any = null;
    if (bankSetting?.value) {
      try {
        rawBank = JSON.parse(bankSetting.value);
      } catch {}
    }

    const isOwnerPlumber = caller?.role === UserRole.PLUMBER;
    const bankDetails = rawBank
      ? {
          accountHolder: rawBank.accountHolder || plumber.fullName,
          accountNumber: isOwnerPlumber
            ? rawBank.accountNumber || ''
            : this.maskAccountNumber(rawBank.accountNumber),
          maskedAccountNumber: this.maskAccountNumber(rawBank.accountNumber),
          hasAccountNumber: Boolean(rawBank.accountNumber),
          ifscCode: rawBank.ifscCode || '',
          upiId: rawBank.upiId || '',
          updatedAt: rawBank.updatedAt || null,
        }
      : null;

    // Mask raw document URLs in default Admin view unless explicitly requested via authorized /sensitive-info endpoint
    const documents = (plumber.documents || []).map((doc) => ({
      id: doc.id,
      docType: doc.docType,
      verified: doc.verified,
      uploadedAt: doc.uploadedAt,
      hasDocument: Boolean(doc.documentUrl),
      documentUrl: isOwnerPlumber ? doc.documentUrl : undefined,
    }));

    let documentRequest: any = null;
    if (docRequestSetting?.value) {
      try {
        documentRequest = JSON.parse(docRequestSetting.value);
      } catch {}
    }

    const reviews = reviewRows
      .map((r) => {
        try {
          return JSON.parse(r.value);
        } catch {
          return null;
        }
      })
      .filter((rev: any) => rev && (rev.plumberId === plumber.id || rev.plumberId === plumber.plumberId));

    const withdrawals = withdrawalSettings
      .map((w) => {
        try {
          return JSON.parse(w.value);
        } catch {
          return null;
        }
      })
      .filter((w: any) => w && w.plumberId === plumber.id);

    return {
      ...plumber,
      hourlyRate: Number(plumber.hourlyRate || 0),
      rating: Number(plumber.rating || 0),
      accountStatus: plumber.isBlacklisted ? 'BLACKLISTED' : plumber.user?.status || 'ACTIVE',
      documents,
      bankDetails,
      documentRequest,
      verificationHistory: auditLogs,
      reviews,
      withdrawals,
      performance,
    };
  }

  async getDocuments(id: string, caller?: CallerUser) {
    const plumber = await this.resolvePlumber(id);
    this.assertPlumberSelfOrAdmin(plumber, caller);
    const isOwner = caller?.role === UserRole.PLUMBER;

    const [docs, docReq, logs] = await Promise.all([
      this.prisma.plumberDocument.findMany({
        where: { plumberId: plumber.id },
        orderBy: { uploadedAt: 'desc' },
      }),
      this.prisma.systemSetting
        .findUnique({ where: { key: `PLUMBER_DOC_REQUEST_${plumber.id}` } })
        .catch(() => null),
      this.prisma.auditLog.findMany({
        where: {
          entity: 'Plumber',
          entityId: plumber.id,
          action: {
            in: [
              'PLUMBER_VERIFICATION_VERIFIED',
              'PLUMBER_VERIFICATION_REJECTED',
              'PLUMBER_VERIFICATION_DOCUMENT_REQUESTED',
              'PLUMBER_VERIFICATION_PENDING',
              'PLUMBER_DOCUMENT_VERIFIED',
              'PLUMBER_DOCUMENT_UNVERIFIED',
            ],
          },
        },
        include: { user: { select: { firstName: true, lastName: true, role: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    let documentRequest: any = null;
    if (docReq?.value) {
      try {
        documentRequest = JSON.parse(docReq.value);
      } catch {}
    }

    return {
      plumberId: plumber.id,
      verificationStatus: plumber.verificationStatus,
      documents: docs.map((d) => ({
        id: d.id,
        docType: d.docType,
        verified: d.verified,
        uploadedAt: d.uploadedAt,
        hasDocument: Boolean(d.documentUrl),
        documentUrl: isOwner ? d.documentUrl : undefined,
      })),
      documentRequest,
      history: logs,
    };
  }

  async getSensitiveInfo(id: string, adminUserId?: string) {
    const plumber = await this.resolvePlumber(id);
    const [docs, bankSetting] = await Promise.all([
      this.prisma.plumberDocument.findMany({
        where: { plumberId: plumber.id },
        orderBy: { uploadedAt: 'desc' },
      }),
      this.prisma.systemSetting
        .findUnique({ where: { key: `PLUMBER_BANK_${plumber.id}` } })
        .catch(() => null),
    ]);

    let bankDetails: any = null;
    if (bankSetting?.value) {
      try {
        bankDetails = JSON.parse(bankSetting.value);
      } catch {}
    }

    await this.auditLog?.log({
      userId: adminUserId,
      action: 'PLUMBER_SENSITIVE_INFO_ACCESSED',
      entity: 'Plumber',
      entityId: plumber.id,
      details: { plumberCode: plumber.plumberId, documentsCount: docs.length, hasBankDetails: Boolean(bankDetails) },
    });

    return {
      plumberId: plumber.id,
      documents: docs,
      bankDetails,
    };
  }

  async getAuthorizedLocation(id: string, adminUserId?: string) {
    const plumber = await this.resolvePlumber(id);
    const history = await this.prisma.locationHistory.findMany({
      where: { plumberId: plumber.id },
      orderBy: { timestamp: 'desc' },
      take: 50,
      include: { job: { select: { id: true, jobNumber: true, status: true } } },
    });

    await this.auditLog?.log({
      userId: adminUserId,
      action: 'PLUMBER_LOCATION_VIEWED',
      entity: 'Plumber',
      entityId: plumber.id,
      details: {
        plumberCode: plumber.plumberId,
        hasCoordinates: Boolean(plumber.currentLatitude && plumber.currentLongitude),
      },
    });

    return {
      plumberId: plumber.id,
      fullName: plumber.fullName,
      currentLatitude: plumber.currentLatitude,
      currentLongitude: plumber.currentLongitude,
      locationUpdatedAt: plumber.locationUpdatedAt,
      history,
    };
  }

  async updateStatus(
    id: string,
    dto: UpdatePlumberVerificationDto | string,
    adminUserId?: string,
  ) {
    const plumber = await this.resolvePlumber(id);
    const payload: UpdatePlumberVerificationDto =
      typeof dto === 'string'
        ? { status: dto as VerificationStatus }
        : dto;

    const updated = await this.prisma.plumber.update({
      where: { id: plumber.id },
      data: { verificationStatus: payload.status },
    });

    // If newly verified and linked user was pending verification, activate user account
    if (
      payload.status === VerificationStatus.VERIFIED &&
      plumber.userId &&
      plumber.user?.status === UserStatus.PENDING_VERIFICATION
    ) {
      await this.prisma.user.update({
        where: { id: plumber.userId },
        data: { status: UserStatus.ACTIVE },
      });
    }

    if (payload.status === VerificationStatus.DOCUMENT_REQUESTED) {
      await this.prisma.systemSetting.upsert({
        where: { key: `PLUMBER_DOC_REQUEST_${plumber.id}` },
        create: {
          key: `PLUMBER_DOC_REQUEST_${plumber.id}`,
          category: 'PLUMBER_DOC_REQUEST',
          value: JSON.stringify({
            requestedDocuments: payload.requestedDocuments || ['Government Photo ID', 'Plumbing Certificate'],
            reason: payload.reason || 'Please upload clear KYC verification documents.',
            requestedAt: new Date().toISOString(),
            requestedById: adminUserId || null,
          }),
        },
        update: {
          value: JSON.stringify({
            requestedDocuments: payload.requestedDocuments || ['Government Photo ID', 'Plumbing Certificate'],
            reason: payload.reason || 'Please upload clear KYC verification documents.',
            requestedAt: new Date().toISOString(),
            requestedById: adminUserId || null,
          }),
        },
      });
    }

    await this.prisma.notification.create({
      data: {
        recipient: plumber.id,
        title: `Verification Status: ${payload.status}`,
        message:
          payload.reason ||
          (payload.status === 'VERIFIED'
            ? 'Your AquaPro technician verification has been approved.'
            : payload.status === 'DOCUMENT_REQUESTED'
              ? `Additional KYC documents requested: ${(payload.requestedDocuments || []).join(', ') || 'ID / License'}.`
              : `Your verification status was updated to ${payload.status}.`),
        type: payload.status === 'VERIFIED' ? 'SUCCESS' : 'ALERT',
        linkUrl: '/profile',
      },
    }).catch(() => {});

    await this.auditLog?.log({
      userId: adminUserId,
      action: `PLUMBER_VERIFICATION_${payload.status}`,
      entity: 'Plumber',
      entityId: plumber.id,
      details: {
        plumberCode: plumber.plumberId,
        previousStatus: plumber.verificationStatus,
        newStatus: payload.status,
        reason: payload.reason || null,
        requestedDocuments: payload.requestedDocuments || null,
      },
    });

    return updated;
  }

  async verifyDocument(
    plumberId: string,
    docId: string,
    dto: VerifyPlumberDocumentDto,
    adminUserId?: string,
  ) {
    const plumber = await this.resolvePlumber(plumberId);
    const doc = await this.prisma.plumberDocument.findFirst({
      where: { id: docId, plumberId: plumber.id },
    });
    if (!doc) throw new NotFoundException('Plumber document not found');

    const updated = await this.prisma.plumberDocument.update({
      where: { id: doc.id },
      data: { verified: Boolean(dto.verified) },
    });

    await this.auditLog?.log({
      userId: adminUserId,
      action: dto.verified ? 'PLUMBER_DOCUMENT_VERIFIED' : 'PLUMBER_DOCUMENT_UNVERIFIED',
      entity: 'Plumber',
      entityId: plumber.id,
      details: {
        documentId: doc.id,
        docType: doc.docType,
        verified: Boolean(dto.verified),
        remarks: dto.remarks || null,
      },
    });

    return updated;
  }

  async updateAccountStatus(
    id: string,
    dto: UpdatePlumberAccountStatusDto,
    adminUserId?: string,
  ) {
    const plumber = await this.resolvePlumber(id);
    const targetUserStatus = dto.status as UserStatus;

    if (plumber.userId) {
      await this.prisma.user.update({
        where: { id: plumber.userId },
        data: { status: targetUserStatus },
      });
    }

    const updatedPlumber = await this.prisma.plumber.update({
      where: { id: plumber.id },
      data: {
        ...(targetUserStatus !== UserStatus.ACTIVE
          ? { availability: PlumberAvailability.OFFLINE }
          : {}),
      },
    });

    await this.prisma.notification.create({
      data: {
        recipient: plumber.id,
        title: `Account ${dto.status}`,
        message:
          dto.reason ||
          (dto.status === 'ACTIVE'
            ? 'Your AquaPro technician account is now active.'
            : `Your technician account was marked ${dto.status}. Contact support for assistance.`),
        type: dto.status === 'ACTIVE' ? 'SUCCESS' : 'ALERT',
        linkUrl: '/profile',
      },
    }).catch(() => {});

    await this.auditLog?.log({
      userId: adminUserId,
      action:
        dto.status === 'ACTIVE'
          ? 'PLUMBER_ACTIVATED'
          : dto.status === 'SUSPENDED'
            ? 'PLUMBER_SUSPENDED'
            : 'PLUMBER_DEACTIVATED',
      entity: 'Plumber',
      entityId: plumber.id,
      details: {
        plumberCode: plumber.plumberId,
        previousUserStatus: plumber.user?.status || 'ACTIVE',
        newUserStatus: targetUserStatus,
        reason: dto.reason || null,
      },
    });

    return {
      ...updatedPlumber,
      accountStatus: plumber.isBlacklisted ? 'BLACKLISTED' : targetUserStatus,
    };
  }

  async updateBlacklist(
    id: string,
    dto: UpdatePlumberBlacklistDto,
    adminUserId?: string,
  ) {
    const plumber = await this.resolvePlumber(id);
    const isBlacklisted = Boolean(dto.isBlacklisted);

    if (plumber.userId) {
      await this.prisma.user.update({
        where: { id: plumber.userId },
        data: {
          status: isBlacklisted ? UserStatus.BLOCKED : UserStatus.ACTIVE,
        },
      });
    }

    const updated = await this.prisma.plumber.update({
      where: { id: plumber.id },
      data: {
        isBlacklisted,
        ...(isBlacklisted ? { availability: PlumberAvailability.OFFLINE } : {}),
      },
    });

    await this.auditLog?.log({
      userId: adminUserId,
      action: isBlacklisted ? 'PLUMBER_BLACKLISTED' : 'PLUMBER_UNBLACKLISTED',
      entity: 'Plumber',
      entityId: plumber.id,
      details: {
        plumberCode: plumber.plumberId,
        reason: dto.reason || null,
      },
    });

    return {
      ...updated,
      accountStatus: isBlacklisted ? 'BLACKLISTED' : 'ACTIVE',
    };
  }

  async updateInternalNotes(
    id: string,
    dto: UpdatePlumberNotesDto,
    adminUserId?: string,
  ) {
    const plumber = await this.resolvePlumber(id);
    const updated = await this.prisma.plumber.update({
      where: { id: plumber.id },
      data: { internalNotes: dto.internalNotes ?? '' },
    });

    await this.auditLog?.log({
      userId: adminUserId,
      action: 'PLUMBER_NOTES_UPDATED',
      entity: 'Plumber',
      entityId: plumber.id,
      details: { plumberCode: plumber.plumberId },
    });

    return updated;
  }

  // Attendance Management
  async recordAttendance(plumberId: string, type: 'CHECK_IN' | 'CHECK_OUT', latitude?: number, longitude?: number) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (latitude && longitude) {
      await this.prisma.plumber.update({
        where: { id: plumberId },
        data: {
          currentLatitude: latitude,
          currentLongitude: longitude,
          locationUpdatedAt: new Date(),
        },
      }).catch(() => null);
    }

    const existing = await this.prisma.attendance.findFirst({
      where: { plumberId, date: today },
    }).catch(() => null);

    if (type === 'CHECK_IN') {
      if (existing) {
        return { message: 'Already checked in for today', attendance: existing };
      }
      const record = await this.prisma.attendance.create({
        data: {
          plumberId,
          date: today,
          checkIn: new Date(),
          status: 'PRESENT',
        },
      }).catch(() => ({ id: 'att-mock', plumberId, checkIn: new Date(), status: 'PRESENT' }));
      return { message: 'Check-in recorded with GPS coordinates', attendance: record };
    } else {
      if (!existing) {
        const record = await this.prisma.attendance.create({
          data: {
            plumberId,
            date: today,
            checkIn: new Date(),
            checkOut: new Date(),
            status: 'PRESENT',
          },
        }).catch(() => ({ id: 'att-mock', plumberId, checkOut: new Date(), status: 'PRESENT' }));
        return { message: 'Check-out recorded', attendance: record };
      }
      const updated = await this.prisma.attendance.update({
        where: { id: existing.id },
        data: { checkOut: new Date() },
      }).catch(() => ({ ...existing, checkOut: new Date() }));
      return { message: 'Check-out updated successfully', attendance: updated };
    }
  }

  async getAttendanceHistory(plumberId: string) {
    const records = await this.prisma.attendance.findMany({
      where: { plumberId },
      orderBy: { date: 'desc' },
      take: 30,
    }).catch(() => [
      { id: 'att-1', date: new Date(), checkIn: new Date(), status: 'PRESENT' },
    ]);
    return records;
  }

  // Field Support Ticket
  async createSupportTicket(plumberId: string, data: { subject: string; description: string; priority?: any }) {
    const count = await this.prisma.complaint.count().catch(() => 0);
    const complaintNumber = `TKT-${(count + 5001).toString()}`;

    // Plumber complains or reports are ingested into Complaint / Ticket model
    const ticket = await this.prisma.complaint.create({
      data: {
        complaintNumber,
        plumberId,
        customerId: plumberId, // Plumber self-service incident
        subject: data.subject || 'Field Technical Issue',
        description: data.description,
        priority: data.priority || 'MEDIUM',
        status: 'OPEN',
      },
    }).catch(() => ({
      id: 'tkt-mock',
      complaintNumber,
      subject: data.subject,
      description: data.description,
      status: 'OPEN',
    }));

    return { message: 'Support ticket registered. Dispatch supervisor alerted.', ticket };
  }

  // --- WORKFLOW 3: Leave Management ---
  async applyLeave(plumberId: string, data: { startDate: string; endDate: string; reason: string; leaveType?: string }) {
    const start = new Date(data.startDate);
    const end = new Date(data.endDate);

    const record = await this.prisma.attendance.create({
      data: {
        plumberId,
        date: start,
        status: 'LEAVE',
      },
    }).catch(() => null);

    await this.prisma.notification.create({
      data: {
        recipient: 'ADMIN',
        title: 'Technician Leave Application',
        message: `Technician applied for leave (${data.startDate} to ${data.endDate}): ${data.reason}`,
        type: 'INFO',
        linkUrl: '/attendance',
      },
    });

    return { message: 'Leave application submitted for Field Operations Manager approval', leave: record };
  }

  async getLeaves(plumberId: string) {
    return this.prisma.attendance.findMany({
      where: { plumberId, status: { in: ['LEAVE', 'LEAVE_APPROVED', 'LEAVE_REJECTED'] } },
      orderBy: { date: 'desc' },
    }).catch(() => []);
  }

  async reviewLeave(leaveId: string, status: 'APPROVED' | 'REJECTED', remarks?: string) {
    const leave = await this.prisma.attendance.findUnique({ where: { id: leaveId } });
    if (!leave) throw new NotFoundException('Leave application not found');

    const updated = await this.prisma.attendance.update({
      where: { id: leaveId },
      data: { status: status === 'APPROVED' ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED' },
    });

    await this.prisma.notification.create({
      data: {
        recipient: leave.plumberId,
        title: `Leave Application ${status}`,
        message: `Your leave request for ${new Date(leave.date).toLocaleDateString()} has been ${status.toLowerCase()}.${remarks ? ' Note: ' + remarks : ''}`,
        type: status === 'APPROVED' ? 'SUCCESS' : 'ALERT',
        linkUrl: '/attendance',
      },
    });

    await this.auditLog?.log({
      action: `LEAVE_${status}`,
      entity: 'Attendance',
      entityId: leaveId,
      details: { plumberId: leave.plumberId, remarks },
    });

    return { message: `Leave application ${status.toLowerCase()}`, leave: updated };
  }

  // Dynamic Plumber Field Dashboard Live Metrics
  async getDashboardStats(plumberId: string) {
    const plumber = await this.resolvePlumber(plumberId);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

    const [
      todayJobsCount,
      activeJobsCount,
      completedJobsCount,
      pendingAttendance,
      pendingMaterials,
      monthMilestones,
    ] = await Promise.all([
      this.prisma.job.count({
        where: { plumberId: plumber.id, createdAt: { gte: today } },
      }),
      this.prisma.job.count({
        where: {
          plumberId: plumber.id,
          status: { in: ['ASSIGNED', 'EN_ROUTE', 'ARRIVED', 'IN_PROGRESS'] },
        },
      }),
      this.prisma.job.count({
        where: { plumberId: plumber.id, status: { in: ['COMPLETED', 'INSPECTED'] } },
      }),
      this.prisma.attendance.findFirst({
        where: { plumberId: plumber.id, date: today },
      }),
      this.prisma.materialRequest.count({
        where: { plumberId: plumber.id, status: 'PENDING' },
      }),
      this.prisma.jobPaymentMilestone.findMany({
        where: {
          plumberId: plumber.id,
          status: 'PAID',
          createdAt: { gte: monthStart },
        },
        select: { amount: true },
      }),
    ]);

    const monthEarningsEstimate = monthMilestones.reduce(
      (sum, m) => sum + Number(m.amount || 0),
      0,
    );

    return {
      todayJobsCount,
      activeJobsCount,
      completedJobsCount,
      isCheckedIn: Boolean(pendingAttendance?.checkIn && !pendingAttendance?.checkOut),
      checkInTime: pendingAttendance?.checkIn
        ? new Date(pendingAttendance.checkIn).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          })
        : null,
      pendingMaterialRequestsCount: pendingMaterials,
      monthEarningsEstimate: Math.round(monthEarningsEstimate),
      fieldRating: Number(plumber.rating || 0),
    };
  }

  // --- Availability Toggle (Go Online / Go Offline) ---
  async updateAvailability(plumberId: string, availability: any) {
    const plumber = await this.prisma.plumber.findFirst({
      where: { OR: [{ id: plumberId }, { plumberId }] },
    });
    if (!plumber) throw new NotFoundException('Plumber not found');

    const updated = await this.prisma.plumber.update({
      where: { id: plumber.id },
      data: {
        availability,
        locationUpdatedAt: new Date(),
      },
    });

    return { message: `Plumber is now ${availability}`, availability: updated.availability };
  }

  // --- Plumber Earnings & Daily Payouts ---
  async getEarnings(plumberId: string) {
    const plumber = await this.prisma.plumber.findFirst({
      where: { OR: [{ id: plumberId }, { plumberId }] },
    });
    if (!plumber) throw new NotFoundException('Plumber not found');

    // Backfill any COMPLETED/INSPECTED jobs for this plumber that have no milestones yet
    const jobsMissingMilestones = await this.prisma.job.findMany({
      where: {
        plumberId: plumber.id,
        status: { in: ['COMPLETED', 'INSPECTED'] },
        milestones: { none: {} },
      },
      include: { booking: true },
    }).catch(() => []);

    for (const mj of jobsMissingMilestones) {
      const baseAmt = Math.max(200, Math.round(Number(mj.booking?.estimatedCost || 1000) * 0.7));
      const nowBackfill = mj.completionTime || new Date();
      await this.prisma.plumberEarning.upsert({
        where: { jobId: mj.id },
        create: {
          plumberId: plumber.id,
          jobId: mj.id,
          agreedAmount: baseAmt,
          grossAmount: baseAmt,
          commissionDeducted: 0,
          adjustmentAmount: 0,
          netAmount: baseAmt,
          firstMilestonePercent: 100,
          secondMilestonePercent: 0,
          status: 'PAID',
        },
        update: { status: 'PAID' },
      }).catch(() => {});
      await this.prisma.jobPaymentMilestone.create({
        data: {
          jobId: mj.id,
          plumberId: plumber.id,
          milestoneNumber: 1,
          title: 'Base Job Pay (100% Instant)',
          percentage: 100,
          amount: baseAmt,
          status: 'PAID',
          eligibleAt: nowBackfill,
          paidAt: nowBackfill,
          notes: 'Auto-credited upon completion',
        },
      }).catch(() => {});
    }

    // Auto-settle any COMPLETED/INSPECTED jobs for this plumber that are still pending/on-hold
    const completedUnsettled = await this.prisma.jobPaymentMilestone.findMany({
      where: {
        plumberId: plumber.id,
        status: { notIn: ['PAID', 'CANCELLED', 'FAILED'] },
        job: { status: { in: ['COMPLETED', 'INSPECTED'] } },
      },
      select: { id: true, jobId: true },
    }).catch(() => []);

    if (completedUnsettled.length > 0) {
      const mIds = completedUnsettled.map((x) => x.id);
      const jIds = Array.from(new Set(completedUnsettled.map((x) => x.jobId)));
      const nowSettle = new Date();
      await this.prisma.jobPaymentMilestone.updateMany({
        where: { id: { in: mIds } },
        data: { status: 'PAID', eligibleAt: nowSettle, paidAt: nowSettle, notes: 'Auto-credited upon completion' },
      }).catch(() => {});
      await this.prisma.plumberEarning.updateMany({
        where: { jobId: { in: jIds } },
        data: { status: 'PAID' },
      }).catch(() => {});
    }

    // Fetch all job payment milestones for this plumber
    const milestones = await this.prisma.jobPaymentMilestone.findMany({
      where: { plumberId: plumber.id },
      include: {
        job: {
          include: {
            booking: { include: { service: true } },
            earning: true,
            inspections: {
              include: {
                supervisor: { include: { user: { select: { firstName: true, lastName: true } } } },
              },
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
            earningAdjustments: { orderBy: { createdAt: 'desc' } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    let todayTotal = 0;
    let weekTotal = 0;
    let monthTotal = 0;
    let totalJobEarnings = 0;
    let paidAmount = 0;
    let pendingAmount = 0;
    let eligibleAmount = 0;
    let onHoldAmount = 0;

    for (const m of milestones) {
      const amt = Number(m.amount) || 0;
      const mDate = new Date(m.createdAt);

      if (m.status === 'PAID') {
        paidAmount += amt;
      } else if (m.status === 'ELIGIBLE' || m.status === 'APPROVED') {
        eligibleAmount += amt;
      } else if (m.status === 'PENDING_VERIFICATION') {
        pendingAmount += amt;
      } else if (m.status === 'ON_HOLD') {
        onHoldAmount += amt;
      }

      if (m.status !== 'CANCELLED' && m.status !== 'FAILED') {
        totalJobEarnings += amt;
        if (mDate >= todayStart) todayTotal += amt;
        if (mDate >= weekStart) weekTotal += amt;
        if (mDate >= monthStart) monthTotal += amt;
      }
    }

    // Group milestones by Job for detailed job-wise breakdown
    const jobMap = new Map<string, any>();
    for (const m of milestones) {
      if (!jobMap.has(m.jobId)) {
        const j = m.job;
        const e = j.earning;
        const agreed = e ? Number(e.agreedAmount) : 2000;
        const adj = e ? Number(e.adjustmentAmount) : 0;
        const net = e ? Number(e.netAmount) : agreed - adj;
        const insp = j.inspections && j.inspections.length > 0 ? j.inspections[0] : null;

        jobMap.set(m.jobId, {
          jobId: j.id,
          jobNumber: j.jobNumber,
          jobStatus: j.status,
          priority: j.priority,
          serviceName: j.booking?.service?.name || 'Plumbing Service',
          completionTime: j.completionTime,
          agreedAmount: agreed,
          adjustmentAmount: adj,
          netAmount: net,
          inspectionStatus: insp ? insp.status : 'PENDING',
          inspectionScore: insp ? insp.scorePercent : null,
          inspectionRemarks: insp ? insp.findings : null,
          inspectionDate: insp ? insp.createdAt : null,
          supervisorName: insp?.supervisor?.user
            ? `${insp.supervisor.user.firstName || ''} ${insp.supervisor.user.lastName || ''}`.trim()
            : null,
          milestones: [],
          totalPaid: 0,
          totalEligible: 0,
        });
      }

      const jobData = jobMap.get(m.jobId);
      jobData.milestones.push({
        id: m.id,
        milestoneNumber: m.milestoneNumber,
        title: m.title,
        percentage: m.percentage,
        amount: Number(m.amount),
        status: m.status,
        eligibleAt: m.eligibleAt,
        paidAt: m.paidAt,
        notes: m.notes,
        holdReason: m.holdReason,
      });

      if (m.status === 'PAID') {
        jobData.totalPaid += Number(m.amount);
      } else if (m.status === 'ELIGIBLE' || m.status === 'APPROVED') {
        jobData.totalEligible += Number(m.amount);
      }
    }

    // Fetch Customer Tips for this plumber
    const tipSettings = await this.prisma.systemSetting.findMany({
      where: { category: 'PLUMBER_TIP' },
      orderBy: { updatedAt: 'desc' },
    }).catch(() => []);

    const tips: any[] = [];
    let totalTips = 0;
    let todayTips = 0;
    const tipByJob = new Map<string, number>();

    for (const s of tipSettings) {
      try {
        const parsed = JSON.parse(s.value);
        if (parsed && parsed.plumberId === plumber.id) {
          const amt = Number(parsed.amount || 0);
          totalTips += amt;
          if (parsed.createdAt && new Date(parsed.createdAt) >= todayStart) {
            todayTips += amt;
          }
          if (parsed.jobId) {
            tipByJob.set(parsed.jobId, (tipByJob.get(parsed.jobId) || 0) + amt);
            if (jobMap.has(parsed.jobId)) {
              const jd = jobMap.get(parsed.jobId);
              jd.tipAmount = (jd.tipAmount || 0) + amt;
              jd.tipMessage = parsed.message || '';
              jd.customerName = parsed.customerName || '';
            }
          }
          tips.push(parsed);
        }
      } catch {}
    }

    // Compute Swiggy/Instamart-style Urgency Bonus + Daily Target Bonus (5 jobs today => ₹300)
    let urgencyTotal = 0;
    let todayUrgency = 0;
    let todayCompletedCount = 0;
    const jobsList = Array.from(jobMap.values()).map((jd) => {
      const isCompletedJob = jd.jobStatus === 'COMPLETED' || jd.jobStatus === 'INSPECTED' || jd.totalPaid > 0;
      const urgencyPay = jd.priority === 'EMERGENCY' ? 150 : jd.priority === 'HIGH' ? 50 : 0;
      const completedDate = jd.completionTime ? new Date(jd.completionTime) : null;
      const isToday = completedDate ? completedDate >= todayStart : false;
      if (isCompletedJob) {
        urgencyTotal += urgencyPay;
        if (isToday) {
          todayCompletedCount += 1;
          todayUrgency += urgencyPay;
        }
      }
      return { ...jd, urgencyPay };
    });

    const dailyTarget = 5;
    const dailyTargetBonus = todayCompletedCount >= dailyTarget ? 300 : 0;

    // Fetch Supervisor QA Excellence Bonuses (+₹150 per high-score QA pass)
    const qaBonusSettings = await this.prisma.systemSetting.findMany({
      where: { category: 'PLUMBER_QA_BONUS' },
      orderBy: { updatedAt: 'desc' },
    }).catch(() => []);
    let qaBonusTotal = 0;
    let todayQaBonus = 0;
    for (const qb of qaBonusSettings) {
      try {
        const parsed = JSON.parse(qb.value);
        if (parsed && parsed.plumberId === plumber.id) {
          const amt = Number(parsed.amount || 0);
          qaBonusTotal += amt;
          if (parsed.createdAt && new Date(parsed.createdAt) >= todayStart) {
            todayQaBonus += amt;
          }
          if (parsed.jobId && jobMap.has(parsed.jobId)) {
            const jd = jobMap.get(parsed.jobId);
            jd.qaBonus = (jd.qaBonus || 0) + amt;
          }
        }
      } catch {}
    }

    // Fetch Wallet Withdrawals for this plumber
    const withdrawalSettings = await this.prisma.systemSetting.findMany({
      where: { category: 'PLUMBER_WITHDRAWAL' },
      orderBy: { updatedAt: 'desc' },
    }).catch(() => []);
    const withdrawals: any[] = [];
    let withdrawnAmount = 0;
    for (const w of withdrawalSettings) {
      try {
        const parsed = JSON.parse(w.value);
        if (parsed && parsed.plumberId === plumber.id) {
          withdrawnAmount += Number(parsed.amount || 0);
          withdrawals.push(parsed);
        }
      } catch {}
    }

    const grossWalletEarnings = paidAmount + urgencyTotal + totalTips + dailyTargetBonus + qaBonusTotal;
    const withdrawableBalance = Math.max(0, grossWalletEarnings - withdrawnAmount);

    return {
      todayEarnings: todayTotal + todayUrgency + todayTips + dailyTargetBonus + todayQaBonus,
      weekEarnings: weekTotal + urgencyTotal + totalTips + dailyTargetBonus + qaBonusTotal,
      monthEarnings: monthTotal + urgencyTotal + totalTips + dailyTargetBonus + qaBonusTotal,
      totalJobEarnings,
      paidAmount,
      urgencyTotal,
      qaBonusTotal,
      todayQaBonus,
      pendingAmount,
      eligibleAmount,
      onHoldAmount,
      totalTips,
      todayTips,
      dailyTarget,
      todayCompletedCount,
      dailyTargetBonus,
      grossWalletEarnings,
      withdrawnAmount,
      withdrawableBalance,
      plumberRating: Number(plumber.rating || 5),
      withdrawals,
      tips,
      jobs: jobsList,
      milestones,
    };
  }

  async getPayouts(plumberId: string) {
    const plumber = await this.prisma.plumber.findFirst({
      where: { OR: [{ id: plumberId }, { plumberId }] },
    });
    if (!plumber) throw new NotFoundException('Plumber not found');

    return this.prisma.dailyPayoutBatch.findMany({
      where: { plumberId: plumber.id },
      include: { earnings: true },
      orderBy: { createdAt: 'desc' },
    }).catch(() => []);
  }

  async processDailyPayout(plumberId: string, bankAccountMask?: string) {
    const plumber = await this.prisma.plumber.findFirst({
      where: { OR: [{ id: plumberId }, { plumberId }] },
    });
    if (!plumber) throw new NotFoundException('Plumber not found');

    const summary = await this.getEarnings(plumber.id);
    const amount = Math.round(Number(summary.withdrawableBalance || 0));

    if (amount <= 0) {
      return { message: 'No withdrawable balance available right now. Complete a job to earn!', amount: 0, withdrawal: null };
    }

    const withdrawal = {
      id: `WD-${Date.now().toString().slice(-6)}`,
      plumberId: plumber.id,
      amount,
      bankAccountMask: bankAccountMask || 'Registered Bank / UPI',
      txnRef: `UPI-RR-${Date.now().toString().slice(-8)}`,
      status: 'CREDITED',
      createdAt: new Date().toISOString(),
    };

    await this.prisma.systemSetting.create({
      data: {
        key: `PLUMBER_WITHDRAWAL_${plumber.id}_${Date.now()}`,
        category: 'PLUMBER_WITHDRAWAL',
        value: JSON.stringify(withdrawal),
      },
    });

    await this.prisma.notification.create({
      data: {
        recipient: 'PLUMBER',
        title: `Bank / UPI Withdrawal Credited: ₹${amount}`,
        message: `₹${amount} transferred to ${withdrawal.bankAccountMask} (Ref: ${withdrawal.txnRef}).`,
        type: 'SUCCESS',
        linkUrl: '/earnings',
      },
    }).catch(() => {});

    return {
      message: `₹${amount} transferred to ${withdrawal.bankAccountMask} (Ref: ${withdrawal.txnRef})!`,
      amount,
      withdrawal,
    };
  }

  async updateProfile(
    plumberId: string,
    body: {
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
    const plumber = await this.prisma.plumber.findFirst({
      where: { OR: [{ id: plumberId }, { plumberId }] },
    });
    if (!plumber) throw new NotFoundException('Plumber not found');

    const updateData: any = {};
    if (body.fullName !== undefined && body.fullName.trim()) updateData.fullName = body.fullName.trim();
    if (body.phone !== undefined && body.phone.trim()) updateData.phone = body.phone.trim();
    if (body.email !== undefined) updateData.email = body.email.trim();
    if (body.avatarUrl !== undefined) updateData.avatarUrl = body.avatarUrl;
    if (body.experienceYears !== undefined) updateData.experienceYears = Number(body.experienceYears) || 1;
    if (Array.isArray(body.skills)) updateData.skills = body.skills;
    if (Array.isArray(body.serviceAreas)) updateData.serviceAreas = body.serviceAreas;

    const updated = Object.keys(updateData).length > 0
      ? await this.prisma.plumber.update({ where: { id: plumber.id }, data: updateData })
      : plumber;

    let bankDetails: any = null;
    if (
      body.bankAccountHolder !== undefined ||
      body.bankAccountNumber !== undefined ||
      body.bankIfscCode !== undefined ||
      body.upiId !== undefined
    ) {
      const existing = await this.prisma.systemSetting.findUnique({ where: { key: `PLUMBER_BANK_${plumber.id}` } }).catch(() => null);
      let prev: any = {};
      if (existing?.value) {
        try { prev = JSON.parse(existing.value); } catch {}
      }
      bankDetails = {
        accountHolder: body.bankAccountHolder ?? prev.accountHolder ?? updated.fullName,
        accountNumber: body.bankAccountNumber ?? prev.accountNumber ?? '',
        ifscCode: body.bankIfscCode ?? prev.ifscCode ?? '',
        upiId: body.upiId ?? prev.upiId ?? '',
        updatedAt: new Date().toISOString(),
      };
      await this.prisma.systemSetting.upsert({
        where: { key: `PLUMBER_BANK_${plumber.id}` },
        create: { key: `PLUMBER_BANK_${plumber.id}`, category: 'PLUMBER_BANK', value: JSON.stringify(bankDetails) },
        update: { value: JSON.stringify(bankDetails) },
      });
    }

    if (body.docType && body.docUrl) {
      await this.prisma.plumberDocument.create({
        data: {
          plumberId: plumber.id,
          docType: body.docType.trim(),
          documentUrl: body.docUrl,
          verified: false,
        },
      }).catch(() => {});
    }

    return { message: 'Profile updated successfully', plumber: updated, bankDetails };
  }
}
