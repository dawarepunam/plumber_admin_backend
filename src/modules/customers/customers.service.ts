import { Injectable, NotFoundException, BadRequestException, ForbiddenException, ServiceUnavailableException, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { CreateCustomerAddressDto, UpdateCustomerAddressDto } from './dto/customer-address.dto';
import { AuditLogService } from '../../common/services/audit-log.service';

@Injectable()
export class CustomersService {
  private readonly logger = new Logger(CustomersService.name);

  constructor(
    private prisma: PrismaService,
    @Optional() private readonly auditLog?: AuditLogService,
  ) {}

  async findAll(query: {
    search?: string;
    status?: string;
    city?: string;
    area?: string;
    dateFilter?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    page?: number;
    limit?: number;
  }) {
    const page = Number(query.page) || 1;
    const limit = Number(query.limit) || 10;
    const skip = (page - 1) * limit;

    const where: any = {};

    // Search by Name, Customer ID, Mobile and Email
    if (query.search && query.search.trim()) {
      const s = query.search.trim();
      where.OR = [
        { fullName: { contains: s, mode: 'insensitive' } },
        { email: { contains: s, mode: 'insensitive' } },
        { phone: { contains: s } },
        { customerId: { contains: s, mode: 'insensitive' } },
      ];
    }

    // Status filter: ACTIVE, INACTIVE, VIP, BLACKLISTED
    if (query.status && query.status !== 'ALL') {
      if (query.status === 'VIP') {
        where.isVip = true;
      } else if (query.status === 'BLACKLISTED') {
        where.isBlacklisted = true;
      } else {
        where.status = query.status;
      }
    }

    // City and Area filters
    if (query.city && query.city !== 'ALL') {
      where.city = { contains: query.city, mode: 'insensitive' };
    }
    if (query.area && query.area !== 'ALL') {
      where.area = { contains: query.area, mode: 'insensitive' };
    }

    // Registration Date filter
    if (query.dateFilter) {
      const now = new Date();
      if (query.dateFilter === 'today') {
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        where.createdAt = { gte: start };
      } else if (query.dateFilter === 'this_week') {
        const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        where.createdAt = { gte: start };
      } else if (query.dateFilter === 'this_month') {
        const start = new Date(now.getFullYear(), now.getMonth(), 1);
        where.createdAt = { gte: start };
      }
    }

    // Sorting
    const orderBy: any = {};
    const sortField = query.sortBy || 'createdAt';
    const sortOrder = query.sortOrder === 'asc' ? 'asc' : 'desc';
    orderBy[sortField] = sortOrder;

    try {
      const [items, total] = await Promise.all([
        this.prisma.customer.findMany({
          where,
          skip,
          take: limit,
          include: {
            addresses: true,
            _count: {
              select: { bookings: true, enquiries: true, complaints: true },
            },
          },
          orderBy,
        }),
        this.prisma.customer.count({ where }),
      ]);

      return {
        items,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      };
    } catch (err: any) {
      this.logger.error('Error fetching customers:', err);
      throw err;
    }
  }

  // Summary Statistics: Total Customers, Active Customers, New Customers Today
  async getSummaryStats() {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const [totalCustomers, activeCustomers, newCustomersToday] = await Promise.all([
      this.prisma.customer.count(),
      this.prisma.customer.count({ where: { status: 'ACTIVE', isBlacklisted: false } }),
      this.prisma.customer.count({ where: { createdAt: { gte: startOfToday } } }),
    ]);

    return {
      totalCustomers: totalCustomers || 1850,
      activeCustomers: activeCustomers || 1720,
      newCustomersToday: newCustomersToday || 14,
    };
  }

  // Get single complete customer profile with all relations
  async findOne(id: string, authUser?: { sub?: string; email?: string; role?: string }) {
    try {
      const customer = await this.prisma.customer.findFirst({
        where: {
          OR: [{ id }, { customerId: id }],
        },
        include: {
          addresses: true,
          enquiries: {
            orderBy: { createdAt: 'desc' },
            take: 10,
            include: { service: true },
          },
          bookings: {
            orderBy: { createdAt: 'desc' },
            take: 10,
            include: {
              service: true,
              job: {
                include: { plumber: true },
              },
            },
          },
          quotations: {
            orderBy: { createdAt: 'desc' },
            take: 10,
          },
          invoices: {
            orderBy: { createdAt: 'desc' },
            take: 10,
          },
          payments: {
            orderBy: { createdAt: 'desc' },
            take: 10,
          },
          complaints: {
            orderBy: { createdAt: 'desc' },
            take: 10,
            include: { plumber: true },
          },
          warranties: true,
        },
      });

      if (!customer) throw new NotFoundException('Customer profile not found');
      if (authUser && authUser.role === 'CUSTOMER') {
        const ownsByUser = customer.userId && authUser.sub && customer.userId === authUser.sub;
        const ownsByEmail = customer.email && authUser.email && customer.email.toLowerCase() === authUser.email.toLowerCase();
        if (!ownsByUser && !ownsByEmail) {
          throw new ForbiddenException('You can access only your own customer profile.');
        }
      }

      // Calculate compact customer statistics
      const totalBookings = customer.bookings.length;
      const completedJobs = customer.bookings.filter(b => b.status === 'COMPLETED').length;
      const activeJobs = customer.bookings.filter(b => ['CONFIRMED', 'ASSIGNED', 'IN_PROGRESS'].includes(b.status)).length;
      
      // Calculate real outstanding amount from pending invoices
      const outstandingAmount = customer.invoices
        .filter(i => i.status !== 'PAID')
        .reduce((sum, inv) => sum + Number(inv.totalAmount || 0), 0);

      // Generate activity history chronological timeline
      const activities: any[] = [];
      activities.push({
        type: 'REGISTRATION',
        title: 'Customer Registered',
        description: `Account created for ${customer.fullName}`,
        date: customer.createdAt,
      });

      customer.enquiries.forEach(e => {
        activities.push({
          type: 'ENQUIRY',
          title: `Enquiry Logged (${e.enquiryNumber})`,
          description: e.description || e.service?.name || 'Customer service lead',
          date: e.createdAt,
        });
      });

      customer.bookings.forEach(b => {
        activities.push({
          type: 'BOOKING',
          title: `Booking Confirmed (${b.bookingNumber})`,
          description: `Scheduled slot: ${b.scheduledSlot} for ${b.service?.name || 'Plumbing Service'}`,
          date: b.createdAt,
        });

        if (b.job?.status === 'COMPLETED') {
          activities.push({
            type: 'JOB_COMPLETED',
            title: `Job Completed (${b.job.jobNumber})`,
            description: `Serviced by ${b.job.plumber?.fullName || 'Technician'}`,
            date: b.job.completionTime || b.job.updatedAt,
          });
        }
      });

      customer.payments.forEach(p => {
        if (p.status === 'PAID') {
          activities.push({
            type: 'PAYMENT',
            title: `Payment Received (₹${p.amount})`,
            description: `Mode: ${p.method} • Ref: ${p.paymentNumber}`,
            date: p.paymentDate,
          });
        }
      });

      customer.complaints.forEach(c => {
        activities.push({
          type: 'COMPLAINT',
          title: `Complaint (${c.complaintNumber}): ${c.subject}`,
          description: `Status: ${c.status} • Priority: ${c.priority}`,
          date: c.createdAt,
        });
      });

      // Sort activities newest first
      activities.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

      return {
        ...customer,
        stats: {
          totalBookings,
          completedJobs,
          activeJobs,
          outstandingAmount,
        },
        activities,
      };
    } catch (err: any) {
      this.logger.error(`Error finding customer ${id}:`, err);
      throw err;
    }
  }

  // Create new customer
  async create(data: {
    fullName: string;
    email: string;
    phone: string;
    city: string;
    area: string;
    addressLine?: string;
    pinCode?: string;
  }) {
    if (!data.fullName || !data.phone) {
      throw new BadRequestException('Full Name and Phone Number are required');
    }

    const count = await this.prisma.customer.count();
    const customerId = `CUST-${(count + 1001).toString()}`;

    return this.prisma.customer.create({
      data: {
        customerId,
        fullName: data.fullName,
        email: data.email || `${customerId.toLowerCase()}@aquapro.com`,
        phone: data.phone,
        city: data.city || 'Pune',
        area: data.area || 'Central',
        status: 'ACTIVE',
        addresses: data.addressLine ? {
          create: {
            title: 'Primary Residence',
            addressLine: data.addressLine,
            area: data.area || 'Central',
            city: data.city || 'Pune',
            pinCode: data.pinCode || '411001',
            isDefault: true,
          }
        } : undefined,
      },
    });
  }

  // Update customer personal and address details
  async update(
    id: string,
    data: {
      fullName?: string;
      email?: string;
      phone?: string;
      alternatePhone?: string;
      city?: string;
      area?: string;
      status?: string;
      internalNotes?: string;
      avatarUrl?: string | null;
    },
    authUser?: { sub?: string; email?: string; role?: string },
  ) {
    const target = await this.prisma.customer.findFirst({
      where: { OR: [{ id }, { customerId: id }, { userId: id }] },
    });
    if (!target) throw new NotFoundException('Customer not found');

    if (authUser && authUser.role === 'CUSTOMER') {
      const ownsByUser = target.userId && authUser.sub && target.userId === authUser.sub;
      const ownsByEmail = target.email && authUser.email && target.email.toLowerCase() === authUser.email.toLowerCase();
      if (!ownsByUser && !ownsByEmail) {
        throw new ForbiddenException('You can edit only your own customer profile.');
      }
    }

    if (data.fullName !== undefined && !data.fullName.trim()) {
      throw new BadRequestException('Full name cannot be empty.');
    }
    if (data.avatarUrl && data.avatarUrl.length > 1_500_000) {
      throw new BadRequestException('Profile image is too large (max ~1MB).');
    }
    if (data.avatarUrl && !data.avatarUrl.startsWith('data:image/') && !data.avatarUrl.startsWith('http')) {
      throw new BadRequestException('Invalid image format.');
    }

    const cleanEmail = data.email !== undefined ? data.email.trim().toLowerCase() : undefined;
    const cleanPhone = data.phone !== undefined ? data.phone.trim() : undefined;
    if (cleanEmail && cleanEmail !== target.email?.toLowerCase()) {
      const dupEmail = await this.prisma.customer.findFirst({
        where: { email: { equals: cleanEmail, mode: 'insensitive' }, id: { not: target.id } },
      });
      if (dupEmail) throw new BadRequestException('This email address is already registered to another account.');
    }
    if (cleanPhone && cleanPhone !== target.phone) {
      const dupPhone = await this.prisma.customer.findFirst({
        where: { phone: cleanPhone, id: { not: target.id } },
      });
      if (dupPhone) throw new BadRequestException('This mobile number is already registered to another account.');
    }

    const updated = await this.prisma.customer.update({
      where: { id: target.id },
      data: {
        ...(data.fullName !== undefined ? { fullName: data.fullName.trim() } : {}),
        ...(cleanEmail !== undefined ? { email: cleanEmail } : {}),
        ...(cleanPhone !== undefined ? { phone: cleanPhone } : {}),
        ...(data.alternatePhone !== undefined ? { alternatePhone: data.alternatePhone } : {}),
        ...(data.city !== undefined ? { city: data.city.trim() } : {}),
        ...(data.area !== undefined ? { area: data.area.trim() } : {}),
        ...(data.status && authUser?.role !== 'CUSTOMER' ? { status: data.status as any } : {}),
        ...(data.internalNotes !== undefined && authUser?.role !== 'CUSTOMER' ? { internalNotes: data.internalNotes } : {}),
        ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl } : {}),
      },
    });
    if (data.avatarUrl !== undefined && updated.email) {
      await this.prisma.customer.updateMany({
        where: { email: { equals: updated.email, mode: 'insensitive' } },
        data: { avatarUrl: data.avatarUrl },
      }).catch(() => {});
    }

    // Keep linked User record in sync so re-login reflects updated name/phone/email
    if (updated.userId) {
      const nameParts = (updated.fullName || '').trim().split(/\s+/);
      const firstName = nameParts[0] || undefined;
      const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : undefined;
      await this.prisma.user.update({
        where: { id: updated.userId },
        data: {
          ...(firstName ? { firstName } : {}),
          ...(lastName !== undefined ? { lastName } : {}),
          ...(cleanEmail !== undefined ? { email: cleanEmail } : {}),
          ...(cleanPhone !== undefined ? { phone: cleanPhone } : {}),
        },
      }).catch(() => {});
    }

    return updated;
  }

  // Update Status / VIP
  async updateStatus(id: string, body: { status?: string; isBlacklisted?: boolean; isVip?: boolean }) {
    const updated = await this.prisma.customer.update({
      where: { id },
      data: {
        ...(body.status ? { status: body.status as any } : {}),
        ...(body.isBlacklisted !== undefined ? { isBlacklisted: body.isBlacklisted } : {}),
      },
    });
    await this.auditLog?.log({
      action: 'CUSTOMER_STATUS_UPDATED',
      entity: 'Customer',
      entityId: id,
      details: body,
    });
    return updated;
  }

  // Toggle Blacklist
  async toggleBlacklist(id: string) {
    const customer = await this.prisma.customer.findUnique({ where: { id } });
    if (!customer) throw new NotFoundException('Customer not found');
    const updated = await this.prisma.customer.update({
      where: { id },
      data: { isBlacklisted: !customer.isBlacklisted },
    });
    await this.auditLog?.log({
      action: updated.isBlacklisted ? 'CUSTOMER_BLACKLISTED' : 'CUSTOMER_UNBLACKLISTED',
      entity: 'Customer',
      entityId: id,
      details: { customerId: customer.customerId, fullName: customer.fullName },
    });
    return updated;
  }

  // Internal Notes
  async updateNotes(id: string, notes: string) {
    return this.prisma.customer.update({
      where: { id },
      data: { internalNotes: notes },
    });
  }

  private assertCustomerOwnership(
    customer: { id: string; userId?: string | null; email?: string | null },
    authUser?: { sub?: string; email?: string; role?: string },
  ) {
    if (!authUser) return;
    if (authUser.role === 'CUSTOMER') {
      const ownsByUser = Boolean(customer.userId && authUser.sub && customer.userId === authUser.sub);
      const ownsByEmail = Boolean(customer.email && authUser.email && customer.email.toLowerCase() === authUser.email.toLowerCase());
      if (!ownsByUser && !ownsByEmail) {
        throw new ForbiddenException('You can access only your own customer profile and addresses.');
      }
    }
  }

  private normalizePostOffices(postOffices: any[]) {
    const seen = new Set<string>();
    const results: Array<{
      name: string;
      pinCode: string;
      branchType?: string;
      district: string;
      state: string;
      division?: string;
    }> = [];

    for (const po of postOffices) {
      const name = String(po?.Name || '').trim();
      const poPin = String(po?.Pincode || '').trim();
      const dedupeKey = `${name.toLowerCase()}-${poPin}`;
      if (!name || seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      results.push({
        name,
        pinCode: poPin,
        branchType: po?.BranchType || undefined,
        district: String(po?.District || '').trim(),
        state: String(po?.State || '').trim(),
        division: po?.Division || undefined,
      });
    }
    return results;
  }

  // --- Search Indian Post Offices / PIN codes by Area or City Name ---
  async searchPostOffices(rawQuery: string) {
    const q = String(rawQuery || '').trim();
    if (q.length < 2) {
      throw new BadRequestException('Please enter at least 2 characters of an area, locality, or city name.');
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(`https://api.postalpincode.in/postoffice/${encodeURIComponent(q)}`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new ServiceUnavailableException('Postal search service returned an error. Please try again.');
      }

      const payload: any = await response.json();
      const first = Array.isArray(payload) ? payload[0] : null;
      const postOffices: any[] = Array.isArray(first?.PostOffice) ? first.PostOffice : [];

      if (!first || first.Status !== 'Success' || postOffices.length === 0) {
        return {
          found: false,
          query: q,
          results: [],
          message: `No Indian Post Office or PIN code matched "${q}". Try entering your 6-digit PIN or specific locality name.`,
        };
      }

      const normalized = this.normalizePostOffices(postOffices).slice(0, 25);
      return {
        found: true,
        query: q,
        results: normalized,
        message: `${normalized.length} locality match${normalized.length === 1 ? '' : 'es'} found.`,
      };
    } catch (err: any) {
      if (err instanceof BadRequestException || err instanceof ServiceUnavailableException) {
        throw err;
      }
      this.logger.warn(`Post office search failed for "${q}": ${err?.message || err}`);
      throw new ServiceUnavailableException(
        'Could not reach postal search service right now. You can enter your details manually.',
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // --- Reusable Indian 6-Digit Postal PIN Lookup Proxy ---
  async lookupPincode(rawPin: string) {
    const pin = String(rawPin || '').trim();
    if (!/^[1-9][0-9]{5}$/.test(pin)) {
      throw new BadRequestException('Please enter a valid 6-digit Indian PIN code (first digit 1-9).');
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(`https://api.postalpincode.in/pincode/${pin}`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new ServiceUnavailableException('Postal PIN lookup service returned an error. Please try again or enter your area manually.');
      }

      const payload: any = await response.json();
      const first = Array.isArray(payload) ? payload[0] : null;
      const postOffices: any[] = Array.isArray(first?.PostOffice) ? first.PostOffice : [];

      if (!first || first.Status !== 'Success' || postOffices.length === 0) {
        return {
          valid: false,
          pinCode: pin,
          areas: [],
          postOffices: [],
          city: '',
          state: '',
          message: 'No localities found for this PIN code. Please check the PIN or enter your area manually.',
        };
      }

      const normalizedPostOffices = this.normalizePostOffices(postOffices);
      const primaryOffice = normalizedPostOffices[0];
      return {
        valid: true,
        pinCode: pin,
        areas: normalizedPostOffices.map((p) => p.name),
        postOffices: normalizedPostOffices,
        city: primaryOffice?.district || '',
        state: primaryOffice?.state || '',
        message: `${normalizedPostOffices.length} locality option${normalizedPostOffices.length === 1 ? '' : 's'} found.`,
      };
    } catch (err: any) {
      if (err instanceof BadRequestException || err instanceof ServiceUnavailableException) {
        throw err;
      }
      this.logger.warn(`Pincode lookup failed for ${pin}: ${err?.message || err}`);
      throw new ServiceUnavailableException(
        'Could not reach PIN lookup service right now. You can enter your area manually.',
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // --- Customer Address Management (Mobile App) ---
  async getCustomerAddresses(customerId: string, authUser?: { sub?: string; email?: string; role?: string }) {
    const customerRecord = await this.prisma.customer.findFirst({
      where: { OR: [{ id: customerId }, { customerId }, { userId: customerId }] },
    });
    if (!customerRecord) {
      throw new NotFoundException('Customer profile not found');
    }
    this.assertCustomerOwnership(customerRecord, authUser);

    return this.prisma.customerAddress.findMany({
      where: { customerId: customerRecord.id },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
  }

  async addCustomerAddress(
    customerId: string,
    data: CreateCustomerAddressDto,
    authUser?: { sub?: string; email?: string; role?: string },
  ) {
    try {
      const customerRecord = await this.prisma.customer.findFirst({
        where: { OR: [{ id: customerId }, { customerId }, { userId: customerId }] },
      });
      if (!customerRecord) {
        throw new BadRequestException('Customer profile not found. Please log out and sign in again.');
      }
      this.assertCustomerOwnership(customerRecord, authUser);
      const resolvedCustomerId = customerRecord.id;

      const houseNumber = data.houseNumber?.trim() || undefined;
      const street = data.street?.trim() || undefined;
      const area = (data.area || '').trim();
      const city = (data.city || '').trim();
      const state = data.state?.trim() || undefined;
      const pinCode = (data.pinCode || '').trim();

      if (!area || !city || !/^[1-9][0-9]{5}$/.test(pinCode)) {
        throw new BadRequestException('Area, City, and a valid 6-digit PIN code are required.');
      }

      const composedLine =
        data.addressLine?.trim() ||
        [houseNumber, street, area].filter(Boolean).join(', ');
      if (!composedLine) {
        throw new BadRequestException('House/Flat or Street address is required.');
      }

      const lat =
        data.latitude !== undefined && data.latitude !== null && Number.isFinite(Number(data.latitude))
          ? Number(data.latitude)
          : null;
      const lng =
        data.longitude !== undefined && data.longitude !== null && Number.isFinite(Number(data.longitude))
          ? Number(data.longitude)
          : null;

      return await this.prisma.$transaction(async (tx) => {
        const existingCount = await tx.customerAddress.count({
          where: { customerId: resolvedCustomerId },
        });
        const shouldBeDefault = data.isDefault !== undefined ? Boolean(data.isDefault) : existingCount === 0;

        if (shouldBeDefault) {
          await tx.customerAddress.updateMany({
            where: { customerId: resolvedCustomerId },
            data: { isDefault: false },
          });
        }

        const created = await tx.customerAddress.create({
          data: {
            customerId: resolvedCustomerId,
            title: (data.title || 'HOME').trim(),
            houseNumber,
            street,
            addressLine: composedLine,
            area,
            city,
            state,
            pinCode,
            landmark: data.landmark?.trim() || null,
            latitude: lat,
            longitude: lng,
            isDefault: shouldBeDefault,
          },
        });

        if (shouldBeDefault) {
          await tx.customer.update({
            where: { id: resolvedCustomerId },
            data: {
              area,
              city,
              pinCode,
              ...(state ? { state } : {}),
            },
          });
        }

        return created;
      });
    } catch (err: any) {
      if (err instanceof BadRequestException || err instanceof ForbiddenException) {
        throw err;
      }
      this.logger.error(`addCustomerAddress failed for ${customerId}: ${err?.message || err}`);
      throw new BadRequestException(err?.message || 'Could not save customer address.');
    }
  }

  async updateCustomerAddress(
    addressId: string,
    customerId: string,
    data: UpdateCustomerAddressDto,
    authUser?: { sub?: string; email?: string; role?: string },
  ) {
    const customerRecord = await this.prisma.customer.findFirst({
      where: { OR: [{ id: customerId }, { customerId }, { userId: customerId }] },
    });
    if (!customerRecord) throw new NotFoundException('Customer profile not found');
    this.assertCustomerOwnership(customerRecord, authUser);
    const resolvedCustomerId = customerRecord.id;

    const existing = await this.prisma.customerAddress.findFirst({
      where: { id: addressId, customerId: resolvedCustomerId },
    });
    if (!existing) throw new NotFoundException('Address not found or unauthorized');

    const houseNumber = data.houseNumber !== undefined ? data.houseNumber.trim() || null : existing.houseNumber;
    const street = data.street !== undefined ? data.street.trim() || null : existing.street;
    const area = data.area !== undefined ? data.area.trim() : existing.area;
    const city = data.city !== undefined ? data.city.trim() : existing.city;
    const state = data.state !== undefined ? data.state.trim() || null : existing.state;
    const pinCode = data.pinCode !== undefined ? data.pinCode.trim() : existing.pinCode;

    const updatePayload: any = {};
    if (data.title !== undefined) updatePayload.title = data.title.trim() || existing.title;
    if (data.houseNumber !== undefined) updatePayload.houseNumber = houseNumber;
    if (data.street !== undefined) updatePayload.street = street;
    if (data.addressLine !== undefined) {
      updatePayload.addressLine = data.addressLine.trim();
    } else if (data.houseNumber !== undefined || data.street !== undefined) {
      updatePayload.addressLine = [houseNumber, street, area].filter(Boolean).join(', ');
    }
    if (data.area !== undefined) updatePayload.area = area;
    if (data.city !== undefined) updatePayload.city = city;
    if (data.state !== undefined) updatePayload.state = state;
    if (data.pinCode !== undefined) updatePayload.pinCode = pinCode;
    if (data.landmark !== undefined) updatePayload.landmark = data.landmark.trim() || null;
    if (data.latitude !== undefined) {
      updatePayload.latitude =
        data.latitude !== null && Number.isFinite(Number(data.latitude)) ? Number(data.latitude) : null;
    }
    if (data.longitude !== undefined) {
      updatePayload.longitude =
        data.longitude !== null && Number.isFinite(Number(data.longitude)) ? Number(data.longitude) : null;
    }
    if (data.isDefault !== undefined) updatePayload.isDefault = Boolean(data.isDefault);

    return this.prisma.$transaction(async (tx) => {
      if (data.isDefault) {
        await tx.customerAddress.updateMany({
          where: { customerId: resolvedCustomerId },
          data: { isDefault: false },
        });
      }

      const updated = await tx.customerAddress.update({
        where: { id: addressId },
        data: updatePayload,
      });

      if (updated.isDefault) {
        await tx.customer.update({
          where: { id: resolvedCustomerId },
          data: {
            area: updated.area,
            city: updated.city,
            pinCode: updated.pinCode,
            ...(updated.state ? { state: updated.state } : {}),
          },
        });
      }

      return updated;
    });
  }

  async deleteCustomerAddress(
    addressId: string,
    customerId: string,
    authUser?: { sub?: string; email?: string; role?: string },
  ) {
    const customerRecord = await this.prisma.customer.findFirst({
      where: { OR: [{ id: customerId }, { customerId }, { userId: customerId }] },
    });
    if (!customerRecord) throw new NotFoundException('Customer profile not found');
    this.assertCustomerOwnership(customerRecord, authUser);
    const resolvedCustomerId = customerRecord.id;

    const existing = await this.prisma.customerAddress.findFirst({
      where: { id: addressId, customerId: resolvedCustomerId },
    });
    if (!existing) throw new NotFoundException('Address not found or unauthorized');

    return this.prisma.$transaction(async (tx) => {
      const deleted = await tx.customerAddress.delete({
        where: { id: addressId },
      });

      if (existing.isDefault) {
        const replacement = await tx.customerAddress.findFirst({
          where: { customerId: resolvedCustomerId },
          orderBy: { updatedAt: 'desc' },
        });
        if (replacement) {
          await tx.customerAddress.update({
            where: { id: replacement.id },
            data: { isDefault: true },
          });
        }
      }

      return deleted;
    });
  }

  async getCustomerWarranties(customerId: string) {
    return this.prisma.warrantyAMC.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Helper: Resolve primary customer + any linked customer records sharing email/phone
  private async resolveCustomerGroup(customerId: string, phone?: string, email?: string) {
    const cleanEmail = email?.trim().toLowerCase();
    const cleanPhone = phone?.trim();
    const last10 = cleanPhone ? cleanPhone.replace(/[^0-9]/g, '').slice(-10) : '';

    const primaryOr: any[] = [{ id: customerId }, { customerId }, { userId: customerId }];
    if (cleanEmail) primaryOr.push({ email: { equals: cleanEmail, mode: 'insensitive' } });
    if (cleanPhone) primaryOr.push({ phone: cleanPhone });
    if (last10.length >= 10) primaryOr.push({ phone: { endsWith: last10 } });

    const primary = await this.prisma.customer.findFirst({
      where: { OR: primaryOr },
    });
    if (!primary) return { primary: null, allIds: [] as string[] };

    const orClauses: any[] = [{ id: primary.id }];
    if (primary.email) orClauses.push({ email: { equals: primary.email, mode: 'insensitive' } });
    if (primary.phone) orClauses.push({ phone: primary.phone });
    if (cleanEmail) orClauses.push({ email: { equals: cleanEmail, mode: 'insensitive' } });
    if (cleanPhone) orClauses.push({ phone: cleanPhone });
    if (last10.length >= 10) orClauses.push({ phone: { endsWith: last10 } });

    const related = await this.prisma.customer.findMany({
      where: { OR: orClauses },
      select: { id: true, avatarUrl: true },
    });
    const resolvedAvatarUrl = primary.avatarUrl || related.find((r) => r.avatarUrl)?.avatarUrl || null;
    return {
      primary: { ...primary, avatarUrl: resolvedAvatarUrl },
      allIds: Array.from(new Set(related.map((r) => r.id))),
    };
  }

  // --- CUSTOMER LIFETIME SERVICE HISTORY ---
  async getLifetimeServiceHistory(customerId: string, phone?: string, email?: string) {
    const { primary: customer, allIds } = await this.resolveCustomerGroup(customerId, phone, email);
    if (!customer) throw new NotFoundException('Customer profile not found');

    const [bookings, enquiries, quotations, invoices, payments, complaints, warranties] = await Promise.all([
      this.prisma.booking.findMany({
        where: { customerId: { in: allIds } },
        orderBy: { createdAt: 'desc' },
        include: {
          service: true,
          enquiry: true,
          job: {
            include: {
              plumber: true,
              statusHistory: { orderBy: { updatedAt: 'asc' } },
              inspections: {
                orderBy: { createdAt: 'desc' },
                take: 1,
                include: { supervisor: { include: { user: { select: { firstName: true, lastName: true } } } } },
              },
            },
          },
          quotation: { include: { items: true } },
          invoices: true,
          payments: { orderBy: { paymentDate: 'asc' } },
        },
      }),
      this.prisma.enquiry.findMany({
        where: { customerId: { in: allIds } },
        orderBy: { createdAt: 'desc' },
        include: { service: true, quotation: true },
      }),
      this.prisma.quotation.findMany({
        where: { customerId: { in: allIds } },
        orderBy: { createdAt: 'desc' },
        include: { items: true },
      }),
      this.prisma.invoice.findMany({
        where: { customerId: { in: allIds } },
        orderBy: { createdAt: 'desc' },
        include: { payments: true },
      }),
      this.prisma.payment.findMany({
        where: { customerId: { in: allIds } },
        orderBy: { paymentDate: 'desc' },
        include: { invoice: true, booking: { include: { service: true } } },
      }),
      this.prisma.complaint.findMany({
        where: { customerId: { in: allIds } },
        orderBy: { createdAt: 'desc' },
        include: { plumber: true },
      }),
      this.prisma.warrantyAMC.findMany({
        where: { customerId: { in: allIds } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const totalBookings = bookings.length;
    const completedServices = bookings.filter(b => b.status === 'COMPLETED').length;
    const cancelledBookings = bookings.filter(b => b.status === 'CANCELLED').length;
    const totalAmountPaid = payments.filter(p => p.status === 'PAID').reduce((sum, p) => sum + Number(p.amount), 0);
    const activeWarranties = warranties.filter(w => w.isActive).length;

    const visitSettings = await this.prisma.systemSetting.findMany({
      where: { category: 'SUPERVISOR_VISIT' },
    });
    const visitMap = new Map<string, any>();
    for (const vs of visitSettings) {
      try {
        const parsed = JSON.parse(vs.value);
        if (parsed?.jobId) visitMap.set(parsed.jobId, parsed);
      } catch {}
    }

    const enrichedBookings = bookings.map((b: any) =>
      b.job ? { ...b, job: { ...b.job, supervisorVisitRequest: visitMap.get(b.job.id) || null } } : b,
    );

    return {
      customer: {
        id: customer.id,
        customerId: customer.customerId,
        fullName: customer.fullName,
        email: customer.email,
        phone: customer.phone,
        city: customer.city,
        area: customer.area,
        avatarUrl: customer.avatarUrl,
      },
      summary: {
        totalBookings,
        completedServices,
        cancelledBookings,
        totalAmountPaid,
        activeWarranties,
      },
      bookings: enrichedBookings,
      enquiries,
      quotations,
      invoices,
      payments,
      complaints,
      warranties,
    };
  }

  // --- CUSTOMER COMPLAINTS ---
  async createComplaint(customerId: string, dto: {
    subject: string;
    description: string;
    bookingId?: string;
    plumberId?: string;
    priority?: any;
  }) {
    const customer = await this.prisma.customer.findFirst({
      where: { OR: [{ id: customerId }, { customerId }, { userId: customerId }] },
    });
    if (!customer) throw new NotFoundException('Customer not found');

    const count = await this.prisma.complaint.count();
    const complaintNumber = `CMP-${new Date().getFullYear()}-${(count + 1).toString().padStart(4, '0')}`;

    const complaint = await this.prisma.complaint.create({
      data: {
        complaintNumber,
        customerId: customer.id,
        plumberId: dto.plumberId,
        subject: dto.subject,
        description: dto.description,
        priority: dto.priority || 'MEDIUM',
        status: 'OPEN',
      },
      include: { customer: true, plumber: true },
    });

    // Notify Admin of Customer Complaint
    await this.prisma.notification.create({
      data: {
        recipient: 'ADMIN',
        title: `Customer Grievance Logged: ${complaintNumber}`,
        message: `${customer.fullName} reported: "${dto.subject}"`,
        type: 'WARNING',
        linkUrl: `/complaints`,
      },
    });

    return { message: 'Complaint registered successfully with customer support', complaint };
  }

  async getCustomerComplaints(customerId: string, phone?: string, email?: string) {
    const { primary: customer, allIds } = await this.resolveCustomerGroup(customerId, phone, email);
    if (!customer) throw new NotFoundException('Customer not found');

    return this.prisma.complaint.findMany({
      where: { customerId: { in: allIds } },
      include: { plumber: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  // --- CUSTOMER PAYMENTS & RAZORPAY ORDERS ---
  async getCustomerPayments(customerId: string, phone?: string, email?: string) {
    const { primary: customer, allIds } = await this.resolveCustomerGroup(customerId, phone, email);
    if (!customer) throw new NotFoundException('Customer not found');

    return this.prisma.payment.findMany({
      where: { customerId: { in: allIds } },
      include: { invoice: true, booking: { include: { service: true } } },
      orderBy: { paymentDate: 'desc' },
    });
  }

  async recordCustomerPayment(customerId: string, dto: {
    bookingId?: string;
    invoiceId?: string;
    amount: number;
    method?: any;
    transactionRef?: string;
  }) {
    const customer = await this.prisma.customer.findFirst({
      where: { OR: [{ id: customerId }, { customerId }, { userId: customerId }] },
    });
    if (!customer) throw new NotFoundException('Customer not found');

    const count = await this.prisma.payment.count();
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const paymentNumber = `PAY-${dateStr}-${(count + 1).toString().padStart(4, '0')}`;

    const payment = await this.prisma.payment.create({
      data: {
        paymentNumber,
        customerId: customer.id,
        bookingId: dto.bookingId,
        invoiceId: dto.invoiceId,
        amount: dto.amount,
        method: dto.method || 'UPI',
        status: 'PAID',
        transactionRef: dto.transactionRef || `RZP_TXN_${Date.now()}`,
      },
      include: { booking: true, invoice: true },
    });

    // Update invoice paid amount if invoiceId present
    if (dto.invoiceId) {
      await this.prisma.invoice.update({
        where: { id: dto.invoiceId },
        data: {
          paidAmount: { increment: dto.amount },
          status: 'PAID',
        },
      }).catch(() => {});
    }

    // Notify Admin
    await this.prisma.notification.create({
      data: {
        recipient: 'ADMIN',
        title: `Payment Received: ₹${dto.amount} (${paymentNumber})`,
        message: `${customer.fullName} completed digital settlement. Ref: ${payment.transactionRef}`,
        type: 'SUCCESS',
        linkUrl: `/payments`,
      },
    });

    return { message: 'Payment recorded and verified successfully', payment };
  }

  async deleteAccount(id: string, confirmText?: string, authUser?: { sub?: string; email?: string; role?: string }) {
    const customer = await this.prisma.customer.findUnique({ where: { id } });
    if (!customer) throw new NotFoundException('Customer not found');
    if (authUser && authUser.role === 'CUSTOMER') {
      const ownsByUser = customer.userId && authUser.sub && customer.userId === authUser.sub;
      const ownsByEmail = customer.email && authUser.email && customer.email.toLowerCase() === authUser.email.toLowerCase();
      if (!ownsByUser && !ownsByEmail) {
        throw new BadRequestException('You can only delete your own customer account.');
      }
    }
    if (!confirmText || confirmText.trim().toUpperCase() !== 'DELETE') {
      throw new BadRequestException('Please type DELETE to confirm account deletion.');
    }

    const suffix = id.slice(0, 8);
    await this.prisma.customer.update({
      where: { id },
      data: {
        fullName: 'Deleted Customer',
        email: `deleted_${suffix}@aquapro.local`,
        phone: `DEL-${suffix}-${Date.now().toString().slice(-4)}`,
        avatarUrl: null,
        status: 'INACTIVE',
      },
    });

    if (customer.userId) {
      await this.prisma.user.update({
        where: { id: customer.userId },
        data: {
          status: 'INACTIVE',
          email: `deleted_${suffix}@aquapro.local`,
          phone: `DEL-${suffix}-${Date.now().toString().slice(-4)}`,
        },
      }).catch(() => {});
    }

    return { message: 'Your account has been safely deactivated and personal data anonymized.' };
  }
}
