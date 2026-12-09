
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/plumbing_db?schema=public' });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function seed() {
  // Service Category
  const catCount = await prisma.serviceCategory.count();
  if (catCount === 0) {
    const pipeCat = await prisma.serviceCategory.create({
      data: {
        name: 'Pipe Repair & Replacement',
        code: 'CAT-PIPE',
        description: 'Concealed CPVC, GI pipe joint repair and acoustic leakage detection.'
      }
    });

    await prisma.service.create({
      data: {
        categoryId: pipeCat.id,
        name: 'Emergency Pipe Leakage & Wall Rupture',
        code: 'SRV-PIPE-01',
        description: 'High-pressure concealed CPVC pipe rupture sealing and brass adaptor fitting.',
        basePrice: 950.00,
        estimatedDurationMinutes: 60,
        requiredSkills: ['Concealed Leakage Splicing', 'CPVC Fitting']
      }
    });
    console.log('Seeded Service Category & Service');
  }

  // System Setting
  const settingCount = await prisma.systemSetting.count();
  if (settingCount === 0) {
    await prisma.systemSetting.createMany({
      data: [
        { category: 'COMPANY', key: 'COMPANY_NAME', value: 'AquaPro Plumbing Services Pvt Ltd' },
        { category: 'TAX', key: 'GST_RATE_PERCENT', value: '18' },
        { category: 'PRICING', key: 'EMERGENCY_SURCHARGE_INR', value: '250' },
        { category: 'LOCATION', key: 'HQ_GPS_COORDINATES', value: '18.5679,73.9143' }
      ]
    });
    console.log('Seeded System Settings successfully');
  }

  await prisma.$disconnect();
  await pool.end();
}

seed().catch(console.error);
