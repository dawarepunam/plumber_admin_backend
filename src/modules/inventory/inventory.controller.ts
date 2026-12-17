import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogService } from '../../common/services/audit-log.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';
import { AdjustStockDto, CreateMaterialDto } from './dto/inventory.dto';

const DEFAULT_PLUMBING_MATERIALS = [
  {
    itemCode: 'VALVE-BR-01',
    name: '1/2 inch Brass Ball Valve (Heavy Duty)',
    category: 'Valves & Fittings',
    unit: 'pcs',
    purchasePrice: 180,
    sellingPrice: 280,
    physicalStock: 85,
    reservedStock: 10,
    minStockAlert: 15,
    locationBin: 'Shelf A-4',
  },
  {
    itemCode: 'PIPE-CPVC-02',
    name: '3/4 inch CPVC Pressure Pipe (3m Length)',
    category: 'Pipes',
    unit: 'pcs',
    purchasePrice: 240,
    sellingPrice: 360,
    physicalStock: 45,
    reservedStock: 2,
    minStockAlert: 10,
    locationBin: 'Rack P-1',
  },
  {
    itemCode: 'SEAL-TAPE-05',
    name: 'PTFE Thread Seal Teflon Tape (12mm x 10m)',
    category: 'Consumables',
    unit: 'rolls',
    purchasePrice: 25,
    sellingPrice: 50,
    physicalStock: 150,
    reservedStock: 20,
    minStockAlert: 30,
    locationBin: 'Drawer T-2',
  },
  {
    itemCode: 'SHWR-HEAD-01',
    name: 'Branded Overhead Rain Shower Head (SS 8-inch)',
    category: 'Shower & Bath',
    unit: 'pcs',
    purchasePrice: 850,
    sellingPrice: 1350,
    physicalStock: 30,
    reservedStock: 2,
    minStockAlert: 5,
    locationBin: 'Shelf S-1',
  },
  {
    itemCode: 'TAP-BRND-01',
    name: 'Branded Brass Bib Cock / Wall Tap (Chrome)',
    category: 'Taps & Faucets',
    unit: 'pcs',
    purchasePrice: 480,
    sellingPrice: 780,
    physicalStock: 40,
    reservedStock: 4,
    minStockAlert: 8,
    locationBin: 'Shelf T-1',
  },
  {
    itemCode: 'MIX-VALVE-01',
    name: 'Wall Mixer / Hot-Cold Shower Diverter Valve',
    category: 'Shower & Bath',
    unit: 'sets',
    purchasePrice: 1650,
    sellingPrice: 2450,
    physicalStock: 18,
    reservedStock: 1,
    minStockAlert: 4,
    locationBin: 'Shelf S-3',
  },
  {
    itemCode: 'ANG-VALVE-01',
    name: '1/2 inch Angle Stop Cock Valve (Chrome)',
    category: 'Valves & Fittings',
    unit: 'pcs',
    purchasePrice: 220,
    sellingPrice: 350,
    physicalStock: 60,
    reservedStock: 5,
    minStockAlert: 10,
    locationBin: 'Shelf A-2',
  },
  {
    itemCode: 'CONN-PIPE-01',
    name: 'Flexible Braided Connection Pipe (18 inch)',
    category: 'Pipes',
    unit: 'pcs',
    purchasePrice: 140,
    sellingPrice: 240,
    physicalStock: 75,
    reservedStock: 5,
    minStockAlert: 12,
    locationBin: 'Rack P-3',
  },
  {
    itemCode: 'JET-FAUCET-01',
    name: 'Health Faucet Jet Spray Set with Hose',
    category: 'Shower & Bath',
    unit: 'sets',
    purchasePrice: 420,
    sellingPrice: 680,
    physicalStock: 35,
    reservedStock: 2,
    minStockAlert: 6,
    locationBin: 'Shelf S-4',
  },
  {
    itemCode: 'SHWR-ARM-01',
    name: 'Shower Arm & Wall Flange Set (SS Chrome)',
    category: 'Shower & Bath',
    unit: 'sets',
    purchasePrice: 280,
    sellingPrice: 450,
    physicalStock: 40,
    reservedStock: 2,
    minStockAlert: 8,
    locationBin: 'Shelf S-2',
  },
  {
    itemCode: 'SOLV-GLUE-01',
    name: 'CPVC / PVC Solvent Cement Adhesive (100ml)',
    category: 'Consumables',
    unit: 'tins',
    purchasePrice: 95,
    sellingPrice: 160,
    physicalStock: 65,
    reservedStock: 4,
    minStockAlert: 10,
    locationBin: 'Drawer C-1',
  },
  {
    itemCode: 'DRAIN-TRAP-01',
    name: 'Heavy Duty Bathroom Floor Drain Trap / Jali (SS)',
    category: 'Shower & Bath',
    unit: 'pcs',
    purchasePrice: 190,
    sellingPrice: 320,
    physicalStock: 50,
    reservedStock: 3,
    minStockAlert: 10,
    locationBin: 'Shelf D-1',
  },
];

