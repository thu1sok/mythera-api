import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { randomUUID } from 'crypto';
import {
  CompendiumCreature,
  CompendiumCreatureDocument,
  CreatureFeature,
} from '../schema/wiki/compendium/compendium-creature.schema';
import {
  CREATURE_FEATURE_CATEGORIES,
  CompendiumCreatureFeature,
  CompendiumCreatureFeatureDocument,
  CreatureFeatureCategory,
} from '../schema/wiki/compendium/compendium-creature-feature.schema';
import {
  CreateCreatureDto,
  CreatureFeatureDto,
  SaveCreatureFeatureTemplateDto,
  UpdateCreatureDto,
} from './dto/creature.dto';
import {
  buildDmVisibilityFilter,
  canUserAccessDmItem,
} from '../shared/utils/dm-visibility.util';

const CR_XP_TABLE: Record<string, { xp: number; pb: number }> = {
  '0': { xp: 10, pb: 2 },
  '1/8': { xp: 25, pb: 2 },
  '1/4': { xp: 50, pb: 2 },
  '1/2': { xp: 100, pb: 2 },
  '1': { xp: 200, pb: 2 },
  '2': { xp: 450, pb: 2 },
  '3': { xp: 700, pb: 2 },
  '4': { xp: 1100, pb: 2 },
  '5': { xp: 1800, pb: 3 },
  '6': { xp: 2300, pb: 3 },
  '7': { xp: 2900, pb: 3 },
  '8': { xp: 3900, pb: 3 },
  '9': { xp: 5000, pb: 4 },
  '10': { xp: 5900, pb: 4 },
  '11': { xp: 7200, pb: 4 },
  '12': { xp: 8400, pb: 4 },
  '13': { xp: 10000, pb: 5 },
  '14': { xp: 11500, pb: 5 },
  '15': { xp: 13000, pb: 5 },
  '16': { xp: 15000, pb: 5 },
  '17': { xp: 18000, pb: 6 },
  '18': { xp: 20000, pb: 6 },
  '19': { xp: 22000, pb: 6 },
  '20': { xp: 25000, pb: 6 },
  '21': { xp: 33000, pb: 7 },
  '22': { xp: 41000, pb: 7 },
  '23': { xp: 50000, pb: 7 },
  '24': { xp: 62000, pb: 7 },
  '25': { xp: 75000, pb: 8 },
  '26': { xp: 90000, pb: 8 },
  '27': { xp: 105000, pb: 8 },
  '28': { xp: 120000, pb: 8 },
  '29': { xp: 135000, pb: 9 },
  '30': { xp: 155000, pb: 9 },
};

@Injectable()
export class CompendiumCreaturesService {
  constructor(
    @InjectModel(CompendiumCreature.name)
    private readonly creatureModel: Model<CompendiumCreatureDocument>,
    @Optional()
    @InjectModel(CompendiumCreatureFeature.name)
    private readonly featureModel?: Model<CompendiumCreatureFeatureDocument>,
  ) {}

  private normalizeFeatureNameKey(name: string): string {
    return name
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ');
  }

  private normalizeSingleFeature(f: CreatureFeatureDto): CreatureFeature {
    return {
      id: f.id && String(f.id).trim() ? String(f.id).trim() : randomUUID(),
      name: f.name.trim(),
      usage: typeof f.usage === 'string' ? f.usage.trim() : '',
      descriptionHtml: typeof f.descriptionHtml === 'string' ? f.descriptionHtml : '',
      attackKind: f.attackKind || 'none',
      attackBonus:
        f.attackBonus === null || f.attackBonus === undefined
          ? null
          : Number(f.attackBonus),
      reachOrRange: typeof f.reachOrRange === 'string' ? f.reachOrRange.trim() : '',
      target: typeof f.target === 'string' ? f.target.trim() : '',
      saveAbility: typeof f.saveAbility === 'string' ? f.saveAbility.trim() : '',
      saveDc: f.saveDc === null || f.saveDc === undefined ? null : Number(f.saveDc),
      damages: Array.isArray(f.damages)
        ? f.damages
            .filter((d) => d && typeof d.dice === 'string' && d.dice.trim().length > 0)
            .map((d) => ({
              dice: d.dice.trim(),
              damageType: typeof d.damageType === 'string' ? d.damageType.trim() : '',
              label: typeof d.label === 'string' ? d.label.trim() : '',
            }))
        : [],
      extraDice: typeof f.extraDice === 'string' ? f.extraDice.trim() : '',
      extraDiceLabel: typeof f.extraDiceLabel === 'string' ? f.extraDiceLabel.trim() : '',
    };
  }

