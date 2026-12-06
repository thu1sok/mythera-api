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
import { RegionsService } from './regions.service';
import { CreateRegionDto } from './dto/create-region.dto';
import { CloudinaryService } from 'src/shared/services/cloudinary.service';
import { UpdateDmNotesDto } from '../shared/dtos/update-dm-notes.dto';

@Controller('regions')
export class RegionsController {
  constructor(
    private readonly regionsService: RegionsService,
    private readonly cloudinaryService: CloudinaryService,
  ) { }

  @Post()
  @UseInterceptors(FileInterceptor('file'))
  async create(
    @Body() dto: CreateRegionDto,
    @Req() req: any,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    let imageUrl: string | undefined;
    if (file) {
      imageUrl = await this.cloudinaryService.uploadImage(file);
    }
    // Parse points if sent as JSON string (multipart/form-data)
    if (typeof (dto as any).points === 'string') {
      (dto as any).points = JSON.parse((dto as any).points);
    }
    if ((dto as any).fillOpacity !== undefined) {
      (dto as any).fillOpacity = parseFloat((dto as any).fillOpacity);
    }
    return this.regionsService.create(dto, imageUrl, req.user?.userId);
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

  @Patch(':id')
  @UseInterceptors(FileInterceptor('file'))
  async update(
    @Param('id') id: string,
    @Body() dto: Partial<CreateRegionDto>,
    @Req() req: any,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    let imageUrl: string | undefined;
    if (file) {
      imageUrl = await this.cloudinaryService.uploadImage(file);
    }
    if (typeof (dto as any).points === 'string') {
      (dto as any).points = JSON.parse((dto as any).points);
    }
    if ((dto as any).fillOpacity !== undefined) {
      (dto as any).fillOpacity = parseFloat((dto as any).fillOpacity);
    }
    return this.regionsService.update(id, dto, imageUrl, req.user?.userId);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: any) {
    return this.regionsService.remove(id, req.user?.userId);
  }
}
