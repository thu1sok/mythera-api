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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CloudinaryService } from '../shared/services/cloudinary.service';
import { CampaignsService } from './campaigns.service';
import { CreateCampaignDto, UpdateCampaignDto } from './dto/campaign.dto';

@Controller('campaigns')
export class CampaignsController {
  constructor(
    private readonly campaignsService: CampaignsService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  @Get('public')
  findPublic() {
    return this.campaignsService.findPublicSummaries();
  }

  @Get()
  findAll(@Req() req: any) {
    return this.campaignsService.findAllForUser(req.user?.userId);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Req() req: any) {
    return this.campaignsService.findOneForUser(id, req.user?.userId);
  }

  @Post()
  create(@Body() dto: CreateCampaignDto, @Req() req: any) {
    return this.campaignsService.createForUser(dto, req.user?.userId);
  }

  @Post('npc-portrait')
  @UseInterceptors(FileInterceptor('file'))
  async uploadNpcPortrait(@UploadedFile() file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('Image file is required');
    }
    const imageUrl = await this.cloudinaryService.uploadImage(file);
    return { imageUrl };
  }

  @Post(':id/image')
  @UseInterceptors(FileInterceptor('file'))
  async uploadCampaignImage(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    if (!file) {
      throw new BadRequestException('Image file is required');
    }
    const imageUrl = await this.cloudinaryService.uploadImage(file);
    return this.campaignsService.updateForUser(id, { imageUrl }, req.user?.userId);
  }

  @Post(':id/adventures/:adventureId/image')
  @UseInterceptors(FileInterceptor('file'))
  async uploadAdventureImage(
    @Param('id') id: string,
    @Param('adventureId') adventureId: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    if (!file) {
      throw new BadRequestException('Image file is required');
    }
    const imageUrl = await this.cloudinaryService.uploadImage(file);
    return this.campaignsService.updateAdventureImageForUser(
      id,
      adventureId,
      imageUrl,
      req.user?.userId,
    );
  }

  @Post(':id/adventures/:adventureId/hexes/:hexId/image')
  @UseInterceptors(FileInterceptor('file'))
  async uploadHexImage(
    @Param('id') id: string,
    @Param('adventureId') adventureId: string,
    @Param('hexId') hexId: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    if (!file) {
      throw new BadRequestException('Image file is required');
    }
    const imageUrl = await this.cloudinaryService.uploadImage(file);
    return this.campaignsService.updateHexImageForUser(
      id,
      adventureId,
      hexId,
      imageUrl,
      req.user?.userId,
    );
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateCampaignDto,
    @Req() req: any,
  ) {
    return this.campaignsService.updateForUser(id, dto, req.user?.userId);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: any) {
    return this.campaignsService.removeForUser(id, req.user?.userId);
  }
}
