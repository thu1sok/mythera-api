import { Controller, Get, Post, Body, Param, Delete, Put, Patch, Req, UseInterceptors, UploadedFile } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CharactersService } from './characters.service';
import { CreateCharacterDto } from './dto/create-character.dto';
import { UpdateCharacterDto } from './dto/update-character.dto';
import { CloudinaryService } from '../shared/services/cloudinary.service';
import { Character } from '../schema/wiki/character.schema';

/**
 * Con FormData, "Ninguna" llega como cadena vacia, y Mongoose no sabe
 * convertir '' a ObjectId (CastError, 500). Vacio = sin referencia.
 */
function clearEmptyReferences(payload: Record<string, unknown>): void {
    for (const field of ['subraceId', 'currentPlaceId', 'factionId', 'playerId']) {
        if (payload[field] === '') payload[field] = null;
    }
}

@Controller('characters')
export class CharactersController {
    constructor(
        private readonly charactersService: CharactersService,
        private readonly cloudinaryService: CloudinaryService
    ) {}

    @Post()
    @UseInterceptors(FileInterceptor('file'))
    async create(
        @UploadedFile() file: Express.Multer.File,
        @Body() dto: Partial<Character>
    ) {
        const payload = { ...dto };

        if (file) {
            payload.imageUrl = await this.cloudinaryService.uploadImage(file);
        }

        // Parse traits if sent as JSON string in FormData
        if (typeof payload.deitiesIds === 'string') {
            try { payload.deitiesIds = JSON.parse(payload.deitiesIds); } catch (e) { }
        }
        if (typeof payload.eventsAndAchievements === 'string') {
            try { payload.eventsAndAchievements = JSON.parse(payload.eventsAndAchievements); } catch (e) { payload.eventsAndAchievements = []; }
        }
        if (typeof payload.plotItems === 'string') {
            try { payload.plotItems = JSON.parse(payload.plotItems); } catch (e) { payload.plotItems = []; }
        }
        if (typeof payload.characterClasses === 'string') {
            try { payload.characterClasses = JSON.parse(payload.characterClasses); } catch (e) { payload.characterClasses = []; }
        }
        if (payload.isDead !== undefined) {
            payload.isDead = String(payload.isDead) === 'true';
        }
        clearEmptyReferences(payload as Record<string, unknown>);

        return this.charactersService.create(payload as any);
    }

    @Get()
    findAll() {
        return this.charactersService.findAll();
    }

    @Get(':id')
    findOne(@Param('id') id: string) {
        return this.charactersService.findOne(id);
    }

    @Patch(':id')
    @UseInterceptors(FileInterceptor('file'))
    async update(
        @Param('id') id: string,
        @UploadedFile() file: Express.Multer.File,
        @Body() dto: Partial<Character>,
        @Req() req: { user: { userId: string } }
    ) {
        const payload = { ...dto };

        if (file) {
            payload.imageUrl = await this.cloudinaryService.uploadImage(file);
        }

        if (typeof payload.deitiesIds === 'string') {
            try { payload.deitiesIds = JSON.parse(payload.deitiesIds); } catch (e) { }
        }
        if (typeof payload.eventsAndAchievements === 'string') {
            try { payload.eventsAndAchievements = JSON.parse(payload.eventsAndAchievements); } catch (e) { }
        }
        if (typeof payload.plotItems === 'string') {
            try { payload.plotItems = JSON.parse(payload.plotItems); } catch (e) { }
        }
        if (typeof payload.characterClasses === 'string') {
            try { payload.characterClasses = JSON.parse(payload.characterClasses); } catch (e) { }
        }
        if (payload.isDead !== undefined) {
            payload.isDead = String(payload.isDead) === 'true';
        }
        clearEmptyReferences(payload as Record<string, unknown>);

        return this.charactersService.update(id, payload as any, req.user);
    }

    @Delete(':id')
    remove(@Param('id') id: string, @Req() req: { user: { userId: string } }) {
        return this.charactersService.remove(id, req.user);
    }
}
