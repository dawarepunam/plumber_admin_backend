import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from './modules/auth/auth.service';
import { JobsService } from './modules/jobs/jobs.service';
import { QuotationsService } from './modules/quotations/quotations.service';
import { BookingsService } from './modules/bookings/bookings.service';
import { PlumbersService } from './modules/plumbers/plumbers.service';
import { CustomersService } from './modules/customers/customers.service';
import { PrismaService } from './database/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { BadRequestException, NotFoundException, UnauthorizedException, ForbiddenException } from '@nestjs/common';

describe('AquaPro Comprehensive Business API Integration Suite', () => {
  let authService: AuthService;
  let jobsService: JobsService;
  let quotationsService: QuotationsService;
  let bookingsService: BookingsService;
  let plumbersService: PlumbersService;
  let customersService: CustomersService;

  const mockPrisma = {
    user: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      count: jest.fn().mockResolvedValue(10),
    },
    customer: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn().mockResolvedValue(15),
    },
    customerAddress: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      updateMany: jest.fn(),
    },
    plumber: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn().mockResolvedValue({ id: 'plmb-1' }),
      count: jest.fn().mockResolvedValue(8),
    },
    job: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn().mockResolvedValue(25),
    },
    jobStatusHistory: {
      create: jest.fn().mockResolvedValue({ id: 'jsh-1' }),
    },
    locationHistory: {
      create: jest.fn(),
    },
    quotation: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn().mockResolvedValue(30),
    },
    booking: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn().mockResolvedValue(20),
    },
    material: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    materialRequest: {
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn().mockResolvedValue(5),
    },
    stockLedger: {
      create: jest.fn(),
    },
    attendance: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    complaint: {
      create: jest.fn(),
      count: jest.fn().mockResolvedValue(2),
    },
    inspection: {
      create: jest.fn(),
      count: jest.fn().mockResolvedValue(12),
    },
    warrantyAMC: {
      findMany: jest.fn(),
      create: jest.fn(),
      count: jest.fn().mockResolvedValue(18),
    },
    invoice: {
      create: jest.fn(),
      count: jest.fn().mockResolvedValue(14),
    },
    payment: {
      create: jest.fn(),
      count: jest.fn().mockResolvedValue(14),
    },
    notification: {
      create: jest.fn().mockResolvedValue({ id: 'notif-1' }),
    },
    $connect: jest.fn(),
    $disconnect: jest.fn(),
      jobPaymentMilestone: {
      findUnique: jest.fn().mockResolvedValue({ id: 'm-2', amount: 1000, status: 'ON_HOLD' }),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(),
      update: jest.fn().mockResolvedValue({ id: 'm-2', status: 'ELIGIBLE' }),
      upsert: jest.fn().mockResolvedValue({ id: 'm-1', percentage: 50, amount: 1000 }),
    },
    plumberEarning: {
      findUnique: jest.fn().mockResolvedValue({ id: 'earn-1', agreedAmount: 2000, netAmount: 2000 }),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(),
      update: jest.fn().mockResolvedValue({ id: 'earn-1', status: 'APPROVED' }),
      upsert: jest.fn().mockResolvedValue({ id: 'earn-1', agreedAmount: 2000, netAmount: 2000 }),
    },
    jobEarningAdjustment: {
      create: jest.fn().mockResolvedValue({ id: 'adj-1' }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    supervisorSalary: {
      upsert: jest.fn().mockResolvedValue({ id: 'sal-1', monthlySalary: 25000 }),
      findUnique: jest.fn().mockResolvedValue({ id: 'sal-1', monthlySalary: 25000 }),
    },
    supervisorMonthlyPayroll: {
      count: jest.fn().mockResolvedValue(1),
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({ id: 'pay-1', netSalary: 25000, status: 'CALCULATED' }),
      update: jest.fn().mockResolvedValue({ id: 'pay-1', status: 'PAID' }),
    },
};

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        JobsService,
        QuotationsService,
        BookingsService,
        PlumbersService,
        CustomersService,
        { provide: PrismaService, useValue: mockPrisma },
        {
          provide: JwtService,
          useValue: {
            sign: jest.fn().mockReturnValue('mock-jwt-token'),
            signAsync: jest.fn().mockResolvedValue('mock-jwt-token'),
            verifyAsync: jest.fn().mockResolvedValue({ sub: 'user-1', role: 'ADMIN' }),
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => {
              if (key === 'GOOGLE_CLIENT_ID') return 'mock-client-id';
              if (key === 'JWT_ACCESS_SECRET') return 'test-secret';
              if (key === 'JWT_REFRESH_SECRET') return 'test-refresh-secret';
              return null;
            }),
          },
        },
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
    jobsService = module.get<JobsService>(JobsService);
    quotationsService = module.get<QuotationsService>(QuotationsService);
    bookingsService = module.get<BookingsService>(BookingsService);
    plumbersService = module.get<PlumbersService>(PlumbersService);
    customersService = module.get<CustomersService>(CustomersService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  // ==========================================
  // 1. ADMIN LOGIN & AUTHENTICATION
  // ==========================================
  describe('1. Admin Login & Authentication', () => {
    it('should throw UnauthorizedException when admin credentials do not exist', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(null);
      await expect(authService.login({ email: 'unknown@admin.com', password: 'wrong' }))
        .rejects.toThrow(UnauthorizedException);
    });

    it('should throw ForbiddenException if user exists but does not have admin privileges', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'u-cust',
        email: 'user@cust.com',
        passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$somehash',
        role: 'CUSTOMER',
      });
      const argon2 = require('argon2');
      jest.spyOn(argon2, 'verify').mockResolvedValue(true);

      await expect(authService.login({ email: 'user@cust.com', password: 'secretpassword' }))
        .rejects.toThrow(ForbiddenException);
    });
  });

  // ==========================================
  // 2. CUSTOMER REGISTRATION & LOGIN
  // ==========================================
  describe('2. Customer Registration & Login', () => {
    it('should successfully register a customer and return credentials', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(null);
      mockPrisma.user.create.mockResolvedValue({
        id: 'u-123',
        email: 'test@example.com',
        role: 'CUSTOMER',
      });
      mockPrisma.customer.findFirst.mockResolvedValue(null);
      mockPrisma.customer.create.mockResolvedValue({
        id: 'cust-123',
        customerId: 'CUST-2026-001',
        fullName: 'Test Customer',
        email: 'test@example.com',
        phone: '9876543210',
      });

      const res = await authService.registerCustomer({
        fullName: 'Test Customer',
        email: 'test@example.com',
        phone: '9876543210',
        password: 'Password123',
        city: 'Pune',
        area: 'Viman Nagar',
      });

      expect(res).toBeDefined();
      expect(res.customer.email).toBe('test@example.com');
      expect(res.accessToken).toBe('mock-jwt-token');
    });

    it('should fail customer login when email is not registered', async () => {
      mockPrisma.customer.findFirst.mockResolvedValue(null);
      await expect(authService.loginCustomer({ email: 'nonexistent@test.com', password: 'pass' }))
        .rejects.toThrow(UnauthorizedException);
    });
  });

  // ==========================================
  // 3. QUOTATION CREATION & APPROVAL
  // ==========================================
  describe('3. Quotation Creation & Calculations', () => {
    it('should calculate itemized totals with 18% tax accurately', async () => {
      mockPrisma.quotation.create.mockImplementation(({ data }) =>
        Promise.resolve({
          id: 'quo-1',
          subTotal: data.subTotal,
          discountAmount: data.discountAmount,
          taxAmount: data.taxAmount,
          totalAmount: data.totalAmount,
        })
      );

      const res = await quotationsService.create({
        customerId: 'cust-123',
        validDays: 10,
        taxRatePercent: 18,
        discountAmount: 100,
        items: [
          { description: 'CPVC Pipe Fitting', quantity: 2, unitPrice: 500 },
          { description: 'Angle Valve Replacement', quantity: 1, unitPrice: 300 },
        ],
      });

      expect((res as any).subTotal).toBe(1300);
      expect((res as any).discountAmount).toBe(100);
      expect((res as any).taxAmount).toBe(216);
      expect((res as any).totalAmount).toBe(1416);
    });

    it('should reject quotation creation with empty items list', async () => {
      await expect(quotationsService.create({ customerId: 'cust-1', items: [] }))
        .rejects.toThrow(BadRequestException);
    });

    it('should enforce customer ownership when approving quotation', async () => {
      mockPrisma.quotation.findUnique.mockResolvedValue({
        id: 'quo-100',
        customerId: 'cust-original',
        status: 'PENDING',
        grandTotal: 1000,
      });

      await expect(quotationsService.approveQuotation('quo-100', 'cust-impostor'))
        .rejects.toThrow(ForbiddenException);
    });
  });

  // ==========================================
  // 4. CUSTOMER BOOKING CREATION
  // ==========================================
  describe('4. Customer Booking Creation', () => {
    it('should create booking and auto-create corresponding Job order', async () => {
      mockPrisma.booking.create.mockResolvedValue({
        id: 'bkg-1',
        bookingNumber: 'BKG-20261127-001',
        customerId: 'cust-123',
        scheduledDate: new Date(),
        scheduledSlot: '10:00 AM - 12:00 PM',
        estimatedCost: 1416,
      });

      mockPrisma.job.create.mockResolvedValue({
        id: 'job-1',
        jobNumber: 'JOB-20261127-001',
        bookingId: 'bkg-1',
        status: 'ASSIGNED',
      });

      const res = await bookingsService.createBooking({
        customerId: 'cust-123',
        scheduledDate: new Date().toISOString(),
        scheduledSlot: '10:00 AM - 12:00 PM',
        estimatedCost: 1416,
      });

      expect(res.booking.id).toBe('bkg-1');
      expect(res.job.jobNumber).toBe('JOB-20261127-001');
      expect(mockPrisma.job.create).toHaveBeenCalled();
    });

    it('should reject booking creation when customerId is missing', async () => {
      await expect(
        bookingsService.createBooking({
          customerId: '',
          scheduledDate: '2026-11-27',
          scheduledSlot: '10:00 AM - 12:00 PM',
          estimatedCost: 100,
        })
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ==========================================
  // 5. PLUMBER ASSIGNMENT & JOB DISPATCH
  // ==========================================
  describe('5. Plumber Assignment & Ownership', () => {
    it('should assign a plumber to a job and update plumber status to ON_JOB', async () => {
      mockPrisma.job.findUnique.mockResolvedValue({
        id: 'job-1',
        jobNumber: 'JOB-8001',
        status: 'UNASSIGNED',
        booking: { customer: { fullName: 'Punam Daware', area: 'Viman Nagar' } },
      });
      mockPrisma.plumber.findUnique.mockResolvedValue({ id: 'plmb-1', availability: 'AVAILABLE' });
      mockPrisma.job.update.mockResolvedValue({ id: 'job-1', plumberId: 'plmb-1', status: 'ASSIGNED' });

      const res = await jobsService.assignPlumber('job-1', 'plmb-1', 'Bring standard tool kit');
      expect(res.status).toBe('ASSIGNED');
      expect(mockPrisma.plumber.update).toHaveBeenCalledWith({
        where: { id: 'plmb-1' },
        data: { availability: 'ON_JOB' },
      });
    });

    it('should reject job assignment if job does not exist', async () => {
      mockPrisma.job.findUnique.mockResolvedValue(null);
      await expect(jobsService.assignPlumber('invalid-job', 'plmb-1'))
        .rejects.toThrow(NotFoundException);
    });
  });

  // ==========================================
  // 6. PLUMBER ACCEPT / REJECT & CROSS-ROLE CHECKS
  // ==========================================
  describe('6. Plumber Response & Ownership Security', () => {
    it('should prevent plumber from responding to a job assigned to another technician', async () => {
      mockPrisma.job.findUnique.mockResolvedValue({
        id: 'job-99',
        plumberId: 'plmb-legitimate',
        status: 'ASSIGNED',
        booking: { customer: {} },
      });

      await expect(jobsService.handlePlumberResponse('job-99', 'plmb-intruder', true))
        .rejects.toThrow(ForbiddenException);
    });

    it('should allow legitimate assigned plumber to accept work order', async () => {
      mockPrisma.job.findUnique.mockResolvedValue({
        id: 'job-99',
        plumberId: 'plmb-legitimate',
        status: 'ASSIGNED',
        booking: { customer: {} },
        plumber: { fullName: 'Marcus Thorne' },
      });
      mockPrisma.job.update.mockResolvedValue({ id: 'job-99', status: 'ASSIGNED' });

      const res = await jobsService.handlePlumberResponse('job-99', 'plmb-legitimate', true);
      expect(res.message).toBe('Job accepted by technician');
    });
  });

  // ==========================================
  // 7. PHOTO EVIDENCE SUBMISSION
  // ==========================================
  describe('7. Photo Evidence Submission (Workflow 1)', () => {
    it('should store BEFORE repair photo evidence into job record', async () => {
      mockPrisma.job.findUnique.mockResolvedValue({ id: 'job-1', status: 'IN_PROGRESS' });
      mockPrisma.job.update.mockResolvedValue({ id: 'job-1', beforePhotos: ['https://cdn.aquapro.com/p1.jpg'] });

      const res = await jobsService.uploadPhotoEvidence('job-1', 'BEFORE', ['https://cdn.aquapro.com/p1.jpg'], 'Ruptured PVC line');
      expect(res.message).toBe('Photo evidence recorded');
      expect(mockPrisma.jobStatusHistory.create).toHaveBeenCalled();
    });
  });

  // ==========================================
  // 8. MATERIAL REQUEST, ISSUE & RETURN RESTOCK
  // ==========================================
  describe('8. Inventory & Stock Ledger Lifecycle (Workflow 2)', () => {
    it('should record material requisition in PENDING status', async () => {
      mockPrisma.materialRequest.create.mockResolvedValue({
        id: 'mr-1',
        requestNumber: 'MAT-REQ-0001',
        status: 'PENDING',
      });

      const res = await jobsService.requestMaterials('job-1', 'plmb-1', [{ materialId: 'mat-1', quantity: 2 }]);
      expect(res.status).toBe('PENDING');
      expect(mockPrisma.notification.create).toHaveBeenCalled();
    });

    it('should acknowledge material receipt and set status to FULFILLED', async () => {
      mockPrisma.materialRequest.update.mockResolvedValue({ id: 'mr-1', status: 'FULFILLED' });
      const res = await jobsService.acknowledgeMaterialReceipt('job-1', 'plmb-1', 'mr-1');
      expect(res.request.status).toBe('FULFILLED');
    });

    it('should restock physical inventory and write to StockLedger on surplus return', async () => {
      mockPrisma.job.findUnique.mockResolvedValue({ id: 'job-1', jobNumber: 'JOB-8001' });
      mockPrisma.material.findUnique.mockResolvedValue({ id: 'mat-val', physicalStock: 10 });
      mockPrisma.material.update.mockResolvedValue({ id: 'mat-val', physicalStock: 12 });

      const res = await jobsService.returnMaterials('job-1', 'plmb-1', [{ materialId: 'mat-val', quantity: 2 }]);
      expect(res.message).toContain('Materials returned and central inventory restocked');
      expect(mockPrisma.stockLedger.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'JOB_RETURN',
          quantity: 2,
          previousStock: 10,
          newStock: 12,
        }),
      });
    });
  });

  // ==========================================
  // 9. ATTENDANCE & LEAVE MANAGEMENT
  // ==========================================
  describe('9. Attendance & Leave Workflow (Workflow 3)', () => {
    it('should register daily check-in with GPS coords', async () => {
      mockPrisma.attendance.findFirst.mockResolvedValue(null);
      mockPrisma.attendance.create.mockResolvedValue({ id: 'att-1', status: 'PRESENT' });

      const res = await plumbersService.recordAttendance('plmb-1', 'CHECK_IN', 18.5204, 73.8567);
      expect(res.message).toContain('Check-in recorded');
    });

    it('should submit leave application and notify Admin', async () => {
      mockPrisma.attendance.create.mockResolvedValue({ id: 'lv-1', status: 'LEAVE' });

      const res = await plumbersService.applyLeave('plmb-1', {
        startDate: '2026-12-01',
        endDate: '2026-12-03',
        reason: 'Medical Leave',
      });

      expect(res.message).toContain('Leave application submitted');
      expect(mockPrisma.notification.create).toHaveBeenCalled();
    });

    it('should allow Admin to review and approve leave application', async () => {
      mockPrisma.attendance.findUnique.mockResolvedValue({ id: 'lv-1', plumberId: 'plmb-1', date: new Date() });
      mockPrisma.attendance.update.mockResolvedValue({ id: 'lv-1', status: 'LEAVE_APPROVED' });

      const res = await plumbersService.reviewLeave('lv-1', 'APPROVED', 'Approved by Operations Head');
      expect(res.message.toLowerCase()).toContain('leave application approved');
      expect(mockPrisma.attendance.update).toHaveBeenCalledWith({
        where: { id: 'lv-1' },
        data: { status: 'LEAVE_APPROVED' },
      });
    });
  });

  // ==========================================
  // 10. SUPERVISOR QUALITY INSPECTION & REWORK
  // ==========================================
  describe('10. Supervisor Quality Inspection & Rework (Workflow 4)', () => {
    it('should transition job to COMPLETED when supervisor certifies PASS', async () => {
      mockPrisma.job.findUnique.mockResolvedValue({ id: 'job-1', status: 'IN_PROGRESS', booking: {} });
      mockPrisma.inspection.create.mockResolvedValue({ id: 'insp-1', status: 'PASSED', scorePercent: 100 });
      mockPrisma.job.update.mockResolvedValue({ id: 'job-1', status: 'COMPLETED' });

      const res = await jobsService.submitInspection('job-1', {
        supervisorId: 'sup-1',
        status: 'PASS',
        remarks: 'All high pressure joints tested without leakage',
      });

      expect(res.message).toContain('Inspection registered: PASS');
      expect(mockPrisma.job.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: { status: 'COMPLETED' },
      });
    });

    it('should transition job to REWORK_REQUIRED when supervisor flags FAIL', async () => {
      mockPrisma.job.findUnique.mockResolvedValue({ id: 'job-1', status: 'IN_PROGRESS', booking: {} });
      mockPrisma.inspection.create.mockResolvedValue({ id: 'insp-2', status: 'FAILED', scorePercent: 40 });
      mockPrisma.job.update.mockResolvedValue({ id: 'job-1', status: 'REWORK_REQUIRED' });

      const res = await jobsService.submitInspection('job-1', {
        supervisorId: 'sup-1',
        status: 'FAIL',
        remarks: 'Seepage detected on elbow joint 3',
      });

      expect(res.message).toContain('Inspection registered: FAIL');
      expect(mockPrisma.job.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: { status: 'REWORK_REQUIRED' },
      });
    });
  });

  // ==========================================
  // 11. CUSTOMER CONFIRMATION & 90-DAY WARRANTY
  // ==========================================
  describe('11. Customer Sign-off & 90-Day Warranty (Workflow 5)', () => {
    it('should record digital sign-off and issue 90-day guarantee certificate', async () => {
      mockPrisma.job.findUnique.mockResolvedValue({
        id: 'job-1',
        booking: {
          customerId: 'cust-123',
          service: { name: 'Emergency Concealed Leak Repair' },
        },
      });
      mockPrisma.warrantyAMC.create.mockResolvedValue({
        id: 'wrn-1',
        contractNumber: 'WRN-2026-0001',
        type: 'WARRANTY',
        isActive: true,
      });

      const res = await jobsService.customerConfirmAndIssueWarranty('job-1', {
        customerId: 'cust-123',
        signature: 'Punam Daware Digital Sign',
        rating: 5,
      });

      expect(res.message).toContain('90-Day Warranty issued');
      expect(mockPrisma.warrantyAMC.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'WARRANTY',
          customerId: 'cust-123',
          cost: 0,
          isActive: true,
        }),
      });
    });

    it('should retrieve active customer warranties correctly', async () => {
      mockPrisma.warrantyAMC.findMany.mockResolvedValue([
        { id: 'wrn-1', contractNumber: 'WRN-2026-0001', type: 'WARRANTY', isActive: true },
      ]);

      const res = await customersService.getCustomerWarranties('cust-123');
      expect(res.length).toBe(1);
      expect(res[0].contractNumber).toBe('WRN-2026-0001');
    });
  });

  // ==========================================
  // 12. CROSS-ROLE SECURITY & DATA ISOLATION
  // ==========================================
  describe('12. Cross-Role Isolation & Address Management', () => {
    it('should prevent updating customer address belonging to another customer', async () => {
      mockPrisma.customerAddress.findFirst.mockResolvedValue(null);

      await expect(customersService.updateCustomerAddress('addr-99', 'cust-impostor', { title: 'Hacked' }))
        .rejects.toThrow(NotFoundException);
    });

    it('should prevent deleting customer address belonging to another customer', async () => {
      mockPrisma.customerAddress.findFirst.mockResolvedValue(null);

      await expect(customersService.deleteCustomerAddress('addr-99', 'cust-impostor'))
        .rejects.toThrow(NotFoundException);
    });
  });

  describe('AQUAPRO JOB EARNINGS, 50/50 MILESTONES & SUPERVISOR PAYROLL SPEC', () => {
    it('1. Job earning is correctly configured with 50/50 milestone split', async () => {
      mockPrisma.job.findUnique.mockResolvedValueOnce({
        id: 'job-101',
        plumberId: 'plmb-1',
        plumber: { id: 'plmb-1' },
      });
      const res = await jobsService.configureJobEarning('job-101', 2000, 50, 50);
      expect(res.message).toContain('configured successfully');
      expect(mockPrisma.jobPaymentMilestone.upsert).toHaveBeenCalledTimes(2);
    });

    it('2. First milestone is not eligible before completion report and inventory reconciliation', async () => {
      mockPrisma.job.findUnique.mockResolvedValueOnce({
        id: 'job-101',
        jobNumber: 'JOB-8001',
        plumberId: 'plmb-1',
      });
      // Missing work description should throw
      await expect(jobsService.completeJobWithReconciliation('job-101', {
        plumberId: 'plmb-1',
        workDescription: '',
        completionPhotos: ['photo.jpg'],
        materialsUsed: [],
      })).rejects.toThrow(BadRequestException);
    });

    it('3. Successful job completion and material reconciliation makes Milestone 1 eligible', async () => {
      mockPrisma.job.findUnique.mockResolvedValueOnce({
        id: 'job-101',
        jobNumber: 'JOB-8001',
        plumberId: 'plmb-1',
      });
      mockPrisma.jobPaymentMilestone.findUnique
        .mockResolvedValueOnce({ id: 'm-1', amount: 1000, status: 'NOT_ELIGIBLE' }) // for m1
        .mockResolvedValueOnce({ id: 'm-2', amount: 1000, status: 'NOT_ELIGIBLE' }); // for m2

      const res = await jobsService.completeJobWithReconciliation('job-101', {
        plumberId: 'plmb-1',
        workDescription: 'Piping leak repaired with CPVC solvent',
        completionPhotos: ['after_fix.jpg'],
        materialsUsed: [{ materialId: 'mat-1', quantity: 1 }],
        materialsReturned: [{ materialId: 'mat-2', quantity: 2 }],
      });
      expect(res.milestone1Eligible).toBe(true);
      expect(res.milestone2OnHold).toBe(true);
    });

    it('4. Supervisor PASS makes Milestone 2 ELIGIBLE', async () => {
      mockPrisma.job.findUnique.mockResolvedValueOnce({
        id: 'job-101',
        jobNumber: 'JOB-8001',
        plumberId: 'plmb-1',
      });
      mockPrisma.jobPaymentMilestone.findUnique.mockResolvedValueOnce({
        id: 'm-2',
        amount: 1000,
        status: 'ON_HOLD',
      });

      const res = await jobsService.submitInspection('job-101', {
        supervisorId: 'sup-1',
        status: 'PASS',
        remarks: 'Joint pressure test passed 6 bar',
      });
      expect(res.milestone2Status).toBe('ELIGIBLE');
    });

    it('5. Supervisor FAIL keeps Milestone 2 ON_HOLD and requires rework', async () => {
      mockPrisma.job.findUnique.mockResolvedValueOnce({
        id: 'job-101',
        jobNumber: 'JOB-8001',
        plumberId: 'plmb-1',
      });
      mockPrisma.jobPaymentMilestone.findUnique.mockResolvedValueOnce({
        id: 'm-2',
        amount: 1000,
        status: 'ON_HOLD',
      });

      const res = await jobsService.submitInspection('job-101', {
        supervisorId: 'sup-1',
        status: 'FAIL',
        remarks: 'Micro-leak detected near diverter elbow',
      });
      expect(res.milestone2Status).toBe('ON_HOLD');
    });

    it('6. Admin adjustment requires mandatory explanation reason and updates net amount', async () => {
      mockPrisma.plumberEarning.findUnique.mockResolvedValueOnce({
        id: 'earn-1',
        plumberId: 'plmb-1',
        agreedAmount: 2000,
        netAmount: 2000,
      });
      mockPrisma.jobPaymentMilestone.findUnique.mockResolvedValueOnce({
        id: 'm-2',
        amount: 1000,
        status: 'ELIGIBLE',
      });

      const res = await jobsService.adjustJobEarning('job-101', 'admin-user-1', 200, 'Late arrival customer complaint penalty');
      expect(res.message).toContain('adjustment of ₹200 recorded');
      expect(mockPrisma.jobEarningAdjustment.create).toHaveBeenCalled();
    });
  });

});
