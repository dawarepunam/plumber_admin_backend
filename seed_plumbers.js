
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Pool } = require('pg');
const argon2 = require('argon2');

const pool = new Pool({ connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/plumbing_db?schema=public' });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function seed() {
  const passwordHash = await argon2.hash('Plumber@123');

  // 1. Marcus Thorne (VERIFIED plumber)
  let marcusUser = await prisma.user.findFirst({
    where: { email: 'marcus.plumber@plumbing.com' }
  });

  if (!marcusUser) {
    marcusUser = await prisma.user.create({
      data: {
        email: 'marcus.plumber@plumbing.com',
        phone: '+1-555-0211',
        passwordHash,
        firstName: 'Marcus',
        lastName: 'Thorne',
        role: 'PLUMBER',
        status: 'ACTIVE'
      }
    });
    console.log('Created marcusUser:', marcusUser.id);
  } else {
    marcusUser = await prisma.user.update({
      where: { id: marcusUser.id },
      data: { passwordHash, status: 'ACTIVE' }
    });
    console.log('Updated marcusUser password.');
  }

  // Link to Marcus Plumber profile
  const marcusPlumber = await prisma.plumber.findFirst({
    where: { email: 'marcus.plumber@plumbing.com' }
  });
  if (marcusPlumber) {
    await prisma.plumber.update({
      where: { id: marcusPlumber.id },
      data: { userId: marcusUser.id, verificationStatus: 'VERIFIED' }
    });
    console.log('Linked Marcus Plumber to User.');
  }

  // 2. Pending Verification Plumber (Vikram Rathod)
  let pendingUser = await prisma.user.findFirst({
    where: { email: 'vikram.pending@plumbing.com' }
  });
  if (!pendingUser) {
    pendingUser = await prisma.user.create({
      data: {
        email: 'vikram.pending@plumbing.com',
        phone: '+91 98888 77777',
        passwordHash,
        firstName: 'Vikram',
        lastName: 'Rathod',
        role: 'PLUMBER',
        status: 'PENDING_VERIFICATION'
      }
    });
    const count = await prisma.plumber.count();
    await prisma.plumber.create({
      data: {
        userId: pendingUser.id,
        plumberId: `PLMB-${3000 + count + 1}`,
        fullName: 'Vikram Rathod',
        email: 'vikram.pending@plumbing.com',
        phone: '+91 98888 77777',
        experienceYears: 4,
        skills: ['Pipe Fitting', 'Bathroom Remodeling'],
        serviceAreas: ['Kothrud', 'Baner'],
        verificationStatus: 'PENDING',
        availability: 'OFFLINE'
      }
    });
    console.log('Created pending verification plumber Vikram Rathod.');
  }

  await prisma.$disconnect();
  await pool.end();
  console.log('Plumber accounts successfully seeded and linked!');
}

seed().catch(console.error);
