import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Req,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { NarrativeArcsService } from './narrative-arcs.service';
import { CloudinaryService } from '../shared/services/cloudinary.service';

@Controller('narrative-arcs')
export class NarrativeArcsController {
  constructor(
    private readonly narrativeArcsService: NarrativeArcsService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  private parseJsonArrayField(value: unknown): unknown {
    if (typeof value !== 'string') return value;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }

  @Post()
  @UseInterceptors(FileInterceptor('file'))
  async create(
    @Body() data: any,
    @UploadedFile() file: Express.Multer.File,
  ) {
    let imageUrl: string | undefined;
    if (file) {
      imageUrl = await this.cloudinaryService.uploadImage(file);
    }

    const payload = { ...data };
    if (payload.relatedPlaces !== undefined) {
      payload.relatedPlaces = this.parseJsonArrayField(payload.relatedPlaces);
    }

    const arc = await this.narrativeArcsService.create({
      ...payload,
      imageUrl,
    });

    return { message: 'Narrative arc created successfully', arc };
  }

  @Get()
  async findAll(@Req() req: any) {
    return this.narrativeArcsService.findAll(req.user?.userId);
  }

  @Get(':id')
  async findById(@Param('id') id: string, @Req() req: any) {
    return this.narrativeArcsService.findById(id, req.user?.userId);
  }

  @Patch(':id')
  @UseInterceptors(FileInterceptor('file'))
  async update(
    @Param('id') id: string,
    @Body() data: any,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const payload = { ...data };
    if (file) {
      const imageUrl = await this.cloudinaryService.uploadImage(file);
      payload.imageUrl = imageUrl;
    }
    if (payload.relatedPlaces !== undefined) {
      payload.relatedPlaces = this.parseJsonArrayField(payload.relatedPlaces);
    }

    const arc = await this.narrativeArcsService.update(id, payload);
    return { message: 'Narrative arc updated successfully', arc };
  }

  @Delete(':id')
  async delete(@Param('id') id: string) {
    await this.narrativeArcsService.delete(id);
    return { message: 'Narrative arc deleted successfully' };
  }

  // Session endpoints
  @Post(':id/sessions')
  @UseInterceptors(FileInterceptor('file'))
  async addSession(
    @Param('id') id: string,
    @Body() sessionData: any,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const payload = { ...sessionData };
    if (file) {
      const imageUrl = await this.cloudinaryService.uploadImage(file);
      payload.imageUrl = imageUrl;
    }

    // Parse JSON strings if coming from FormData
    payload.players = this.parseJsonArrayField(payload.players);
    payload.contents = this.parseJsonArrayField(payload.contents);
    payload.relatedPlaces = this.parseJsonArrayField(payload.relatedPlaces);

    const session = await this.narrativeArcsService.addSession(id, payload);
    return { message: 'Session added successfully', session };
  }

  @Patch(':id/sessions/:sessionId')
  @UseInterceptors(FileInterceptor('file'))
  async updateSession(
    @Param('id') id: string,
    @Param('sessionId') sessionId: string,
    @Body() sessionData: any,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const payload = { ...sessionData };
    if (file) {
      const imageUrl = await this.cloudinaryService.uploadImage(file);
      payload.imageUrl = imageUrl;
    }

    // Parse JSON strings if coming from FormData
    payload.players = this.parseJsonArrayField(payload.players);
    payload.contents = this.parseJsonArrayField(payload.contents);
    payload.relatedPlaces = this.parseJsonArrayField(payload.relatedPlaces);

    const session = await this.narrativeArcsService.updateSession(
      id,
      sessionId,
      payload,
    );
    return { message: 'Session updated successfully', session };
  }

  @Delete(':id/sessions/:sessionId')
  async deleteSession(
    @Param('id') id: string,
    @Param('sessionId') sessionId: string,
  ) {
    await this.narrativeArcsService.deleteSession(id, sessionId);
    return { message: 'Session deleted successfully' };
  }
}
