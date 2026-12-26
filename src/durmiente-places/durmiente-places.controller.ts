import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Patch,
  Delete,
  Req,
  UseInterceptors,
  UploadedFile,
  UploadedFiles,
  BadRequestException,
} from '@nestjs/common';
import { FileFieldsInterceptor, FileInterceptor } from '@nestjs/platform-express';
import { DurmientePlacesService } from './durmiente-places.service';
import { DurmientePlace } from '../schema/places/durmiente-places.schema';
import { CloudinaryService } from '../shared/services/cloudinary.service';
import { CreatePlaceDto } from '../places/dtos/create-place.dto';
import { UpdatePlaceDto } from '../places/dtos/update-place.dto';
import { UpdatePlaceDescriptionDto } from '../places/dtos/update-place-description.dto';
import { AddNamedDescriptionDto } from '../places/dtos/update-place-named-description.dto';
import { UpdateDmNotesDto } from '../shared/dtos/update-dm-notes.dto';
import { UpdateWorldImpactDto } from '../shared/dtos/update-world-impact.dto';

@Controller('durmiente-places')
export class DurmientePlacesController {
  constructor(
    private readonly cloudinaryService: CloudinaryService,
    private readonly durmientePlacesService: DurmientePlacesService,
  ) { }

  @Post()
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'file', maxCount: 1 },
      { name: 'emblem', maxCount: 1 },
    ]),
  )
  async create(
    @UploadedFiles() files: { file?: Express.Multer.File[]; emblem?: Express.Multer.File[] },
    @Body() placeData: CreatePlaceDto,
    @Req() req: any,
  ) {
    let imageUrl: string | undefined;
    if (files?.file?.[0]) {
      imageUrl = await this.cloudinaryService.uploadImage(files.file[0]);
    }
    let emblemUrl: string | undefined = placeData.emblemUrl;
    if (files?.emblem?.[0]) {
      emblemUrl = await this.cloudinaryService.uploadImage(files.emblem[0]);
    }

    const payload: Partial<DurmientePlace> = {
      ...placeData,
      description: placeData.description ?? '',
      imageUrl,
      ...(emblemUrl !== undefined ? { emblemUrl } : {}),
    };
    if (typeof (payload as any).stamps === 'string') {
      (payload as any).stamps = JSON.parse((payload as any).stamps);
    }

    const newPlace = await this.durmientePlacesService.create(payload, req.user?.userId);
    return { message: 'Lugar durmiente creado exitosamente', place: newPlace };
  }

  @Post('publish-all')
  async publishAll(@Req() req: any) {
    const result = await this.durmientePlacesService.publishAllByOwner(req.user?.userId);
    return { message: 'Lugares privados publicados', ...result };
  }

  @Get()
  async findAll(@Req() req: any) {
    return this.durmientePlacesService.findAll(req.user?.userId);
  }

  @Get('details/:id')
  async findOne(@Param('id') id: string, @Req() req: any) {
    return this.durmientePlacesService.findOneDetailsById(id, req.user?.userId);
  }

  @Patch(':id/publish')
  async publish(@Param('id') id: string, @Req() req: any) {
    const updated = await this.durmientePlacesService.publish(id, req.user?.userId);
    return { message: 'Lugar publicado para todos', place: updated };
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
    @UploadedFiles() files: { file?: Express.Multer.File[]; emblem?: Express.Multer.File[] },
    @Body() updatePlaceDto: UpdatePlaceDto,
    @Req() req: any,
  ) {
    const payload: Partial<DurmientePlace> = { ...updatePlaceDto };
    if (typeof (payload as any).stamps === 'string') {
      (payload as any).stamps = JSON.parse((payload as any).stamps);
    }

    if (files?.file?.[0]) {
      const imageUrl = await this.cloudinaryService.uploadImage(files.file[0]);
      payload.imageUrl = imageUrl;
    }
    if (files?.emblem?.[0]) {
      const emblemUrl = await this.cloudinaryService.uploadImage(files.emblem[0]);
      payload.emblemUrl = emblemUrl;
    }

    const updated = await this.durmientePlacesService.update(id, payload, req.user?.userId);
    return { message: 'Lugar durmiente actualizado', place: updated };
  }

  @Patch(':id/image')
  @UseInterceptors(FileInterceptor('file'))
  async updateImage(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    if (!file) {
      throw new BadRequestException('No file provided');
    }

    const imageUrl = await this.cloudinaryService.uploadImage(file);
    const updated = await this.durmientePlacesService.updateImage(id, imageUrl, req.user?.userId);
    return { message: 'Imagen actualizada', place: updated };
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @Req() req: any) {
    await this.durmientePlacesService.remove(id, req.user?.userId);
    return { message: 'Lugar durmiente eliminado' };
  }

  @Patch(':id/description')
  updateDescription(
    @Param('id') id: string,
    @Body() dto: UpdatePlaceDescriptionDto,
    @Req() req: any,
  ) {
    return this.durmientePlacesService.updateDescriptionHtml(
      id,
      dto.descriptionHtml,
      req.user?.userId,
    );
  }

  @Patch(':id/dm-notes')
  async updateDmNotes(
    @Param('id') id: string,
    @Body() dto: UpdateDmNotesDto,
    @Req() req: any,
  ) {
    const updated = await this.durmientePlacesService.updateDmNotes(
      id,
      dto.dmNotes,
      req.user?.userId,
    );
    return { message: 'Notas del DM actualizadas', place: updated, dmNotes: updated.dmNotes };
  }

  @Patch(':id/world-impact')
  async updateWorldImpact(
    @Param('id') id: string,
    @Body() dto: UpdateWorldImpactDto,
    @Req() req: any,
  ) {
    const updated = await this.durmientePlacesService.updateWorldImpact(
      id,
      dto,
      req.user?.userId,
    );
    return { message: 'Entidad actualizada con sucesos', place: updated };
  }

  @Patch(':id/:category')
  @UseInterceptors(FileInterceptor('file'))
  async addSubItem(
    @Param('id') id: string,
    @Param('category') category: string,
    @Body() dto: AddNamedDescriptionDto,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    let imageUrl: string | undefined;
    if (file) {
      imageUrl = await this.cloudinaryService.uploadImage(file);
    }
    return this.durmientePlacesService.addSubItem(
      id,
      category,
      { ...dto, imageUrl },
      req.user?.userId,
    );
  }
}
