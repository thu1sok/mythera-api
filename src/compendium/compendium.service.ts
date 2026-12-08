import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  HumanTrait,
  HumanTraitDocument,
} from '../schema/wiki/compendium/human-trait.schema';
import {
  CompendiumFeat,
  CompendiumFeatDocument,
  FeatCategory,
} from '../schema/wiki/compendium/compendium-feat.schema';
import {
  CompendiumStyle,
  CompendiumStyleDocument,
} from '../schema/wiki/compendium/compendium-style.schema';
import {
  CompendiumArchetype,
  CompendiumArchetypeDocument,
} from '../schema/wiki/compendium/compendium-archetype.schema';
import {
  CompendiumRace,
  CompendiumRaceDocument,
} from '../schema/wiki/compendium/compendium-race.schema';
import {
  CompendiumItem,
  CompendiumItemDocument,
  ITEM_CATEGORIES,
  ItemCategory,
} from '../schema/wiki/compendium/compendium-item.schema';
import {
  buildDmVisibilityFilter,
  canUserAccessDmItem,
} from '../shared/utils/dm-visibility.util';
import {
  CompendiumCondition,
  CompendiumConditionDocument,
  ConditionCategory,
} from '../schema/wiki/compendium/compendium-condition.schema';
import { COMPENDIUM_CATALOGS } from '../schema/wiki/compendium/compendium-mechanics.types';
import { DEFAULT_HUMAN_TRAITS } from './seeds/human-traits.seed';
import { DEFAULT_ORIGIN_FEATS } from './seeds/origin-feats.seed';
import {
  DEFAULT_ARCHETYPES,
  DEFAULT_STYLES,
} from './seeds/styles-and-archetypes.seed';
import { DEFAULT_GENERAL_FEATS } from './seeds/general-feats.seed';
import { DEFAULT_COMBAT_TECHNIQUES } from './seeds/combat-techniques.seed';
import { DEFAULT_RACES } from './seeds/races.seed';
import { ITEMS_SEED } from './seeds/items.seed';
import { DEFAULT_CONDITIONS } from './seeds/conditions.seed';

@Injectable()
export class CompendiumService implements OnModuleInit {
  private readonly logger = new Logger(CompendiumService.name);

  constructor(
    @InjectModel(HumanTrait.name)
    private readonly traitModel: Model<HumanTraitDocument>,
    @InjectModel(CompendiumFeat.name)
    private readonly featModel: Model<CompendiumFeatDocument>,
    @InjectModel(CompendiumStyle.name)
    private readonly styleModel: Model<CompendiumStyleDocument>,
    @InjectModel(CompendiumArchetype.name)
    private readonly archetypeModel: Model<CompendiumArchetypeDocument>,
    @InjectModel(CompendiumRace.name)
    private readonly raceModel: Model<CompendiumRaceDocument>,
    @InjectModel(CompendiumItem.name)
    private readonly itemModel: Model<CompendiumItemDocument>,
    @InjectModel(CompendiumCondition.name)
    private readonly conditionModel: Model<CompendiumConditionDocument>,
  ) {}

  async onModuleInit() {
    await this.seedDefaults();
  }

