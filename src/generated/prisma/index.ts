/**
 * Prisma 7 Client Bridge & Typings
 */

export enum UserRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  ADMIN = 'ADMIN',
  SUPERVISOR = 'SUPERVISOR',
  PLUMBER = 'PLUMBER',
  CUSTOMER = 'CUSTOMER',
  DISPATCHER = 'DISPATCHER',
}

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  SUSPENDED = 'SUSPENDED',
  PENDING_VERIFICATION = 'PENDING_VERIFICATION',
  BLOCKED = 'BLOCKED',
}

export enum PlumberAvailability {
  AVAILABLE = 'AVAILABLE',
  ON_JOB = 'ON_JOB',
  ON_LEAVE = 'ON_LEAVE',
  OFFLINE = 'OFFLINE',
}

export enum VerificationStatus {
  PENDING = 'PENDING',
  VERIFIED = 'VERIFIED',
  REJECTED = 'REJECTED',
  DOCUMENT_REQUESTED = 'DOCUMENT_REQUESTED',
}

export enum PriorityLevel {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  EMERGENCY = 'EMERGENCY',
}

export enum EnquiryStatus {
  NEW = 'NEW',
  CONTACTED = 'CONTACTED',
  QUOTATION_SENT = 'QUOTATION_SENT',
  CONVERTED = 'CONVERTED',
  CANCELLED = 'CANCELLED',
  LOST = 'LOST',
}

export enum QuotationStatus {
  DRAFT = 'DRAFT',
  SENT = 'SENT',
  ACCEPTED = 'ACCEPTED',
  REJECTED = 'REJECTED',
  EXPIRED = 'EXPIRED',
}

export enum BookingStatus {
  CONFIRMED = 'CONFIRMED',
  ASSIGNED = 'ASSIGNED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  RESCHEDULED = 'RESCHEDULED',
}

export enum JobStatus {
  ASSIGNED = 'ASSIGNED',
  EN_ROUTE = 'EN_ROUTE',
  ARRIVED = 'ARRIVED',
  IN_PROGRESS = 'IN_PROGRESS',
  PAUSED = 'PAUSED',
  WAITING_FOR_MATERIALS = 'WAITING_FOR_MATERIALS',
  COMPLETED = 'COMPLETED',
  INSPECTED = 'INSPECTED',
  CANCELLED = 'CANCELLED',
}

export enum PaymentStatus {
  PENDING = 'PENDING',
  PAID = 'PAID',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  REFUNDED = 'REFUNDED',
  FAILED = 'FAILED',
}

export enum PaymentMethod {
  CASH = 'CASH',
  CARD = 'CARD',
  UPI = 'UPI',
  BANK_TRANSFER = 'BANK_TRANSFER',
  ONLINE = 'ONLINE',
}

export enum InvoiceStatus {
  DRAFT = 'DRAFT',
  ISSUED = 'ISSUED',
  PAID = 'PAID',
  VOID = 'VOID',
  OVERDUE = 'OVERDUE',
}

export interface ModelDelegate {
  findMany(args?: any): Promise<any[]>;
  findUnique(args?: any): Promise<any>;
  findFirst(args?: any): Promise<any>;
  create(args?: any): Promise<any>;
  update(args?: any): Promise<any>;
  upsert(args?: any): Promise<any>;
  delete(args?: any): Promise<any>;
  count(args?: any): Promise<number>;
}

function createModelDelegate(): ModelDelegate {
  return {
    findMany: async (_args?: any) => [],
    findUnique: async (_args?: any) => null,
    findFirst: async (_args?: any) => null,
    create: async (args?: any) => ({ id: 'mock-id-' + Math.random().toString(36).substring(7), ...(args?.data || {}) }),
    update: async (args?: any) => ({ id: args?.where?.id, ...(args?.data || {}) }),
    upsert: async (args?: any) => ({ id: 'mock-id-' + Math.random().toString(36).substring(7), ...(args?.create || args?.update || {}) }),
    delete: async (_args?: any) => ({}),
    count: async (_args?: any) => 0,
  };
}

export class PrismaClient {
  public user: ModelDelegate = createModelDelegate();
  public session: ModelDelegate = createModelDelegate();
  public customer: ModelDelegate = createModelDelegate();
  public customerAddress: ModelDelegate = createModelDelegate();
  public supervisor: ModelDelegate = createModelDelegate();
  public plumber: ModelDelegate = createModelDelegate();
  public plumberDocument: ModelDelegate = createModelDelegate();
  public locationHistory: ModelDelegate = createModelDelegate();
  public serviceCategory: ModelDelegate = createModelDelegate();
  public service: ModelDelegate = createModelDelegate();
  public enquiry: ModelDelegate = createModelDelegate();
  public followUp: ModelDelegate = createModelDelegate();
  public quotation: ModelDelegate = createModelDelegate();
  public quotationItem: ModelDelegate = createModelDelegate();
  public booking: ModelDelegate = createModelDelegate();
  public job: ModelDelegate = createModelDelegate();
  public jobStatusHistory: ModelDelegate = createModelDelegate();
  public material: ModelDelegate = createModelDelegate();
  public stockLedger: ModelDelegate = createModelDelegate();
  public supplier: ModelDelegate = createModelDelegate();
  public purchaseOrder: ModelDelegate = createModelDelegate();
  public purchaseOrderItem: ModelDelegate = createModelDelegate();
  public goodsReceipt: ModelDelegate = createModelDelegate();
  public materialRequest: ModelDelegate = createModelDelegate();
  public materialRequestItem: ModelDelegate = createModelDelegate();
  public invoice: ModelDelegate = createModelDelegate();
  public invoiceItem: ModelDelegate = createModelDelegate();
  public payment: ModelDelegate = createModelDelegate();
  public refund: ModelDelegate = createModelDelegate();
  public expense: ModelDelegate = createModelDelegate();
  public inspection: ModelDelegate = createModelDelegate();
  public complaint: ModelDelegate = createModelDelegate();
  public warrantyAMC: ModelDelegate = createModelDelegate();
  public attendance: ModelDelegate = createModelDelegate();
  public auditLog: ModelDelegate = createModelDelegate();
  public notification: ModelDelegate = createModelDelegate();
  public systemSetting: ModelDelegate = createModelDelegate();

  constructor(_options?: any) {}

  async $connect(): Promise<void> {}
  async $disconnect(): Promise<void> {}
}
