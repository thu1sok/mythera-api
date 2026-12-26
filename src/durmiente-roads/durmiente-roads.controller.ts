import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DurmienteRoadsService } from './durmiente-roads.service';
import { CreateRoadDto, UpdateRoadDto } from './dto/create-road.dto';
import { UpdateDmNotesDto } from '../shared/dtos/update-dm-notes.dto';
import { UpdateWorldImpactDto } from '../shared/dtos/update-world-impact.dto';
import { CloudinaryService } from '../shared/services/cloudinary.service';

@Controller('durmiente-roads')
export class DurmienteRoadsController {
  constructor(
    private readonly roadsService: DurmienteRoadsService,
    private readonly cloudinaryService: CloudinaryService,
  ) { }

  @Post()
  @UseInterceptors(FileInterceptor('emblem'))
  async create(
    @Body() dto: CreateRoadDto,
    @Req() req: any,
    @UploadedFile() emblemFile?: Express.Multer.File,
  ) {
    let uploadedEmblemUrl: string | undefined;
    if (emblemFile) {
      uploadedEmblemUrl = await this.cloudinaryService.uploadImage(emblemFile);
    }
    return this.roadsService.create(dto, req.user?.userId, uploadedEmblemUrl);
  }

  @Post('publish-all')
  publishAll(@Req() req: any) {
    return this.roadsService.publishAllByOwner(req.user?.userId);
  }

  @Get()
  findAll(@Req() req: any) {
    return this.roadsService.findAll(req.user?.userId);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Req() req: any) {
    return this.roadsService.findOne(id, req.user?.userId);
  }

  @Patch(':id/publish')
  publish(@Param('id') id: string, @Req() req: any) {
    return this.roadsService.publish(id, req.user?.userId);
  }

  @Patch(':id/dm-notes')
  updateDmNotes(@Param('id') id: string, @Body() dto: UpdateDmNotesDto, @Req() req: any) {
    return this.roadsService.updateDmNotes(id, dto.dmNotes, req.user?.userId);
  }

  @Patch(':id/world-impact')
  updateWorldImpact(
    @Param('id') id: string,
    @Body() dto: UpdateWorldImpactDto,
    @Req() req: any,
  ) {
    return this.roadsService.updateWorldImpact(id, dto, req.user?.userId);
  }

  @Patch(':id')
  @UseInterceptors(FileInterceptor('emblem'))
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateRoadDto,
    @Req() req: any,
    @UploadedFile() emblemFile?: Express.Multer.File,
  ) {
    let uploadedEmblemUrl: string | undefined;
    if (emblemFile) {
      uploadedEmblemUrl = await this.cloudinaryService.uploadImage(emblemFile);
    }
    return this.roadsService.update(id, dto, req.user?.userId, uploadedEmblemUrl);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: any) {
    return this.roadsService.remove(id, req.user?.userId);
  }
}