  async seedDefaults() {
    try {
      // 1. Seed Human Traits
      for (const trait of DEFAULT_HUMAN_TRAITS) {
        await this.traitModel.updateOne(
          { slug: trait.slug },
          { $set: { ...trait, isDefault: true } },
          { upsert: true },
        );
      }

      // 2. Seed Origin Feats
      for (const feat of DEFAULT_ORIGIN_FEATS) {
        await this.featModel.updateOne(
          { slug: feat.slug },
          { $set: { ...feat, category: 'ORIGIN', isDefault: true } },
          { upsert: true },
        );
      }

      // 3. Seed General Feats
      for (const feat of DEFAULT_GENERAL_FEATS) {
        await this.featModel.updateOne(
          { slug: feat.slug },
          { $set: { ...feat, category: 'GENERAL', isDefault: true } },
          { upsert: true },
        );
      }

      // 4. Seed Combat Techniques
      for (const technique of DEFAULT_COMBAT_TECHNIQUES) {
        await this.featModel.updateOne(
          { slug: technique.slug },
          {
            $set: {
              ...technique,
              category: 'COMBAT_TECHNIQUE',
              isDefault: true,
            },
          },
          { upsert: true },
        );
      }

      // 5. Seed Styles
      for (const style of DEFAULT_STYLES) {
        await this.styleModel.updateOne(
          { slug: style.slug },
          { $set: { ...style, isDefault: true } },
          { upsert: true },
        );
      }

      // 6. Seed Archetypes
      for (const archetype of DEFAULT_ARCHETYPES) {
        await this.archetypeModel.updateOne(
          { slug: archetype.slug },
          { $set: { ...archetype, isDefault: true } },
          { upsert: true },
        );
      }

      // 7. Seed Races
      for (const race of DEFAULT_RACES) {
        await this.raceModel.updateOne(
          { slug: race.slug },
          { $set: { ...race, isDefault: true } },
          { upsert: true },
        );
      }

      // 8. Seed Items
      // weight y requiresGunpowder ya no se usan (el documento EQUIPO Y
      // TESOROS no da pesos y no hay armas de fuego). $set no los quita de
      // los documentos que ya existian, asi que se nombran aqui. Si mañana se
      // va otro campo, se añade a esta lista.
      for (const item of ITEMS_SEED) {
        await this.itemModel.updateOne(
          { slug: item.slug },
          {
            $set: { ...item, isDefault: true },
            $unset: { weight: '', requiresGunpowder: '' },
          },
          { upsert: true },
        );
      }
      await this.pruneDefaultItems();

      // 9. Seed Conditions
      for (const condition of DEFAULT_CONDITIONS) {
        await this.conditionModel.updateOne(
          { slug: condition.slug },
          { $set: { ...condition, isDefault: true } },
          { upsert: true },
        );
      }

      this.logger.log(
        'Compendio Durmiente: Datos por defecto sincronizados correctamente.',
      );
    } catch (error) {
      this.logger.error(
        'Error al sincronizar los datos por defecto del Compendio Durmiente',
        error,
      );
    }
  }

  /**
   * Borra los objetos por defecto que ya no estan en el seed. Sin esto, una
   * base sembrada con un seed anterior se queda con los objetos viejos
   * mezclados con los nuevos.
   *
   * Los que no son isDefault no se tocan nunca: los ha creado alguien desde
   * la wiki.
   *
   * Red de seguridad: si el seed trae muy pocos objetos, lo normal es que se
   * haya roto un import y no que el compendio se haya quedado en eso. En ese
   * caso no se borra nada y se avisa.
   */
  private async pruneDefaultItems() {
    const MIN_SEED_ITEMS = 20;
    if (ITEMS_SEED.length < MIN_SEED_ITEMS) {
      this.logger.warn(
        `Poda de objetos omitida: el seed trae ${ITEMS_SEED.length} objetos (minimo ${MIN_SEED_ITEMS}). ¿Se ha roto el import de items.seed?`,
      );
      return;
    }
    const slugs = ITEMS_SEED.map((i) => i.slug);
    const result = await this.itemModel.deleteMany({
      isDefault: true,
      slug: { $nin: slugs },
    });
    if (result.deletedCount > 0) {
      this.logger.log(
        `Poda de objetos: ${result.deletedCount} objetos por defecto que ya no estan en el seed.`,
      );
    }
  }

  private slugify(text: string): string {
    const base = (text || 'item')
      .toString()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return `${base}-${Date.now().toString(36)}`;
  }

  // ==========================================
  // CATALOGS & EXPORT FOR CHARACTER BUILDER
  // ==========================================
  getCatalogs() {
    return COMPENDIUM_CATALOGS;
  }

  async getFullExport(viewerUserId?: string) {
    const [
      traits,
      originFeats,
      generalFeats,
      combatTechniques,
      styles,
      archetypes,
      races,
      items,
      conditions,
    ] = await Promise.all([
      this.findAllTraits(),
      this.findAllFeats('ORIGIN'),
      this.findAllFeats('GENERAL'),
      this.findAllFeats('COMBAT_TECHNIQUE'),
      this.findAllStyles(),
      this.findAllArchetypes(),
      this.findAllRaces(),
      this.findAllItems(undefined, viewerUserId),
      this.findAllConditions(),
    ]);

    return {
      catalogs: COMPENDIUM_CATALOGS,
      traits,
      originFeats,
      generalFeats,
      combatTechniques,
      styles,
      archetypes,
      races,
      items,
      conditions,
    };
  }

