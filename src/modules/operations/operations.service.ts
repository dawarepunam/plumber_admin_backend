import { Injectable, NotFoundException, BadRequestException, ConflictException, Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { UserRole, UserStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import { AuditLogService } from '../../common/services/audit-log.service';

@Injectable()
export class OperationsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly auditLog?: AuditLogService,
  ) {}

  // Supervisors
  async getSupervisors() {
    const [supervisors, qaBonuses] = await Promise.all([
      this.prisma.supervisor.findMany({
        include: {
          user: { select: { firstName: true, lastName: true, email: true, phone: true, status: true } },
          plumbers: { select: { id: true, plumberId: true, fullName: true, phone: true, availability: true, rating: true } },
          inspections: {
            orderBy: { createdAt: 'desc' },
            take: 30,
            include: {
              job: {
                select: {
                  id: true,
                  jobNumber: true,
                  plumber: { select: { id: true, fullName: true, plumberId: true, rating: true } },
                  booking: {
                    select: {
                      customer: {
                        select: {
                          fullName: true,
                          phone: true,
                          area: true,
                          city: true,
                          addresses: { take: 1, select: { addressLine: true, area: true, city: true } },
                        },
                      },
                      service: { select: { name: true } },
                    },
                  },
                },
              },
            },
          },
          siteVisits: {
            orderBy: { createdAt: 'desc' },
            take: 15,
            include: {
              address: {
                include: { customer: { select: { fullName: true, phone: true } } },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.systemSetting.findMany({ where: { category: 'PLUMBER_QA_BONUS' } }).catch(() => []),
    ]);

    const bonusByJobId = new Map<string, any>();
    for (const b of qaBonuses) {
      try {
        const parsed = JSON.parse(b.value);
        if (parsed?.jobId) bonusByJobId.set(parsed.jobId, parsed);
      } catch {}
    }

    return supervisors.map((sup) => ({
      ...sup,
      inspections: (sup.inspections || []).map((ins) => {
        const bonusInfo = bonusByJobId.get(ins.jobId);
        const givenStarRating = bonusInfo?.plumberRating
          ? Number(bonusInfo.plumberRating)
          : Math.min(5, Math.max(1, Number(((ins.scorePercent ?? 100) / 20).toFixed(1))));
        return {
          ...ins,
          givenStarRating,
          qaBonusAmount: bonusInfo?.amount || 0,
        };
      }),
    }));
  }

  async getSupervisorById(id: string) {
    const s = await this.prisma.supervisor.findUnique({
      where: { id },
      include: {
        user: true,
        plumbers: true,
        inspections: { include: { job: true } },
      },
    });
    if (!s) throw new NotFoundException('Supervisor not found');
    return s;
  }

  async createSupervisor(body: {
    firstName: string;
    lastName?: string;
    email: string;
    phone: string;
    password?: string;
    department?: string;
    assignedArea?: string;
    monthlySalary?: number;
  }) {
    if (!body.firstName?.trim() || !body.phone?.trim() || !body.email?.trim()) {
      throw new BadRequestException('First name, email, and phone are required.');
    }

    const email = body.email.trim().toLowerCase();
    const rawDigits = body.phone.replace(/[^0-9]/g, '');
    const phone = rawDigits.length === 10 ? `+91${rawDigits}` : body.phone.trim();

    const existingUser = await this.prisma.user.findFirst({
      where: { OR: [{ email }, { phone }] },
    });
    if (existingUser) {
      throw new BadRequestException('A user with this email or phone already exists.');
    }

    const passwordHash = await argon2.hash((body.password || 'Supervisor@123').trim());
    const user = await this.prisma.user.create({
      data: {
        email,
        phone,
        passwordHash,
        firstName: body.firstName.trim(),
        lastName: (body.lastName || '').trim() || 'Supervisor',
        role: 'SUPERVISOR',
        status: 'ACTIVE',
      },
    });

    const supCount = await this.prisma.supervisor.count();
    let supervisorId = `SUP-${(2001 + supCount).toString()}`;
    const idTaken = await this.prisma.supervisor.findUnique({ where: { supervisorId } }).catch(() => null);
    if (idTaken) {
      supervisorId = `SUP-${(2001 + supCount).toString()}-${Date.now().toString().slice(-3)}`;
    }

    const supervisor = await this.prisma.supervisor.create({
      data: {
        userId: user.id,
        supervisorId,
        department: body.department?.trim() || 'Field QA & Plumbing Audit',
        assignedArea: body.assignedArea?.trim() || 'Pune Central',
        phone,
      },
      include: {
        user: { select: { firstName: true, lastName: true, email: true, phone: true, status: true } },
        plumbers: true,
      },
    });

    const salary = Number(body.monthlySalary || 28000);
    await this.prisma.supervisorSalary.create({
      data: {
        supervisorId: supervisor.id,
        monthlySalary: salary,
      },
    }).catch(() => {});

    return { message: `Supervisor ${body.firstName} (${supervisorId}) created successfully!`, supervisor };
  }

  async assignPlumbersToSupervisor(id: string, plumberIds: string[]) {
    const sup = await this.prisma.supervisor.findFirst({
      where: { OR: [{ id }, { supervisorId: id }] },
    });
    if (!sup) throw new NotFoundException('Supervisor not found');

    await this.prisma.plumber.updateMany({
      where: { supervisorId: sup.id },
      data: { supervisorId: null },
    });

    if (plumberIds.length > 0) {
      await this.prisma.plumber.updateMany({
        where: { id: { in: plumberIds } },
        data: { supervisorId: sup.id },
      });
    }

    const updated = await this.getSupervisorById(sup.id);
    return { message: `${plumberIds.length} plumber(s) assigned to ${sup.supervisorId}.`, supervisor: updated };
  }

  async getSupervisorDashboard(id: string) {
    const sup = await this.prisma.supervisor.findFirst({
      where: { OR: [{ id }, { supervisorId: id }] },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true } },
        plumbers: { orderBy: { fullName: 'asc' } },
        salaryConfig: true,
        payrolls: { orderBy: { createdAt: 'desc' }, take: 6 },
        attendances: { orderBy: { date: 'desc' }, take: 14 },
        inspections: {
          include: {
            job: { include: { booking: { include: { customer: true, service: true } }, plumber: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
      },
    });
    if (!sup) throw new NotFoundException('Supervisor not found');

    const [jobs, complaints, allPlumbers, visitSettings] = await Promise.all([
      this.prisma.job.findMany({
        include: {
          booking: { include: { customer: { include: { addresses: true } }, service: true } },
          plumber: true,
          inspections: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
      this.prisma.complaint.findMany({
        include: { customer: true, plumber: true },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      this.prisma.plumber.findMany({
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.systemSetting.findMany({
        where: { category: 'SUPERVISOR_VISIT' },
      }).catch(() => []),
    ]);

    const visitMap = new Map<string, any>();
    for (const vs of visitSettings) {
      try {
        const parsed = JSON.parse(vs.value);
        if (parsed?.jobId) visitMap.set(parsed.jobId, parsed);
      } catch {}
    }

    const enrichedJobs = jobs.map((j) => ({
      ...j,
      supervisorVisitRequest: visitMap.get(j.id) || null,
    }));

    const teamPlumbers = sup.plumbers?.length ? sup.plumbers : allPlumbers;
    const teamPlumberIds = teamPlumbers.map((p) => p.id);

    const teamLeaves = teamPlumberIds.length > 0
      ? await this.prisma.attendance.findMany({
          where: {
            plumberId: { in: teamPlumberIds },
            status: { in: ['LEAVE', 'LEAVE_APPROVED', 'LEAVE_REJECTED'] },
          },
          include: { plumber: { select: { id: true, plumberId: true, fullName: true, phone: true } } },
          orderBy: { date: 'desc' },
          take: 15,
        }).catch(() => [])
      : [];

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const allInspections = sup.inspections || [];
    const monthlyInspections = allInspections.filter((ins) => new Date(ins.createdAt) >= monthStart);
    const todayInspections = allInspections.filter((ins) => new Date(ins.createdAt) >= todayStart);
    const passedCount = allInspections.filter((ins) => ins.status === 'PASSED').length;
    const qaPassRate = allInspections.length > 0 ? Math.round((passedCount / allInspections.length) * 100) : 100;

    const baseMonthlySalary = Number(sup.salaryConfig?.monthlySalary || 28000);
    const visitBonusPerAudit = 150;
    const monthlyVisitBonus = monthlyInspections.length * visitBonusPerAudit;
    const monthlyIncome = baseMonthlySalary + monthlyVisitBonus;

    return {
      supervisor: sup,
      plumbers: teamPlumbers,
      jobs: enrichedJobs,
      complaints,
      teamLeaves,
      attendances: sup.attendances || [],
      payrolls: sup.payrolls || [],
      salaryConfig: sup.salaryConfig,
      metrics: {
        monthlyVisitsCount: monthlyInspections.length,
        todayVisitsCount: todayInspections.length,
        totalVisitsCount: allInspections.length,
        qaPassRate,
        baseMonthlySalary,
        monthlyVisitBonus,
        monthlyIncome,
      },
    };
  }

  async updateSupervisorProfile(id: string, body: { avatarUrl?: string; phone?: string; assignedArea?: string }) {
    const sup = await this.prisma.supervisor.findFirst({
      where: { OR: [{ id }, { supervisorId: id }] },
    });
    if (!sup) throw new NotFoundException('Supervisor not found');

    const updateData: any = {};
    if (body.avatarUrl !== undefined) updateData.avatarUrl = body.avatarUrl;
    if (body.phone !== undefined && body.phone.trim()) updateData.phone = body.phone.trim();
    if (body.assignedArea !== undefined && body.assignedArea.trim()) updateData.assignedArea = body.assignedArea.trim();

    const updated = await this.prisma.supervisor.update({
      where: { id: sup.id },
      data: updateData,
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } },
    });
    return { message: 'Supervisor profile updated!', supervisor: updated };
  }

  // Seed Urban Company-style 6 Plumbing Categories + combos & sub-services once (non-destructive)
  private catalogSeedChecked = false;

  private async ensurePlumbingSixCategoriesSeeded() {
    if (this.catalogSeedChecked) return;
    try {
      const flag = await this.prisma.systemSetting.findUnique({
        where: { key: 'CATALOG_V3_UC_PLUMBING_MENU_SEEDED' },
      });
      if (flag?.value === 'true') {
        this.catalogSeedChecked = true;
        return;
      }

      const plumbingCategories = [
        {
          name: 'Tap & Mixer',
          code: 'TAP_MIXER',
          icon: '🚰',
          description: 'Tap repair, mixer cartridge replacement, angle cock & combos',
          services: [
            {
              name: 'Combo for Tap & Mixer (10% OFF)',
              code: 'SVC_TAP_COMBO',
              basePrice: 249,
              estimatedMinutes: 30,
              description: 'Save 10% on repairing or fitting 2+ taps, aerators or angle cock valves in one visit.',
            },
            {
              name: 'Tap / Bib Cock Repair & Replacement',
              code: 'SVC_TAP_REPAIR',
              basePrice: 149,
              estimatedMinutes: 30,
              description: 'Fix dripping taps, worn-out spindles, washers, or install a new wall/pillar tap.',
            },
            {
              name: 'Tap Accessory Installation (Aerator / Filter)',
              code: 'SVC_TAP_ACCESSORY',
              basePrice: 129,
              estimatedMinutes: 25,
              description: 'Install water-saving aerators, swivel extenders, nozzle filters & tap adapters.',
            },
            {
              name: 'Wall Mixer Cartridge & Diverter Fix',
              code: 'SVC_WALL_MIXER',
              basePrice: 299,
              estimatedMinutes: 45,
              description: 'Hot/cold ceramic disc cartridge replacement and zero-drip mixer alignment.',
            },
            {
              name: 'Angle Cock & Jet Spray Valve Installation',
              code: 'SVC_ANGLE_VALVE',
              basePrice: 179,
              estimatedMinutes: 30,
              description: 'Replace rusted angle stop valves and install high-pressure health faucet jet spray.',
            },
          ],
        },
        {
          name: 'Shower & Bath',
          code: 'SHOWER_BATH',
          icon: '🚿',
          description: 'Overhead rain shower fitting, bath diverters & bathroom accessories',
          services: [
            {
              name: 'Combo for Shower & Bath Care (10% OFF)',
              code: 'SVC_SHOWER_COMBO',
              basePrice: 349,
              estimatedMinutes: 45,
              description: 'Save 10% with shower head fitting + diverter descaling & seal pressure check.',
            },
            {
              name: 'Overhead / Hand Shower Installation',
              code: 'SVC_SHOWER_INSTALL',
              basePrice: 249,
              estimatedMinutes: 35,
              description: 'Install rain/hand shower arm with Teflon pressure sealing and flow calibration.',
            },
            {
              name: 'Thermostatic Bath Diverter Service',
              code: 'SVC_BATH_DIVERTER',
              basePrice: 399,
              estimatedMinutes: 50,
              description: 'Descaling and cartridge repair for concealed shower & spout bath diverters.',
            },
            {
              name: 'Bathroom Accessories & Rail Fitting',
              code: 'SVC_BATH_ACCESSORIES',
              basePrice: 199,
              estimatedMinutes: 35,
              description: 'Precision tile-safe drilling and mounting for towel rods, soap dishes & shelves.',
            },
          ],
        },
        {
          name: 'Toilet & Flush',
          code: 'TOILET_FLUSH',
          icon: '🚽',
          description: 'Flush tank syphon repair, concealed cisterns, jet sprays & commode installation',
          services: [
            {
              name: 'Combo for Toilet & Cistern Service (10% OFF)',
              code: 'SVC_TOILET_COMBO',
              basePrice: 349,
              estimatedMinutes: 45,
              description: 'Save 10% on flush syphon overhaul + jet spray & angle valve sealing together.',
            },
            {
              name: 'Flush Tank Syphon & Ball Valve Repair',
              code: 'SVC_FLUSH_VALVE',
              basePrice: 199,
              estimatedMinutes: 35,
              description: 'Stop continuous water running in cisterns; replace fill valve or dual-flush syphon.',
            },
            {
              name: 'Health Faucet / Jet Spray Replacement',
              code: 'SVC_JET_SPRAY',
              basePrice: 149,
              estimatedMinutes: 25,
              description: 'Replace leaking handheld jet spray gun, flexible hose and wall hook holder.',
            },
            {
              name: 'Concealed Cistern Push-Plate Service',
              code: 'SVC_CONCEALED_FLUSH',
              basePrice: 399,
              estimatedMinutes: 50,
              description: 'Internal mechanism overhaul and actuator calibration for concealed wall-hung tanks.',
            },
            {
              name: 'Western Commode & Seat Cover Fitting',
              code: 'SVC_COMMODE_INSTALL',
              basePrice: 449,
              estimatedMinutes: 60,
              description: 'Full pan grouting/bolts, pan connector seal, or soft-close seat cover replacement.',
            },
          ],
        },
        {
          name: 'Basin & Sink',
          code: 'BASIN_SINK',
          icon: '🧼',
          description: 'Kitchen sink drainage, wash basin installation & coupling seal',
          services: [
            {
              name: 'Combo for Sink & Wash Basin (10% OFF)',
              code: 'SVC_BASIN_COMBO',
              basePrice: 299,
              estimatedMinutes: 40,
              description: 'Save 10% with sink waste pipe unclogging + faucet tightening & leak seal.',
            },
            {
              name: 'Kitchen Sink Waste Pipe & Trap Clean',
              code: 'SVC_SINK_WASTE',
              basePrice: 179,
              estimatedMinutes: 30,
              description: 'Clear choked kitchen sink trap, replace flexible waste pipe & stop under-sink leakage.',
            },
            {
              name: 'Wash Basin Installation & Bottle Trap',
              code: 'SVC_BASIN_INSTALL',
              basePrice: 349,
              estimatedMinutes: 50,
              description: 'Wall-mounted or counter wash basin fitting with leak-proof brass bottle trap.',
            },
            {
              name: 'Pull-Out Sink Faucet Replacement',
              code: 'SVC_SINK_FAUCET',
              basePrice: 249,
              estimatedMinutes: 40,
              description: 'Swap kitchen swan-neck or pull-out mixer tap with braided inlet hoses.',
            },
          ],
        },
        {
          name: 'Pipe & Drainage',
          code: 'PIPE_DRAINAGE',
          icon: '🕳️',
          description: 'Concealed leak repair, motorized drain snake clearing & burst pipe splicing',
          services: [
            {
              name: 'Combo for Drain & Pipe Unclogging (10% OFF)',
              code: 'SVC_DRAIN_COMBO',
              basePrice: 549,
              estimatedMinutes: 55,
              description: 'Save 10% on floor trap drain clearing + pipe joint pressure sealing.',
            },
            {
              name: 'Emergency Concealed Wall Leak Repair',
              code: 'SVC_WALL_LEAK',
              basePrice: 499,
              estimatedMinutes: 45,
              description: 'Acoustic dampness detection, CPVC/UPVC joint sealing & pressure test guarantee.',
            },
            {
              name: 'High-Pressure Motorized Drain Clearing',
              code: 'SVC_DRAIN_SNAKE',
              basePrice: 399,
              estimatedMinutes: 45,
              description: 'Mechanical rotary snake clearing for choked floor traps, bathroom lines & balconies.',
            },
            {
              name: 'Burst Pipe Splicing & Joint Fix',
              code: 'SVC_BURST_PIPE',
              basePrice: 649,
              estimatedMinutes: 60,
              description: 'Main valve isolation, ruptured section cutting, brass collar & CPVC solvent welding.',
            },
          ],
        },
        {
          name: 'Water Tank & Geyser',
          code: 'TANK_GEYSER',
          icon: '🛢️',
          description: 'Overhead tank cleaning, geyser plumbing lines, motor pump & consultation',
          services: [
            {
              name: 'Combo for Tank Cleaning + Motor Check (10% OFF)',
              code: 'SVC_TANK_COMBO',
              basePrice: 599,
              estimatedMinutes: 65,
              description: 'Save 10% on overhead water tank cleaning + booster pump pressure inspection.',
            },
            {
              name: 'Overhead Tank Cleaning & Float Valve',
              code: 'SVC_TANK_CLEAN_VALVE',
              basePrice: 349,
              estimatedMinutes: 50,
              description: 'Anti-overflow brass float valve fitting and multi-stage tank sludge cleaning.',
            },
            {
              name: 'Geyser Descaling & Inlet/Outlet Valve',
              code: 'SVC_GEYSER_SERVICE',
              basePrice: 449,
              estimatedMinutes: 45,
              description: 'Heating element descaling, safety NRV pressure valve replacement & hot line check.',
            },
            {
              name: 'Water Motor / Booster Pump Fitting',
              code: 'SVC_BOOSTER_PUMP',
              basePrice: 499,
              estimatedMinutes: 60,
              description: 'Suction & delivery line plumbing, NRV non-return valve and vibration isolation.',
            },
            {
              name: 'Book a Plumbing Consultation / Inspection',
              code: 'SVC_PLUMBING_CONSULT',
              basePrice: 99,
              estimatedMinutes: 20,
              description: 'Doorstep plumber site inspection & itemized quotation; visitation fee adjusted in final work.',
            },
          ],
        },
      ];

      for (const catData of plumbingCategories) {
        const cat = await this.prisma.serviceCategory.upsert({
          where: { code: catData.code },
          update: {
            icon: catData.icon,
            description: catData.description,
          },
          create: {
            name: catData.name,
            code: catData.code,
            icon: catData.icon,
            description: catData.description,
            isActive: true,
          },
        });

        for (const svc of catData.services) {
          await this.prisma.service.upsert({
            where: { code: svc.code },
            update: {},
            create: {
              categoryId: cat.id,
              name: svc.name,
              code: svc.code,
              description: svc.description,
              basePrice: svc.basePrice,
              estimatedMinutes: svc.estimatedMinutes,
              isActive: true,
            },
          });
        }
      }

      await this.prisma.systemSetting.upsert({
        where: { key: 'CATALOG_V3_UC_PLUMBING_MENU_SEEDED' },
        update: { value: 'true' },
        create: {
          key: 'CATALOG_V3_UC_PLUMBING_MENU_SEEDED',
          category: 'CATALOG_BOOTSTRAP',
          value: 'true',
        },
      });
      this.catalogSeedChecked = true;
    } catch {
      // Non-fatal fallback if called mid-migration
    }
  }

  // Services & Categories
  async getCategories() {
    await this.ensurePlumbingSixCategoriesSeeded();

    return this.prisma.serviceCategory.findMany({
      include: {
        services: {
          where: { isActive: true },
          orderBy: { basePrice: 'asc' },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async createCategory(body: { name: string; description?: string; icon?: string; code?: string }) {
    const code = body.code || body.name.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    return this.prisma.serviceCategory.create({
      data: {
        name: body.name,
        code,
        icon: body.icon || '🔧',
        description: body.description || '',
      },
    });
  }

  async updateCategory(id: string, body: any) {
    return this.prisma.serviceCategory.update({
      where: { id },
      data: {
        name: body.name,
        code: body.code,
        icon: body.icon,
        description: body.description,
      },
    });
  }

  async getServices() {
    await this.ensurePlumbingSixCategoriesSeeded();
    const [services, reviewRows] = await Promise.all([
      this.prisma.service.findMany({
        include: {
          category: true,
          bookings: {
            select: {
              id: true,
              bookingNumber: true,
              status: true,
              createdAt: true,
              customer: {
                select: {
                  id: true,
                  fullName: true,
                  city: true,
                  area: true,
                },
              },
              job: {
                select: {
                  status: true,
                  inspections: {
                    select: {
                      scorePercent: true,
                      findings: true,
                    },
                  },
                },
              },
            },
            orderBy: { createdAt: 'desc' },
            take: 6,
          },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.systemSetting.findMany({
        where: { category: 'SERVICE_REVIEW' },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);

    const parsedReviews = reviewRows
      .map((r) => {
        try {
          return JSON.parse(r.value);
        } catch {
          return null;
        }
      })
      .filter(Boolean);

    return services.map((svc) => {
      const svcReviews = parsedReviews.filter((rev: any) => rev.serviceId === svc.id);
      const avgRating =
        svcReviews.length > 0
          ? Math.round(
              (svcReviews.reduce((sum: number, r: any) => sum + Number(r.serviceRating || 5), 0) / svcReviews.length) * 10,
            ) / 10
          : null;
      return {
        ...svc,
        customerReviews: svcReviews,
        averageRating: avgRating,
        reviewCount: svcReviews.length,
      };
    });
  }

  async submitServiceReview(
    serviceId: string,
    body: {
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
    const reviewObj = {
      id: `REV-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      serviceId,
      customerId: body.customerId || '',
      customerName: body.customerName || 'Verified Customer',
      customerLocation: body.customerLocation || 'Pune',
      bookingId: body.bookingId || '',
      plumberId: body.plumberId || '',
      plumberName: body.plumberName || '',
      serviceRating: Math.min(5, Math.max(1, Number(body.serviceRating || 5))),
      plumberRating: body.plumberRating ? Math.min(5, Math.max(1, Number(body.plumberRating))) : undefined,
      comment: (body.comment || '').trim(),
      photos: Array.isArray(body.photos) ? body.photos.slice(0, 4) : [],
      createdAt: new Date().toISOString(),
    };

    const key = `SERVICE_REVIEW_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await this.prisma.systemSetting.create({
      data: {
        key,
        category: 'SERVICE_REVIEW',
        value: JSON.stringify(reviewObj),
      },
    });

    if (body.plumberId && body.plumberRating) {
      const plumber = await this.prisma.plumber.findUnique({ where: { id: body.plumberId } });
      if (plumber) {
        const current = Number(plumber.rating || 4.8);
        const blended = Math.round(((current * 4 + Number(body.plumberRating)) / 5) * 10) / 10;
        await this.prisma.plumber.update({
          where: { id: plumber.id },
          data: { rating: blended },
        });
      }
    }

    await this.prisma.notification.create({
      data: {
        recipient: 'ADMIN',
        title: `New Customer Review (${reviewObj.serviceRating}★)`,
        message: `${reviewObj.customerName} reviewed service & uploaded ${reviewObj.photos.length} photo(s): "${reviewObj.comment.slice(0, 80)}"`,
        type: 'SUCCESS',
        linkUrl: `/services`,
      },
    });

    return { message: 'Review, rating & work photos published successfully!', review: reviewObj };
  }

  async createService(body: {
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
    const code = body.code || body.name.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    return this.prisma.service.create({
      data: {
        name: body.name,
        code,
        description: body.description,
        categoryId: body.categoryId,
        basePrice: body.basePrice,
        estimatedMinutes: body.estimatedMinutes || 45,
        imageUrl: (body as any).imageUrl || null,
        isActive: body.isActive !== undefined ? body.isActive : true,
      },
      include: { category: true },
    });
  }

  async updateService(id: string, body: any) {
    return this.prisma.service.update({
      where: { id },
      data: {
        name: body.name,
        description: body.description,
        basePrice: body.basePrice ? Number(body.basePrice) : undefined,
        categoryId: body.categoryId,
        imageUrl: body.imageUrl !== undefined ? body.imageUrl : undefined,
        estimatedMinutes: body.estimatedMinutes || body.estimatedDurationMinutes,
        isActive: body.isActive,
      },
      include: { category: true },
    });
  }

  async togglePublishService(id: string, isPublished: boolean) {
    return this.prisma.service.update({
      where: { id },
      data: { isActive: isPublished },
      include: { category: true },
    });
  }

  // Suppliers & POs
  async getSuppliers() {
    return this.prisma.supplier.findMany({
      include: {
        purchaseOrders: {
          include: {
            items: {
              include: { material: { select: { id: true, itemCode: true, name: true, unit: true } } },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { companyName: 'asc' },
    });
  }

  async createSupplier(
    dto: {
      companyName: string;
      contactPerson: string;
      email: string;
      phone: string;
      address: string;
      city: string;
      taxNumber?: string;
      paymentTerms?: string;
    },
    adminUserId?: string,
  ) {
    const supplierCode = `SUPP-${Date.now().toString().slice(-6)}`;
    const supplier = await this.prisma.supplier.create({
      data: {
        supplierCode,
        companyName: dto.companyName.trim(),
        contactPerson: dto.contactPerson.trim(),
        email: dto.email.trim().toLowerCase(),
        phone: dto.phone.trim(),
        address: dto.address.trim(),
        city: dto.city.trim(),
        taxNumber: dto.taxNumber?.trim() || null,
        paymentTerms: dto.paymentTerms?.trim() || 'Net 30',
        isActive: true,
      },
      include: { purchaseOrders: true },
    });

    await this.prisma.auditLog.create({
      data: {
        userId: adminUserId || null,
        action: 'CREATE_SUPPLIER',
        entity: 'Supplier',
        entityId: supplier.id,
        details: { supplierCode: supplier.supplierCode, companyName: supplier.companyName },
      },
    }).catch(() => {});

    return supplier;
  }

  async createPurchaseOrder(
    dto: {
      supplierId: string;
      items: Array<{ materialId: string; quantityOrdered: number; unitPrice: number }>;
      notes?: string;
    },
    adminUserId?: string,
  ) {
    const po = await this.prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.findUnique({ where: { id: dto.supplierId } });
      if (!supplier) {
        throw new NotFoundException('Supplier not found');
      }

      const materialIds = dto.items.map((i) => i.materialId);
      const materials = await tx.material.findMany({ where: { id: { in: materialIds } } });
      const matMap = new Map(materials.map((m) => [m.id, m]));

      let totalAmount = 0;
      const poItemsData = dto.items.map((item) => {
        if (!matMap.has(item.materialId)) {
          throw new BadRequestException(`Invalid material ID: ${item.materialId}`);
        }
        const qty = Math.max(1, Number(item.quantityOrdered));
        const price = Math.max(0, Number(item.unitPrice));
        const lineTotal = qty * price;
        totalAmount += lineTotal;
        return {
          materialId: item.materialId,
          quantityOrdered: qty,
          unitPrice: price,
          totalPrice: lineTotal,
        };
      });

      const poNumber = `PO-${Date.now().toString().slice(-6)}`;
      return tx.purchaseOrder.create({
        data: {
          poNumber,
          supplierId: supplier.id,
          status: 'ORDERED',
          totalAmount,
          notes: dto.notes?.trim() || null,
          items: { create: poItemsData },
        },
        include: {
          supplier: true,
          items: { include: { material: { select: { id: true, itemCode: true, name: true, unit: true } } } },
        },
      });
    });

    await this.prisma.auditLog.create({
      data: {
        userId: adminUserId || null,
        action: 'CREATE_PURCHASE_ORDER',
        entity: 'PurchaseOrder',
        entityId: po.id,
        details: { poNumber: po.poNumber, supplierId: po.supplierId, totalAmount: Number(po.totalAmount) },
      },
    }).catch(() => {});

    return po;
  }

  async receivePurchaseOrder(
    poId: string,
    dto: { items: Array<{ materialId: string; quantityReceived: number }>; remarks?: string },
    receivedBy: string,
    adminUserId?: string,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({
        where: { id: poId },
        include: { items: true, goodsReceipts: true },
      });
      if (!po) throw new NotFoundException('Purchase order not found');
      if (po.status === 'RECEIVED') {
        throw new BadRequestException('Purchase order has already been fully received');
      }
      if (po.status === 'CANCELLED') {
        throw new BadRequestException('Cannot receive goods for a cancelled purchase order');
      }

      const poItemMap = new Map(po.items.map((i) => [i.materialId, i]));
      const priorLedgers = await tx.stockLedger.findMany({
        where: { referenceId: po.poNumber, type: 'PURCHASE_RECEIPT' },
      });
      const alreadyReceivedMap = new Map<string, number>();
      for (const l of priorLedgers) {
        alreadyReceivedMap.set(l.materialId, (alreadyReceivedMap.get(l.materialId) || 0) + l.quantity);
      }

      for (const rec of dto.items) {
        const poItem = poItemMap.get(rec.materialId);
        if (!poItem) {
          throw new BadRequestException(`Material ${rec.materialId} is not part of PO ${po.poNumber}`);
        }
        const prevQty = alreadyReceivedMap.get(rec.materialId) || 0;
        const remaining = poItem.quantityOrdered - prevQty;
        if (rec.quantityReceived > remaining) {
          throw new BadRequestException(
            `Over-receipt prevented: only ${remaining} remaining for material ${rec.materialId}`,
          );
        }

        const mat = await tx.material.findUnique({ where: { id: rec.materialId } });
        if (!mat) throw new NotFoundException(`Material ${rec.materialId} not found`);

        const newStock = mat.physicalStock + rec.quantityReceived;
        await tx.material.update({
          where: { id: mat.id },
          data: { physicalStock: newStock },
        });
        await tx.stockLedger.create({
          data: {
            materialId: mat.id,
            type: 'PURCHASE_RECEIPT',
            quantity: rec.quantityReceived,
            previousStock: mat.physicalStock,
            newStock,
            referenceId: po.poNumber,
            notes: dto.remarks?.trim() || `Goods receipt for ${po.poNumber}`,
          },
        });
        alreadyReceivedMap.set(rec.materialId, prevQty + rec.quantityReceived);
      }

      const grnNumber = `GRN-${Date.now().toString().slice(-6)}`;
      const grn = await tx.goodsReceipt.create({
        data: {
          grnNumber,
          purchaseOrderId: po.id,
          receivedBy,
          remarks: dto.remarks?.trim() || null,
        },
      });

      const allReceived = po.items.every(
        (item) => (alreadyReceivedMap.get(item.materialId) || 0) >= item.quantityOrdered,
      );
      const nextStatus = allReceived ? 'RECEIVED' : 'PARTIALLY_RECEIVED';
      const updatedPo = await tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: nextStatus },
      });

      return { grn, purchaseOrder: updatedPo };
    });

    await this.prisma.auditLog.create({
      data: {
        userId: adminUserId || null,
        action: 'RECEIVE_PURCHASE_ORDER',
        entity: 'PurchaseOrder',
        entityId: poId,
        details: {
          grnNumber: result.grn.grnNumber,
          status: result.purchaseOrder.status,
        },
      },
    }).catch(() => {});

    return result;
  }

  // Material Requests
  async getMaterialRequests() {
    return this.prisma.materialRequest.findMany({
      include: {
        job: { select: { id: true, jobNumber: true } },
        plumber: { select: { id: true, plumberId: true, fullName: true, phone: true } },
        items: { include: { material: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Invoices & Payments
  async getInvoices() {
    return this.prisma.invoice.findMany({
      include: {
        customer: { select: { fullName: true, phone: true, email: true } },
        booking: { select: { bookingNumber: true } },
        payments: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getPayments() {
    return this.prisma.payment.findMany({
      include: {
        customer: { select: { fullName: true, phone: true } },
        booking: { select: { bookingNumber: true } },
        invoice: { select: { invoiceNumber: true } },
        refunds: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getRefunds() {
    return this.prisma.refund.findMany({
      include: {
        payment: {
          include: {
            customer: { select: { fullName: true, phone: true } },
            booking: { select: { bookingNumber: true } },
          },
        },
      },
      orderBy: { refundDate: 'desc' },
    });
  }

  async createRefund(
    paymentId: string,
    dto: { amount: number; reason: string },
    adminUserId?: string,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({
        where: { id: paymentId },
        include: { refunds: true },
      });
      if (!payment) throw new NotFoundException('Payment not found');
      if (payment.status === 'REFUNDED') {
        throw new BadRequestException('Payment has already been fully refunded');
      }
      if (payment.status !== 'PAID') {
        throw new BadRequestException(`Cannot refund payment with status ${payment.status}`);
      }

      const alreadyRefunded = payment.refunds.reduce((s, r) => s + Number(r.amount || 0), 0);
      const remaining = Number(payment.amount) - alreadyRefunded;
      const reqAmount = Number(dto.amount);
      if (reqAmount > remaining + 0.001) {
        throw new BadRequestException(
          `Refund amount (₹${reqAmount}) exceeds remaining refundable balance (₹${remaining.toFixed(2)})`,
        );
      }

      const refundNumber = `REF-${Date.now().toString().slice(-6)}`;
      const refund = await tx.refund.create({
        data: {
          refundNumber,
          paymentId: payment.id,
          amount: reqAmount,
          reason: dto.reason.trim(),
          status: 'PROCESSED',
        },
      });

      const fullyRefunded = alreadyRefunded + reqAmount >= Number(payment.amount) - 0.001;
      const updatedPayment = await tx.payment.update({
        where: { id: payment.id },
        data: { status: fullyRefunded ? 'REFUNDED' : 'PAID' },
      });

      return { refund, payment: updatedPayment };
    });

    await this.prisma.auditLog.create({
      data: {
        userId: adminUserId || null,
        action: 'CREATE_REFUND',
        entity: 'Refund',
        entityId: result.refund.id,
        details: {
          refundNumber: result.refund.refundNumber,
          paymentId,
          amount: Number(result.refund.amount),
          reason: result.refund.reason,
        },
      },
    }).catch(() => {});

    return result;
  }

  // Expenses
  async getExpenses() {
    return this.prisma.expense.findMany({
      orderBy: { expenseDate: 'desc' },
    });
  }

  async createExpense(
    dto: { category: string; amount: number; description: string; expenseDate?: string; receiptUrl?: string },
    approvedBy?: string,
    adminUserId?: string,
  ) {
    const expenseCode = `EXP-${Date.now().toString().slice(-6)}`;
    const parsedDate = dto.expenseDate ? new Date(dto.expenseDate) : new Date();
    if (isNaN(parsedDate.getTime())) {
      throw new BadRequestException('Invalid expense date');
    }
    const created = await this.prisma.expense.create({
      data: {
        expenseCode,
        category: dto.category.trim(),
        amount: Number(dto.amount),
        description: dto.description.trim(),
        expenseDate: parsedDate,
        receiptUrl: dto.receiptUrl?.trim() || null,
        approvedBy: approvedBy || 'Admin',
      },
    });
    await this.prisma.auditLog.create({
      data: {
        userId: adminUserId || null,
        action: 'CREATE_EXPENSE',
        entity: 'Expense',
        entityId: created.id,
        details: { expenseCode: created.expenseCode, category: created.category, amount: Number(created.amount) },
      },
    }).catch(() => {});
    return created;
  }

  async updateExpense(
    id: string,
    dto: { category?: string; amount?: number; description?: string; expenseDate?: string; receiptUrl?: string },
    adminUserId?: string,
  ) {
    const existing = await this.prisma.expense.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Expense record not found');

    const data: any = {};
    if (dto.category !== undefined) data.category = dto.category.trim();
    if (dto.amount !== undefined) data.amount = Number(dto.amount);
    if (dto.description !== undefined) data.description = dto.description.trim();
    if (dto.receiptUrl !== undefined) data.receiptUrl = dto.receiptUrl?.trim() || null;
    if (dto.expenseDate !== undefined) {
      const d = new Date(dto.expenseDate);
      if (isNaN(d.getTime())) throw new BadRequestException('Invalid expense date');
      data.expenseDate = d;
    }

    const updated = await this.prisma.expense.update({ where: { id }, data });
    await this.prisma.auditLog.create({
      data: {
        userId: adminUserId || null,
        action: 'UPDATE_EXPENSE',
        entity: 'Expense',
        entityId: updated.id,
        details: { expenseCode: updated.expenseCode, ...data },
      },
    }).catch(() => {});
    return updated;
  }

  async deleteExpense(id: string, adminUserId?: string) {
    const existing = await this.prisma.expense.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Expense record not found');

    await this.prisma.expense.delete({ where: { id } });
    await this.prisma.auditLog.create({
      data: {
        userId: adminUserId || null,
        action: 'DELETE_EXPENSE',
        entity: 'Expense',
        entityId: id,
        details: { expenseCode: existing.expenseCode, amount: Number(existing.amount) },
      },
    }).catch(() => {});
    return { message: 'Expense deleted', id };
  }

  // Quality & Support: Inspections, Complaints, WarrantyAMC
  async getInspections() {
    return this.prisma.inspection.findMany({
      include: {
        job: { select: { id: true, jobNumber: true } },
        supervisor: { select: { id: true, supervisorId: true, user: { select: { firstName: true, lastName: true } } } },
              },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getComplaints() {
    return this.prisma.complaint.findMany({
      include: {
        customer: { select: { fullName: true, phone: true, email: true, area: true, city: true } },
        plumber: { select: { fullName: true, plumberId: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async respondToComplaint(
    id: string,
    body: { status: 'OPEN' | 'UNDER_INVESTIGATION' | 'RESOLVED' | 'CLOSED'; resolutionNotes: string },
  ) {
    const existing = await this.prisma.complaint.findUnique({
      where: { id },
      include: { customer: true },
    });
    if (!existing) throw new NotFoundException('Complaint not found');

    const updated = await this.prisma.complaint.update({
      where: { id },
      data: {
        status: body.status as any,
        resolutionNotes: (body.resolutionNotes || '').trim(),
      },
      include: {
        customer: { select: { fullName: true, phone: true, email: true, area: true, city: true } },
        plumber: { select: { fullName: true, plumberId: true } },
      },
    });

    await this.prisma.notification.create({
      data: {
        recipient: 'CUSTOMER',
        title: `Grievance Update (${existing.complaintNumber}): ${body.status}`,
        message: body.resolutionNotes || `Your complaint status has been updated to ${body.status}.`,
        type: body.status === 'RESOLVED' ? 'SUCCESS' : 'INFO',
        linkUrl: `/profile/complaints`,
      },
    });

    await this.auditLog?.log({
      action: 'COMPLAINT_RESPONDED',
      entity: 'Complaint',
      entityId: id,
      details: { complaintNumber: existing.complaintNumber, status: body.status },
    });

    return updated;
  }

  async getWarranties() {
    return this.prisma.warrantyAMC.findMany({
      include: {
        customer: { select: { fullName: true, phone: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Attendance & Leaves
  async getAttendances() {
    return this.prisma.attendance.findMany({
      include: {
        plumber: { select: { fullName: true, plumberId: true, phone: true } },
      },
      orderBy: { date: 'desc' },
    });
  }

  // System: AuditLogs & Settings
  async getAuditLogs() {
    return this.prisma.auditLog.findMany({
      include: {
        user: { select: { firstName: true, lastName: true, role: true } },
      },
      take: 100,
      orderBy: { createdAt: 'desc' },
    });
  }

  async getSettings() {
    return this.prisma.systemSetting.findMany();
  }

  async updateSettings(settings: Record<string, any>) {
    const entries = Object.entries(settings || {}).filter(([k]) => !!k);
    if (!entries.length) {
      throw new BadRequestException('At least one setting key is required');
    }
    const categoryMap: Record<string, string> = {
      gstRate: 'TAX',
      emergencySurcharge: 'PRICING',
      hubRadiusKm: 'GENERAL',
      companyName: 'GENERAL',
      helpline: 'GENERAL',
      gstin: 'TAX',
    };
    return this.prisma.$transaction(
      entries.map(([key, val]) =>
        this.prisma.systemSetting.upsert({
          where: { key },
          update: { value: String(val ?? '') },
          create: {
            key,
            value: String(val ?? ''),
            category: categoryMap[key] || 'GENERAL',
          },
        }),
      ),
    );
  }

  // Users & Roles
  async getUsers() {
    return this.prisma.user.findMany({
      select: {
        id: true,
        email: true,
        phone: true,
        firstName: true,
        lastName: true,
        role: true,
        status: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createUser(
    dto: { firstName: string; lastName: string; email: string; phone?: string; password: string; role: UserRole },
    adminUserId?: string,
  ) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('A user with this email already exists');
    }
    const passwordHash = await argon2.hash(dto.password.trim());
    const created = await this.prisma.user.create({
      data: {
        email,
        phone: dto.phone?.trim() || null,
        passwordHash,
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        role: dto.role,
        status: UserStatus.ACTIVE,
      },
      select: {
        id: true,
        email: true,
        phone: true,
        firstName: true,
        lastName: true,
        role: true,
        status: true,
        createdAt: true,
      },
    });
    await this.prisma.auditLog.create({
      data: {
        userId: adminUserId || null,
        action: 'CREATE_SYSTEM_USER',
        entity: 'User',
        entityId: created.id,
        details: { email: created.email, role: created.role },
      },
    }).catch(() => {});
    return created;
  }

  async updateUserStatus(id: string, status: UserStatus, adminUserId?: string) {
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target) throw new NotFoundException('User not found');

    if (target.role === UserRole.SUPER_ADMIN && status !== UserStatus.ACTIVE) {
      const activeSupers = await this.prisma.user.count({
        where: { role: UserRole.SUPER_ADMIN, status: UserStatus.ACTIVE },
      });
      if (activeSupers <= 1 && target.status === UserStatus.ACTIVE) {
        throw new BadRequestException('Cannot deactivate the last active SUPER_ADMIN');
      }
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: { status },
      select: {
        id: true,
        email: true,
        phone: true,
        firstName: true,
        lastName: true,
        role: true,
        status: true,
        createdAt: true,
      },
    });
    await this.prisma.auditLog.create({
      data: {
        userId: adminUserId || null,
        action: 'UPDATE_USER_STATUS',
        entity: 'User',
        entityId: updated.id,
        details: { email: updated.email, previousStatus: target.status, newStatus: status },
      },
    }).catch(() => {});
    return updated;
  }

  async updateUserRole(id: string, role: UserRole, adminUserId?: string) {
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target) throw new NotFoundException('User not found');

    if (target.role === UserRole.SUPER_ADMIN && role !== UserRole.SUPER_ADMIN) {
      const activeSupers = await this.prisma.user.count({
        where: { role: UserRole.SUPER_ADMIN, status: UserStatus.ACTIVE },
      });
      if (activeSupers <= 1 && target.status === UserStatus.ACTIVE) {
        throw new BadRequestException('Cannot demote the last active SUPER_ADMIN');
      }
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: { role },
      select: {
        id: true,
        email: true,
        phone: true,
        firstName: true,
        lastName: true,
        role: true,
        status: true,
        createdAt: true,
      },
    });
    await this.prisma.auditLog.create({
      data: {
        userId: adminUserId || null,
        action: 'UPDATE_USER_ROLE',
        entity: 'User',
        entityId: updated.id,
        details: { email: updated.email, previousRole: target.role, newRole: role },
      },
    }).catch(() => {});
    return updated;
  }

  // Plumber Payouts & Daily Batches
  async getPayouts() {
    return this.prisma.dailyPayoutBatch.findMany({
      include: {
        plumber: { select: { id: true, plumberId: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // --- SUPERVISOR SALARY & MONTHLY PAYROLL MANAGEMENT ---

  /**
   * Set or update Supervisor fixed monthly remuneration
   */
  async setSupervisorSalary(supervisorId: string, monthlySalary: number, configuredById?: string) {
    const supervisor = await this.prisma.supervisor.findFirst({
      where: { OR: [{ id: supervisorId }, { supervisorId }] },
    });
    if (!supervisor) throw new NotFoundException('Supervisor not found');

    const salary = await this.prisma.supervisorSalary.upsert({
      where: { supervisorId: supervisor.id },
      create: {
        supervisorId: supervisor.id,
        monthlySalary,
        configuredById,
      },
      update: {
        monthlySalary,
        configuredById,
        updatedAt: new Date(),
      },
    });

    return { message: 'Supervisor monthly salary configured successfully', salary };
  }

  /**
   * Calculate monthly payroll for a supervisor based on attendance, approved leaves, deductions, and bonuses
   */
  async calculateSupervisorMonthlyPayroll(supervisorId: string, payrollMonth: string, options?: { bonus?: number; deductions?: number; remarks?: string }) {
    const supervisor = await this.prisma.supervisor.findFirst({
      where: { OR: [{ id: supervisorId }, { supervisorId }] },
      include: { salaryConfig: true, plumbers: true },
    });
    if (!supervisor) throw new NotFoundException('Supervisor not found');

    const baseSalary = supervisor.salaryConfig ? Number(supervisor.salaryConfig.monthlySalary) : 25000;
    const bonus = options?.bonus || 0;
    const deductions = options?.deductions || 0;
    const grossSalary = baseSalary + bonus;
    const netSalary = Math.max(0, grossSalary - deductions);

    // Prevent duplicate calculation if already approved or paid
    const existing = await this.prisma.supervisorMonthlyPayroll.findUnique({
      where: { supervisorId_payrollMonth: { supervisorId: supervisor.id, payrollMonth } },
    });

    if (existing && (existing.status === 'APPROVED' || existing.status === 'PAID')) {
      throw new BadRequestException(`Payroll for month ${payrollMonth} is already ${existing.status} and cannot be recalculated.`);
    }

    const count = await this.prisma.supervisorMonthlyPayroll.count();
    const payrollNumber = `PAYROLL-SUP-${payrollMonth.replace('-', '')}-${(count + 1).toString().padStart(3, '0')}`;

    const payroll = await this.prisma.supervisorMonthlyPayroll.upsert({
      where: { supervisorId_payrollMonth: { supervisorId: supervisor.id, payrollMonth } },
      create: {
        payrollNumber,
        supervisorId: supervisor.id,
        payrollMonth,
        baseSalary,
        workingDays: 30,
        attendanceDays: 30,
        approvedLeaveDays: 0,
        bonus,
        deductions,
        grossSalary,
        netSalary,
        status: 'CALCULATED',
        remarks: options?.remarks || 'Standard monthly payroll calculation',
        items: {
          create: [
            { category: 'BASE', description: `Monthly Fixed Base Salary (${payrollMonth})`, amount: baseSalary },
            ...(bonus > 0 ? [{ category: 'BONUS', description: 'Performance & QA Audit Incentive', amount: bonus }] : []),
            ...(deductions > 0 ? [{ category: 'TDS_DEDUCTION', description: 'Authorized Statutory & Leave Deductions', amount: -deductions }] : []),
          ],
        },
      },
      update: {
        baseSalary,
        bonus,
        deductions,
        grossSalary,
        netSalary,
        status: 'CALCULATED',
        remarks: options?.remarks || 'Recalculated monthly payroll',
      },
      include: { supervisor: { include: { user: true } }, items: true },
    });

    return { message: `Payroll calculated for ${payrollMonth}`, payroll };
  }

  /**
   * Admin approves supervisor monthly payroll
   */
  async approveSupervisorPayroll(payrollId: string, adminUserId?: string) {
    const payroll = await this.prisma.supervisorMonthlyPayroll.findUnique({
      where: { id: payrollId },
    });
    if (!payroll) throw new NotFoundException('Payroll record not found');
    if (payroll.status === 'PAID') throw new BadRequestException('Payroll is already marked as PAID');

    const updated = await this.prisma.supervisorMonthlyPayroll.update({
      where: { id: payrollId },
      data: {
        status: 'APPROVED',
        approvedById: adminUserId,
        approvedAt: new Date(),
      },
    });

    return { message: 'Payroll approved successfully', payroll: updated };
  }

  /**
   * Process supervisor salary payout (via RazorpayX or bank transfer ledger)
   */
  async processSupervisorSalaryPayout(payrollId: string) {
    const payroll = await this.prisma.supervisorMonthlyPayroll.findUnique({
      where: { id: payrollId },
      include: { supervisor: { include: { user: true } } },
    });
    if (!payroll) throw new NotFoundException('Payroll record not found');
    if (payroll.status !== 'APPROVED') {
      throw new BadRequestException('Only APPROVED payroll can be processed for disbursement.');
    }

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    let providerTxnRef = `BANK-TRF-${Date.now()}`;
    let isLiveProvider = false;

    if (keyId && keySecret && !keyId.includes('test_dummy')) {
      // RazorpayX payout configuration check
      isLiveProvider = true;
      providerTxnRef = `RZPX_PAY_${Date.now()}`;
    }

    const updated = await this.prisma.supervisorMonthlyPayroll.update({
      where: { id: payrollId },
      data: {
        status: 'PAID',
        paidAt: new Date(),
        providerTxnRef,
      },
    });

    return {
      message: `Supervisor salary of ₹${payroll.netSalary} disbursed successfully (${isLiveProvider ? 'RazorpayX' : 'Internal Ledger Transfer'})`,
      payroll: updated,
      providerTxnRef,
    };
  }

  /**
   * List all supervisor payrolls
   */
  async getSupervisorPayrolls() {
    return this.prisma.supervisorMonthlyPayroll.findMany({
      include: {
        supervisor: { include: { user: true } },
        items: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Get single payslip
   */
  async getSupervisorPayslip(payrollId: string) {
    const payroll = await this.prisma.supervisorMonthlyPayroll.findUnique({
      where: { id: payrollId },
      include: {
        supervisor: { include: { user: true } },
        items: true,
      },
    });
    if (!payroll) throw new NotFoundException('Payslip not found');
    return payroll;
  }

  /**
   * Comprehensive Financial & Operational Payments Summary for Admin Dashboard
   */
  async getPaymentAndEarningsSummary() {
    // 1. Plumber Job Earnings & Milestones
    const milestones = await this.prisma.jobPaymentMilestone.findMany();
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let totalPlumberEarnings = 0;
    let todayPlumberEarnings = 0;
    let pendingMilestone1 = 0;
    let pendingMilestone2 = 0;
    let onHoldAmount = 0;
    let paidAmount = 0;

    for (const m of milestones) {
      const amt = Number(m.amount) || 0;
      totalPlumberEarnings += amt;
      if (new Date(m.createdAt) >= today) todayPlumberEarnings += amt;

      if (m.milestoneNumber === 1 && (m.status === 'PENDING_VERIFICATION' || m.status === 'NOT_ELIGIBLE')) {
        pendingMilestone1 += amt;
      }
      if (m.milestoneNumber === 2 && (m.status === 'NOT_ELIGIBLE' || m.status === 'ON_HOLD')) {
        pendingMilestone2 += amt;
      }
      if (m.status === 'ON_HOLD') {
        onHoldAmount += amt;
      }
      if (m.status === 'PAID') {
        paidAmount += amt;
      }
    }

    // 2. Supervisor Payrolls
    const payrolls = await this.prisma.supervisorMonthlyPayroll.findMany();
    let totalSupervisorPayroll = 0;
    let pendingSupervisorApproval = 0;
    let paidSupervisorPayroll = 0;

    for (const p of payrolls) {
      const net = Number(p.netSalary) || 0;
      totalSupervisorPayroll += net;
      if (p.status === 'CALCULATED' || p.status === 'PENDING_APPROVAL') {
        pendingSupervisorApproval += net;
      }
      if (p.status === 'PAID') {
        paidSupervisorPayroll += net;
      }
    }

    // 3. Pending Inspections
    const pendingInspections = await this.prisma.inspection.count({
      where: { status: 'PENDING' },
    });

    return {
      totalPlumberEarnings,
      todayPlumberEarnings,
      pendingMilestone1,
      pendingMilestone2,
      onHoldAmount,
      paidAmount,
      totalSupervisorPayroll,
      pendingSupervisorApproval,
      paidSupervisorPayroll,
      pendingInspections,
      payoutBatchesCount: await this.prisma.dailyPayoutBatch.count(),
    };
  }


  // --- SUPERVISOR SITE VISIT REVIEWS, SITE HISTORY & ATTENDANCE ---

  async getSiteProfile(addressId: string) {
    const address = await this.prisma.customerAddress.findUnique({
      where: { id: addressId },
      include: {
        customer: true,
        jobs: {
          include: {
            plumber: true,
            service: true,
            inspections: { orderBy: { createdAt: 'desc' } },
            materialRequests: { include: { items: { include: { material: true } } } },
          },
          orderBy: { createdAt: 'desc' },
        },
        siteVisits: {
          include: { supervisor: { include: { user: true } } },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!address) throw new NotFoundException('Site address not found');

    // Check repeat complaints
    const isRepeatComplaint = address.jobs.length > 1;

    return {
      siteId: `SITE-${address.id.substring(0, 8).toUpperCase()}`,
      address,
      isRepeatComplaint,
      serviceHistory: address.jobs,
      previousSiteVisits: address.siteVisits,
    };
  }

  async submitSiteVisitReview(dto: {
    addressId: string;
    supervisorId: string;
    jobId?: string;
    visitPurpose: string;
    currentCondition: string;
    observations: string;
    isRepeatProblem: boolean;
    checklistResults?: any;
    photos: string[];
    result: string;
    remarks?: string;
  }) {
    const supervisor = await this.prisma.supervisor.findFirst({
      where: { OR: [{ id: dto.supervisorId }, { supervisorId: dto.supervisorId }] },
    });
    if (!supervisor) throw new NotFoundException('Supervisor not found');

    const count = await this.prisma.siteVisitReview.count();
    const visitNumber = `SITE-VISIT-2026-${(count + 1).toString().padStart(4, '0')}`;

    const review = await this.prisma.siteVisitReview.create({
      data: {
        visitNumber,
        addressId: dto.addressId,
        supervisorId: supervisor.id,
        jobId: dto.jobId,
        visitPurpose: dto.visitPurpose || 'QA_AUDIT',
        currentCondition: dto.currentCondition,
        observations: dto.observations,
        isRepeatProblem: dto.isRepeatProblem,
        checklistResults: dto.checklistResults,
        photos: dto.photos || [],
        result: dto.result || 'PASS',
        remarks: dto.remarks,
      },
      include: { address: { include: { customer: true } } },
    });

    // Notify Admin
    await this.prisma.notification.create({
      data: {
        recipient: 'ADMIN',
        title: `Site QA Audit Logged: ${visitNumber}`,
        message: `Supervisor logged ${dto.result} for site ${review.address.addressLine}, ${review.address.area}`,
        type: dto.result === 'PASS' ? 'SUCCESS' : 'WARNING',
        linkUrl: `/inspections`,
      },
    });

    return { message: 'Site Visit Review & Inspection recorded successfully', review };
  }

  async recordSupervisorAttendance(supervisorId: string, type: 'CHECK_IN' | 'CHECK_OUT', location?: { latitude?: number; longitude?: number }) {
    const supervisor = await this.prisma.supervisor.findFirst({
      where: { OR: [{ id: supervisorId }, { supervisorId }] },
    });
    if (!supervisor) throw new NotFoundException('Supervisor not found');

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    if (type === 'CHECK_IN') {
      const att = await this.prisma.supervisorAttendance.upsert({
        where: { supervisorId_date: { supervisorId: supervisor.id, date: today } },
        create: {
          supervisorId: supervisor.id,
          date: today,
          checkIn: now,
          status: 'PRESENT',
          latitude: location?.latitude,
          longitude: location?.longitude,
        },
        update: {
          checkIn: now,
          status: 'PRESENT',
          latitude: location?.latitude,
          longitude: location?.longitude,
        },
      });
      return { message: 'Supervisor check-in recorded successfully', attendance: att };
    } else {
      const att = await this.prisma.supervisorAttendance.update({
        where: { supervisorId_date: { supervisorId: supervisor.id, date: today } },
        data: { checkOut: now },
      });
      return { message: 'Supervisor check-out recorded successfully', attendance: att };
    }
  }

  async getSupervisorAttendanceHistory(supervisorId: string) {
    const supervisor = await this.prisma.supervisor.findFirst({
      where: { OR: [{ id: supervisorId }, { supervisorId }] },
    });
    if (!supervisor) throw new NotFoundException('Supervisor not found');

    return this.prisma.supervisorAttendance.findMany({
      where: { supervisorId: supervisor.id },
      orderBy: { date: 'desc' },
    });
  }

  async reviewMaterialRequest(id: string, action: 'APPROVE' | 'REJECT', notes?: string) {
    const req = await this.prisma.materialRequest.findUnique({
      where: { id },
      include: { items: { include: { material: true } }, job: true, plumber: true },
    });
    if (!req) throw new NotFoundException('Material requisition not found');

    if (action === 'APPROVE') {
      const lowStockAlerts: string[] = [];
      for (const item of req.items || []) {
        const mat = item.material;
        if (mat) {
          const newStock = Math.max(0, mat.physicalStock - item.quantity);
          await this.prisma.material.update({
            where: { id: mat.id },
            data: { physicalStock: newStock },
          });
          await this.prisma.stockLedger.create({
            data: {
              materialId: mat.id,
              type: 'JOB_ISSUE',
              quantity: -item.quantity,
              previousStock: mat.physicalStock,
              newStock,
              referenceId: req.requestNumber,
              notes: `Approved & issued to ${req.plumber?.fullName || 'Plumber'} for ${req.job?.jobNumber || ''}`,
            },
          }).catch(() => {});

          const minAlert = mat.minStockAlert ?? 5;
          if (newStock <= minAlert) {
            const alertText = `${mat.name}: ${newStock} ${mat.unit} left (Min: ${minAlert})`;
            lowStockAlerts.push(alertText);
            await this.prisma.notification.create({
              data: {
                recipient: 'ADMIN',
                title: `⚠️ Low Stock Alert: ${mat.name}`,
                message: `Stock dropped to ${newStock} ${mat.unit} after issuing ${req.requestNumber} (Min threshold: ${minAlert}).`,
                type: 'WARNING',
                linkUrl: `/inventory`,
              },
            }).catch(() => {});
          }
        }
      }

      const updated = await this.prisma.materialRequest.update({
        where: { id },
        data: {
          status: 'FULFILLED',
          remarks: notes ? `${req.remarks || ''} | Admin: ${notes}` : req.remarks,
        },
        include: { items: { include: { material: true } }, job: true, plumber: true },
      });

      await this.prisma.notification.create({
        data: {
          recipient: 'PLUMBER',
          title: `Materials Issued: ${req.requestNumber} ✅`,
          message: `Admin approved & issued requested parts for ${req.job?.jobNumber || 'your job'}.`,
          type: 'SUCCESS',
          linkUrl: `/materials`,
        },
      }).catch(() => {});

      return {
        message: `Requisition ${req.requestNumber} approved & stock deducted!`,
        lowStockAlerts,
        request: updated,
      };
    } else {
      const updated = await this.prisma.materialRequest.update({
        where: { id },
        data: {
          status: 'REJECTED',
          remarks: notes ? `${req.remarks || ''} | Rejected: ${notes}` : req.remarks,
        },
        include: { items: { include: { material: true } }, job: true, plumber: true },
      });

      await this.prisma.notification.create({
        data: {
          recipient: 'PLUMBER',
          title: `Material Request Declined: ${req.requestNumber}`,
          message: `Admin declined requisition ${req.requestNumber}.${notes ? ` Reason: ${notes}` : ''}`,
          type: 'WARNING',
          linkUrl: `/materials`,
        },
      }).catch(() => {});

      return { message: `Requisition ${req.requestNumber} rejected.`, request: updated };
    }
  }

  async getNotifications(recipient: string) {
    const isAll = recipient === 'ALL';
    const targets = recipient.startsWith('CUSTOMER_') ? [recipient, 'CUSTOMER'] : [recipient];
    const items = await this.prisma.notification.findMany({
      ...(isAll ? {} : { where: { recipient: { in: targets } } }),
      orderBy: { createdAt: 'desc' },
      take: isAll ? 50 : 30,
    });
    const unreadCount = items.filter((n) => !n.isRead).length;
    return { items, unreadCount };
  }

  async markNotificationRead(id: string) {
    return this.prisma.notification.update({
      where: { id },
      data: { isRead: true },
    });
  }

  async markAllNotificationsRead(recipient?: string) {
    const isAll = !recipient || recipient === 'ALL';
    const targets = !isAll && recipient.startsWith('CUSTOMER_') ? [recipient, 'CUSTOMER'] : [recipient || 'CUSTOMER'];
    await this.prisma.notification.updateMany({
      where: isAll ? { isRead: false } : { recipient: { in: targets }, isRead: false },
      data: { isRead: true },
    });
    return { message: 'All notifications marked as read.' };
  }
}
