import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
} from '@nestjs/common';
import { DurmienteRoadsService } from './durmiente-roads.service';
import { CreateRoadDto, UpdateRoadDto } from './dto/create-road.dto';

@Controller('durmiente-roads')
export class DurmienteRoadsController {
  constructor(private readonly roadsService: DurmienteRoadsService) {}

  @Post()
  create(@Body() dto: CreateRoadDto) {
    return this.roadsService.create(dto);
  }

  @Get()
  findAll() {
    return this.roadsService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.roadsService.findOne(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateRoadDto) {
    return this.roadsService.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.roadsService.remove(id);
  }
}