  // ==========================================
  // 1. RASGOS HUMANOS (TRAITS)
  // ==========================================
  async findAllTraits(): Promise<HumanTrait[]> {
    return this.traitModel.find().sort({ pointCost: 1, name: 1 }).exec();
  }

  async createTrait(dto: Partial<HumanTrait>): Promise<HumanTrait> {
    const payload = {
      ...dto,
      slug: this.slugify(dto.name || 'rasgo'),
      isDefault: false,
    };
    const created = new this.traitModel(payload);
    return created.save();
  }

  async updateTrait(
    id: string,
    dto: Partial<HumanTrait>,
  ): Promise<HumanTrait> {
    const existing = await this.traitModel.findById(id).exec();
    if (!existing) {
      throw new NotFoundException('Rasgo humano no encontrado');
    }
    if (existing.isDefault) {
      throw new ForbiddenException(
        'Los rasgos por defecto del Compendio Durmiente no pueden ser editados.',
      );
    }

    const { isDefault, slug, ...safeUpdate } = dto as any;
    return this.traitModel
      .findByIdAndUpdate(id, { $set: safeUpdate }, { new: true })
      .exec();
  }

  async deleteTrait(id: string): Promise<void> {
    const existing = await this.traitModel.findById(id).exec();
    if (!existing) {
      throw new NotFoundException('Rasgo humano no encontrado');
    }
    if (existing.isDefault) {
      throw new ForbiddenException(
        'Los rasgos por defecto del Compendio Durmiente no pueden ser eliminados.',
      );
    }
    await this.traitModel.findByIdAndDelete(id).exec();
  }

  // ==========================================
  // 2. DOTES DE ORIGEN, GENERALES Y TECNICAS DE COMBATE (FEATS)
  // ==========================================
  async findAllFeats(category?: FeatCategory): Promise<CompendiumFeat[]> {
    const filter = category ? { category } : {};
    return this.featModel.find(filter).sort({ level: 1, name: 1 }).exec();
  }

  async createFeat(dto: Partial<CompendiumFeat>): Promise<CompendiumFeat> {
    const payload = {
      ...dto,
      slug: this.slugify(dto.name || 'dote'),
      isDefault: false,
    };
    const created = new this.featModel(payload);
    return created.save();
  }

  async updateFeat(
    id: string,
    dto: Partial<CompendiumFeat>,
  ): Promise<CompendiumFeat> {
    const existing = await this.featModel.findById(id).exec();
    if (!existing) {
      throw new NotFoundException('Dote no encontrada');
    }
    if (existing.isDefault) {
      throw new ForbiddenException(
        'Las dotes por defecto del Compendio Durmiente no pueden ser editadas.',
      );
    }

    const { isDefault, slug, ...safeUpdate } = dto as any;
    return this.featModel
      .findByIdAndUpdate(id, { $set: safeUpdate }, { new: true })
      .exec();
  }

  async deleteFeat(id: string): Promise<void> {
    const existing = await this.featModel.findById(id).exec();
    if (!existing) {
      throw new NotFoundException('Dote no encontrada');
    }
    if (existing.isDefault) {
      throw new ForbiddenException(
        'Las dotes por defecto del Compendio Durmiente no pueden ser eliminadas.',
      );
    }
    await this.featModel.findByIdAndDelete(id).exec();
  }

  // ==========================================
  // 3. ESTILOS (STYLES)
  // ==========================================
  async findAllStyles(): Promise<CompendiumStyle[]> {
    return this.styleModel.find().sort({ isDefault: -1, name: 1 }).exec();
  }

  async createStyle(dto: Partial<CompendiumStyle>): Promise<CompendiumStyle> {
    const payload = {
      ...dto,
      slug: this.slugify(dto.name || 'estilo'),
      isDefault: false,
    };
    const created = new this.styleModel(payload);
    return created.save();
  }

  async updateStyle(
    id: string,
    dto: Partial<CompendiumStyle>,
  ): Promise<CompendiumStyle> {
    const existing = await this.styleModel.findById(id).exec();
    if (!existing) {
      throw new NotFoundException('Estilo no encontrado');
    }
    if (existing.isDefault) {
      throw new ForbiddenException(
        'Los estilos por defecto del Compendio Durmiente no pueden ser editados.',
      );
    }

    const { isDefault, slug, ...safeUpdate } = dto as any;
    return this.styleModel
      .findByIdAndUpdate(id, { $set: safeUpdate }, { new: true })
      .exec();
  }

