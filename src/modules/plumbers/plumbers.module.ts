import { Module } from '@nestjs/common';
import { PlumbersService } from './plumbers.service';
import { PlumbersController } from './plumbers.controller';

@Module({
  controllers: [PlumbersController],
  providers: [PlumbersService],
  exports: [PlumbersService],
})
export class PlumbersModule {}
