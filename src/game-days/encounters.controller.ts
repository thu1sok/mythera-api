import { Body, Controller, Delete, Get, Param, Post, Put, Req } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/active-user';
import { AddCreaturesDto, AddManualParticipantDto, ConditionDto, EndEncounterDto, GiveTreasureDto, HpChangeDto, NoteDto, OpenRoomDto, SetInitiativeDto, SetLairDto, SetOrderDto, StartEncounterDto } from './dto';
import { EncountersService } from './encounters.service';

type Req = { user: AuthenticatedUser };

/** Todo devuelve el encuentro tal como queda, como lo ve quien pregunta; el resto de la mesa lo recibe por el socket. */
@Controller()
export class EncountersController {
  constructor(private readonly encounters: EncountersService) {}

  @Post('game-days/:id/encounters')
  start(@Param('id') id: string, @Body() dto: StartEncounterDto, @Req() req: Req) {
    return this.encounters.start(id, req.user, dto.title);
  }

  /** «Abrir sala» de un encuentro preparado en una aventura. */
  @Post('campaigns/:campaignId/encounters/open')
  openRoom(@Param('campaignId') campaignId: string, @Body() dto: OpenRoomDto, @Req() req: Req) {
    return this.encounters.openRoom(campaignId, dto.blockId, req.user);
  }

  /** La guarida por dentro, las notas y los tesoros. Solo el máster: a la mesa nunca le llegan. */
  @Get('encounters/:id/master')
  master(@Param('id') id: string, @Req() req: Req) {
    return this.encounters.master(id, req.user);
  }

  /** Ponerle guarida al encuentro, cambiarla o quitarla, también con el combate empezado. */
  @Put('encounters/:id/lair')
  setLair(@Param('id') id: string, @Body() dto: SetLairDto, @Req() req: Req) {
    return this.encounters.setLair(id, req.user, dto.lair);
  }

  @Post('encounters/:id/notes')
  addNote(@Param('id') id: string, @Body() dto: NoteDto, @Req() req: Req) {
    return this.encounters.addNote(id, req.user, dto.text);
  }

  @Delete('encounters/:id/notes/:noteId')
  removeNote(@Param('id') id: string, @Param('noteId') noteId: string, @Req() req: Req) {
    return this.encounters.removeNote(id, req.user, noteId);
  }

  @Post('encounters/:id/treasures/:tid/give')
  give(@Param('id') id: string, @Param('tid') tid: string, @Body() dto: GiveTreasureDto, @Req() req: Req) {
    return this.encounters.giveTreasure(id, req.user, tid, dto.participantId, dto.quantity);
  }

  @Post('encounters/:id/restart')
  restart(@Param('id') id: string, @Req() req: Req) {
    return this.encounters.restart(id, req.user).then((e) => this.encounters.forUser(e, req.user));
  }

  @Post('encounters/:id/initiative')
  initiative(@Param('id') id: string, @Body() dto: SetInitiativeDto, @Req() req: Req) {
    return this.encounters.setInitiative(id, req.user, dto.participantId, dto.value, dto.method, dto.dexMod).then((e) => this.encounters.forUser(e, req.user));
  }

  /** «Tirar iniciativas»: las de las criaturas que aún no la tienen. */
  @Post('encounters/:id/initiative/roll')
  rollInitiatives(@Param('id') id: string, @Req() req: Req) {
    return this.encounters.rollInitiatives(id, req.user).then((e) => this.encounters.forUser(e, req.user));
  }

  @Post('encounters/:id/creatures')
  creatures(@Param('id') id: string, @Body() dto: AddCreaturesDto, @Req() req: Req) {
    return this.encounters.addCreatures(id, req.user, dto.creatureId, dto.count ?? 1).then((e) => this.encounters.forUser(e, req.user));
  }

  @Post('encounters/:id/manual')
  manual(@Param('id') id: string, @Body() dto: AddManualParticipantDto, @Req() req: Req) {
    return this.encounters.addManual(id, req.user, dto).then((e) => this.encounters.forUser(e, req.user));
  }

  @Put('encounters/:id/order')
  order(@Param('id') id: string, @Body() dto: SetOrderDto, @Req() req: Req) {
    return this.encounters.setOrder(id, req.user, dto.order).then((e) => this.encounters.forUser(e, req.user));
  }

  @Post('encounters/:id/order/auto')
  autoSort(@Param('id') id: string, @Req() req: Req) {
    return this.encounters.autoSort(id, req.user).then((e) => this.encounters.forUser(e, req.user));
  }

  @Post('encounters/:id/combat')
  combat(@Param('id') id: string, @Req() req: Req) {
    return this.encounters.startCombat(id, req.user).then((e) => this.encounters.forUser(e, req.user));
  }

  @Post('encounters/:id/next')
  next(@Param('id') id: string, @Req() req: Req) {
    return this.encounters.next(id, req.user).then((e) => this.encounters.forUser(e, req.user));
  }

  @Post('encounters/:id/previous')
  previous(@Param('id') id: string, @Req() req: Req) {
    return this.encounters.previous(id, req.user).then((e) => this.encounters.forUser(e, req.user));
  }

  @Delete('encounters/:id/participants/:pid')
  remove(@Param('id') id: string, @Param('pid') pid: string, @Req() req: Req) {
    return this.encounters.remove(id, req.user, pid).then((e) => this.encounters.forUser(e, req.user));
  }

  @Post('encounters/:id/participants/:pid/hp')
  hp(@Param('id') id: string, @Param('pid') pid: string, @Body() dto: HpChangeDto, @Req() req: Req) {
    return this.encounters.changeHp(id, req.user, pid, dto.delta, dto.sheet, dto.roll).then((e) => this.encounters.forUser(e, req.user));
  }

  @Post('encounters/:id/participants/:pid/conditions')
  condition(@Param('id') id: string, @Param('pid') pid: string, @Body() dto: ConditionDto, @Req() req: Req) {
    return this.encounters.changeCondition(id, req.user, pid, dto.add, dto.remove, dto.label).then((e) => this.encounters.forUser(e, req.user));
  }

  /** Qué ha caído, cuánto vale y quién estaba: para enseñar el reparto antes de aplicarlo. */
  @Get('encounters/:id/xp')
  xp(@Param('id') id: string, @Req() req: Req) {
    return this.encounters.xpProposal(id, req.user);
  }

  @Post('encounters/:id/end')
  end(@Param('id') id: string, @Body() dto: EndEncounterDto, @Req() req: Req) {
    return this.encounters.end(id, req.user, dto.summary, dto.xp);
  }
}