  async deleteStyle(id: string): Promise<void> {
    const existing = await this.styleModel.findById(id).exec();
    if (!existing) {
      throw new NotFoundException('Estilo no encontrado');
    }
    if (existing.isDefault) {
      throw new ForbiddenException(
        'Los estilos por defecto del Compendio Durmiente no pueden ser eliminados.',
      );
    }
    await this.styleModel.findByIdAndDelete(id).exec();
  }

  // ==========================================
  // 4. ARQUETIPOS (ARCHETYPES)
  // ==========================================
  async findAllArchetypes(): Promise<CompendiumArchetype[]> {
    return this.archetypeModel.find().sort({ name: 1 }).exec();
  }

  async createArchetype(
    dto: Partial<CompendiumArchetype>,
  ): Promise<CompendiumArchetype> {
    const payload = {
      ...dto,
      slug: this.slugify(dto.name || 'arquetipo'),
      isDefault: false,
    };
    const created = new this.archetypeModel(payload);
    return created.save();
  }

  async updateArchetype(
    id: string,
    dto: Partial<CompendiumArchetype>,
  ): Promise<CompendiumArchetype> {
    const existing = await this.archetypeModel.findById(id).exec();
    if (!existing) {
      throw new NotFoundException('Arquetipo no encontrado');
    }
    if (existing.isDefault) {
      throw new ForbiddenException(
        'Los arquetipos por defecto del Compendio Durmiente no pueden ser editados.',
      );
    }

    const { isDefault, slug, ...safeUpdate } = dto as any;
    return this.archetypeModel
      .findByIdAndUpdate(id, { $set: safeUpdate }, { new: true })
      .exec();
  }

  async deleteArchetype(id: string): Promise<void> {
    const existing = await this.archetypeModel.findById(id).exec();
    if (!existing) {
      throw new NotFoundException('Arquetipo no encontrado');
    }
    if (existing.isDefault) {
      throw new ForbiddenException(
        'Los arquetipos por defecto del Compendio Durmiente no pueden ser eliminados.',
      );
    }
    await this.archetypeModel.findByIdAndDelete(id).exec();
  }

  // ==========================================
  // 5. RAZAS (RACES)
  // ==========================================
  async findAllRaces(): Promise<CompendiumRace[]> {
    return this.raceModel.find().sort({ isDefault: -1, name: 1 }).exec();
  }

  async createRace(dto: Partial<CompendiumRace>): Promise<CompendiumRace> {
    const payload = {
      ...dto,
      slug: this.slugify(dto.name || 'raza'),
      isDefault: false,
    };
    const created = new this.raceModel(payload);
    return created.save();
  }

  async updateRace(
    id: string,
    dto: Partial<CompendiumRace>,
  ): Promise<CompendiumRace> {
    const existing = await this.raceModel.findById(id).exec();
    if (!existing) {
      throw new NotFoundException('Raza no encontrada');
    }
    if (existing.isDefault) {
      throw new ForbiddenException(
        'Las razas por defecto del Compendio Durmiente no pueden ser editadas.',
      );
    }

    const { isDefault, slug, ...safeUpdate } = dto as any;
    return this.raceModel
      .findByIdAndUpdate(id, { $set: safeUpdate }, { new: true })
      .exec();
  }

  async deleteRace(id: string): Promise<void> {
    const existing = await this.raceModel.findById(id).exec();
    if (!existing) {
      throw new NotFoundException('Raza no encontrada');
    }
    if (existing.isDefault) {
      throw new ForbiddenException(
        'Las razas por defecto del Compendio Durmiente no pueden ser eliminadas.',
      );
    }
    await this.raceModel.findByIdAndDelete(id).exec();
  }

  // ==========================================
  // 7. ESTADOS Y CONDICIONES
  // ==========================================
  // Estados: solo lectura. Son reglas de la mesa, no se crean desde la wiki.
  async findAllConditions(
    category?: ConditionCategory,
  ): Promise<CompendiumCondition[]> {
    const filter = category ? { category } : {};
    return this.conditionModel.find(filter).sort({ name: 1 }).exec();
  }

