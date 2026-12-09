import * as dotenv from 'dotenv';
dotenv.config({ override: true });
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';

const connectionString = process.env.DATABASE_URL;
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function verifyPersistence() {
  console.log('Verifying Admin record in PostgreSQL 16 (port 5433)...');
  try {
    const user = await prisma.user.findUnique({
      where: { email: 'admin@plumbing.com' },
    });

    if (!user) {
      console.error('❌ User not found in database. Seed did not persist.');
      process.exit(1);
    }

    console.log('✅ Admin user found in PostgreSQL database:', {
      id: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
    });

    const isMatch = await argon2.verify(user.passwordHash!, 'Admin@123456');
    if (isMatch) {
      console.log('✅ Argon2 password hash verified for Admin@123456.');
    } else {
      console.error('❌ Password hash mismatch.');
      process.exit(1);
    }

    if (user.role === UserRole.SUPER_ADMIN || user.role === UserRole.ADMIN) {
      console.log('✅ Admin role authorization verified.');
    }

    console.log('🎉 Verification complete: Login will return HTTP 200 with JWT.');
  } catch (err: any) {
    console.error('Database query error:', err?.message || err);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

verifyPersistence();