  private slugify(text: string): string {
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  private normalizeStringArray(arr?: string[]): string[] {
    if (!Array.isArray(arr)) return [];
    return arr.map((s) => String(s || '').trim()).filter(Boolean);
  }

  private normalizeFeatures(features?: CreatureFeatureDto[]): CreatureFeature[] {
    if (!Array.isArray(features)) return [];
    return features
      .filter((f) => f && typeof f.name === 'string' && f.name.trim().length > 0)
      .map((f) => this.normalizeSingleFeature(f));
  }

  private async syncTemplatesFromCreature(
    creature: any,
    ownerUserId?: string,
  ): Promise<void> {
    if (!this.featureModel || !creature) return;
    const owner = ownerUserId
      ? String(ownerUserId)
      : creature.ownerUserId
        ? String(creature.ownerUserId)
        : null;
    const isPrivate = Boolean(creature.isPrivate);
    const sourceCreatureName = String(creature.name || '').trim();

    try {
      for (const category of CREATURE_FEATURE_CATEGORIES) {
        const list: CreatureFeature[] = Array.isArray(creature[category])
          ? creature[category]
          : [];
        for (const feat of list) {
          if (!feat?.name || !feat.name.trim()) continue;
          const normalizedName = this.normalizeFeatureNameKey(feat.name);
          await this.featureModel
            .findOneAndUpdate(
              { category, normalizedName, ownerUserId: owner },
              {
                $set: {
                  category,
                  name: feat.name.trim(),
                  normalizedName,
                  usage: feat.usage || '',
                  descriptionHtml: feat.descriptionHtml || '',
                  attackKind: feat.attackKind || 'none',
                  attackBonus: feat.attackBonus ?? null,
                  reachOrRange: feat.reachOrRange || '',
                  target: feat.target || '',
                  saveAbility: feat.saveAbility || '',
                  saveDc: feat.saveDc ?? null,
                  damages: Array.isArray(feat.damages) ? feat.damages : [],
                  extraDice: feat.extraDice || '',
                  extraDiceLabel: feat.extraDiceLabel || '',
                  sourceCreatureName,
                  isPrivate,
                  ownerUserId: owner,
                },
              },
              { upsert: true, new: true },
            )
            .exec();
        }
      }
    } catch {
      // Best-effort template library sync should never fail creature persistence
    }
  }

  async findAllFeatureTemplates(
    viewerUserId?: string,
    category?: CreatureFeatureCategory,
  ): Promise<any[]> {
    const visibility = buildDmVisibilityFilter(viewerUserId);
    const filter: Record<string, any> = { ...visibility };
    if (category && CREATURE_FEATURE_CATEGORIES.includes(category)) {
      filter.category = category;
    }

    const savedTemplates = this.featureModel
      ? await this.featureModel.find(filter).sort({ name: 1 }).lean().exec()
      : [];

    const seenKeys = new Set<string>(
      savedTemplates.map(
        (t: any) =>
          `${t.category}::${t.normalizedName || this.normalizeFeatureNameKey(t.name || '')}`,
      ),
    );

    // Also include features already authored on existing visible creatures so nothing is missed
    const creatures = await this.creatureModel
      .find(visibility, {
        name: 1,
        isPrivate: 1,
        ownerUserId: 1,
        traits: 1,
        actions: 1,
        bonusActions: 1,
        reactions: 1,
        legendaryActions: 1,
      })
      .lean()
      .exec();

    const derived: any[] = [];
    const targetCategories: readonly CreatureFeatureCategory[] = category
      ? [category]
      : CREATURE_FEATURE_CATEGORIES;

    for (const c of creatures) {
      for (const cat of targetCategories) {
        const list: any[] = Array.isArray((c as any)[cat]) ? (c as any)[cat] : [];
        for (const feat of list) {
          if (!feat?.name || !String(feat.name).trim()) continue;
          const normKey = `${cat}::${this.normalizeFeatureNameKey(String(feat.name))}`;
          if (seenKeys.has(normKey)) continue;
          seenKeys.add(normKey);
          derived.push({
            ...feat,
            _id: `creature_feat_${c._id}_${cat}_${feat.id || normKey}`,
            id: `creature_feat_${c._id}_${cat}_${feat.id || normKey}`,
            category: cat,
            sourceCreatureName: c.name || '',
            isPrivate: Boolean(c.isPrivate),
            ownerUserId: c.ownerUserId ?? null,
            isFromCreature: true,
          });
        }
      }
    }

    return [...savedTemplates, ...derived].sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'es'),
    );
  }

  async saveFeatureTemplate(
    dto: SaveCreatureFeatureTemplateDto,
    ownerUserId?: string,
  ): Promise<any> {
    if (!this.featureModel) {
      throw new NotFoundException('Feature library unavailable');
    }
    const normalized = this.normalizeSingleFeature(dto);
    const normalizedName = this.normalizeFeatureNameKey(normalized.name);
    const owner = ownerUserId ? String(ownerUserId) : null;

    const saved = await this.featureModel
      .findOneAndUpdate(
        { category: dto.category, normalizedName, ownerUserId: owner },
        {
          $set: {
            category: dto.category,
            name: normalized.name,
            normalizedName,
            usage: normalized.usage || '',
            descriptionHtml: normalized.descriptionHtml || '',
            attackKind: normalized.attackKind || 'none',
            attackBonus: normalized.attackBonus ?? null,
            reachOrRange: normalized.reachOrRange || '',
            target: normalized.target || '',
            saveAbility: normalized.saveAbility || '',
            saveDc: normalized.saveDc ?? null,
            damages: normalized.damages || [],
            extraDice: normalized.extraDice || '',
            extraDiceLabel: normalized.extraDiceLabel || '',
            sourceCreatureName: dto.sourceCreatureName?.trim() || '',
            isPrivate: Boolean(dto.isPrivate ?? false),
            ownerUserId: owner,
          },
        },
        { upsert: true, new: true },
      )
      .lean()
      .exec();

    return saved;
  }

  async deleteFeatureTemplate(
    id: string,
    viewerUserId?: string,
  ): Promise<{ deleted: true }> {
    if (!this.featureModel || !Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Feature template not found');
    }
    const existing = await this.featureModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Feature template not found');
    }
    await this.featureModel.findByIdAndDelete(id).exec();
    return { deleted: true };
  }

  private resolveCrDefaults(cr: string, xp?: number, pb?: number): { xp: number; pb: number } {
    const entry = CR_XP_TABLE[cr] || CR_XP_TABLE['1'];
    return {
      xp: typeof xp === 'number' && Number.isFinite(xp) ? xp : entry.xp,
      pb: typeof pb === 'number' && Number.isFinite(pb) ? pb : entry.pb,
    };
  }

  async findAll(viewerUserId?: string): Promise<any[]> {
    return this.creatureModel
      .find(buildDmVisibilityFilter(viewerUserId))
      .sort({ name: 1 })
      .lean()
      .exec();
  }

  async findOne(id: string, viewerUserId?: string): Promise<any> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Creature not found');
    }
    const creature = await this.creatureModel.findById(id).lean().exec();
    if (!creature || !canUserAccessDmItem(creature, viewerUserId)) {
      throw new NotFoundException('Creature not found');
    }
    return creature;
  }

  async create(dto: CreateCreatureDto, ownerUserId?: string): Promise<any> {
    const cr = dto.challengeRating?.trim() || '1';
    const { xp, pb } = this.resolveCrDefaults(cr, dto.xp, dto.proficiencyBonus);
    const isPrivate = Boolean(dto.isPrivate ?? false);
    const cleanName = dto.name.trim();

    const doc = new this.creatureModel({
      name: cleanName,
      slug: `${this.slugify(cleanName)}-${Date.now().toString(36).slice(-4)}`,
      imageUrl: dto.imageUrl?.trim() || '',
      size: dto.size || 'Medium',
      creatureType: dto.creatureType || 'humanoid',
      subtype: dto.subtype?.trim() || '',
      alignment: dto.alignment?.trim() || 'Sin alineamiento',
      habitat: this.normalizeStringArray(dto.habitat),
      treasure: this.normalizeStringArray(dto.treasure),
      armorClass: dto.armorClass ?? 10,
      armorClassNotes: dto.armorClassNotes?.trim() || '',
      initiativeProficiency: dto.initiativeProficiency || 'none',
      initiativeBonus: dto.initiativeBonus ?? null,
      hitPoints: dto.hitPoints ?? 10,
      hitDice: dto.hitDice?.trim() || '',
      speeds: {
        walk: dto.speeds?.walk ?? 30,
        fly: dto.speeds?.fly ?? 0,
        hover: Boolean(dto.speeds?.hover),
        swim: dto.speeds?.swim ?? 0,
        climb: dto.speeds?.climb ?? 0,
        burrow: dto.speeds?.burrow ?? 0,
      },
      abilityScores: {
        str: dto.abilityScores?.str ?? 10,
        dex: dto.abilityScores?.dex ?? 10,
        con: dto.abilityScores?.con ?? 10,
        int: dto.abilityScores?.int ?? 10,
        wis: dto.abilityScores?.wis ?? 10,
        cha: dto.abilityScores?.cha ?? 10,
      },
      savingThrowProficiencies: Array.isArray(dto.savingThrowProficiencies)
        ? dto.savingThrowProficiencies
        : [],
      skills: Array.isArray(dto.skills)
        ? dto.skills
            .filter((s) => s && s.name?.trim())
            .map((s) => ({ name: s.name.trim(), bonus: Number(s.bonus) || 0 }))
        : [],
      damageVulnerabilities: this.normalizeStringArray(dto.damageVulnerabilities),
      damageResistances: this.normalizeStringArray(dto.damageResistances),
      damageImmunities: this.normalizeStringArray(dto.damageImmunities),
      conditionImmunities: this.normalizeStringArray(dto.conditionImmunities),
      gear: this.normalizeStringArray(dto.gear),
      senses: this.normalizeStringArray(dto.senses),
      passivePerception: dto.passivePerception ?? null,
      languages: dto.languages?.trim() || '',
      challengeRating: cr,
      xp,
      xpInLair: dto.xpInLair ?? null,
      proficiencyBonus: pb,
      traits: this.normalizeFeatures(dto.traits),
      actions: this.normalizeFeatures(dto.actions),
      bonusActions: this.normalizeFeatures(dto.bonusActions),
      reactions: this.normalizeFeatures(dto.reactions),
      legendaryActionsPerRound: dto.legendaryActionsPerRound ?? 0,
      legendaryActionsInLair: dto.legendaryActionsInLair ?? 0,
      legendaryActionsIntro: dto.legendaryActionsIntro?.trim() || '',
      legendaryActions: this.normalizeFeatures(dto.legendaryActions),
      lairEffectsHtml: dto.lairEffectsHtml || '',
      descriptionHtml: dto.descriptionHtml || '',
      isNpc: Boolean(dto.isNpc),
      isPrivate,
      ownerUserId: ownerUserId ? String(ownerUserId) : null,
    });

    const saved = await doc.save();
    const result = typeof saved.toObject === 'function' ? saved.toObject() : saved;
    await this.syncTemplatesFromCreature(result, ownerUserId);
    return result;
  }

  async update(id: string, dto: UpdateCreatureDto, viewerUserId?: string): Promise<any> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Creature not found');
    }
    const existing = await this.creatureModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Creature not found');
    }

    const setFields: Record<string, any> = {};
    if (dto.name !== undefined) setFields.name = dto.name.trim();
    if (dto.imageUrl !== undefined) setFields.imageUrl = dto.imageUrl.trim();
    if (dto.size !== undefined) setFields.size = dto.size;
    if (dto.creatureType !== undefined) setFields.creatureType = dto.creatureType;
    if (dto.subtype !== undefined) setFields.subtype = dto.subtype.trim();
    if (dto.alignment !== undefined) setFields.alignment = dto.alignment.trim();
    if (dto.habitat !== undefined) setFields.habitat = this.normalizeStringArray(dto.habitat);
    if (dto.treasure !== undefined) setFields.treasure = this.normalizeStringArray(dto.treasure);
    if (dto.armorClass !== undefined) setFields.armorClass = dto.armorClass;
    if (dto.armorClassNotes !== undefined) setFields.armorClassNotes = dto.armorClassNotes.trim();
    if (dto.initiativeProficiency !== undefined) setFields.initiativeProficiency = dto.initiativeProficiency;
    if (dto.initiativeBonus !== undefined) setFields.initiativeBonus = dto.initiativeBonus;
    if (dto.hitPoints !== undefined) setFields.hitPoints = dto.hitPoints;
    if (dto.hitDice !== undefined) setFields.hitDice = dto.hitDice.trim();
    if (dto.speeds !== undefined) setFields.speeds = dto.speeds;
    if (dto.abilityScores !== undefined) setFields.abilityScores = dto.abilityScores;
    if (dto.savingThrowProficiencies !== undefined) {
      setFields.savingThrowProficiencies = dto.savingThrowProficiencies;
    }
    if (dto.skills !== undefined) {
      setFields.skills = dto.skills
        .filter((s) => s && s.name?.trim())
        .map((s) => ({ name: s.name.trim(), bonus: Number(s.bonus) || 0 }));
    }
    if (dto.damageVulnerabilities !== undefined) {
      setFields.damageVulnerabilities = this.normalizeStringArray(dto.damageVulnerabilities);
    }
    if (dto.damageResistances !== undefined) {
      setFields.damageResistances = this.normalizeStringArray(dto.damageResistances);
    }
    if (dto.damageImmunities !== undefined) {
      setFields.damageImmunities = this.normalizeStringArray(dto.damageImmunities);
    }
    if (dto.conditionImmunities !== undefined) {
      setFields.conditionImmunities = this.normalizeStringArray(dto.conditionImmunities);
    }
    if (dto.gear !== undefined) setFields.gear = this.normalizeStringArray(dto.gear);
    if (dto.senses !== undefined) setFields.senses = this.normalizeStringArray(dto.senses);
    if (dto.passivePerception !== undefined) setFields.passivePerception = dto.passivePerception;
    if (dto.languages !== undefined) setFields.languages = dto.languages.trim();

    if (dto.challengeRating !== undefined) {
      const cr = dto.challengeRating.trim() || '1';
      const { xp, pb } = this.resolveCrDefaults(cr, dto.xp, dto.proficiencyBonus);
      setFields.challengeRating = cr;
      setFields.xp = xp;
      setFields.proficiencyBonus = pb;
    } else {
      if (dto.xp !== undefined) setFields.xp = dto.xp;
      if (dto.proficiencyBonus !== undefined) setFields.proficiencyBonus = dto.proficiencyBonus;
    }

    if (dto.xpInLair !== undefined) setFields.xpInLair = dto.xpInLair;
    if (dto.traits !== undefined) setFields.traits = this.normalizeFeatures(dto.traits);
    if (dto.actions !== undefined) setFields.actions = this.normalizeFeatures(dto.actions);
    if (dto.bonusActions !== undefined) {
      setFields.bonusActions = this.normalizeFeatures(dto.bonusActions);
    }
    if (dto.reactions !== undefined) setFields.reactions = this.normalizeFeatures(dto.reactions);
    if (dto.legendaryActionsPerRound !== undefined) {
      setFields.legendaryActionsPerRound = dto.legendaryActionsPerRound;
    }
    if (dto.legendaryActionsInLair !== undefined) {
      setFields.legendaryActionsInLair = dto.legendaryActionsInLair;
    }
    if (dto.legendaryActionsIntro !== undefined) {
      setFields.legendaryActionsIntro = dto.legendaryActionsIntro.trim();
    }
    if (dto.isNpc !== undefined) {
      setFields.isNpc = Boolean(dto.isNpc);
    }
    if (dto.legendaryActions !== undefined) {
      setFields.legendaryActions = this.normalizeFeatures(dto.legendaryActions);
    }
    if (dto.lairEffectsHtml !== undefined) setFields.lairEffectsHtml = dto.lairEffectsHtml;
    if (dto.descriptionHtml !== undefined) setFields.descriptionHtml = dto.descriptionHtml;

    if (dto.isPrivate !== undefined) {
      setFields.isPrivate = Boolean(dto.isPrivate);
      if (setFields.isPrivate) {
        setFields.ownerUserId = existing.ownerUserId || (viewerUserId ? String(viewerUserId) : null);
      }
    }

    const updated = await this.creatureModel
      .findByIdAndUpdate(id, { $set: setFields }, { new: true })
      .lean()
      .exec();
    if (!updated) throw new NotFoundException('Creature not found');
    await this.syncTemplatesFromCreature(updated, viewerUserId);
    return updated;
  }

  async publish(id: string, viewerUserId?: string): Promise<any> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Creature not found');
    }
    const existing = await this.creatureModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Creature not found');
    }
    const updated = await this.creatureModel
      .findByIdAndUpdate(id, { $set: { isPrivate: false } }, { new: true })
      .lean()
      .exec();
    if (!updated) throw new NotFoundException('Creature not found');
    await this.syncTemplatesFromCreature(updated, viewerUserId);
    return updated;
  }

  async updateImage(id: string, imageUrl: string, viewerUserId?: string): Promise<any> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Creature not found');
    }
    const existing = await this.creatureModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Creature not found');
    }
    const updated = await this.creatureModel
      .findByIdAndUpdate(id, { $set: { imageUrl } }, { new: true })
      .lean()
      .exec();
    if (!updated) throw new NotFoundException('Creature not found');
    return updated;
  }

  async remove(id: string, viewerUserId?: string): Promise<{ deleted: true }> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Creature not found');
    }
    const existing = await this.creatureModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Creature not found');
    }
    await this.creatureModel.findByIdAndDelete(id).exec();
    return { deleted: true };
  }
}
