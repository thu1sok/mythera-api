import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Req,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { DurmienteRegionsService } from './durmiente-regions.service';
import { CreateRegionDto } from '../regions/dto/create-region.dto';
import { CloudinaryService } from '../shared/services/cloudinary.service';
import { UpdateDmNotesDto } from '../shared/dtos/update-dm-notes.dto';
import { UpdateWorldImpactDto } from '../shared/dtos/update-world-impact.dto';
import { MergeRegionDto } from './dto/merge-region.dto';

interface RegionUploadFiles {
  file?: Express.Multer.File[];
  emblem?: Express.Multer.File[];
}

@Controller('durmiente-regions')
export class DurmienteRegionsController {
  constructor(
    private readonly regionsService: DurmienteRegionsService,
    private readonly cloudinaryService: CloudinaryService,
  ) { }

  @Post()
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'file', maxCount: 1 },
      { name: 'emblem', maxCount: 1 },
    ]),
  )
  async create(
    @Body() dto: CreateRegionDto,
    @Req() req: any,
    @UploadedFiles() files?: RegionUploadFiles,
  ) {
    let imageUrl: string | undefined;
    let uploadedEmblemUrl: string | undefined;

    if (files?.file?.[0]) {
      imageUrl = await this.cloudinaryService.uploadImage(files.file[0]);
    }
    if (files?.emblem?.[0]) {
      uploadedEmblemUrl = await this.cloudinaryService.uploadImage(files.emblem[0]);
    }
    if (typeof (dto as any).points === 'string') {
      (dto as any).points = JSON.parse((dto as any).points);
    }
    if (typeof (dto as any).polygons === 'string') {
      (dto as any).polygons = JSON.parse((dto as any).polygons);
    }
    if ((dto as any).fillOpacity !== undefined) {
      (dto as any).fillOpacity = parseFloat((dto as any).fillOpacity);
    }
    return this.regionsService.create(dto, imageUrl, uploadedEmblemUrl, req.user?.userId);
  }

  @Post('publish-all')
  publishAll(@Req() req: any) {
    return this.regionsService.publishAllByOwner(req.user?.userId);
  }

  @Get()
  findAll(@Req() req: any) {
    return this.regionsService.findAll(req.user?.userId);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Req() req: any) {
    return this.regionsService.findOne(id, req.user?.userId);
  }

  @Patch(':id/publish')
  publish(@Param('id') id: string, @Req() req: any) {
    return this.regionsService.publish(id, req.user?.userId);
  }

  @Patch(':id/dm-notes')
  updateDmNotes(@Param('id') id: string, @Body() dto: UpdateDmNotesDto, @Req() req: any) {
    return this.regionsService.updateDmNotes(id, dto.dmNotes, req.user?.userId);
  }

  @Patch(':id/world-impact')
  updateWorldImpact(
    @Param('id') id: string,
    @Body() dto: UpdateWorldImpactDto,
    @Req() req: any,
  ) {
    return this.regionsService.updateWorldImpact(id, dto, req.user?.userId);
  }

  @Post(':id/merge')
  merge(@Param('id') id: string, @Body() dto: MergeRegionDto, @Req() req: any) {
    return this.regionsService.merge(id, dto.sourceRegionId, req.user?.userId);
  }

  @Patch(':id')
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'file', maxCount: 1 },
      { name: 'emblem', maxCount: 1 },
    ]),
  )
  async update(
    @Param('id') id: string,
    @Body() dto: Partial<CreateRegionDto>,
    @Req() req: any,
    @UploadedFiles() files?: RegionUploadFiles,
  ) {
    let imageUrl: string | undefined;
    let uploadedEmblemUrl: string | undefined;

    if (files?.file?.[0]) {
      imageUrl = await this.cloudinaryService.uploadImage(files.file[0]);
    }
    if (files?.emblem?.[0]) {
      uploadedEmblemUrl = await this.cloudinaryService.uploadImage(files.emblem[0]);
    }
    if (typeof (dto as any).points === 'string') {
      (dto as any).points = JSON.parse((dto as any).points);
    }
    if (typeof (dto as any).polygons === 'string') {
      (dto as any).polygons = JSON.parse((dto as any).polygons);
    }
    if ((dto as any).fillOpacity !== undefined) {
      (dto as any).fillOpacity = parseFloat((dto as any).fillOpacity);
    }
    return this.regionsService.update(id, dto, imageUrl, uploadedEmblemUrl, req.user?.userId);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: any) {
    return this.regionsService.remove(id, req.user?.userId);
  }
}