  // ==========================================
  // 6. EQUIPO (ITEMS)
  // ==========================================
  private formatCopperLabel(costInCopper: number): string {
    if (!Number.isFinite(costInCopper) || costInCopper <= 0) return '';
    const cp = Math.trunc(costInCopper);
    const po = Math.floor(cp / 100);
    const remAfterPo = cp % 100;
    const pp = Math.floor(remAfterPo / 10);
    const pc = remAfterPo % 10;
    const parts: string[] = [];
    if (po > 0) parts.push(`${po} PO`);
    if (pp > 0) parts.push(`${pp} PP`);
    if (pc > 0) parts.push(`${pc} PC`);
    return parts.join(' ');
  }

  private normalizeCustomItemFields(dto: Partial<CompendiumItem>): Partial<CompendiumItem> {
    const category: ItemCategory =
      dto.category && ITEM_CATEGORIES.includes(dto.category) ? dto.category : 'GEAR';
    const costInCopper =
      dto.costInCopper !== undefined && Number.isFinite(Number(dto.costInCopper))
        ? Math.max(-1, Math.trunc(Number(dto.costInCopper)))
        : 0;
    const cost =
      typeof dto.cost === 'string' && dto.cost.trim()
        ? dto.cost.trim()
        : costInCopper > 0
          ? this.formatCopperLabel(costInCopper)
          : '';
    const enhancementBonus =
      dto.enhancementBonus !== undefined &&
      dto.enhancementBonus !== null &&
      Number.isFinite(Number(dto.enhancementBonus)) &&
      Math.trunc(Number(dto.enhancementBonus)) !== 0
        ? Math.trunc(Number(dto.enhancementBonus))
        : undefined;

    const grantedSkillProficiencies = Array.isArray(dto.grantedSkillProficiencies)
      ? Array.from(
          new Set(
            dto.grantedSkillProficiencies
              .map((s) => String(s || '').trim())
              .filter(Boolean),
          ),
        )
      : undefined;

    const base: Partial<CompendiumItem> = {
      name: String(dto.name || 'Objeto sin nombre').trim(),
      category,
      cost,
      costInCopper,
      weight: typeof dto.weight === 'string' ? dto.weight.trim() : '',
      ...(enhancementBonus !== undefined ? { enhancementBonus } : { enhancementBonus: undefined }),
      detail: typeof dto.detail === 'string' ? dto.detail.trim() : '',
      description: typeof dto.description === 'string' ? dto.description.trim() : '',
      notes: typeof dto.notes === 'string' ? dto.notes.trim() : '',
      sourceLabel: typeof dto.sourceLabel === 'string' ? dto.sourceLabel.trim() : '',
      grantedSkillProficiencies:
        grantedSkillProficiencies && grantedSkillProficiencies.length > 0
          ? grantedSkillProficiencies
          : undefined,
    };

    if (category === 'WEAPON') {
      const properties: string[] = [];
      if (dto.finesse) properties.push('Sutil');
      if (dto.light) properties.push('Ligera');
      if (dto.heavy) properties.push('Pesada');
      if (dto.reach) properties.push('Alcance');
      if (dto.twoHanded) properties.push('A Dos Manos');
      if (dto.versatileDamage && !dto.twoHanded) {
        properties.push(`Versátil (${String(dto.versatileDamage).trim()})`);
      }
      const rangeNormal =
        dto.rangeNormal !== undefined && Number.isFinite(Number(dto.rangeNormal))
          ? Math.max(5, Math.trunc(Number(dto.rangeNormal)))
          : undefined;
      const rangeMax =
        dto.rangeMax !== undefined && Number.isFinite(Number(dto.rangeMax))
          ? Math.max(10, Math.trunc(Number(dto.rangeMax)))
          : undefined;
      const hasRange = dto.melee === false || Boolean(dto.thrown) || Boolean(dto.ammunition);
      if (dto.thrown) {
        properties.push(
          rangeNormal && rangeMax ? `Arrojadiza (${rangeNormal}/${rangeMax})` : 'Arrojadiza',
        );
      }
      if (dto.ammunition) {
        properties.push(
          rangeNormal && rangeMax ? `Munición (${rangeNormal}/${rangeMax})` : 'Munición',
        );
      }
      if (dto.loading) properties.push('Recarga');

      Object.assign(base, {
        group: typeof dto.group === 'string' && dto.group.trim() ? dto.group.trim() : 'armas_simples',
        melee: dto.melee !== false,
        damage: typeof dto.damage === 'string' && dto.damage.trim() ? dto.damage.trim() : '1d6',
        damageType:
          typeof dto.damageType === 'string' && dto.damageType.trim()
            ? dto.damageType.trim()
            : 'cortante',
        properties:
          Array.isArray(dto.properties) && dto.properties.length > 0
            ? dto.properties.map((p) => String(p).trim()).filter(Boolean)
            : properties,
        mastery: typeof dto.mastery === 'string' && dto.mastery.trim() ? dto.mastery.trim() : undefined,
        finesse: Boolean(dto.finesse),
        light: Boolean(dto.light),
        heavy: Boolean(dto.heavy),
        reach: Boolean(dto.reach),
        twoHanded: Boolean(dto.twoHanded),
        versatileDamage:
          !dto.twoHanded && typeof dto.versatileDamage === 'string' && dto.versatileDamage.trim()
            ? dto.versatileDamage.trim()
            : undefined,
        thrown: Boolean(dto.thrown),
        ammunition: Boolean(dto.ammunition),
        loading: Boolean(dto.loading),
        rangeNormal: hasRange ? (rangeNormal ?? 20) : undefined,
        rangeMax: hasRange ? (rangeMax ?? 60) : undefined,
        ammoSlug:
          dto.ammunition && typeof dto.ammoSlug === 'string' && dto.ammoSlug.trim()
            ? dto.ammoSlug.trim()
            : undefined,
      });
    } else if (category === 'ARMOR') {
      const baseArmorClass = Math.max(1, Math.trunc(Number(dto.baseArmorClass ?? 11) || 11));
      const ignoresDex = Boolean(dto.ignoresDex);
      const maxDexBonus =
        !ignoresDex &&
        dto.maxDexBonus !== undefined &&
        dto.maxDexBonus !== null &&
        Number.isFinite(Number(dto.maxDexBonus))
          ? Math.max(0, Math.trunc(Number(dto.maxDexBonus)))
          : undefined;
      const armorType =
        dto.armorType === 'Media' || dto.armorType === 'Pesada' ? dto.armorType : 'Ligera';
      const enh = enhancementBonus ?? 0;
      const enhText = enh ? ` (${enh > 0 ? '+' : ''}${enh})` : '';
      const computedArmorClass = ignoresDex
        ? `${baseArmorClass + enh}${enhText}`
        : maxDexBonus !== undefined
          ? `${baseArmorClass + enh}${enhText} + mod. Destreza (máx. ${maxDexBonus})`
          : `${baseArmorClass + enh}${enhText} + mod. Destreza`;

      Object.assign(base, {
        armorType,
        baseArmorClass,
        armorClass:
          typeof dto.armorClass === 'string' && dto.armorClass.trim()
            ? dto.armorClass.trim()
            : computedArmorClass,
        ignoresDex,
        maxDexBonus,
        strengthRequirement:
          typeof dto.strengthRequirement === 'string' && dto.strengthRequirement.trim()
            ? dto.strengthRequirement.trim()
            : undefined,
        stealthDisadvantage: Boolean(dto.stealthDisadvantage),
      });
    } else if (category === 'SHIELD') {
      const baseArmorClass = Math.max(1, Math.trunc(Number(dto.baseArmorClass ?? 2) || 2));
      const enh = enhancementBonus ?? 0;
      const computedShieldAc = enh
        ? `+${baseArmorClass + enh} (+${baseArmorClass} base, ${enh > 0 ? '+' : ''}${enh} mejora)`
        : `+${baseArmorClass}`;

      Object.assign(base, {
        armorType: 'Escudo',
        baseArmorClass,
        armorClass:
          typeof dto.armorClass === 'string' && dto.armorClass.trim()
            ? dto.armorClass.trim()
            : computedShieldAc,
      });
    } else if (category === 'AMMUNITION') {
      const amount = Math.max(1, Math.trunc(Number(dto.amount ?? dto.maxUses ?? 20) || 20));
      Object.assign(base, {
        amount,
        maxUses: amount,
        storedIn: typeof dto.storedIn === 'string' ? dto.storedIn.trim() : undefined,
      });
    } else if (category === 'TOOL') {
      const maxUses =
        dto.maxUses !== undefined && Number(dto.maxUses) > 0
          ? Math.max(1, Math.trunc(Number(dto.maxUses)))
          : 10;
      Object.assign(base, {
        toolGroup:
          typeof dto.toolGroup === 'string' && dto.toolGroup.trim()
            ? dto.toolGroup.trim()
            : undefined,
        maxUses,
      });
    } else {
      const maxUses =
        dto.maxUses !== undefined && Number(dto.maxUses) > 0
          ? Math.max(1, Math.trunc(Number(dto.maxUses)))
          : undefined;
      Object.assign(base, {
        maxUses,
      });
    }

    return base;
  }

