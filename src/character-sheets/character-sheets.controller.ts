import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { AuthenticatedUser } from '../auth/active-user';
import { CharacterSheetsService } from './character-sheets.service';
import { SheetConditionDto, SheetExperienceDto, SheetHpDto, SheetReceiveDto } from './dto';
import { SheetOrdersService } from './sheet-orders.service';

type Req = { user: AuthenticatedUser };

/**
 * La ficha ya no tiene retrato (vive en el personaje, BRIEFING-JUGADORES
 * §2), asi que las rutas son JSON. Se sigue tolerando que un bloque llegue
 * como JSON en una cadena: solo se deshace lo que venga como cadena.
 */
@Controller('character-sheets')
export class CharacterSheetsController {
  private static readonly JSON_BLOCKS = [
    'build',
    'state',
    'equipment',
    'currency',
    'overrides',
  ];

  constructor(
    private readonly sheetsService: CharacterSheetsService,
    private readonly orders: SheetOrdersService,
  ) {}

  private parseFormData(body: any): any {
    const out = { ...body };
    for (const key of CharacterSheetsController.JSON_BLOCKS) {
      if (typeof out[key] === 'string') {
        try {
          out[key] = JSON.parse(out[key]);
        } catch {
          throw new BadRequestException(
            `El campo '${key}' tiene que ser JSON valido.`,
          );
        }
      }
    }
    return out;
  }

  @Get()
  async findAll() {
    return this.sheetsService.findAll();
  }

  /** Todas las fichas de un jugador. Lista vacia si no tiene ninguna. */
  @Get('by-player/:playerId')
  async findByPlayer(@Param('playerId') playerId: string) {
    return this.sheetsService.findByPlayer(playerId);
  }

  /** La ficha de un personaje. 404 si aun no tiene. */
  @Get('by-character/:characterId')
  async findByCharacter(@Param('characterId') characterId: string) {
    return this.sheetsService.findByCharacter(characterId);
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.sheetsService.findOne(id);
  }

  /** El creador, en el primer paso mecanico. Pide characterId. */
  @Post()
  async create(@Body() body: any, @Req() req: Req) {
    return this.sheetsService.create(req.user, this.parseFormData(body));
  }

  /** La ficha de mesa y el final del creador: state, equipment, currency, overrides, notes y completed. */
  @Patch(':id')
  async updateState(@Param('id') id: string, @Body() body: any, @Req() req: Req) {
    return this.sheetsService.updateState(req.user, id, this.parseFormData(body));
  }

  /** Los pasos del creador y subir de nivel. */
  @Patch(':id/build')
  async updateBuild(@Param('id') id: string, @Body() body: any, @Req() req: Req) {
    return this.sheetsService.updateBuild(req.user, id, this.parseFormData(body));
  }

  // --- órdenes: lo que también puede escribir el máster de su campaña ---------------

  @Post(':id/hp')
  async hp(@Param('id') id: string, @Body() dto: SheetHpDto, @Req() req: Req) {
    const { delta, ...rules } = dto;
    return this.orders.changeHp(id, req.user, delta, rules);
  }

  @Post(':id/conditions')
  async condition(@Param('id') id: string, @Body() dto: SheetConditionDto, @Req() req: Req) {
    return this.orders.changeCondition(id, req.user, dto.add, dto.remove);
  }

  @Post(':id/experience')
  async experience(@Param('id') id: string, @Body() dto: SheetExperienceDto, @Req() req: Req) {
    return this.orders.addExperience(id, req.user, dto.amount);
  }

  @Post(':id/items')
  async receive(@Param('id') id: string, @Body() dto: SheetReceiveDto, @Req() req: Req) {
    return this.orders.receive(id, req.user, dto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @Req() req: Req) {
    await this.sheetsService.remove(req.user, id);
    return { message: 'Ficha eliminada correctamente' };
  }
}
