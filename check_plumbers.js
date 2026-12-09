
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/plumbing_db?schema=public' });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function run() {
  const users = await prisma.user.findMany({
    where: { role: 'PLUMBER' },
    select: { id: true, email: true, phone: true, role: true, status: true, passwordHash: true },
    take: 5
  });
  console.log('--- PLUMBER USERS IN DB ---');
  console.log(users.map(u => ({ id: u.id, email: u.email, phone: u.phone, hasPassword: !!u.passwordHash, status: u.status })));

  const plumbers = await prisma.plumber.findMany({
    select: { id: true, userId: true, plumberId: true, fullName: true, email: true, phone: true, verificationStatus: true, availability: true },
    take: 5
  });
  console.log('--- PLUMBERS IN DB ---');
  console.log(plumbers);
  await prisma.$disconnect();
  await pool.end();
}

run().catch(console.error);
