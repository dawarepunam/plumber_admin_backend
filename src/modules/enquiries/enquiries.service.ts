import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class EnquiriesService {
  private readonly logger = new Logger(EnquiriesService.name);

  constructor(private prisma: PrismaService) {}

  // 1. Get all enquiries with filtering
  async findAll(query?: { status?: string; priority?: string; search?: string; customerId?: string }) {
    const where: any = {};
    if (query?.customerId) {
      where.customerId = query.customerId;
    }
    if (query?.status && query.status !== 'ALL') {
      where.status = query.status;
    }
    if (query?.priority && query.priority !== 'ALL') {
      where.priority = query.priority;
    }
    if (query?.search && query.search.trim()) {
      const s = query.search.trim();
      where.OR = [
        { enquiryNumber: { contains: s, mode: 'insensitive' } },
        { description: { contains: s, mode: 'insensitive' } },
        { customer: { fullName: { contains: s, mode: 'insensitive' } } },
        { customer: { phone: { contains: s } } },
      ];
    }

    return this.prisma.enquiry.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        customer: {
          include: { addresses: true },
        },
        service: true,
        quotation: true,
        booking: true,
        followUps: { orderBy: { createdAt: 'desc' } },
      },
    });
  }

  // 2. Get single enquiry details
  async findOne(id: string) {
    const enquiry = await this.prisma.enquiry.findFirst({
      where: { OR: [{ id }, { enquiryNumber: id }] },
      include: {
        customer: { include: { addresses: true } },
        service: true,
        quotation: { include: { items: true } },
        booking: { include: { job: true } },
        followUps: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!enquiry) throw new NotFoundException('Enquiry not found');
    return enquiry;
  }

  // 3. Customer Mobile App endpoint: submit new plumbing service request
  async createCustomerRequest(dto: {
    customerId: string;
    serviceId?: string;
    serviceName?: string;
    description: string;
    locationArea: string;
    addressLine?: string;
    city?: string;
    pinCode?: string;
    latitude?: number;
    longitude?: number;
    isManualLocation?: boolean;
    priority?: any;
    preferredDate?: string;
    preferredSlot?: string;
    photos?: string[];
  }) {
    if (!dto.customerId || !dto.description) {
      throw new BadRequestException('Customer ID and problem description are required');
    }

    try {
      // Resolve Customer record safely (supports either Customer.id or User.id)
      const customerRecord = await this.prisma.customer.findFirst({
        where: {
          OR: [{ id: dto.customerId }, { userId: dto.customerId }],
        },
      });
      if (!customerRecord) {
        throw new BadRequestException('Customer profile not found. Please log out and log in again.');
      }

      // Auto-generate unique Enquiry Number: ENQ-YYYYMMDD-XXX-RRR
      const count = await this.prisma.enquiry.count();
      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const randSuffix = Math.floor(100 + Math.random() * 900);
      const enquiryNumber = `ENQ-${dateStr}-${(count + 1).toString().padStart(3, '0')}-${randSuffix}`;

      // Map UI priority ('NORMAL' -> 'MEDIUM') to valid Prisma PriorityLevel enum
      const rawPriority = String(dto.priority || 'MEDIUM').toUpperCase();
      const validPriority: any = ['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY'].includes(rawPriority)
        ? rawPriority
        : 'MEDIUM';

      // Verify serviceId exists if provided so invalid/fallback IDs don't cause FK errors
      let validServiceId: string | undefined = undefined;
      if (dto.serviceId) {
        try {
          const srv = await this.prisma.service.findUnique({ where: { id: dto.serviceId } });
          if (srv) validServiceId = srv.id;
        } catch {
          validServiceId = undefined;
        }
      }

      // Create enquiry in PostgreSQL
      const enquiry = await this.prisma.enquiry.create({
        data: {
          enquiryNumber,
          customerId: customerRecord.id,
          serviceId: validServiceId,
          serviceName: dto.serviceName || 'Plumbing Service Request',
          description: dto.description,
          locationArea: dto.locationArea || dto.city || 'Pune',
          priority: validPriority,
          status: 'NEW',
          photos: Array.isArray(dto.photos) ? dto.photos : [],
        },
        include: {
          customer: true,
          service: true,
        },
      });

      // If manual or real coordinates provided with address, save customer address
      if (dto.addressLine && dto.addressLine.trim()) {
        try {
          await this.prisma.customerAddress.create({
            data: {
              customerId: customerRecord.id,
              title: 'Service Request Site',
              addressLine: dto.addressLine.trim(),
              area: dto.locationArea || 'Pune',
              city: dto.city || 'Pune',
              pinCode: dto.pinCode || '411014',
              latitude: dto.latitude,
              longitude: dto.longitude,
              isDefault: false,
            },
          });
        } catch (addrErr: any) {
          this.logger.warn(`Optional address save skipped: ${addrErr.message}`);
        }
      }

      // Create Event Notification for Admin
      try {
        await this.prisma.notification.create({
          data: {
            recipient: 'ADMIN',
            title: `New Service Request: ${enquiryNumber}`,
            message: `${enquiry.customer?.fullName || 'Customer'} submitted a request for ${dto.serviceName || 'Plumbing'}: "${dto.description.slice(0, 50)}..."`,
            type: validPriority === 'EMERGENCY' ? 'ALERT' : 'INFO',
            linkUrl: `/enquiries`,
          },
        });
      } catch (notifErr: any) {
        this.logger.warn(`Admin notification skipped: ${notifErr.message}`);
      }

      return enquiry;
    } catch (err: any) {
      if (err instanceof BadRequestException || err instanceof NotFoundException) {
        throw err;
      }
      this.logger.error(`createCustomerRequest failed: ${err?.message}`, err?.stack);
      throw new BadRequestException(`Enquiry Error: ${err?.message || 'Database error'}`);
    }
  }

  // 4. Update status & add internal notes
  async updateStatus(id: string, status: any, internalNote?: string) {
    const enquiry = await this.prisma.enquiry.findUnique({ where: { id } });
    if (!enquiry) throw new NotFoundException('Enquiry not found');

    const updated = await this.prisma.enquiry.update({
      where: { id },
      data: { status },
    });

    if (internalNote) {
      await this.prisma.followUp.create({
        data: {
          enquiryId: id,
          notes: internalNote,
          scheduledAt: new Date(),
          completed: true,
        },
      });
    }

    return updated;
  }

  // 5. Convert Enquiry to Confirmed Booking
  async convertToBooking(id: string) {
    const enquiry = await this.prisma.enquiry.findUnique({
      where: { id },
      include: { customer: true, service: true, quotation: true },
    });
    if (!enquiry) throw new NotFoundException('Enquiry not found');

    const count = await this.prisma.booking.count();
    const bookingNumber = `BKG-${Date.now().toString().slice(-6)}`;

    const booking = await this.prisma.booking.create({
      data: {
        bookingNumber,
        customerId: enquiry.customerId,
        serviceId: enquiry.serviceId,
        enquiryId: enquiry.id,
        quotationId: enquiry.quotation?.id,
        scheduledDate: new Date(),
        scheduledSlot: '10:00 AM - 12:00 PM',
        estimatedCost: enquiry.quotation?.totalAmount || enquiry.service?.basePrice || 150.0,
        status: 'CONFIRMED',
      },
    });

    await this.prisma.enquiry.update({
      where: { id },
      data: { status: 'CONVERTED' },
    });

    // Notification
    await this.prisma.notification.create({
      data: {
        recipient: 'ADMIN',
        title: `Booking Confirmed: ${bookingNumber}`,
        message: `Enquiry ${enquiry.enquiryNumber} converted into confirmed booking for ${enquiry.customer?.fullName}`,
        type: 'SUCCESS',
        linkUrl: '/bookings',
      },
    });

    return booking;
  }
}