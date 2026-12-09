
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/plumbing_db?schema=public' });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function audit() {
  const counts = {
    users: await prisma.user.count(),
    customers: await prisma.customer.count(),
    plumbers: await prisma.plumber.count(),
    supervisors: await prisma.supervisor.count(),
    enquiries: await prisma.enquiry.count(),
    quotations: await prisma.quotation.count(),
    bookings: await prisma.booking.count(),
    jobs: await prisma.job.count(),
    materials: await prisma.material.count(),
    suppliers: await prisma.supplier.count(),
    materialRequests: await prisma.materialRequest.count(),
    invoices: await prisma.invoice.count(),
    payments: await prisma.payment.count(),
    expenses: await prisma.expense.count(),
    inspections: await prisma.inspection.count(),
    complaints: await prisma.complaint.count(),
    warranties: await prisma.warrantyAMC.count(),
    attendances: await prisma.attendance.count(),
    payoutBatches: await prisma.dailyPayoutBatch.count(),
    auditLogs: await prisma.auditLog.count(),
  };

  console.log('--- DATABASE RECORD COUNTS ---');
  console.log(JSON.stringify(counts, null, 2));

  await prisma.$disconnect();
  await pool.end();
}

audit().catch(console.error);