@ApiTags('Inventory')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  @Get('materials')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.PLUMBER)
  @ApiOperation({ summary: 'List all materials and stock ledger calculations' })
  async findAll() {
    const existingCount = await this.prisma.material.count();
    if (existingCount < 8) {
      for (const item of DEFAULT_PLUMBING_MATERIALS) {
        await this.prisma.material.upsert({
          where: { itemCode: item.itemCode },
          create: item,
          update: {},
        }).catch(() => {});
      }
    }

    const materials = await this.prisma.material.findMany({
      orderBy: { name: 'asc' },
    });

    return materials.map((m) => ({
      ...m,
      purchasePrice: Number(m.purchasePrice),
      sellingPrice: Number(m.sellingPrice),
      availableStock: Math.max(0, m.physicalStock - m.reservedStock),
    }));
  }

  @Post('materials')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin: Add a new plumbing material / part to central inventory' })
  async createMaterial(@Body() body: CreateMaterialDto, @Req() req: any) {
    const cleanName = (body.name || '').trim();
    if (!cleanName) {
      throw new BadRequestException('Material name is required');
    }

    const itemCode = `MAT-${Date.now().toString().slice(-6)}`;
    const stock = Math.max(0, Number(body.physicalStock ?? 0));
    const pPrice = Math.max(0, Number(body.purchasePrice ?? 0));
    const sPrice = Math.max(pPrice, Number(body.sellingPrice ?? pPrice));
    const minAlert = Math.max(0, Number(body.minStockAlert ?? 5));

    const created = await this.prisma.$transaction(async (tx) => {
      const mat = await tx.material.create({
        data: {
          itemCode,
          name: cleanName,
          category: (body.category || 'General').trim(),
          unit: (body.unit || 'pcs').trim(),
          purchasePrice: pPrice,
          sellingPrice: sPrice,
          physicalStock: stock,
          reservedStock: 0,
          minStockAlert: minAlert,
          locationBin: (body.locationBin || 'General Rack').trim(),
        },
      });

      if (stock > 0) {
        await tx.stockLedger.create({
          data: {
            materialId: mat.id,
            type: 'OPENING',
            quantity: stock,
            previousStock: 0,
            newStock: stock,
            referenceId: mat.itemCode,
            notes: 'Opening stock recorded on material creation',
          },
        });
      }

      return mat;
    });

    await this.auditLog.log({
      userId: req?.user?.userId || req?.user?.sub || null,
      action: 'CREATE_INVENTORY_MATERIAL',
      entity: 'Material',
      entityId: created.id,
      details: { itemCode: created.itemCode, name: created.name, physicalStock: created.physicalStock },
    });

    return {
      ...created,
      purchasePrice: Number(created.purchasePrice),
      sellingPrice: Number(created.sellingPrice),
      availableStock: Math.max(0, created.physicalStock - created.reservedStock),
    };
  }

  @Patch('materials/:id/adjust-stock')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin: Transaction-safe inventory stock adjustment with StockLedger entry' })
  async adjustStock(@Param('id') id: string, @Body() dto: AdjustStockDto, @Req() req: any) {
    if (!id) {
      throw new BadRequestException('Material ID is required');
    }
    const delta = Number(dto.quantityDelta);
    if (!Number.isInteger(delta) || delta === 0) {
      throw new BadRequestException('Stock adjustment quantity must be a non-zero integer');
    }
    if (dto.type === 'PURCHASE_RECEIPT' && delta <= 0) {
      throw new BadRequestException('Purchase receipt quantity must be positive');
    }
    if (dto.type === 'WRITE_OFF' && delta >= 0) {
      throw new BadRequestException('Write-off quantity delta must be negative');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.material.findUnique({ where: { id } });
      if (!existing) {
        throw new NotFoundException('Material not found');
      }

      const previousStock = existing.physicalStock;
      const newStock = previousStock + delta;
      if (newStock < 0) {
        throw new BadRequestException(`Cannot reduce physical stock below 0 (current: ${previousStock})`);
      }
      if (newStock < existing.reservedStock) {
        throw new BadRequestException(
          `Cannot reduce physical stock below reserved stock (${existing.reservedStock} ${existing.unit})`,
        );
      }

      const updated = await tx.material.update({
        where: { id },
        data: { physicalStock: newStock },
      });

      const ledger = await tx.stockLedger.create({
        data: {
          materialId: id,
          type: dto.type,
          quantity: delta,
          previousStock,
          newStock,
          referenceId: updated.itemCode,
          notes: (dto.notes || '').trim() || `Admin ${dto.type.toLowerCase()}`,
        },
      });

      return { updated, ledger };
    });

    await this.auditLog.log({
      userId: req?.user?.userId || req?.user?.sub || null,
      action: 'ADJUST_INVENTORY_STOCK',
      entity: 'Material',
      entityId: id,
      details: {
        itemCode: result.updated.itemCode,
        type: dto.type,
        quantityDelta: delta,
        previousStock: result.ledger.previousStock,
        newStock: result.ledger.newStock,
      },
    });

    return {
      ...result.updated,
      purchasePrice: Number(result.updated.purchasePrice),
      sellingPrice: Number(result.updated.sellingPrice),
      availableStock: Math.max(0, result.updated.physicalStock - result.updated.reservedStock),
      ledger: result.ledger,
    };
  }
}
