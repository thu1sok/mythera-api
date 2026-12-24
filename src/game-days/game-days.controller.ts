import { Body, Controller, Delete, Get, Param, Post, Query, Req } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/active-user';
import { AddManualPlayerDto, ChatMessageDto, JoinGameDayDto, NoteDto, OpenGameDayDto } from './dto';
import { GameDaysService } from './game-days.service';
import { EncountersService } from './encounters.service';

type Req = { user: AuthenticatedUser };

/**
 * Cualquiera con sesión ve las partidas; se sienta quien tiene (o elige) un personaje de la
 * campaña. El máster es el dueño de la campaña. Las fichas tienen su propia regla:
 * SheetPermissionsService.puedeEscribirFicha.
 */
@Controller()
export class GameDaysController {
  constructor(
    private readonly gameDays: GameDaysService,
    private readonly encounters: EncountersService,
  ) {}

  /** Para el menú: todas las que puede ver quien pregunta, las abiertas primero. */
  @Get('game-days')
  listMine(@Req() req: Req) {
    return this.gameDays.listForUser(req.user);
  }

  @Get('campaigns/:campaignId/game-days')
  list(@Param('campaignId') campaignId: string) {
    return this.gameDays.listForCampaign(campaignId);
  }

  @Get('campaigns/:campaignId/game-days/open')
  async current(@Param('campaignId') campaignId: string) {
    return { gameDay: await this.gameDays.openForCampaign(campaignId) };
  }

  @Post('campaigns/:campaignId/game-days')
  open(@Param('campaignId') campaignId: string, @Body() dto: OpenGameDayDto, @Req() req: Req) {
    return this.gameDays.open(campaignId, req.user, dto.title, dto.date);
  }

  /** Qué cuenta lleva a cada personaje del grupo. Solo su máster. */
  @Get('campaigns/:campaignId/links')
  links(@Param('campaignId') campaignId: string, @Req() req: Req) {
    return this.gameDays.links(campaignId, req.user);
  }

  /** Desvincular: alguien eligió el personaje que no era. */
  @Delete('campaigns/:campaignId/links/:characterId')
  unlink(@Param('campaignId') campaignId: string, @Param('characterId') characterId: string, @Req() req: Req) {
    return this.gameDays.unlink(campaignId, characterId, req.user);
  }

  @Get('game-days/:id/state')
  state(@Param('id') id: string, @Req() req: Req) {
    return this.gameDays.state(id, req.user);
  }

  @Get('game-days/:id/join-options')
  joinOptions(@Param('id') id: string, @Req() req: Req) {
    return this.gameDays.joinOptions(id, req.user);
  }

  @Post('game-days/:id/join')
  join(@Param('id') id: string, @Body() dto: JoinGameDayDto, @Req() req: Req) {
    return this.gameDays.join(id, req.user, dto.characterId);
  }

  @Post('game-days/:id/players')
  addManual(@Param('id') id: string, @Body() dto: AddManualPlayerDto, @Req() req: Req) {
    return this.gameDays.addManualPlayer(id, req.user, dto.name);
  }

  @Post('game-days/:id/close')
  close(@Param('id') id: string, @Req() req: Req) {
    return this.gameDays.close(id, req.user, (encounterId) => this.encounters.endBecauseGameDayCloses(encounterId, req.user));
  }

  @Get('game-days/:id/log')
  log(@Param('id') id: string, @Req() req: Req, @Query('encounterId') encounterId?: string) {
    return this.gameDays.logPage(id, req.user, encounterId);
  }

  /** Los últimos mensajes; `before` (ISO) para pedir los anteriores. */
  @Get('game-days/:id/chat')
  chat(@Param('id') id: string, @Query('before') before?: string) {
    const d = before ? new Date(before) : undefined;
    return this.gameDays.chatPage(id, d && !isNaN(d.getTime()) ? d : undefined);
  }

  @Post('game-days/:id/chat')
  say(@Param('id') id: string, @Body() dto: ChatMessageDto, @Req() req: Req) {
    return this.gameDays.say(id, req.user, dto.text);
  }

  /** Nota del máster en el registro: «huyen hacia el puerto». */
  @Post('game-days/:id/notes')
  note(@Param('id') id: string, @Body() dto: NoteDto, @Req() req: Req) {
    return this.gameDays.note(id, req.user, dto.text);
  }
}
