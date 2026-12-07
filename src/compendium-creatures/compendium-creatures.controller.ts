import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CreatureFeatureCategory } from '../schema/wiki/compendium/compendium-creature-feature.schema';
import { CloudinaryService } from '../shared/services/cloudinary.service';
import { CompendiumCreaturesService } from './compendium-creatures.service';
import {
  CreateCreatureDto,
  SaveCreatureFeatureTemplateDto,
  UpdateCreatureDto,
} from './dto/creature.dto';

@Controller('compendium/creatures')
export class CompendiumCreaturesController {
  constructor(
    private readonly creaturesService: CompendiumCreaturesService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  @Get()
  findAll(@Req() req: any) {
    return this.creaturesService.findAll(req.user?.userId);
  }

  // Reusable feature library endpoints MUST stay above :id routes
  @Get('features')
  findAllFeatures(
    @Query('category') category: CreatureFeatureCategory | undefined,
    @Req() req: any,
  ) {
    return this.creaturesService.findAllFeatureTemplates(req.user?.userId, category);
  }

  @Post('features')
  saveFeature(@Body() dto: SaveCreatureFeatureTemplateDto, @Req() req: any) {
    return this.creaturesService.saveFeatureTemplate(dto, req.user?.userId);
  }

  @Delete('features/:featureId')
  removeFeature(@Param('featureId') featureId: string, @Req() req: any) {
    return this.creaturesService.deleteFeatureTemplate(featureId, req.user?.userId);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Req() req: any) {
    return this.creaturesService.findOne(id, req.user?.userId);
  }

  @Post()
  create(@Body() dto: CreateCreatureDto, @Req() req: any) {
    return this.creaturesService.create(dto, req.user?.userId);
  }

  @Patch(':id/publish')
  publish(@Param('id') id: string, @Req() req: any) {
    return this.creaturesService.publish(id, req.user?.userId);
  }

  @Patch(':id/image')
  @UseInterceptors(FileInterceptor('file'))
  async uploadImage(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    if (!file) {
      throw new BadRequestException('No file provided');
    }
    const imageUrl = await this.cloudinaryService.uploadImage(file);
    return this.creaturesService.updateImage(id, imageUrl, req.user?.userId);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateCreatureDto,
    @Req() req: any,
  ) {
    return this.creaturesService.update(id, dto, req.user?.userId);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: any) {
    return this.creaturesService.remove(id, req.user?.userId);
  }
}