  async findAllItems(
    category?: ItemCategory,
    viewerUserId?: string,
  ): Promise<CompendiumItem[]> {
    const visibilityFilter = buildDmVisibilityFilter(viewerUserId);
    const filter = category
      ? { $and: [{ category }, visibilityFilter] }
      : visibilityFilter;
    return this.itemModel
      .find(filter)
      .sort({ category: 1, costInCopper: 1, name: 1 })
      .exec();
  }

  async findItemBySlug(
    slug: string,
    viewerUserId?: string,
  ): Promise<CompendiumItem | null> {
    const item = await this.itemModel.findOne({ slug }).exec();
    if (!item || !canUserAccessDmItem(item, viewerUserId)) {
      return null;
    }
    return item;
  }

  async createItem(
    dto: Partial<CompendiumItem>,
    ownerUserId?: string,
  ): Promise<CompendiumItem> {
    const normalized = this.normalizeCustomItemFields(dto);
    const payload = {
      ...normalized,
      slug: this.slugify(normalized.name || 'objeto'),
      isDefault: false,
      isPrivate: Boolean(dto.isPrivate),
      ownerUserId: ownerUserId ? String(ownerUserId) : null,
    };
    const created = new this.itemModel(payload);
    return created.save();
  }

  async updateItem(
    id: string,
    dto: Partial<CompendiumItem>,
    viewerUserId?: string,
  ): Promise<CompendiumItem> {
    const existing = await this.itemModel.findById(id).exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Objeto no encontrado');
    }
    if (existing.isDefault) {
      throw new ForbiddenException(
        'Los objetos por defecto del Compendio Durmiente no pueden ser editados.',
      );
    }

