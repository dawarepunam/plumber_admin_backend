import { OperationsModule } from './modules/operations/operations.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './database/database.module';
import { MailModule } from './modules/mail/mail.module';
import { AuthModule } from './modules/auth/auth.module';
import { CustomersModule } from './modules/customers/customers.module';
import { PlumbersModule } from './modules/plumbers/plumbers.module';
import { EnquiriesModule } from './modules/enquiries/enquiries.module';
import { BookingsModule } from './modules/bookings/bookings.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { QuotationsModule } from './modules/quotations/quotations.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    DatabaseModule,
    MailModule,
    AuthModule,
    CustomersModule,
    PlumbersModule,
    EnquiriesModule,
    QuotationsModule,
    BookingsModule,
    JobsModule,
    InventoryModule,
    DashboardModule,
    OperationsModule,
  ],
})
export class AppModule {}
