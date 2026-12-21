import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeService } from './realtime.service';
import { SheetChangesService } from './sheet-changes.service';

@Global()
@Module({
  imports: [AuthModule],
  providers: [RealtimeGateway, RealtimeService, SheetChangesService],
  exports: [RealtimeService, SheetChangesService],
})
export class RealtimeModule {}
