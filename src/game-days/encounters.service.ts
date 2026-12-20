import { Injectable } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/active-user';
import { GameDaysService } from './game-days.service';

/** El encuentro (pieza 5 en adelante). De momento solo lo que necesita cerrar la partida. */
@Injectable()
export class EncountersService {
  constructor(private readonly gameDays: GameDaysService) {}

  async endBecauseGameDayCloses(encounterId: string, user: AuthenticatedUser): Promise<void> {
    const enc = await this.gameDays.encounterDoc(encounterId);
    if (!enc || enc.status !== 'active') return;
    enc.status = 'ended';
    enc.endedAt = new Date();
    await enc.save();
    await this.gameDays.writeLog(enc.gameDayId, user, [{ type: 'encounter-ended', encounterId, data: { round: enc.round, byClosing: true } }]);
  }
}
