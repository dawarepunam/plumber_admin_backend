import * as dotenv from 'dotenv';
dotenv.config({ override: true });
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  PrismaClient,
  UserRole,
  UserStatus,
  PlumberAvailability,
  VerificationStatus,
  PriorityLevel,
  EnquiryStatus,
  QuotationStatus,
  BookingStatus,
  JobStatus,
  PaymentMethod,
  PaymentStatus,
  InvoiceStatus,
} from '@prisma/client';
import * as argon2 from 'argon2';

const connectionString = process.env.DATABASE_URL;
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('Seeding Plumbing Management System database...');

  // 1. Super Admin User
  const hashedPassword = await argon2.hash('Admin@123456');
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@plumbing.com' },
    update: {
      passwordHash: hashedPassword,
      role: UserRole.SUPER_ADMIN,
      status: UserStatus.ACTIVE,
    },
    create: {
      email: 'admin@plumbing.com',
      passwordHash: hashedPassword,
      firstName: 'Chief',
      lastName: 'Administrator',
      phone: '+1-555-0100',
      role: UserRole.SUPER_ADMIN,
      status: UserStatus.ACTIVE,
      avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=250',
    },
  });

  console.log('Created Admin User:', adminUser.email);

  // 2. Service Categories & Services
  const cat1 = await prisma.serviceCategory.upsert({
    where: { code: 'EMERGENCY_REPAIR' },
    update: {},
    create: {
      name: 'Emergency Repairs',
      code: 'EMERGENCY_REPAIR',
      description: 'Urgent burst pipes, major leakage, and drainage blockages',
      isActive: true,
    },
  });

  const cat2 = await prisma.serviceCategory.upsert({
    where: { code: 'INSTALLATION' },
    update: {},
    create: {
      name: 'Installation & Fixtures',
      code: 'INSTALLATION',
      description: 'Sinks, faucets, shower heads, toilets, water heaters',
      isActive: true,
    },
  });

  const svc1 = await prisma.service.upsert({
    where: { code: 'PIPE_BURST_FIX' },
    update: {},
    create: {
      name: 'Burst Pipe Emergency Repair',
      code: 'PIPE_BURST_FIX',
      categoryId: cat1.id,
      basePrice: 150.00,
      estimatedMinutes: 90,
      description: 'Emergency leak detection and high-pressure pipe repair',
    },
  });

  const svc2 = await prisma.service.upsert({
    where: { code: 'FAUCET_INSTALL' },
    update: {},
    create: {
      name: 'Luxury Faucet & Tap Replacement',
      code: 'FAUCET_INSTALL',
      categoryId: cat2.id,
      basePrice: 75.00,
      estimatedMinutes: 45,
      description: 'Precision fixture replacement and silicone sealing',
    },
  });

  // 3. Customers
  const customer1 = await prisma.customer.upsert({
    where: { email: 'eleanor.vance@example.com' },
    update: {},
    create: {
      customerId: 'CUST-1001',
      fullName: 'Eleanor Vance',
      email: 'eleanor.vance@example.com',
      phone: '+1-555-0142',
      city: 'Metro City',
      area: 'Highland Park',
      avatarUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&q=80&w=250',
      addresses: {
        create: [
          {
            title: 'Residence',
            addressLine: '422 Willow Creek Road',
            area: 'Highland Park',
            city: 'Metro City',
            pinCode: '90210',
            landmark: 'Near Central Park Gate 3',
            latitude: 34.0522,
            longitude: -118.2437,
            isDefault: true,
          },
        ],
      },
    },
  });

  const customer2 = await prisma.customer.upsert({
    where: { email: 'david.miller@example.com' },
    update: {},
    create: {
      customerId: 'CUST-1002',
      fullName: 'David Miller',
      email: 'david.miller@example.com',
      phone: '+1-555-0199',
      city: 'Metro City',
      area: 'Downtown Core',
      avatarUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=250',
      addresses: {
        create: [
          {
            title: 'Downtown Apartment',
            addressLine: '808 South Grand Ave, Apt 14B',
            area: 'Downtown Core',
            city: 'Metro City',
            pinCode: '90017',
            latitude: 34.0450,
            longitude: -118.2580,
            isDefault: true,
          },
        ],
      },
    },
  });

  // 4. Plumbers
  const plumber1 = await prisma.plumber.upsert({
    where: { phone: '+1-555-0211' },
    update: {},
    create: {
      plumberId: 'PLMB-3001',
      fullName: 'Marcus Thorne',
      phone: '+1-555-0211',
      email: 'marcus.plumber@plumbing.com',
      experienceYears: 8,
      skills: ['Master Pipe Fitting', 'Emergency Leak Sealing', 'Gas & Water Line Repair'],
      serviceAreas: ['Viman Nagar', 'Kalyani Nagar', 'Koregaon Park'],
      availability: PlumberAvailability.AVAILABLE,
      verificationStatus: VerificationStatus.VERIFIED,
      hourlyRate: 65.00,
      rating: 4.95,
      avatarUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&q=80&w=250',
      currentLatitude: 18.5682,
      currentLongitude: 73.9145,
      locationUpdatedAt: new Date(),
    },
  });

  const plumber2 = await prisma.plumber.upsert({
    where: { phone: '+1-555-0245' },
    update: {},
    create: {
      plumberId: 'PLMB-3002',
      fullName: 'Carlos Santana',
      phone: '+1-555-0245',
      email: 'carlos.plumber@plumbing.com',
      experienceYears: 4,
      skills: ['Drain Cleaning', 'Appliance Installation', 'Bathroom Remodeling'],
      serviceAreas: ['Kharadi', 'Magarpatta', 'Hadapsar'],
      availability: PlumberAvailability.ON_JOB,
      verificationStatus: VerificationStatus.VERIFIED,
      hourlyRate: 50.00,
      rating: 4.80,
      avatarUrl: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&q=80&w=250',
      currentLatitude: 18.5520,
      currentLongitude: 73.9340,
      locationUpdatedAt: new Date(),
    },
  });

  // 5. Materials
  await prisma.material.upsert({
    where: { itemCode: 'VALVE-BR-01' },
    update: {},
    create: {
      itemCode: 'VALVE-BR-01',
      name: '1/2 inch Brass Ball Valve (Heavy Duty)',
      category: 'Valves & Fittings',
      unit: 'pcs',
      purchasePrice: 12.50,
      sellingPrice: 22.00,
      physicalStock: 85,
      reservedStock: 10,
      minStockAlert: 15,
      locationBin: 'Shelf A-4',
    },
  });

  await prisma.material.upsert({
    where: { itemCode: 'PIPE-CPVC-02' },
    update: {},
    create: {
      itemCode: 'PIPE-CPVC-02',
      name: '3/4 inch CPVC Pressure Pipe (3m Length)',
      category: 'Pipes',
      unit: 'pcs',
      purchasePrice: 18.00,
      sellingPrice: 30.00,
      physicalStock: 4,
      reservedStock: 2,
      minStockAlert: 10,
      locationBin: 'Rack P-1',
    },
  });

  // 6. Enquiries
  const enq1 = await prisma.enquiry.upsert({
    where: { enquiryNumber: 'ENQ-5001' },
    update: {},
    create: {
      enquiryNumber: 'ENQ-5001',
      customerId: customer1.id,
      serviceId: svc1.id,
      serviceName: svc1.name,
      description: 'Severe pipe leaking in kitchen cabinet flooding the hardwood floor.',
      locationArea: 'Viman Nagar, Pune',
      priority: PriorityLevel.EMERGENCY,
      status: EnquiryStatus.NEW,
    },
  });

  const enq2 = await prisma.enquiry.upsert({
    where: { enquiryNumber: 'ENQ-5002' },
    update: {},
    create: {
      enquiryNumber: 'ENQ-5002',
      customerId: customer2.id,
      serviceId: svc2.id,
      serviceName: svc2.name,
      description: 'Want to replace master bathroom faucets with matte black fixtures.',
      locationArea: 'Kalyani Nagar, Pune',
      priority: PriorityLevel.MEDIUM,
      status: EnquiryStatus.QUOTATION_SENT,
    },
  });

  // 7. Quotations
  const quote1 = await prisma.quotation.upsert({
    where: { quotationNumber: 'QT-2026-001' },
    update: {},
    create: {
      quotationNumber: 'QT-2026-001',
      enquiryId: enq2.id,
      customerId: customer2.id,
      subTotal: 3500.00,
      taxAmount: 630.00,
      discountAmount: 0.00,
      totalAmount: 4130.00,
      status: QuotationStatus.SENT,
      validUntil: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      termsConditions: 'Includes 18% GST and 6 months fixture installation warranty.',
      items: {
        create: [
          { description: 'Luxury Faucet & Tap Replacement', quantity: 2, unitPrice: 1200.00, totalPrice: 2400.00 },
          { description: 'CPVC Pressure Piping & Connectors', quantity: 1, unitPrice: 1100.00, totalPrice: 1100.00 },
        ]
      }
    }
  });

  // 8. Customer Address, Bookings & Jobs
  const addr1 = await prisma.customerAddress.create({
    data: {
      customerId: customer1.id,
      title: 'Home',
      addressLine: 'Flat 402, Rohan Mithila, Viman Nagar',
      area: 'Viman Nagar',
      city: 'Pune',
      pinCode: '411014',
      isDefault: true,
    }
  });

  const booking1 = await prisma.booking.upsert({
    where: { bookingNumber: 'BKG-2026-001' },
    update: {},
    create: {
      bookingNumber: 'BKG-2026-001',
      customerId: customer1.id,
      enquiryId: enq1.id,
      addressId: addr1.id,
      serviceId: svc1.id,
      scheduledDate: new Date(),
      scheduledSlot: '10:00 AM - 12:00 PM',
      estimatedCost: 4500.00,
      status: BookingStatus.IN_PROGRESS,
    }
  });

  const job1 = await prisma.job.upsert({
    where: { jobNumber: 'JOB-2026-001' },
    update: {},
    create: {
      jobNumber: 'JOB-2026-001',
      bookingId: booking1.id,
      plumberId: plumber1.id,
      status: JobStatus.IN_PROGRESS,
      startTime: new Date(),
      statusHistory: {
        create: [
          { status: JobStatus.ASSIGNED, notes: 'Job dispatched to field plumber' },
          { status: JobStatus.EN_ROUTE, notes: 'Started travel towards Viman Nagar residence' },
          { status: JobStatus.ARRIVED, notes: 'Arrived at customer doorstep and verified via GPS' },
          { status: JobStatus.IN_PROGRESS, notes: 'Work in progress, isolated main valve' },
        ]
      }
    }
  });

  console.log('Seeding completed successfully with Quotation, Booking & Job data!');
}

main()
  .catch((e) => {
    console.error('Seed error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
