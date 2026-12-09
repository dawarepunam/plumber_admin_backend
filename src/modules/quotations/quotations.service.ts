import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class QuotationsService {
  private readonly logger = new Logger(QuotationsService.name);

  constructor(private prisma: PrismaService) {}

  async findAll(query?: { status?: string; search?: string; customerId?: string; phone?: string; email?: string }) {
    const where: any = {};
    const customerOr: any[] = [];
    if (query?.customerId) {
      customerOr.push({ customerId: query.customerId });
      customerOr.push({ customer: { userId: query.customerId } });
    }
    if (query?.phone && query.phone.replace(/[^0-9]/g, '').length >= 10) {
      const last10 = query.phone.replace(/[^0-9]/g, '').slice(-10);
      customerOr.push({ customer: { phone: { contains: last10 } } });
    }
    if (query?.email && query.email.includes('@')) {
      customerOr.push({ customer: { email: { equals: query.email.trim(), mode: 'insensitive' } } });
    }
    if (customerOr.length > 0) {
      where.OR = customerOr;
    }
    if (query?.status && query.status !== 'ALL') {
      where.status = query.status;
    }
    if (query?.search && query.search.trim()) {
      const s = query.search.trim();
      where.OR = [
        { quotationNumber: { contains: s, mode: 'insensitive' } },
        { customer: { fullName: { contains: s, mode: 'insensitive' } } },
        { customer: { phone: { contains: s } } },
      ];
    }

    return this.prisma.quotation.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        customer: true,
        enquiry: true,
        items: true,
        booking: true,
      },
    });
  }

  async findOne(id: string) {
    const quotation = await this.prisma.quotation.findFirst({
      where: { OR: [{ id }, { quotationNumber: id }] },
      include: {
        customer: { include: { addresses: true } },
        enquiry: true,
        items: true,
        booking: true,
      },
    });
    if (!quotation) throw new NotFoundException('Quotation not found');
    return quotation;
  }

  // Create professional itemized quotation (supports DRAFT first, then explicit Send)
  async create(dto: {
    customerId: string;
    enquiryId?: string;
    status?: 'DRAFT' | 'SENT';
    validDays?: number;
    taxRatePercent?: number;
    discountAmount?: number;
    advancePercent?: number;
    termsConditions?: string;
    items: Array<{
      serviceId?: string;
      description: string;
      quantity: number;
      unitPrice: number;
    }>;
  }) {
    if (!dto.customerId || !dto.items || !dto.items.length) {
      throw new BadRequestException('Customer and quotation line items are required');
    }

    const count = await this.prisma.quotation.count();
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const quotationNumber = `QUO-${dateStr}-${(count + 1).toString().padStart(3, '0')}`;

    // Decimal-safe calculations
    let subTotal = 0;
    const computedItems = dto.items.map((item) => {
      const qty = Number(item.quantity) || 1;
      const rate = Number(item.unitPrice) || 0;
      const total = qty * rate;
      subTotal += total;
      return {
        serviceId: item.serviceId,
        description: item.description,
        quantity: qty,
        unitPrice: rate,
        totalPrice: total,
      };
    });

    const discount = Number(dto.discountAmount) || 0;
    const taxableAmount = Math.max(0, subTotal - discount);
    const taxRate = Number(dto.taxRatePercent !== undefined ? dto.taxRatePercent : 18.0);
    const taxAmount = Number(((taxableAmount * taxRate) / 100).toFixed(2));
    const grandTotal = Number((taxableAmount + taxAmount).toFixed(2));

    const validDays = Number(dto.validDays) || 14;
    const validUntil = new Date(Date.now() + validDays * 24 * 60 * 60 * 1000);

    const initialStatus = dto.status === 'SENT' ? 'SENT' : 'DRAFT';

    const quotation = await this.prisma.quotation.create({
      data: {
        quotationNumber,
        customerId: dto.customerId,
        enquiryId: dto.enquiryId,
        status: initialStatus,
        subTotal,
        taxRatePercent: taxRate,
        taxAmount,
        discountAmount: discount,
        totalAmount: grandTotal,
        validUntil,
        termsConditions:
          dto.termsConditions ||
          'Payment Terms: Min 30% advance (or 100% full) on confirmation, remaining upon arrival & signoff. 90-day fixture warranty included.',
        items: {
          create: computedItems,
        },
      },
      include: {
        customer: true,
        items: true,
      },
    });

    if (initialStatus === 'SENT') {
      if (dto.enquiryId) {
        await this.prisma.enquiry.update({
          where: { id: dto.enquiryId },
          data: { status: 'QUOTATION_SENT' },
        });
      }

      await this.prisma.notification.create({
        data: {
          recipient: 'CUSTOMER',
          title: `Quotation Prepared: ${quotationNumber}`,
          message: `Your formal estimate for ₹${grandTotal} is ready for review and confirmation.`,
          type: 'INFO',
          linkUrl: `/quotations/${quotation.id}`,
        },
      });
    }

    return quotation;
  }

  // Admin Portal: Explicitly Send a DRAFT quotation to the Customer
  async sendQuotation(id: string) {
    const quotation = await this.prisma.quotation.findUnique({
      where: { id },
      include: { customer: true, items: true },
    });
    if (!quotation) throw new NotFoundException('Quotation not found');

    const updated = await this.prisma.quotation.update({
      where: { id },
      data: {
        status: 'SENT',
        updatedAt: new Date(),
      },
      include: { customer: true, items: true },
    });

    if (quotation.enquiryId) {
      await this.prisma.enquiry.update({
        where: { id: quotation.enquiryId },
        data: { status: 'QUOTATION_SENT' },
      });
    }

    await this.prisma.notification.create({
      data: {
        recipient: 'CUSTOMER',
        title: `Quotation Prepared: ${updated.quotationNumber}`,
        message: `Your formal estimate for ₹${updated.totalAmount} is ready for review and confirmation.`,
        type: 'INFO',
        linkUrl: `/quotations/${updated.id}`,
      },
    });

    return updated;
  }

  // Customer Mobile App: Approve quotation & trigger advance payment
  async approveQuotation(id: string, customerId: string) {
    const quotation = await this.prisma.quotation.findUnique({
      where: { id },
      include: { customer: true, items: true },
    });
    if (!quotation) throw new NotFoundException('Quotation not found');

    if (customerId && quotation.customerId && quotation.customerId !== customerId && quotation.customer?.userId !== customerId) {
      throw new ForbiddenException('Unauthorized: You cannot approve a quotation belonging to another customer');
    }

    const updated = await this.prisma.quotation.update({
      where: { id },
      data: { status: 'ACCEPTED' },
    });

    const advanceRequired = Number((Number(quotation.totalAmount) * 0.3).toFixed(2));

    // Notify Admin of acceptance
    await this.prisma.notification.create({
      data: {
        recipient: 'ADMIN',
        title: `Quotation Approved: ${quotation.quotationNumber}`,
        message: `${quotation.customer?.fullName} accepted estimate of ₹${quotation.totalAmount}. Advance due: ₹${advanceRequired}`,
        type: 'SUCCESS',
        linkUrl: `/quotations`,
      },
    });

    return {
      message: 'Quotation approved successfully',
      quotation: updated,
      advanceRequired,
      paymentRequired: true,
    };
  }

  // Customer Mobile App: Disagree / Request changes / negotiation
  async requestChanges(id: string, notes: string) {
    const quotation = await this.prisma.quotation.findUnique({
      where: { id },
      include: { customer: true },
    });
    if (!quotation) throw new NotFoundException('Quotation not found');

    const reasonText = (notes || 'Customer requested a price or scope revision').trim();
    const updated = await this.prisma.quotation.update({
      where: { id },
      data: {
        status: 'REJECTED',
        termsConditions: `[CUSTOMER REVISION REQUEST]: ${reasonText}`,
      },
      include: { customer: true, items: true },
    });

    if (quotation.enquiryId) {
      await this.prisma.followUp.create({
        data: {
          enquiryId: quotation.enquiryId,
          notes: `Customer disagreed with Quotation ${quotation.quotationNumber}: "${reasonText}"`,
          scheduledAt: new Date(),
          completed: false,
        },
      });
    }

    await this.prisma.notification.create({
      data: {
        recipient: 'ADMIN',
        title: `Revision Requested: ${quotation.quotationNumber}`,
        message: `${quotation.customer?.fullName} disagreed / requested changes: "${reasonText}"`,
        type: 'ALERT',
        linkUrl: `/quotations`,
      },
    });

    return {
      message: 'Revision request transmitted to administrative dispatch',
      quotation: updated,
    };
  }

  // Admin Portal: Revise & Re-send Quotation after discussing with Customer
  async reviseQuotation(
    id: string,
    dto: {
      discountAmount?: number;
      taxRatePercent?: number;
      adminNote?: string;
      validDays?: number;
      items: Array<{
        serviceId?: string;
        description: string;
        quantity: number;
        unitPrice: number;
      }>;
    },
  ) {
    const existing = await this.prisma.quotation.findUnique({
      where: { id },
      include: { customer: true },
    });
    if (!existing) throw new NotFoundException('Quotation not found');
    if (!dto.items || !dto.items.length) {
      throw new BadRequestException('Quotation line items are required');
    }

    let subTotal = 0;
    const computedItems = dto.items.map((item) => {
      const qty = Number(item.quantity) || 1;
      const rate = Number(item.unitPrice) || 0;
      const total = qty * rate;
      subTotal += total;
      return {
        serviceId: item.serviceId,
        description: item.description,
        quantity: qty,
        unitPrice: rate,
        totalPrice: total,
      };
    });

    const discount = Number(dto.discountAmount) || 0;
    const taxableAmount = Math.max(0, subTotal - discount);
    const taxRate = Number(dto.taxRatePercent !== undefined ? dto.taxRatePercent : 18.0);
    const taxAmount = Number(((taxableAmount * taxRate) / 100).toFixed(2));
    const grandTotal = Number((taxableAmount + taxAmount).toFixed(2));
    const validDays = Number(dto.validDays) || 14;
    const validUntil = new Date(Date.now() + validDays * 24 * 60 * 60 * 1000);

    const adminMsg = dto.adminNote?.trim()
      ? `[ADMIN REVISED RESPONSE]: ${dto.adminNote.trim()} | Payment Terms: Min 30% advance or 100% full on approval.`
      : 'Payment Terms: Minimum 30% advance on confirmation (or 100% full payment), remaining upon arrival & signoff.';

    // Replace items and set status back to SENT so Customer App pops up the updated quote
    await this.prisma.quotationItem.deleteMany({ where: { quotationId: id } });

    const revised = await this.prisma.quotation.update({
      where: { id },
      data: {
        status: 'SENT',
        subTotal,
        taxRatePercent: taxRate,
        taxAmount,
        discountAmount: discount,
        totalAmount: grandTotal,
        validUntil,
        termsConditions: adminMsg,
        items: {
          create: computedItems,
        },
      },
      include: { customer: true, items: true },
    });

    await this.prisma.notification.create({
      data: {
        recipient: 'CUSTOMER',
        title: `Updated Quotation Ready: ${revised.quotationNumber}`,
        message: `Admin revised your estimate to ₹${grandTotal}. Please review & approve to proceed.`,
        type: 'INFO',
        linkUrl: `/quotations/${revised.id}`,
      },
    });

    return revised;
  }
}