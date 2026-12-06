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
  BadRequestException,
} from '@nestjs/common';
import { PlacesService } from './places.service';
import { Place } from 'src/schema/places/places.schema';
import { FileInterceptor } from '@nestjs/platform-express';
import { CloudinaryService } from 'src/shared/services/cloudinary.service';
import { UpdatePlaceDescriptionDto } from './dtos/update-place-description.dto';
import {
  AddNamedDescriptionDto,
  UpdateNamedDescriptionDto,
} from './dtos/update-place-named-description.dto';
import { CreatePlaceDto } from './dtos/create-place.dto';
import { UpdatePlaceDto } from './dtos/update-place.dto';
import { UpdateDmNotesDto } from '../shared/dtos/update-dm-notes.dto';

@Controller('places')
export class PlacesController {
  constructor(
    private readonly cloudinaryService: CloudinaryService,
    private readonly placesService: PlacesService,
  ) { }

  @Post()
  @UseInterceptors(FileInterceptor('file'))
  async uploadFile(
    @UploadedFile() file: Express.Multer.File,
    @Body() placeData: CreatePlaceDto,
    @Req() req: any,
  ) {
    const imageUrl = file ? await this.cloudinaryService.uploadImage(file) : undefined;
    const newPlace = await this.placesService.create(
      { ...placeData, imageUrl },
      req.user?.userId,
    );

    return { message: 'Lugar creado exitosamente', place: newPlace };
  }

  @Get()
  async findAll(@Req() req: any) {
    return this.placesService.findAll(req.user?.userId);
  }

  @Get('details/:id')
  async findOne(@Param('id') id: string, @Req() req: any) {
    return this.placesService.findOneDetailsById(id, req.user?.userId);
  }

  @Patch(':id/publish')
  async publish(@Param('id') id: string, @Req() req: any) {
    const updated = await this.placesService.publish(id, req.user?.userId);
    return { message: 'Lugar publicado para todos', place: updated };
  }

  @Patch(':id')
  @UseInterceptors(FileInterceptor('file'))
  async update(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() updatePlaceDto: UpdatePlaceDto,
    @Req() req: any,
  ) {
    const payload: Partial<Place> = { ...updatePlaceDto };

    if (file) {
      const imageUrl = await this.cloudinaryService.uploadImage(file);
      payload.imageUrl = imageUrl;
    }

    const updated = await this.placesService.update(id, payload, req.user?.userId);
    return { message: 'Lugar actualizado', place: updated };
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
    const updated = await this.placesService.updateImage(id, imageUrl, req.user?.userId);
    return { message: 'Imagen actualizada', place: updated };
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @Req() req: any) {
    await this.placesService.remove(id, req.user?.userId);
    return { message: 'Lugar eliminado' };
  }

  @Patch(':id/description')
  updateDescription(
    @Param('id') id: string,
    @Body() dto: UpdatePlaceDescriptionDto,
    @Req() req: any,
  ) {
    return this.placesService.updateDescriptionHtml(id, dto.descriptionHtml, req.user?.userId);
  }

  @Patch(':id/dm-notes')
  async updateDmNotes(
    @Param('id') id: string,
    @Body() dto: UpdateDmNotesDto,
    @Req() req: any,
  ) {
    const updated = await this.placesService.updateDmNotes(id, dto.dmNotes, req.user?.userId);
    return { message: 'Notas del DM actualizadas', place: updated, dmNotes: updated.dmNotes };
  }

  // --- GENERIC SUB-ITEM ENDPOINTS ---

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
    return this.placesService.addSubItem(id, category, { ...dto, imageUrl }, req.user?.userId);
  }

  @Patch(':id/:category/:itemId')
  @UseInterceptors(FileInterceptor('file'))
  async updateSubItem(
    @Param('id') id: string,
    @Param('category') category: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateNamedDescriptionDto,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    let imageUrl: string | undefined;
    if (file) {
      imageUrl = await this.cloudinaryService.uploadImage(file);
    }
    return this.placesService.updateSubItem(
      id,
      category,
      itemId,
      { ...dto, imageUrl },
      req.user?.userId,
    );
  }

  @Delete(':id/:category/:itemId')
  deleteSubItem(
    @Param('id') id: string,
    @Param('category') category: string,
    @Param('itemId') itemId: string,
    @Req() req: any,
  ) {
    return this.placesService.deleteSubItem(id, category, itemId, req.user?.userId);
  }

  @Patch(':id/npcs')
  @UseInterceptors(FileInterceptor('file'))
  async addNpc(
    @Param('id') id: string,
    @Body() dto: any,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    let imageUrl: string | undefined;
    if (file) {
      imageUrl = await this.cloudinaryService.uploadImage(file);
    }

    const payload = { ...dto };
    if (imageUrl) payload.imageUrl = imageUrl;

    return this.placesService.addNpc(id, payload, req.user?.userId);
  }

  @Patch(':id/npcs/:npcId')
  @UseInterceptors(FileInterceptor('file'))
  async updateNpc(
    @Param('id') id: string,
    @Param('npcId') npcId: string,
    @Body() dto: any,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    let imageUrl: string | undefined;
    if (file) {
      imageUrl = await this.cloudinaryService.uploadImage(file);
    }

    const payload = { ...dto };
    if (imageUrl) payload.imageUrl = imageUrl;

    return this.placesService.updateNpc(id, npcId, payload, req.user?.userId);
  }

  @Delete(':id/npcs/:npcId')
  deleteNpc(@Param('id') id: string, @Param('npcId') npcId: string, @Req() req: any) {
    return this.placesService.deleteNpc(id, npcId, req.user?.userId);
  }
}
