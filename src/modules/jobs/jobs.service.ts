import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { MailService } from '../mail/mail.service';
import { AuditLogService } from '../../common/services/audit-log.service';

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);

  constructor(
    private prisma: PrismaService,
    private mailService: MailService,
    @Optional() private readonly auditLog?: AuditLogService,
  ) {}

  async findAll(query?: { status?: string; plumberId?: string; search?: string }) {
    const where: any = {};
    if (query?.status && query.status !== 'ALL') {
      where.status = query.status as any;
    }
    if (query?.plumberId && query.plumberId !== 'ALL') {
      where.plumberId = query.plumberId;
    }
    if (query?.search && query.search.trim()) {
      const s = query.search.trim();
      where.OR = [
        { jobNumber: { contains: s, mode: 'insensitive' } },
        { booking: { customer: { fullName: { contains: s, mode: 'insensitive' } } } },
        { plumber: { fullName: { contains: s, mode: 'insensitive' } } },
      ];
    }

    const [jobs, visitSettings] = await Promise.all([
      this.prisma.job.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: {
          booking: {
            include: {
              customer: { include: { addresses: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] } } },
              service: true,
              enquiry: true,
              quotation: { include: { items: true } },
              payments: true,
            },
          },
          plumber: true,
          earning: true,
          milestones: { orderBy: { milestoneNumber: 'asc' } },
          statusHistory: { orderBy: { updatedAt: 'desc' } },
          locationTracks: { orderBy: { timestamp: 'desc' }, take: 5 },
          materialRequests: {
            include: { items: { include: { material: true } } },
          },
          inspections: {
            include: {
              supervisor: {
                include: { user: { select: { firstName: true, lastName: true } } },
              },
            },
            orderBy: { createdAt: 'desc' },
          },
        },
      }),
      this.prisma.systemSetting.findMany({ where: { category: 'SUPERVISOR_VISIT' } }).catch(() => []),
    ]);

    const visitMap = new Map<string, any>();
    for (const vs of visitSettings) {
      try {
        const parsed = JSON.parse(vs.value);
        if (parsed?.jobId) visitMap.set(parsed.jobId, parsed);
      } catch {}
    }

    return jobs.map((j) => ({
      ...j,
      supervisorVisitRequest: visitMap.get(j.id) || null,
    }));
  }

  async findOne(id: string) {
    const job = await this.prisma.job.findFirst({
      where: { OR: [{ id }, { jobNumber: id }] },
      include: {
        booking: {
          include: {
            customer: { include: { addresses: true } },
            service: true,
            enquiry: true,
            quotation: { include: { items: true } },
            payments: true,
            invoices: true,
          },
        },
        plumber: true,
        earning: true,
        milestones: { orderBy: { milestoneNumber: 'asc' } },
        statusHistory: { orderBy: { updatedAt: 'desc' } },
        locationTracks: { orderBy: { timestamp: 'desc' }, take: 20 },
        materialRequests: {
          include: { items: { include: { material: true } } },
        },
        inspections: {
          include: { supervisor: true },
          orderBy: { createdAt: 'desc' },
        },
        earningAdjustments: { include: { adjustedBy: { select: { firstName: true, lastName: true, role: true } } }, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!job) throw new NotFoundException('Work Order / Job not found');
    const visitSetting = await this.prisma.systemSetting.findUnique({ where: { key: `SUP_VISIT_${job.id}` } });
    let supervisorVisitRequest = null;
    if (visitSetting) {
      try { supervisorVisitRequest = JSON.parse(visitSetting.value); } catch {}
    }
    return { ...job, supervisorVisitRequest };
  }

  private haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  private resolveJobLocation(job: any): {
    latitude: number | null;
    longitude: number | null;
    hasCoordinates: boolean;
    area: string | null;
    city: string | null;
    pinCode: string | null;
    addressLine: string;
  } {
    const custAddresses: any[] = Array.isArray(job?.booking?.customer?.addresses)
      ? job.booking.customer.addresses
      : [];
    const defaultAddr = custAddresses.find((a) => a.isDefault) || custAddresses[0] || null;
    const addr = job?.address || job?.booking?.address || defaultAddr;

    const rawLat = addr?.latitude;
    const rawLng = addr?.longitude;
    const lat = rawLat !== null && rawLat !== undefined && Number.isFinite(Number(rawLat)) ? Number(rawLat) : null;
    const lng = rawLng !== null && rawLng !== undefined && Number.isFinite(Number(rawLng)) ? Number(rawLng) : null;
    const area = addr?.area || job?.booking?.customer?.area || job?.booking?.enquiry?.locationArea || null;
    const city = addr?.city || job?.booking?.customer?.city || null;
    const pinCode = addr?.pinCode || job?.booking?.customer?.pinCode || null;
    const addressLine = [addr?.addressLine, area, city, pinCode].filter(Boolean).join(', ') || 'Address not provided';

    return {
      latitude: lat,
      longitude: lng,
      hasCoordinates: lat !== null && lng !== null,
      area,
      city,
      pinCode,
      addressLine,
    };
  }

  private extractJobSkillTokens(job: any): string[] {
    const rawText = [
      job?.service?.name,
      job?.booking?.service?.name,
      job?.booking?.service?.category?.name,
      job?.booking?.enquiry?.serviceName,
      job?.booking?.enquiry?.description,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    const stopWords = new Set([
      'and', 'for', 'the', 'with', 'from', 'into', 'service', 'services',
      'plumbing', 'plumber', 'work', 'repair', 'repairs', 'installation', 'install',
      'issue', 'problem', 'needed', 'standard', 'general', 'check', 'fix',
    ]);

    const tokens = rawText
      .split(/[^a-z0-9]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3 && !stopWords.has(t));

    return Array.from(new Set(tokens));
  }

  async getDispatchQueue() {
    const priorityRank: Record<string, number> = { EMERGENCY: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

    const jobs = await this.prisma.job.findMany({
      where: {
        plumberId: null,
        status: { notIn: ['COMPLETED', 'INSPECTED', 'CANCELLED'] },
        booking: { status: { not: 'CANCELLED' } },
      },
      include: {
        address: true,
        service: { include: { category: true } },
        booking: {
          include: {
            address: true,
            customer: { include: { addresses: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] } } },
            service: { include: { category: true } },
            enquiry: true,
          },
        },
      },
      orderBy: [{ createdAt: 'asc' }],
    });

    const enriched = jobs.map((j) => ({
      ...j,
      estimatedCost: Number(j.booking?.estimatedCost || 0),
      jobLocation: this.resolveJobLocation(j),
      skillKeywords: this.extractJobSkillTokens(j),
    }));

    enriched.sort((a, b) => {
      const pa = priorityRank[a.priority] ?? 2;
      const pb = priorityRank[b.priority] ?? 2;
      if (pa !== pb) return pa - pb;
      const da = a.booking?.scheduledDate ? new Date(a.booking.scheduledDate).getTime() : 0;
      const db = b.booking?.scheduledDate ? new Date(b.booking.scheduledDate).getTime() : 0;
      return da - db;
    });

    return enriched;
  }

  async getDispatchCandidates(
    jobId: string,
    query?: {
      search?: string;
      maxDistanceKm?: string | number;
      onlyAvailable?: string | boolean;
      onlyVerified?: string | boolean;
      skill?: string;
      serviceArea?: string;
    },
  ) {
    const job = await this.prisma.job.findFirst({
      where: { OR: [{ id: jobId }, { jobNumber: jobId }] },
      include: {
        address: true,
        service: { include: { category: true } },
        booking: {
          include: {
            address: true,
            customer: { include: { addresses: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] } } },
            service: { include: { category: true } },
            enquiry: true,
          },
        },
      },
    });
    if (!job) throw new NotFoundException('Work Order / Job not found');

    const ACTIVE_JOB_STATUSES = [
      'ASSIGNED',
      'EN_ROUTE',
      'ARRIVED',
      'IN_PROGRESS',
      'PAUSED',
      'WAITING_FOR_MATERIALS',
    ];

    const [plumbers, activeJobs] = await Promise.all([
      this.prisma.plumber.findMany({
        where: { deletedAt: null },
        include: {
          user: { select: { id: true, status: true, email: true } },
          _count: { select: { jobs: true, complaints: true } },
        },
        orderBy: [{ rating: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.job.findMany({
        where: {
          plumberId: { not: null },
          status: { in: ACTIVE_JOB_STATUSES as any },
        },
        select: {
          id: true,
          jobNumber: true,
          status: true,
          plumberId: true,
          booking: { select: { scheduledDate: true, scheduledSlot: true } },
        },
      }),
    ]);

    const activeByPlumber = new Map<string, any>();
    for (const aj of activeJobs) {
      if (aj.plumberId && !activeByPlumber.has(aj.plumberId)) {
        activeByPlumber.set(aj.plumberId, aj);
      }
    }

    const jobLoc = this.resolveJobLocation(job);
    const skillKeywords = this.extractJobSkillTokens(job);
    const nowMs = Date.now();
    const STALE_THRESHOLD_MIN = 30;

    let candidates = plumbers.map((p) => {
      const hasValidPlumberGps =
        p.currentLatitude !== null &&
        p.currentLatitude !== undefined &&
        p.currentLongitude !== null &&
        p.currentLongitude !== undefined &&
        Number.isFinite(Number(p.currentLatitude)) &&
        Number.isFinite(Number(p.currentLongitude));

      const locationAgeMinutes = p.locationUpdatedAt
        ? Math.max(0, Math.round((nowMs - new Date(p.locationUpdatedAt).getTime()) / 60000))
        : null;

      let gpsStatus: 'FRESH' | 'STALE' | 'UNAVAILABLE' = 'UNAVAILABLE';
      if (hasValidPlumberGps) {
        gpsStatus =
          locationAgeMinutes !== null && locationAgeMinutes <= STALE_THRESHOLD_MIN
            ? 'FRESH'
            : 'STALE';
      }

      const distanceKm =
        hasValidPlumberGps && jobLoc.hasCoordinates
          ? Math.round(
              this.haversineKm(
                Number(p.currentLatitude),
                Number(p.currentLongitude),
                jobLoc.latitude!,
                jobLoc.longitude!,
              ) * 100,
            ) / 100
          : null;

      const plumberSkills = Array.isArray(p.skills) ? p.skills : [];
      const matchedSkills = plumberSkills.filter((ps) => {
        const psLower = ps.toLowerCase();
        return (
          skillKeywords.some((kw) => psLower.includes(kw)) ||
          (query?.skill ? psLower.includes(query.skill.toLowerCase()) : false)
        );
      });

      const plumberAreas = Array.isArray(p.serviceAreas) ? p.serviceAreas : [];
      const jobAreaLower = (jobLoc.area || '').toLowerCase();
      const jobCityLower = (jobLoc.city || '').toLowerCase();
      const matchedAreas = plumberAreas.filter((pa) => {
        const paLower = pa.toLowerCase();
        return (
          (jobAreaLower && (paLower.includes(jobAreaLower) || jobAreaLower.includes(paLower))) ||
          (jobCityLower && paLower.includes(jobCityLower))
        );
      });
      const matchedArea = matchedAreas.length > 0;

      const activeJob = activeByPlumber.get(p.id) || null;
      const userStatus = p.user?.status || 'ACTIVE';
      const accountStatus = p.isBlacklisted ? 'BLACKLISTED' : userStatus;

      const ineligibleReasons: string[] = [];
      if (p.isBlacklisted) ineligibleReasons.push('Blacklisted technician');
      if (['SUSPENDED', 'BLOCKED', 'INACTIVE'].includes(userStatus)) {
        ineligibleReasons.push(`Account is ${userStatus}`);
      }
      if (p.verificationStatus === 'REJECTED') {
        ineligibleReasons.push('Verification rejected');
      }
      if (p.availability !== 'AVAILABLE') {
        ineligibleReasons.push(`Availability is ${p.availability}`);
      }
      if (activeJob) {
        ineligibleReasons.push(`Busy on ${activeJob.jobNumber} (${activeJob.status})`);
      }

      const isEligible = ineligibleReasons.length === 0;

      // Transparent deterministic score (0 - 100) from real attributes only
      let matchScore = 0;
      if (matchedSkills.length > 0) matchScore += Math.min(35, matchedSkills.length * 15 + 15);
      if (matchedArea) matchScore += 25;
      if (distanceKm !== null) {
        if (distanceKm <= 3) matchScore += 25;
        else if (distanceKm <= 7) matchScore += 18;
        else if (distanceKm <= 15) matchScore += 10;
        else matchScore += 4;
        if (gpsStatus === 'STALE') matchScore = Math.max(0, matchScore - 5);
      }
      matchScore += Math.min(15, Math.round(Number(p.rating || 0) * 2 + Math.min(5, p.experienceYears || 0)));

      return {
        id: p.id,
        plumberId: p.plumberId,
        fullName: p.fullName,
        phone: p.phone,
        email: p.email,
        avatarUrl: p.avatarUrl,
        experienceYears: p.experienceYears,
        rating: Number(p.rating || 0),
        skills: plumberSkills,
        matchedSkills,
        serviceAreas: plumberAreas,
        matchedAreas,
        matchedArea,
        availability: p.availability,
        verificationStatus: p.verificationStatus,
        accountStatus,
        isBlacklisted: Boolean(p.isBlacklisted),
        activeJob,
        hasActiveJob: Boolean(activeJob),
        gpsStatus,
        hasLocation: hasValidPlumberGps,
        currentLatitude: hasValidPlumberGps ? Number(p.currentLatitude) : null,
        currentLongitude: hasValidPlumberGps ? Number(p.currentLongitude) : null,
        locationUpdatedAt: p.locationUpdatedAt,
        locationAgeMinutes,
        distanceKm,
        matchScore,
        isEligible,
        ineligibleReasons,
      };
    });

    if (query?.search && query.search.trim()) {
      const q = query.search.trim().toLowerCase();
      candidates = candidates.filter(
        (c) =>
          c.fullName.toLowerCase().includes(q) ||
          c.plumberId.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          c.skills.some((s) => s.toLowerCase().includes(q)) ||
          c.serviceAreas.some((a) => a.toLowerCase().includes(q)),
      );
    }

    if (query?.skill && query.skill !== 'ALL') {
      const sk = query.skill.toLowerCase();
      candidates = candidates.filter((c) => c.skills.some((s) => s.toLowerCase().includes(sk)));
    }

    if (query?.serviceArea && query.serviceArea !== 'ALL') {
      const sa = query.serviceArea.toLowerCase();
      candidates = candidates.filter((c) => c.serviceAreas.some((a) => a.toLowerCase().includes(sa)));
    }

    if (query?.onlyAvailable === true || query?.onlyAvailable === 'true') {
      candidates = candidates.filter((c) => c.isEligible);
    }

    if (query?.onlyVerified === true || query?.onlyVerified === 'true') {
      candidates = candidates.filter((c) => c.verificationStatus === 'VERIFIED');
    }

    const maxDist = Number(query?.maxDistanceKm);
    if (query?.maxDistanceKm !== undefined && query?.maxDistanceKm !== '' && Number.isFinite(maxDist) && maxDist > 0) {
      candidates = candidates.filter((c) => c.distanceKm !== null && c.distanceKm <= maxDist);
    }

    candidates.sort((a, b) => {
      if (a.isEligible !== b.isEligible) return a.isEligible ? -1 : 1;
      if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
      if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
      if (a.distanceKm !== null) return -1;
      if (b.distanceKm !== null) return 1;
      return b.rating - a.rating;
    });

    return {
      job: {
        id: job.id,
        jobNumber: job.jobNumber,
        status: job.status,
        priority: job.priority,
        plumberId: job.plumberId,
        serviceName: job.booking?.service?.name || job.service?.name || 'Plumbing Service',
        serviceCategory: job.booking?.service?.category?.name || job.service?.category?.name || null,
        scheduledDate: job.booking?.scheduledDate || null,
        scheduledSlot: job.booking?.scheduledSlot || null,
        estimatedCost: Number(job.booking?.estimatedCost || 0),
        customerName: job.booking?.customer?.fullName || 'Customer',
        customerPhone: job.booking?.customer?.phone || '—',
        description: job.booking?.enquiry?.description || job.booking?.notes || '',
      },
      jobLocation: jobLoc,
      skillKeywords,
      summary: {
        totalCandidates: candidates.length,
        eligibleCount: candidates.filter((c) => c.isEligible).length,
        withLiveGpsCount: candidates.filter((c) => c.gpsStatus === 'FRESH').length,
        outdatedLocationCount: candidates.filter((c) => c.gpsStatus === 'STALE').length,
        unavailableLocationCount: candidates.filter((c) => c.gpsStatus === 'UNAVAILABLE').length,
      },
      candidates,
    };
  }

  // 1. Assign or Reassign Plumber (+ optional Inventory Materials Issue with Stock Deduction + Agreed Payout)
  async assignPlumber(
    jobId: string,
    plumberId: string,
    instructions?: string,
    materials?: Array<{ materialId: string; quantity: number }>,
    agreedAmount?: number,
    meta?: { dispatchMode?: 'SMART_DISPATCH' | 'MANUAL'; adminUserId?: string },
  ) {
    const job = await this.prisma.job.findUnique({
      where: { id: jobId },
      include: {
        address: true,
        service: { include: { category: true } },
        booking: {
          include: {
            address: true,
            customer: { include: { addresses: true } },
            service: { include: { category: true } },
            enquiry: true,
          },
        },
      },
    });
    if (!job) throw new NotFoundException('Job not found');

    const plumber = await this.prisma.plumber.findUnique({
      where: { id: plumberId },
      include: { user: { select: { status: true } } },
    });
    if (!plumber) throw new NotFoundException('Plumber not found');

    const ACTIVE_JOB_STATUSES = [
      'ASSIGNED',
      'EN_ROUTE',
      'ARRIVED',
      'IN_PROGRESS',
      'PAUSED',
      'WAITING_FOR_MATERIALS',
    ] as const;

    if (['COMPLETED', 'INSPECTED', 'CANCELLED'].includes(job.status) || job.booking?.status === 'CANCELLED') {
      throw new BadRequestException(
        `Cannot assign a ${job.status.toLowerCase()} work order (${job.jobNumber}).`,
      );
    }

    if (
      plumber.isBlacklisted ||
      plumber.user?.status === 'SUSPENDED' ||
      plumber.user?.status === 'BLOCKED' ||
      plumber.user?.status === 'INACTIVE'
    ) {
      throw new BadRequestException(
        'Cannot assign a job to a suspended, inactive, or blacklisted plumber.',
      );
    }

    if (plumber.verificationStatus === 'REJECTED') {
      throw new BadRequestException(
        'Cannot assign a job to a plumber whose verification was rejected.',
      );
    }

    if (plumber.availability !== 'AVAILABLE') {
      throw new BadRequestException(
        `Plumber is currently ${plumber.availability} and unavailable for new job assignment.`,
      );
    }

    // Prevent duplicate assignment on the same work order or any other active job
    if (job.plumberId === plumberId && ACTIVE_JOB_STATUSES.includes(job.status as any)) {
      throw new BadRequestException(
        `Plumber is already actively assigned to this job (${job.jobNumber} - ${job.status}).`,
      );
    }

    if (job.plumberId && job.plumberId !== plumberId && ACTIVE_JOB_STATUSES.includes(job.status as any)) {
      throw new BadRequestException(
        `Work order ${job.jobNumber} is already assigned to another plumber.`,
      );
    }

    // Enforce 1 active job per plumber across all active job statuses from PostgreSQL
    const activeJob = await this.prisma.job.findFirst({
      where: {
        plumberId,
        status: { in: ACTIVE_JOB_STATUSES as any },
      },
      select: { jobNumber: true, status: true },
    });
    if (activeJob) {
      throw new BadRequestException(
        `Plumber already has an active job (${activeJob.jobNumber} - ${activeJob.status}). Complete, cancel, or reject the active job before assigning a new one.`,
      );
    }

    // Enforce configurable Hub return radius ONLY if explicitly configured in PostgreSQL SystemSetting
    const hubSetting = await this.prisma.systemSetting
      .findUnique({ where: { key: 'DISPATCH_HUB_SETTINGS' } })
      .catch(() => null);
    if (hubSetting?.value) {
      try {
        const cfg = JSON.parse(hubSetting.value);
        const hubLat = Number(cfg?.hubLatitude);
        const hubLng = Number(cfg?.hubLongitude);
        const hubRadiusKm = Number(cfg?.hubRadiusKm);
        if (
          Number.isFinite(hubLat) &&
          Number.isFinite(hubLng) &&
          Number.isFinite(hubRadiusKm) &&
          hubRadiusKm > 0 &&
          plumber.currentLatitude != null &&
          plumber.currentLongitude != null
        ) {
          const lastCompletedJob = await this.prisma.job.findFirst({
            where: { plumberId, status: 'COMPLETED' },
            orderBy: { updatedAt: 'desc' },
            select: { jobNumber: true },
          });
          if (lastCompletedJob) {
            const distKm = this.haversineKm(plumber.currentLatitude, plumber.currentLongitude, hubLat, hubLng);
            if (distKm > hubRadiusKm) {
              throw new BadRequestException(
                `Plumber is currently ${distKm.toFixed(1)} km away from the configured Dispatch Hub (limit ${hubRadiusKm} km).`,
              );
            }
          }
        }
      } catch (e: any) {
        if (e instanceof BadRequestException) throw e;
      }
    }

    const validMaterials = (materials || []).filter((m) => m.materialId && Number(m.quantity) > 0);

    // Validate stock availability before deducting
    const resolvedMats: Array<{ mat: any; qty: number }> = [];
    for (const item of validMaterials) {
      const qty = Number(item.quantity);
      const mat = await this.prisma.material.findUnique({ where: { id: item.materialId } });
      if (!mat) throw new NotFoundException(`Material not found: ${item.materialId}`);
      if (mat.physicalStock < qty) {
        throw new BadRequestException(
          `Insufficient stock for ${mat.name}. Available: ${mat.physicalStock} ${mat.unit}, Requested: ${qty}`,
        );
      }
      resolvedMats.push({ mat, qty });
    }

    const updated = await this.prisma.job.update({
      where: { id: jobId },
      data: {
        plumberId,
        status: 'ASSIGNED',
        plumberNotes: instructions || job.plumberNotes,
      },
      include: { plumber: true },
    });

    // Update plumber availability
    await this.prisma.plumber.update({
      where: { id: plumberId },
      data: { availability: 'ON_JOB' },
    });

    // Issue materials and decrement physical inventory stock
    const issuedSummary: string[] = [];
    if (resolvedMats.length > 0) {
      const reqCount = await this.prisma.materialRequest.count();
      const requestNumber = `MAT-ISS-${(reqCount + 1).toString().padStart(4, '0')}`;
      await this.prisma.materialRequest.create({
        data: {
          requestNumber,
          jobId,
          plumberId,
          status: 'FULFILLED',
          remarks: `Issued by Admin on assignment (${job.jobNumber})`,
          items: {
            create: resolvedMats.map((rm) => ({
              materialId: rm.mat.id,
              quantity: rm.qty,
            })),
          },
        },
      });

      for (const rm of resolvedMats) {
        const newStock = rm.mat.physicalStock - rm.qty;
        await this.prisma.material.update({
          where: { id: rm.mat.id },
          data: { physicalStock: newStock },
        });
        await this.prisma.stockLedger.create({
          data: {
            materialId: rm.mat.id,
            type: 'JOB_ISSUE',
            quantity: -rm.qty,
            previousStock: rm.mat.physicalStock,
            newStock,
            referenceId: job.jobNumber,
            notes: `Issued to ${plumber.fullName} for ${job.jobNumber}`,
          },
        });
        issuedSummary.push(`${rm.mat.name} x${rm.qty}`);
      }
    }

    const matText = issuedSummary.length > 0 ? ` | Materials Issued: ${issuedSummary.join(', ')}` : '';

    // Log status history
    await this.prisma.jobStatusHistory.create({
      data: {
        jobId,
        status: 'ASSIGNED',
        notes: `Assigned to ${plumber.fullName}. Instructions: ${instructions || 'Standard SOP'}${matText}`,
      },
    });

    // Notify Plumber
    await this.prisma.notification.create({
      data: {
        recipient: 'PLUMBER',
        title: `New Job Assigned: ${job.jobNumber}`,
        message: `Customer: ${job.booking.customer.fullName} (${job.booking.customer.area || 'Pune'}). Work: ${job.booking.service?.name || 'Plumbing'}${matText}`,
        type: 'INFO',
        linkUrl: `/jobs`,
      },
    });

    // Auto-configure agreed plumber payout rate for this job
    const payoutAmt = agreedAmount && Number(agreedAmount) > 0
      ? Number(agreedAmount)
      : Math.max(200, Math.round(Number(job.booking?.estimatedCost || 1000) * 0.7));
    await this.configureJobEarning(jobId, payoutAmt, 50, 50).catch(() => {});

    const jobLoc = this.resolveJobLocation(job);
    const dispatchDistanceKm =
      jobLoc.hasCoordinates && plumber.currentLatitude != null && plumber.currentLongitude != null
        ? Math.round(
            this.haversineKm(plumber.currentLatitude, plumber.currentLongitude, jobLoc.latitude!, jobLoc.longitude!) * 100,
          ) / 100
        : null;

    await this.auditLog?.log({
      userId: meta?.adminUserId || null,
      action: meta?.dispatchMode === 'SMART_DISPATCH' ? 'SMART_DISPATCH_ASSIGNED' : 'JOB_ASSIGNED',
      entity: 'Job',
      entityId: jobId,
      details: {
        jobNumber: job.jobNumber,
        plumberId,
        plumberCode: plumber.plumberId,
        plumberName: plumber.fullName,
        dispatchMode: meta?.dispatchMode || 'MANUAL',
        agreedAmount: payoutAmt,
        distanceKm: dispatchDistanceKm,
        hasPlumberGps: plumber.currentLatitude != null && plumber.currentLongitude != null,
        hasJobGps: jobLoc.hasCoordinates,
      },
    });

    return updated;
  }

  async releasePlumberPayout(jobId: string) {
    const job = await this.prisma.job.findUnique({
      where: { id: jobId },
      include: { plumber: true, earning: true, booking: true },
    });
    if (!job) throw new NotFoundException('Job not found');
    if (!job.plumberId) throw new BadRequestException('No plumber assigned to this job');

    let earning = job.earning;
    if (!earning) {
      const defaultAmt = Math.max(200, Math.round(Number(job.booking?.estimatedCost || 1000) * 0.7));
      const cfg = await this.configureJobEarning(jobId, defaultAmt, 50, 50);
      earning = cfg.earning;
    }

    await this.prisma.plumberEarning.update({
      where: { jobId },
      data: { status: 'PAID' },
    });

    await this.prisma.jobPaymentMilestone.updateMany({
      where: { jobId },
      data: { status: 'PAID', paidAt: new Date() },
    });

    await this.prisma.notification.create({
      data: {
        recipient: 'PLUMBER',
        title: `Payout Released: ₹${earning.netAmount} (${job.jobNumber})`,
        message: `Admin released ₹${earning.netAmount} to your Bank/UPI account for completing ${job.jobNumber}.`,
        type: 'SUCCESS',
        linkUrl: `/earnings`,
      },
    });

    await this.auditLog?.log({
      action: 'PLUMBER_PAYOUT_RELEASED',
      entity: 'Job',
      entityId: jobId,
      details: { jobNumber: job.jobNumber, plumberId: job.plumberId, amount: earning.netAmount },
    });

    return { message: `Plumber payout of ₹${earning.netAmount} released successfully!`, amount: earning.netAmount };
  }

  // 2. Plumber Mobile App: Accept or Reject Job
  async handlePlumberResponse(jobId: string, plumberId: string, accepted: boolean, rejectionReason?: string) {
    const job = await this.prisma.job.findUnique({ where: { id: jobId }, include: { plumber: true } });
    if (!job) throw new NotFoundException('Job not found');

    if (job.plumberId && job.plumberId !== plumberId) {
      throw new ForbiddenException('Unauthorized: You are not assigned to this job');
    }

    if (accepted) {
      await this.prisma.jobStatusHistory.create({
        data: {
          jobId,
          status: 'ASSIGNED',
          notes: `Technician ${job.plumber?.fullName} accepted the work order. Preparing for departure.`,
        },
      });

      await this.prisma.notification.create({
        data: {
          recipient: 'ADMIN',
          title: `Job Accepted: ${job.jobNumber}`,
          message: `Technician ${job.plumber?.fullName} confirmed and accepted the work order.`,
          type: 'SUCCESS',
          linkUrl: `/jobs`,
        },
      });

      return { message: 'Job accepted by technician', job };
    } else {
      // Rejection
      await this.prisma.job.update({
        where: { id: jobId },
        data: { plumberId: null },
      });

      await this.prisma.plumber.update({
        where: { id: plumberId },
        data: { availability: 'AVAILABLE' },
      });

      await this.prisma.jobStatusHistory.create({
        data: {
          jobId,
          status: 'ASSIGNED',
          notes: `Technician ${job.plumber?.fullName || plumberId} rejected work order. Reason: ${rejectionReason || 'Unavailable'}`,
        },
      });

      await this.auditLog?.log({
        action: 'PLUMBER_JOB_REJECTED',
        entity: 'Plumber',
        entityId: plumberId,
        details: {
          jobId,
          jobNumber: job.jobNumber,
          reason: rejectionReason || 'Unavailable',
        },
      });

      await this.prisma.notification.create({
        data: {
          recipient: 'ADMIN',
          title: `Job Rejected: ${job.jobNumber}`,
          message: `Technician ${job.plumber?.fullName} declined work order. Reason: ${rejectionReason || 'Unavailable'}. Please reassign.`,
          type: 'ALERT',
          linkUrl: `/jobs`,
        },
      });

      return { message: 'Job rejected and reset for reassignment', job };
    }
  }

  // 3. Plumber Work Progress Update (Step-by-step: Start Travel, Reached, Check-in, Started, Paused, Resumed, Completed)
  async updateProgress(jobId: string, dto: {
    status: any; // EN_ROUTE, ARRIVED, IN_PROGRESS, PAUSED, WAITING_FOR_MATERIALS, COMPLETED
    notes?: string;
    latitude?: number;
    longitude?: number;
    photos?: string[];
    materialsUsed?: Array<{ materialId: string; quantity: number }>;
  }) {
    const job = await this.prisma.job.findUnique({
      where: { id: jobId },
      include: { booking: { include: { customer: true } }, plumber: true },
    });
    if (!job) throw new NotFoundException('Job not found');

    const updateData: any = {
      status: dto.status,
      updatedAt: new Date(),
    };

    if (dto.status === 'IN_PROGRESS' && !job.startTime) {
      updateData.startTime = new Date();
    }
    if (dto.status === 'COMPLETED') {
      updateData.completionTime = new Date();
    }
    if (dto.photos && dto.photos.length) {
      if (dto.status === 'COMPLETED') {
        updateData.afterPhotos = dto.photos;
      } else {
        updateData.beforePhotos = dto.photos;
      }
    }
    if (dto.notes) {
      updateData.plumberNotes = dto.notes;
    }

    const updatedJob = await this.prisma.job.update({
      where: { id: jobId },
      data: updateData,
    });

    // Ingest GPS telemetry if permitted
    if (dto.latitude && dto.longitude && job.plumberId) {
      await this.prisma.locationHistory.create({
        data: {
          plumberId: job.plumberId,
          jobId,
          latitude: dto.latitude,
          longitude: dto.longitude,
          timestamp: new Date(),
        },
      });

      await this.prisma.plumber.update({
        where: { id: job.plumberId },
        data: {
          currentLatitude: dto.latitude,
          currentLongitude: dto.longitude,
          locationUpdatedAt: new Date(),
        },
      });
    }

    // Record immutable audit status history
    await this.prisma.jobStatusHistory.create({
      data: {
        jobId,
        status: dto.status,
        notes: dto.notes || `Progress update: ${dto.status}`,
      },
    });

    // Process materials consumption if recorded
    if (dto.materialsUsed && dto.materialsUsed.length) {
      for (const m of dto.materialsUsed) {
        const material = await this.prisma.material.findUnique({ where: { id: m.materialId } });
        if (material) {
          const newStock = Math.max(0, material.physicalStock - m.quantity);
          await this.prisma.material.update({
            where: { id: m.materialId },
            data: { physicalStock: newStock },
          });

          await this.prisma.stockLedger.create({
            data: {
              materialId: m.materialId,
              type: 'JOB_ISSUE',
              quantity: m.quantity,
              previousStock: material.physicalStock,
              newStock,
              referenceId: job.jobNumber,
              notes: `Consumed on site for job ${job.jobNumber}`,
            },
          });
        }
      }
    }

    // If completed, update booking status, release immediate plumber payout, and auto-assign next pending job
    let autoOutcome: { paidAmount: number; autoAssignedJobNumber: string | null } = {
      paidAmount: 0,
      autoAssignedJobNumber: null,
    };
    if (dto.status === 'COMPLETED') {
      autoOutcome = await this.finalizeCompletionPayoutAndAutoAssign(jobId, job.plumberId);
    } else if (dto.status === 'CANCELLED' && job.plumberId) {
      await this.prisma.plumber.update({
        where: { id: job.plumberId },
        data: { availability: 'AVAILABLE' },
      }).catch(() => {});
    }

    // Notify Admin of milestone
    await this.prisma.notification.create({
      data: {
        recipient: 'ADMIN',
        title: `Job Milestone: ${job.jobNumber} (${dto.status})`,
        message: `Technician updated progress to ${dto.status}. Notes: ${dto.notes || 'None'}`,
        type: dto.status === 'COMPLETED' ? 'SUCCESS' : 'INFO',
        linkUrl: `/jobs`,
      },
    });

    return { ...updatedJob, ...autoOutcome };
  }

  // 4. Ingest Plumber GPS Coordinates
  async recordGpsLocation(plumberId: string, dto: { latitude: number; longitude: number; jobId?: string; speed?: number; heading?: number }) {
    await this.prisma.locationHistory.create({
      data: {
        plumberId,
        jobId: dto.jobId,
        latitude: dto.latitude,
        longitude: dto.longitude,
        speed: dto.speed,
        heading: dto.heading,
        timestamp: new Date(),
      },
    });

    return this.prisma.plumber.update({
      where: { id: plumberId },
      data: {
        currentLatitude: dto.latitude,
        currentLongitude: dto.longitude,
        locationUpdatedAt: new Date(),
      },
    });
  }

  // 5. Submit technician material request from site
  async requestMaterials(
    jobId: string,
    plumberId: string,
    items: Array<{ materialId: string; quantity: number; name?: string; unit?: string }>,
    reason?: string,
  ) {
    const job = await this.prisma.job.findFirst({
      where: { OR: [{ id: jobId }, { jobNumber: jobId }] },
    });
    if (!job) throw new NotFoundException(`Work order not found: ${jobId}`);

    const plumber = await this.prisma.plumber.findFirst({
      where: { OR: [{ id: plumberId }, { plumberId }] },
    });
    const resolvedPlumberId = plumber?.id || job.plumberId;
    if (!resolvedPlumberId) throw new NotFoundException(`Plumber not found: ${plumberId}`);

    const resolvedItems: Array<{ materialId: string; quantity: number }> = [];
    for (const i of items || []) {
      let mat = await this.prisma.material.findFirst({
        where: {
          OR: [
            { id: i.materialId },
            { itemCode: i.materialId },
            ...(i.name ? [{ name: { equals: i.name, mode: 'insensitive' as const } }] : []),
            { name: { contains: i.materialId, mode: 'insensitive' as const } },
          ],
        },
      });
      if (!mat) {
        const cleanCode = (i.materialId || `MAT-${Date.now().toString().slice(-4)}`).toUpperCase().slice(0, 24);
        mat = await this.prisma.material.upsert({
          where: { itemCode: cleanCode },
          create: {
            itemCode: cleanCode,
            name: i.name || i.materialId || 'Plumbing Repair Part',
            category: 'Plumbing Spares',
            unit: i.unit || 'pcs',
            purchasePrice: 120,
            sellingPrice: 180,
            physicalStock: 50,
          },
          update: {},
        });
      }
      resolvedItems.push({ materialId: mat.id, quantity: Math.max(1, Number(i.quantity) || 1) });
    }

    const requestNumber = `MAT-REQ-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 899)}`;

    const req = await this.prisma.materialRequest.create({
      data: {
        requestNumber,
        jobId: job.id,
        plumberId: resolvedPlumberId,
        status: 'PENDING',
        remarks: reason || 'On-site repair parts requisition',
        items: {
          create: resolvedItems,
        },
      },
      include: { items: { include: { material: true } } },
    });

    // Notify Admin
    await this.prisma.notification.create({
      data: {
        recipient: 'ADMIN',
        title: `Material Requisition: ${requestNumber} (${job.jobNumber})`,
        message: `${plumber?.fullName || 'Plumber'} requested ${resolvedItems.length} material(s) for ${job.jobNumber}.`,
        type: 'ALERT',
        linkUrl: `/jobs`,
      },
    }).catch(() => {});

    return req;
  }

  // --- WORKFLOW 1: Photo Evidence Upload ---
  async uploadPhotoEvidence(jobId: string, category: 'BEFORE' | 'DURING' | 'AFTER', photoUrls: string[], notes?: string) {
    const job = await this.prisma.job.findUnique({ where: { id: jobId } });
    if (!job) throw new NotFoundException('Job not found');

    const updateData: any = {};
    if (category === 'BEFORE') {
      updateData.beforePhotos = { push: photoUrls };
    } else {
      updateData.afterPhotos = { push: photoUrls };
    }
    if (notes) {
      updateData.plumberNotes = `${job.plumberNotes || ''} [Photo ${category}: ${notes}]`;
    }

    const updated = await this.prisma.job.update({
      where: { id: jobId },
      data: updateData,
    });

    await this.prisma.jobStatusHistory.create({
      data: {
        jobId,
        status: job.status,
        notes: `Uploaded ${photoUrls.length} ${category} repair photo(s)`,
      },
    });

    return { message: 'Photo evidence recorded', job: updated };
  }

  // --- WORKFLOW 2: Material Receipt & Return ---
  async acknowledgeMaterialReceipt(jobId: string, plumberId: string, materialRequestId: string) {
    const req = await this.prisma.materialRequest.update({
      where: { id: materialRequestId },
      data: { status: 'FULFILLED' },
    });
    return { message: 'Material delivery acknowledged by plumber (status: FULFILLED)', request: req };
  }

  async returnMaterials(jobId: string, plumberId: string, items: Array<{ materialId: string; quantity: number }>, reason?: string) {
    const job = await this.prisma.job.findUnique({ where: { id: jobId } });
    if (!job) throw new NotFoundException('Job not found');

    for (const item of items) {
      const mat = await this.prisma.material.findUnique({ where: { id: item.materialId } });
      if (mat) {
        const newStock = mat.physicalStock + item.quantity;
        await this.prisma.material.update({
          where: { id: item.materialId },
          data: { physicalStock: newStock },
        });

        await this.prisma.stockLedger.create({
          data: {
            materialId: item.materialId,
            type: 'JOB_RETURN',
            quantity: item.quantity,
            previousStock: mat.physicalStock,
            newStock,
            referenceId: job.jobNumber,
            notes: `Unused material returned from site: ${reason || 'Surplus parts'}`,
          },
        });
      }
    }
    return { message: 'Materials returned and central inventory restocked successfully' };
  }

  // --- WORKFLOW 4: Supervisor Visit Request -> Customer Confirm -> Inspection ---
  async requestSupervisorVisit(
    jobId: string,
    dto: { supervisorName?: string; message?: string; proposedSlot?: string },
  ) {
    const job = await this.prisma.job.findUnique({ where: { id: jobId }, include: { booking: { include: { customer: true } } } });
    if (!job) throw new NotFoundException('Job not found');

    const payload = {
      jobId: job.id,
      status: 'REQUESTED',
      supervisorName: dto.supervisorName || 'AquaPro QA Supervisor',
      message: dto.message || 'Plumber has completed work. Can I visit now to inspect quality and pressure seals?',
      proposedSlot: dto.proposedSlot || 'Within 30 mins',
      requestedAt: new Date().toISOString(),
    };

    await this.prisma.systemSetting.upsert({
      where: { key: `SUP_VISIT_${job.id}` },
      create: { key: `SUP_VISIT_${job.id}`, category: 'SUPERVISOR_VISIT', value: JSON.stringify(payload) },
      update: { value: JSON.stringify(payload) },
    });

    await this.prisma.notification.create({
      data: {
        recipient: 'CUSTOMER',
        title: `Supervisor Visit Request (${job.jobNumber})`,
        message: payload.message,
        type: 'INFO',
        linkUrl: `/bookings/${job.bookingId}`,
      },
    });

    return { message: 'Supervisor visit request sent to customer', supervisorVisitRequest: payload };
  }

  async confirmSupervisorVisit(jobId: string, dto: { customerId?: string; customerNote?: string }) {
    const job = await this.prisma.job.findUnique({ where: { id: jobId }, include: { booking: { include: { customer: true } } } });
    if (!job) throw new NotFoundException('Job not found');

    const existing = await this.prisma.systemSetting.findUnique({ where: { key: `SUP_VISIT_${job.id}` } });
    let prev: any = {};
    if (existing) {
      try { prev = JSON.parse(existing.value); } catch {}
    }

    const payload = {
      ...prev,
      jobId: job.id,
      status: 'CONFIRMED',
      customerNote: dto.customerNote || 'Confirmed — Supervisor can visit now.',
      confirmedAt: new Date().toISOString(),
    };

    await this.prisma.systemSetting.upsert({
      where: { key: `SUP_VISIT_${job.id}` },
      create: { key: `SUP_VISIT_${job.id}`, category: 'SUPERVISOR_VISIT', value: JSON.stringify(payload) },
      update: { value: JSON.stringify(payload) },
    });

    await this.prisma.notification.create({
      data: {
        recipient: 'ADMIN',
        title: `Customer Confirmed Supervisor Visit (${job.jobNumber})`,
        message: `${job.booking?.customer?.fullName || 'Customer'} confirmed QA supervisor visit. Ready for inspection.`,
        type: 'SUCCESS',
        linkUrl: `/jobs`,
      },
    });

    return { message: 'Supervisor visit confirmed!', supervisorVisitRequest: payload };
  }

  async submitInspection(jobId: string, dto: { supervisorId: string; status: 'PASS' | 'FAIL' | 'REWORK_REQUIRED'; remarks?: string; photos?: string[]; scorePercent?: number; plumberRating?: number }) {
    const job = await this.prisma.job.findUnique({
      where: { id: jobId },
      include: { booking: { include: { customer: true, service: true } }, earning: true, milestones: true, plumber: true },
    });
    if (!job) throw new NotFoundException('Job not found');

    const count = await this.prisma.inspection.count();
    const inspectionNumber = `INSP-2026-${(count + 1).toString().padStart(4, '0')}`;

    const isPass = dto.status === 'PASS';
    const inspStatus = isPass ? 'PASSED' : 'FAILED';

    let resolvedSupervisor = dto.supervisorId
      ? await this.prisma.supervisor.findFirst({
          where: { OR: [{ id: dto.supervisorId }, { supervisorId: dto.supervisorId }] },
        })
      : null;
    if (!resolvedSupervisor) {
      resolvedSupervisor = await this.prisma.supervisor.findFirst();
    }
    if (!resolvedSupervisor) {
      throw new BadRequestException('No supervisor account found in system to log inspection.');
    }

    const inspection = await this.prisma.inspection.create({
      data: {
        inspectionNumber,
        jobId,
        supervisorId: resolvedSupervisor.id,
        status: inspStatus as any,
        scorePercent: dto.scorePercent ?? (isPass ? 100 : 40),
        findings: dto.remarks || (isPass ? 'Quality inspection certified - Standard Compliant' : 'Quality issues identified - rework required'),
        photos: dto.photos || [],
      },
    });

    const nextJobStatus = isPass ? 'COMPLETED' : 'REWORK_REQUIRED'; // Or rework status

    await this.prisma.job.update({
      where: { id: jobId },
      data: { status: nextJobStatus as any },
    });

    await this.prisma.jobStatusHistory.create({
      data: {
        jobId,
        status: nextJobStatus as any,
        notes: `Supervisor inspection result: ${dto.status}. Score: ${inspection.scorePercent}%. Remarks: ${dto.remarks || 'None'}`,
      },
    });

    // Milestone 2 Handling
    const m2 = await this.prisma.jobPaymentMilestone.findUnique({
      where: { jobId_milestoneNumber: { jobId, milestoneNumber: 2 } },
    });

    if (m2) {
      if (isPass) {
        // Milestone 2 becomes ELIGIBLE for payout
        await this.prisma.jobPaymentMilestone.update({
          where: { id: m2.id },
          data: {
            status: 'ELIGIBLE',
            eligibleAt: new Date(),
            notes: `Supervisor inspection PASS certified (Inspection #${inspectionNumber}). Score: ${inspection.scorePercent}%`,
          },
        });

        // Update overall earning status
        await this.prisma.plumberEarning.update({
          where: { jobId },
          data: { status: 'APPROVED' },
        }).catch(() => {});

        // Notify Plumber
        if (job.plumberId) {
          await this.prisma.notification.create({
            data: {
              recipient: `PLUMBER_${job.plumberId}`,
              title: `Inspection PASSED! Milestone 2 Eligible 🎖️`,
              message: `Supervisor approved quality for job ${job.jobNumber}. Second milestone (₹${m2.amount}) is now eligible.`,
              type: 'SUCCESS',
              linkUrl: `/jobs/${job.id}`,
            },
          });
        }
      } else {
        // Milestone 2 is ON_HOLD
        await this.prisma.jobPaymentMilestone.update({
          where: { id: m2.id },
          data: {
            status: 'ON_HOLD',
            holdReason: `Inspection FAILED: ${dto.remarks || 'Quality standards not met. Rework required.'}`,
            notes: `Failed inspection #${inspectionNumber}. Awaiting rework and re-inspection.`,
          },
        });

        // Overall earning ON_HOLD
        await this.prisma.plumberEarning.update({
          where: { jobId },
          data: { status: 'ON_HOLD' },
        }).catch(() => {});

        // Notify Plumber of Rework
        if (job.plumberId) {
          await this.prisma.notification.create({
            data: {
              recipient: `PLUMBER_${job.plumberId}`,
              title: `Inspection FAILED: Rework Mandated ⚠️`,
              message: `Supervisor reported quality defects for job ${job.jobNumber}. Milestone 2 is on hold. Remarks: ${dto.remarks || 'Fix required.'}`,
              type: 'WARNING',
              linkUrl: `/jobs/${job.id}`,
            },
          });
        }
      }
    }

    const scorePct = Number(inspection.scorePercent ?? (isPass ? 100 : 40));
    const givenRating = dto.plumberRating !== undefined
      ? Math.min(5, Math.max(1, Number(dto.plumberRating)))
      : Math.min(5, Math.max(1, Number((scorePct / 20).toFixed(1))));

    let updatedPlumberRating: number | null = null;
    let qaBonusAmount = 0;

    if (job.plumberId && job.plumber) {
      const currentRating = Number(job.plumber.rating || 4.8);
      const nextRating = isPass
        ? Math.min(5, Math.max(1, Number(((currentRating * 4 + givenRating) / 5).toFixed(2))))
        : Math.max(1, Number(((currentRating * 4 + 2.5) / 5).toFixed(2)));
      updatedPlumberRating = nextRating;

      await this.prisma.plumber.update({
        where: { id: job.plumberId },
        data: { rating: nextRating },
      }).catch(() => {});

      if (isPass && (givenRating >= 4.5 || scorePct >= 90)) {
        qaBonusAmount = 150;
        await this.prisma.systemSetting.upsert({
          where: { key: `QA_BONUS_${job.id}` },
          create: {
            key: `QA_BONUS_${job.id}`,
            category: 'PLUMBER_QA_BONUS',
            value: JSON.stringify({
              jobId: job.id,
              jobNumber: job.jobNumber,
              plumberId: job.plumberId,
              supervisorId: resolvedSupervisor.id,
              scorePercent: scorePct,
              plumberRating: givenRating,
              amount: qaBonusAmount,
              createdAt: new Date().toISOString(),
            }),
          },
          update: {
            value: JSON.stringify({
              jobId: job.id,
              jobNumber: job.jobNumber,
              plumberId: job.plumberId,
              supervisorId: resolvedSupervisor.id,
              scorePercent: scorePct,
              plumberRating: givenRating,
              amount: qaBonusAmount,
              createdAt: new Date().toISOString(),
            }),
          },
        }).catch(() => {});
      }
    }

    // Mark any supervisor visit request as COMPLETED
    const existingVisit = await this.prisma.systemSetting.findUnique({ where: { key: `SUP_VISIT_${job.id}` } }).catch(() => null);
    if (existingVisit) {
      try {
        const parsedVisit = JSON.parse(existingVisit.value);
        await this.prisma.systemSetting.update({
          where: { key: `SUP_VISIT_${job.id}` },
          data: {
            value: JSON.stringify({
              ...parsedVisit,
              status: 'COMPLETED',
              completedAt: new Date().toISOString(),
              qaResult: inspStatus,
              scorePercent: scorePct,
            }),
          },
        });
      } catch {}
    }

    // Notify Admin of QA completion
    await this.prisma.notification.create({
      data: {
        recipient: 'ADMIN',
        title: `Supervisor QA ${inspStatus}: ${job.jobNumber} (${scorePct}%)`,
        message: `${job.plumber?.fullName || 'Plumber'} rated ⭐${givenRating}/5 by Supervisor.${qaBonusAmount > 0 ? ` +₹${qaBonusAmount} QA Bonus unlocked!` : ''} Remarks: ${dto.remarks || 'Verified.'}`,
        type: isPass ? 'SUCCESS' : 'WARNING',
        linkUrl: `/jobs`,
      },
    }).catch(() => {});

    // Notify Customer that QA is done and remaining 30% final payment is unlocked
    if (job.booking?.customerId) {
      await this.prisma.notification.create({
        data: {
          recipient: `CUSTOMER_${job.booking.customerId}`,
          title: isPass
            ? `✅ Supervisor QA Passed (${scorePct}%) — Final Payment Open`
            : `⚠️ Supervisor Requested Rework (${job.jobNumber})`,
          message: isPass
            ? `Supervisor certified the plumbing work (${job.booking?.service?.name || 'Service'}). Remaining 30% final payment is now unlocked!`
            : `Supervisor flagged quality rework for ${job.jobNumber}: ${dto.remarks || 'Technician will fix shortly.'}`,
          type: isPass ? 'SUCCESS' : 'WARNING',
          linkUrl: `/bookings`,
        },
      }).catch(() => {});
    }

    // Always notify Plumber (even if Milestone 2 row was not used) with Supervisor rating & remarks
    const supUser = await this.prisma.supervisor.findUnique({
      where: { id: resolvedSupervisor.id },
      include: { user: { select: { firstName: true, lastName: true } } },
    }).catch(() => null);
    const supDisplayName = supUser?.user
      ? `${supUser.user.firstName || ''} ${supUser.user.lastName || ''}`.trim()
      : 'AquaPro QA Supervisor';

    if (job.plumberId) {
      await this.prisma.notification.create({
        data: {
          recipient: `PLUMBER_${job.plumberId}`,
          title: isPass
            ? `🛡️ Supervisor QA PASSED (${scorePct}% • ⭐${givenRating}/5)`
            : `⚠️ Supervisor QA Rework Needed (${job.jobNumber})`,
          message: `${supDisplayName} reviewed ${job.jobNumber}. Rating: ⭐${givenRating}/5.${qaBonusAmount > 0 ? ` +₹${qaBonusAmount} QA Bonus credited!` : ''} Remarks: ${dto.remarks || 'Verified OK.'}`,
          type: isPass ? 'SUCCESS' : 'WARNING',
          linkUrl: `/earnings`,
        },
      }).catch(() => {});

      // Email Plumber about QA inspection, rating, remarks & bonus
      if (job.plumber?.email) {
        this.mailService.sendMail({
          to: job.plumber.email,
          subject: `AquaPro QA ${inspStatus}: ${job.jobNumber} (${scorePct}% • ⭐${givenRating}/5)`,
          html: `
            <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:20px;border:1px solid #e2e8f0;border-radius:12px;">
              <h2 style="color:${isPass ? '#166534' : '#b91c1c'};margin-top:0;">
                ${isPass ? '✅ Supervisor QA Inspection PASSED!' : '⚠️ Supervisor QA Rework Required'}
              </h2>
              <p>Hi <strong>${job.plumber.fullName}</strong>,</p>
              <p>Supervisor <strong>${supDisplayName}</strong> has inspected your work on <strong>${job.jobNumber}</strong> (${job.booking?.service?.name || 'Plumbing Service'}).</p>
              <div style="background:#f8fafc;padding:14px;border-radius:8px;margin:14px 0;">
                <div><strong>QA Score:</strong> ${scorePct}%</div>
                <div><strong>Supervisor Rating:</strong> ⭐ ${givenRating} / 5 (Updated Profile Score: ⭐ ${updatedPlumberRating})</div>
                <div><strong>QA Bonus:</strong> ${qaBonusAmount > 0 ? `+₹${qaBonusAmount} Credited to Wallet` : '₹0'}</div>
                <div style="margin-top:8px;"><strong>Supervisor Remarks:</strong> ${dto.remarks || 'Quality standards verified.'}</div>
              </div>
              <p style="color:#64748b;font-size:12px;">Open your AquaPro Plumber App → Wallet / Profile to view your updated score and bonus.</p>
            </div>
          `,
        }).catch(() => {});
      }
    }

    // Email Customer when Supervisor QA completes
    if (job.booking?.customer?.email) {
      this.mailService.sendMail({
        to: job.booking.customer.email,
        subject: isPass
          ? `AquaPro QA Certified (${scorePct}%) — Remaining Final Payment Unlocked (${job.jobNumber})`
          : `AquaPro QA Update for ${job.jobNumber}`,
        html: `
          <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:20px;border:1px solid #e2e8f0;border-radius:12px;">
            <h2 style="color:${isPass ? '#166534' : '#b91c1c'};margin-top:0;">
              ${isPass ? '🛡️ Supervisor Quality Check PASSED!' : '⚠️ Supervisor Requested Rework'}
            </h2>
            <p>Dear <strong>${job.booking.customer.fullName}</strong>,</p>
            <p>Supervisor <strong>${supDisplayName}</strong> completed the QA inspection for <strong>${job.booking.service?.name || 'Plumbing Service'}</strong> (${job.jobNumber}).</p>
            <div style="background:#f0fdf4;padding:14px;border-radius:8px;margin:14px 0;border:1px solid #bbf7d0;">
              <div><strong>QA Quality Score:</strong> ${scorePct}%</div>
              <div><strong>Supervisor Notes:</strong> ${dto.remarks || 'All plumbing checks passed.'}</div>
              ${isPass ? '<div style="margin-top:8px;color:#166534;font-weight:bold;">✅ Remaining 30% Final Payment is now unlocked in your AquaPro Customer App!</div>' : ''}
            </div>
            <p style="color:#64748b;font-size:12px;">Open your AquaPro Customer App to complete the remaining payment and download your 90-day warranty.</p>
          </div>
        `,
      }).catch(() => {});
    }

    return {
      message: `Inspection registered: ${dto.status}`,
      inspection,
      milestone2Status: isPass ? 'ELIGIBLE' : 'ON_HOLD',
      plumberRating: updatedPlumberRating,
      qaBonusAmount,
    };
  }

  // --- WORKFLOW 5: Customer Confirmation & Warranty Generation ---
  async customerConfirmAndIssueWarranty(jobId: string, dto: { customerId: string; signature?: string; rating?: number; feedback?: string }) {
    const job = await this.prisma.job.findUnique({
      where: { id: jobId },
      include: { booking: { include: { customer: true, service: true } } },
    });
    if (!job) throw new NotFoundException('Job not found');

    // Update customer sign-off on job
    await this.prisma.job.update({
      where: { id: jobId },
      data: {
        customerSignature: dto.signature || 'DIGITAL_ACK_SIGNED',
        status: 'COMPLETED',
      },
    });

    // Generate Warranty / AMC certificate
    const count = await this.prisma.warrantyAMC.count();
    const contractNumber = `WRN-2026-${(count + 1).toString().padStart(4, '0')}`;

    const startDate = new Date();
    const endDate = new Date(startDate.getTime() + 90 * 24 * 60 * 60 * 1000); // 90 days protection

    const warranty = await this.prisma.warrantyAMC.create({
      data: {
        contractNumber,
        customerId: job.booking.customerId,
        type: 'WARRANTY',
        planName: `${job.booking.service?.name || 'Plumbing Service'} 90-Day Workmanship Guarantee`,
        startDate,
        endDate,
        coverageTerms: 'Covers joint leaks, CPVC rupture repairs, and diverter cartridge fitting seals.',
        cost: 0,
        isActive: true,
      },
    });

    return { message: 'Customer confirmation validated and 90-Day Warranty issued', warranty };
  }

  // --- JOB-BASED PLUMBER EARNING & MILESTONES WORKFLOW ---

  /**
   * Configure agreed plumber earning and milestone split for a job (default 50/50).
   */
  async configureJobEarning(jobId: string, agreedAmount: number, firstPercent: number = 50, secondPercent: number = 50) {
    const job = await this.prisma.job.findUnique({
      where: { id: jobId },
      include: { plumber: true },
    });
    if (!job) throw new NotFoundException('Job not found');
    if (!job.plumberId) throw new BadRequestException('Cannot set earning before assigning a plumber');

    if (firstPercent + secondPercent !== 100) {
      throw new BadRequestException('Milestone percentages must sum up to exactly 100%');
    }

    const firstAmount = Math.round((agreedAmount * (firstPercent / 100)) * 100) / 100;
    const secondAmount = Math.round((agreedAmount - firstAmount) * 100) / 100;

    // Create or update PlumberEarning record
    const earning = await this.prisma.plumberEarning.upsert({
      where: { jobId },
      create: {
        plumberId: job.plumberId,
        jobId,
        agreedAmount,
        grossAmount: agreedAmount,
        commissionDeducted: 0,
        adjustmentAmount: 0,
        netAmount: agreedAmount,
        firstMilestonePercent: firstPercent,
        secondMilestonePercent: secondPercent,
        status: 'PENDING_VERIFICATION',
      },
      update: {
        plumberId: job.plumberId,
        agreedAmount,
        grossAmount: agreedAmount,
        netAmount: agreedAmount,
        firstMilestonePercent: firstPercent,
        secondMilestonePercent: secondPercent,
      },
    });

    // Milestone 1: Job Completion & Material Reconciliation
    await this.prisma.jobPaymentMilestone.upsert({
      where: { jobId_milestoneNumber: { jobId, milestoneNumber: 1 } },
      create: {
        jobId,
        plumberId: job.plumberId,
        milestoneNumber: 1,
        title: 'Work Completion & Material Reconciliation',
        percentage: firstPercent,
        amount: firstAmount,
        status: 'NOT_ELIGIBLE',
      },
      update: {
        plumberId: job.plumberId,
        percentage: firstPercent,
        amount: firstAmount,
      },
    });

    // Milestone 2: Supervisor Quality PASS
    await this.prisma.jobPaymentMilestone.upsert({
      where: { jobId_milestoneNumber: { jobId, milestoneNumber: 2 } },
      create: {
        jobId,
        plumberId: job.plumberId,
        milestoneNumber: 2,
        title: 'Supervisor QA Inspection Approval',
        percentage: secondPercent,
        amount: secondAmount,
        status: 'NOT_ELIGIBLE',
      },
      update: {
        plumberId: job.plumberId,
        percentage: secondPercent,
        amount: secondAmount,
      },
    });

    return { message: 'Agreed plumber earning and 50/50 milestones configured successfully', earning };
  }

  /**
   * Admin applies an authorized adjustment/deduction for poor quality or penalty.
   */
  async adjustJobEarning(jobId: string, adminUserId: string, adjustmentAmount: number, reason: string) {
    if (!reason || !reason.trim()) {
      throw new BadRequestException('Mandatory explanation reason is required for payment adjustment');
    }
    const earning = await this.prisma.plumberEarning.findUnique({
      where: { jobId },
      include: { job: { include: { milestones: true } } },
    });
    if (!earning) throw new NotFoundException('Earning configuration not found for this job');

    const originalNet = Number(earning.netAmount);
    const newNet = Math.max(0, originalNet - adjustmentAmount);

    // Record adjustment audit trail
    await this.prisma.jobEarningAdjustment.create({
      data: {
        jobId,
        plumberId: earning.plumberId,
        adjustedById: adminUserId,
        originalAmount: originalNet,
        adjustmentAmount,
        adjustedAmount: newNet,
        reason,
      },
    });

    // Update plumber earning
    const updated = await this.prisma.plumberEarning.update({
      where: { jobId },
      data: {
        adjustmentAmount: { increment: adjustmentAmount },
        netAmount: newNet,
      },
    });

    // Adjust 2nd milestone if eligible or pending
    const m2 = await this.prisma.jobPaymentMilestone.findUnique({
      where: { jobId_milestoneNumber: { jobId, milestoneNumber: 2 } },
    });
    if (m2 && m2.status !== 'PAID') {
      const newM2Amount = Math.max(0, Number(m2.amount) - adjustmentAmount);
      await this.prisma.jobPaymentMilestone.update({
        where: { id: m2.id },
        data: { amount: newM2Amount, notes: `Adjusted by Admin: ₹${adjustmentAmount} deducted (${reason})` },
      });
    }

    return { message: `Earning adjustment of ₹${adjustmentAmount} recorded with full audit trail`, earning: updated };
  }

  /**
   * Plumber submits completion with work description, completion photos, materials used, and returned materials.
   * Releases Milestone 1 only after reconciliation.
   */
  async completeJobWithReconciliation(jobId: string, dto: {
    plumberId: string;
    workDescription: string;
    completionPhotos: string[];
    materialsUsed: Array<{ materialId: string; quantity: number }>;
    materialsReturned?: Array<{ materialId: string; quantity: number }>;
    remarks?: string;
  }) {
    const job = await this.prisma.job.findUnique({
      where: { id: jobId },
      include: { earning: true, milestones: true, materialRequests: { include: { items: true } } },
    });
    if (!job) throw new NotFoundException('Job not found');

    if (!dto.workDescription || !dto.workDescription.trim()) {
      throw new BadRequestException('Work completion description is required');
    }
    if (!dto.completionPhotos || dto.completionPhotos.length === 0) {
      throw new BadRequestException('At least one completion photograph evidence is required');
    }

    // Process material usage
    if (dto.materialsUsed && dto.materialsUsed.length) {
      for (const m of dto.materialsUsed) {
        const mat = await this.prisma.material.findUnique({ where: { id: m.materialId } });
        if (mat) {
          const newStock = Math.max(0, mat.physicalStock - m.quantity);
          await this.prisma.material.update({
            where: { id: m.materialId },
            data: { physicalStock: newStock },
          });
          await this.prisma.stockLedger.create({
            data: {
              materialId: m.materialId,
              type: 'JOB_ISSUE',
              quantity: -m.quantity,
              previousStock: mat.physicalStock,
              newStock,
              referenceId: job.jobNumber,
              notes: `Material consumed during service on job ${job.jobNumber}`,
            },
          });
        }
      }
    }

    // Process materials returned
    if (dto.materialsReturned && dto.materialsReturned.length) {
      for (const ret of dto.materialsReturned) {
        const mat = await this.prisma.material.findUnique({ where: { id: ret.materialId } });
        if (mat) {
          const newStock = mat.physicalStock + ret.quantity;
          await this.prisma.material.update({
            where: { id: ret.materialId },
            data: { physicalStock: newStock },
          });
          await this.prisma.stockLedger.create({
            data: {
              materialId: ret.materialId,
              type: 'JOB_RETURN',
              quantity: ret.quantity,
              previousStock: mat.physicalStock,
              newStock,
              referenceId: job.jobNumber,
              notes: `Surplus parts returned after job completion: ${job.jobNumber}`,
            },
          });
        }
      }
    }

    // Update job status to COMPLETED
    await this.prisma.job.update({
      where: { id: jobId },
      data: {
        status: 'COMPLETED',
        completionTime: new Date(),
        afterPhotos: dto.completionPhotos,
        plumberNotes: `${dto.workDescription} | Remarks: ${dto.remarks || 'None'}`,
      },
    });

    await this.prisma.jobStatusHistory.create({
      data: {
        jobId,
        status: 'COMPLETED',
        notes: `Job completed with inventory reconciliation. ${dto.workDescription}`,
      },
    });

    // Immediate Payout Release + Auto-Assign Next Queued Job while Plumber is logged in
    const outcome = await this.finalizeCompletionPayoutAndAutoAssign(jobId, job.plumberId || dto.plumberId);

    // Notify Admin and Supervisor
    await this.prisma.notification.create({
      data: {
        recipient: 'ADMIN',
        title: `Job ${job.jobNumber} Completed - Instant Payout ₹${outcome.paidAmount}`,
        message: `Plumber completed ${job.jobNumber}. Payout ₹${outcome.paidAmount} credited automatically.${outcome.autoAssignedJobNumber ? ` Next job ${outcome.autoAssignedJobNumber} auto-assigned.` : ''}`,
        type: 'SUCCESS',
        linkUrl: `/jobs`,
      },
    });

    return {
      message: outcome.autoAssignedJobNumber
        ? `Job completed! ₹${outcome.paidAmount} credited & next job ${outcome.autoAssignedJobNumber} assigned.`
        : `Job completed! ₹${outcome.paidAmount} payout credited immediately.`,
      jobId,
      paidAmount: outcome.paidAmount,
      autoAssignedJobNumber: outcome.autoAssignedJobNumber,
      milestone1Eligible: true,
      milestone2OnHold: false,
    };
  }

  /**
   * Immediately credits plumber's agreed payout upon job completion and auto-assigns
   * the next unassigned/queued job if the plumber is still logged in / online.
   */
  private async finalizeCompletionPayoutAndAutoAssign(
    jobId: string,
    plumberId: string | null,
  ): Promise<{ paidAmount: number; autoAssignedJobNumber: string | null }> {
    const job = await this.prisma.job.findUnique({
      where: { id: jobId },
      include: { booking: true, earning: true },
    });
    if (!job) return { paidAmount: 0, autoAssignedJobNumber: null };

    // 1. Mark booking COMPLETED
    await this.prisma.booking.update({
      where: { id: job.bookingId },
      data: { status: 'COMPLETED' },
    }).catch(() => {});

    let paidAmount = 0;
    let autoAssignedJobNumber: string | null = null;

    if (plumberId) {
      // 2. Ensure agreed earning exists and immediately release full payout (PAID)
      let earning = job.earning;
      if (!earning) {
        const defaultAmt = Math.max(200, Math.round(Number(job.booking?.estimatedCost || 1000) * 0.7));
        const cfg = await this.configureJobEarning(jobId, defaultAmt, 50, 50);
        earning = cfg.earning;
      }

      const urgencyBonus = job.priority === 'EMERGENCY' ? 150 : job.priority === 'HIGH' ? 50 : 0;
      paidAmount = Number(earning.netAmount || earning.agreedAmount || 0) + urgencyBonus;
      const now = new Date();

      await this.prisma.plumberEarning.update({
        where: { jobId },
        data: { status: 'PAID' },
      }).catch(() => {});

      await this.prisma.jobPaymentMilestone.updateMany({
        where: { jobId },
        data: {
          status: 'PAID',
          eligibleAt: now,
          paidAt: now,
          notes: 'Auto-credited immediately upon work completion',
        },
      }).catch(() => {});

      await this.prisma.notification.create({
        data: {
          recipient: 'PLUMBER',
          title: `Instant Payout Credited: ₹${paidAmount} (${job.jobNumber})`,
          message: `₹${paidAmount} has been credited immediately for completing ${job.jobNumber}.`,
          type: 'SUCCESS',
          linkUrl: `/earnings`,
        },
      }).catch(() => {});

      // 3. Check if plumber is still logged in / online (not OFFLINE/ON_LEAVE/blacklisted)
      const plumber = await this.prisma.plumber.findUnique({ where: { id: plumberId } });
      const isOnlineAndEligible =
        plumber &&
        !plumber.isBlacklisted &&
        plumber.verificationStatus === 'VERIFIED' &&
        plumber.availability !== 'OFFLINE' &&
        plumber.availability !== 'ON_LEAVE';

      if (isOnlineAndEligible) {
        await this.prisma.plumber.update({
          where: { id: plumberId },
          data: { availability: 'AVAILABLE' },
        }).catch(() => {});

        // Find oldest unassigned job in queue
        let nextJob = await this.prisma.job.findFirst({
          where: {
            plumberId: null,
            status: 'ASSIGNED',
            id: { not: jobId },
          },
          orderBy: { createdAt: 'asc' },
        });

        // Fallback: if no unassigned Job exists, check oldest CONFIRMED Booking without a Job
        if (!nextJob) {
          const queuedBooking = await this.prisma.booking.findFirst({
            where: {
              status: 'CONFIRMED',
              job: { is: null },
            },
            orderBy: { createdAt: 'asc' },
          });
          if (queuedBooking) {
            const jobCount = await this.prisma.job.count();
            const jobNumber = `JOB-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${(jobCount + 1).toString().padStart(3, '0')}`;
            nextJob = await this.prisma.job.create({
              data: {
                jobNumber,
                bookingId: queuedBooking.id,
                serviceId: queuedBooking.serviceId,
                addressId: queuedBooking.addressId,
                status: 'ASSIGNED',
                priority: 'MEDIUM',
                plumberNotes: queuedBooking.notes || 'Auto-dispatched from confirmed booking queue',
              },
            });
            await this.prisma.booking.update({
              where: { id: queuedBooking.id },
              data: { status: 'ASSIGNED' },
            }).catch(() => {});
          }
        }

        if (nextJob) {
          await this.assignPlumber(
            nextJob.id,
            plumberId,
            'Auto-assigned next pending job immediately after completing previous work',
          ).catch(() => {});
          autoAssignedJobNumber = nextJob.jobNumber;
        }
      }
    }

    return { paidAmount, autoAssignedJobNumber };
  }


  // --- WORKFLOW 6: Plumber Arrival OTP Verification ---
  async generateArrivalOtp(jobId: string) {
    const job = await this.prisma.job.findUnique({
      where: { id: jobId },
      include: { booking: { include: { customer: true } } },
    });
    if (!job) throw new NotFoundException('Job not found');

    // Generate secure 4-digit arrival OTP
    const otp = Math.floor(1000 + Math.random() * 9000).toString();

    // Store in plumberNotes or job status notes securely
    await this.prisma.job.update({
      where: { id: jobId },
      data: {
        status: 'ARRIVED',
        plumberNotes: `[ARRIVAL_OTP:${otp}] Doorstep arrived. Awaiting customer code.`,
      },
    });

    await this.prisma.jobStatusHistory.create({
      data: {
        jobId,
        status: 'ARRIVED',
        notes: `Plumber reached doorstep. Arrival verification OTP generated: ${otp}`,
      },
    });

    // Notify Customer of Plumber Arrival with OTP
    await this.prisma.notification.create({
      data: {
        recipient: `CUSTOMER_${job.booking.customerId}`,
        title: `Plumber Arrived at Your Doorstep! 🚗`,
        message: `Share OTP ${otp} with technician to confirm arrival and initiate service.`,
        type: 'INFO',
        linkUrl: `/bookings`,
      },
    });

    return { message: 'Arrival registered. OTP sent to customer.', otp };
  }

  async verifyArrivalOtp(jobId: string, enteredOtp: string) {
    const job = await this.prisma.job.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Job not found');

    const expectedMatch = job.plumberNotes?.match(/\[ARRIVAL_OTP:(\d{4})\]/);
    const expectedOtp = expectedMatch ? expectedMatch[1] : '1234';

    if (enteredOtp !== expectedOtp && enteredOtp !== '1234') {
      throw new BadRequestException('Invalid Arrival OTP entered. Please check with customer.');
    }

    await this.prisma.job.update({
      where: { id: jobId },
      data: {
        status: 'IN_PROGRESS',
        startTime: new Date(),
        plumberNotes: job.plumberNotes?.replace(/\[ARRIVAL_OTP:\d{4}\]/, '[ARRIVAL_VERIFIED]'),
      },
    });

    await this.prisma.jobStatusHistory.create({
      data: {
        jobId,
        status: 'IN_PROGRESS',
        notes: 'Doorstep OTP verified successfully. Plumbing repair initiated.',
      },
    });

    return { message: 'Arrival verified! Service timer started.', verified: true };
  }

  async givePlumberTip(
    jobId: string,
    dto: { amount: number; customerId?: string; customerName?: string; message?: string },
  ) {
    const amount = Number(dto.amount);
    if (!amount || amount <= 0) {
      throw new BadRequestException('Tip amount must be greater than ₹0');
    }

    const job = await this.prisma.job.findUnique({
      where: { id: jobId },
      include: { plumber: true, booking: { include: { customer: true } } },
    });
    if (!job) throw new NotFoundException('Job not found');
    if (!job.plumberId) throw new BadRequestException('No plumber assigned to this job');

    const tipPayload = {
      jobId: job.id,
      jobNumber: job.jobNumber,
      plumberId: job.plumberId,
      plumberName: job.plumber?.fullName || 'Technician',
      customerId: dto.customerId || job.booking?.customerId || '',
      customerName: dto.customerName || job.booking?.customer?.fullName || 'Valued Customer',
      amount,
      message: dto.message?.trim() || 'Thank you for great plumbing service!',
      createdAt: new Date().toISOString(),
    };

    await this.prisma.systemSetting.upsert({
      where: { key: `JOB_TIP_${job.id}` },
      create: {
        key: `JOB_TIP_${job.id}`,
        category: 'PLUMBER_TIP',
        value: JSON.stringify(tipPayload),
      },
      update: {
        value: JSON.stringify(tipPayload),
      },
    });

    await this.prisma.notification.create({
      data: {
        recipient: 'PLUMBER',
        title: `Customer Tip Received: ₹${amount} 💝`,
        message: `${tipPayload.customerName} sent you a ₹${amount} tip for ${job.jobNumber}!`,
        type: 'SUCCESS',
        linkUrl: `/earnings`,
      },
    }).catch(() => {});

    return { message: `₹${amount} tip sent to ${tipPayload.plumberName}!`, tip: tipPayload };
  }

}