    const mergedInput: Partial<CompendiumItem> = {
      ...(existing.toObject ? existing.toObject() : existing),
      ...dto,
    };
    const normalized = this.normalizeCustomItemFields(mergedInput);
    const optionalKeys: Array<keyof CompendiumItem> = [
      'enhancementBonus',
      'grantedSkillProficiencies',
      'damage',
      'damageType',
      'properties',
      'mastery',
      'group',
      'melee',
      'finesse',
      'versatileDamage',
      'light',
      'heavy',
      'reach',
      'thrown',
      'ammunition',
      'loading',
      'twoHanded',
      'rangeNormal',
      'rangeMax',
      'ammoSlug',
      'armorClass',
      'baseArmorClass',
      'maxDexBonus',
      'ignoresDex',
      'armorType',
      'strengthRequirement',
      'stealthDisadvantage',
      'amount',
      'storedIn',
      'toolGroup',
      'maxUses',
    ];

    const $set: Record<string, any> = {
      ...(dto.isPrivate !== undefined ? { isPrivate: Boolean(dto.isPrivate) } : {}),
    };
    const $unset: Record<string, ''> = {};

    for (const [k, v] of Object.entries(normalized)) {
      if (v !== undefined) {
        $set[k] = v;
      }
    }
    for (const key of optionalKeys) {
      if ((normalized as any)[key] === undefined) {
        $unset[key] = '';
      }
    }

    const updateOp: Record<string, any> = { $set };
    if (Object.keys($unset).length > 0) {
      updateOp.$unset = $unset;
    }

    return this.itemModel
      .findByIdAndUpdate(id, updateOp, { new: true })
      .exec();
  }

  async publishItem(
    id: string,
    viewerUserId?: string,
  ): Promise<CompendiumItem> {
    const existing = await this.itemModel.findById(id).exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Objeto no encontrado');
    }
    if (existing.isDefault) {
      return existing;
    }
    existing.isPrivate = false;
    return existing.save();
  }

  async deleteItem(id: string, viewerUserId?: string): Promise<void> {
    const existing = await this.itemModel.findById(id).exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Objeto no encontrado');
    }
    if (existing.isDefault) {
      throw new ForbiddenException(
        'Los objetos por defecto del Compendio Durmiente no pueden ser eliminados.',
      );
    }
    await this.itemModel.findByIdAndDelete(id).exec();
  }
}
