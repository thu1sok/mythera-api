import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Campaign, CampaignSchema } from '../schema/campaigns/campaign.schema';
import { Character, CharacterSchema } from '../schema/wiki/character.schema';
import { Player, PlayerSchema } from '../schema/wiki/player.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import { SheetPermissionsService } from './sheet-permissions.service';

@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Campaign.name, schema: CampaignSchema },
      { name: Character.name, schema: CharacterSchema },
      { name: Player.name, schema: PlayerSchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  providers: [SheetPermissionsService],
  exports: [SheetPermissionsService],
})
export class SheetPermissionsModule {}
