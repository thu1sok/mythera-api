import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { DurmienteRegionsService } from './durmiente-regions.service';
import { CreateRegionDto } from '../regions/dto/create-region.dto';
import { CloudinaryService } from '../shared/services/cloudinary.service';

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
      if ((dto as any).fillOpacity !== undefined) {
        (dto as any).fillOpacity = parseFloat((dto as any).fillOpacity);
      }
      return this.regionsService.create(dto, imageUrl, uploadedEmblemUrl);
    }

    @Get()
    findAll() {
      return this.regionsService.findAll();
    }

    @Get(':id')
    findOne(@Param('id') id: string) {
      return this.regionsService.findOne(id);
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
      @UploadedFiles() files ?: RegionUploadFiles,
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
        if ((dto as any).fillOpacity !== undefined) {
          (dto as any).fillOpacity = parseFloat((dto as any).fillOpacity);
        }
        return this.regionsService.update(id, dto, imageUrl, uploadedEmblemUrl);
      }

      @Delete(':id')
      remove(@Param('id') id: string) {
        return this.regionsService.remove(id);
      }
    }
