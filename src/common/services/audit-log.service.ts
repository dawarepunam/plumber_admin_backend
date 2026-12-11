import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

export interface AuditLogInput {
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  details?: Record<string, any> | string | null;
  ipAddress?: string | null;
}

@Injectable()
export class AuditLogService {
  private readonly logger = new Logger(AuditLogService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditLogInput): Promise<void> {
    try {
      const detailsValue =
        entry.details == null
          ? undefined
          : typeof entry.details === 'string'
            ? { message: entry.details }
            : entry.details;

      await this.prisma.auditLog.create({
        data: {
          userId: entry.userId || null,
          action: entry.action,
          entity: entry.entity,
          entityId: entry.entityId || null,
          details: detailsValue,
          ipAddress: entry.ipAddress || null,
        },
      });
    } catch (error: any) {
      this.logger.warn(`Failed to write audit log (${entry.action}): ${error?.message}`);
    }
  }
}
