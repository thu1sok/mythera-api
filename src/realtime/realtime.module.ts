import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeService } from './realtime.service';
import { PartyMovesService } from './party-moves.service';
import { SheetChangesService } from './sheet-changes.service';

@Global()
@Module({
  imports: [AuthModule],
  providers: [RealtimeGateway, RealtimeService, SheetChangesService, PartyMovesService],
  exports: [RealtimeService, SheetChangesService, PartyMovesService],
})
export class RealtimeModule {}
