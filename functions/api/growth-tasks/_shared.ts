// 成长任务服务端共享：行投影、团组/角色权限、选择校验。
// 权限模型：DM/站点管理员读写本团组全部任务；玩家只能读写自己绑定角色的任务。
import { getCampaignContext, type AuthIdentity, type CampaignContext, type Env } from '../../_utils';

const ABILITY_LABELS: Record<string, string> = {
  strength: '力量',
  dexterity: '敏捷',
  constitution: '体质',
  intelligence: '智力',
  wisdom: '感知',
  charisma: '魅力',
};

const EDITABLE = new Set(['open', 'in_progress', 'rejected']);

export interface TaskContext {
  auth: AuthIdentity;
  campaign: CampaignContext;
  isDm: boolean;
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || value.length === 0) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function projectTask(row: any): any {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    characterId: row.character_id,
    characterName: row.character_name || undefined,
    assignedUserId: row.assigned_user_id || null,
    sceneId: row.scene_id || null,
    fromLevel: row.from_level,
    targetLevel: row.target_level,
    status: row.status,
    triggerSource: row.trigger_source,
    pathVersion: row.path_version,
    pathSnapshot: parseJson(row.path_snapshot, {}),
    items: parseJson(row.items, []),
    choices: parseJson(row.choices, {}),
    baseUpdatedAt: row.base_updated_at,
    submittedAt: row.submitted_at ?? null,
    reviewerId: row.reviewer_id || null,
    reviewedAt: row.reviewed_at ?? null,
    reviewNote: row.review_note || null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function loadTaskContext(
  request: Request,
  env: Env,
  auth: AuthIdentity,
): Promise<TaskContext | null> {
  const campaign = await getCampaignContext(request, env, auth);
  if (!campaign) return null;
  return { auth, campaign, isDm: auth.isAdmin || campaign.role === 'dm' };
}

export async function loadTask(env: Env, id: string): Promise<any | null> {
  return env.DB
    .prepare(
      'SELECT t.*, c.name AS character_name FROM growth_tasks t LEFT JOIN characters c ON c.id = t.character_id WHERE t.id = ?',
    )
    .bind(id)
    .first();
}

/** 玩家必须与角色存在 user_characters 绑定；DM 不要求。 */
export async function canAccessTask(env: Env, ctx: TaskContext, task: any): Promise<boolean> {
  if (task.campaign_id !== ctx.campaign.campaignId) return false;
  if (ctx.isDm) return true;
  const binding = await env.DB
    .prepare('SELECT 1 AS ok FROM user_characters WHERE user_id = ? AND character_id = ?')
    .bind(ctx.auth.sub, task.character_id)
    .first();
  return !!binding;
}

export function isEditableStatus(status: string): boolean {
  return EDITABLE.has(status);
}

export function statusConflict(status: string): string {
  return `任务当前状态为 ${status}，不允许该操作`;
}

function selectedOptions(choices: any, itemId: string): string[] {
  const value = choices?.featureChoices?.[itemId];
  return Array.isArray(value) ? value.filter((entry: unknown): entry is string => typeof entry === 'string') : [];
}

/** 与前端 growthTaskRules.validateGrowthTaskChoices 同口径。 */
export function validateChoices(character: any, task: any, choices: any): { ok: boolean; errors: string[]; missing: string[] } {
  const errors: string[] = [];
  const missing: string[] = [];
  const abilities = character?.abilities ?? {};
  const milestone = task.pathSnapshot && typeof task.pathSnapshot === 'object' ? task.pathSnapshot : {};
  const items = Array.isArray(task.items) ? task.items : [];

  for (const item of items) {
    if (item.kind === 'subclass') {
      const value = typeof choices?.subclass === 'string' ? choices.subclass.trim() : '';
      if (!value) {
        if (item.required) missing.push(item.label);
        continue;
      }
      if (Array.isArray(item.options) && item.options.length > 0 && !item.options.some((option: any) => option.id === value)) {
        errors.push(`子职业「${value}」不在候选列表中`);
      }
      continue;
    }

    if (item.kind === 'asi') {
      const allocation = choices?.abilityScores && typeof choices.abilityScores === 'object' ? choices.abilityScores : {};
      const entries = Object.entries(allocation).filter(([, value]) => typeof value === 'number' && value !== 0) as Array<[string, number]>;
      if (entries.length === 0) {
        if (item.required) missing.push(item.label);
        continue;
      }
      const points = milestone.abilityScoreImprovement?.points ?? 2;
      let total = 0;
      for (const [ability, value] of entries) {
        if (!Number.isInteger(value) || value < 0) {
          errors.push(`${ABILITY_LABELS[ability] ?? ability} 的属性提升必须是非负整数`);
          continue;
        }
        total += value;
        const current = typeof abilities[ability]?.score === 'number' ? abilities[ability].score : 0;
        if (current + value > 20) errors.push(`${ABILITY_LABELS[ability] ?? ability} 提升后不能超过 20（${current} → ${current + value}）`);
      }
      if (total !== points) errors.push(`属性值提升总和必须为 ${points} 点（当前 ${total} 点）`);
      continue;
    }

    if (item.kind === 'feature-choice') {
      const picked = selectedOptions(choices, item.id);
      const requiredCount = item.selectCount ?? 1;
      if (picked.length > requiredCount) {
        errors.push(`「${item.label}」最多选择 ${requiredCount} 项（当前 ${picked.length} 项）`);
        continue;
      }
      if (picked.length < requiredCount) {
        if (item.required) missing.push(item.label);
        continue;
      }
      if (Array.isArray(item.options) && item.options.length > 0 && picked.some((value) => !item.options.some((option: any) => option.id === value))) {
        errors.push(`「${item.label}」包含非法候选`);
      }
      continue;
    }

    if (item.kind === 'hp') {
      const die = Number(milestone.hitDie) || Number(milestone.hpGain?.hitDie) || 0;
      const roll = choices?.hpRoll;
      if (roll == null) {
        if (item.required) missing.push(item.label);
        continue;
      }
      if (!Number.isInteger(roll) || roll < 1 || (die > 0 && roll > die)) {
        errors.push(`${item.label}：生命骰掷骰结果需为 1-${die || '?'} 的整数`);
      }
      continue;
    }
  }

  if (Array.isArray(choices?.cantrips) && typeof milestone.cantripsKnown === 'number' && choices.cantrips.length > milestone.cantripsKnown) {
    errors.push(`戏法最多选择 ${milestone.cantripsKnown} 个`);
  }
  if (Array.isArray(choices?.spells) && typeof milestone.spellsKnown === 'number' && choices.spells.length > milestone.spellsKnown) {
    errors.push(`法术最多选择 ${milestone.spellsKnown} 个`);
  }

  return { ok: errors.length === 0 && missing.length === 0, errors, missing };
}

const ABILITY_KEYS = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;

function modifierOf(score: number): number {
  return Math.floor((score - 10) / 2);
}

function normalizeName(name: string): string {
  return (name ?? '').replace(/\s+/g, '').trim();
}

/**
 * 落卡：只应用白名单字段，返回新角色对象与变更摘要。
 * 调用方负责事务写 characters 与角色日志；此函数不触碰数据库。
 */
export function applyGrowthTaskToCharacter(character: any, task: any): { character: any; changes: string[] } {
  const next = JSON.parse(JSON.stringify(character ?? {}));
  const milestone = task.path_snapshot && typeof task.path_snapshot === 'string'
    ? parseJson(task.path_snapshot, {})
    : (task.pathSnapshot ?? {});
  const choices = task.choices && typeof task.choices === 'string'
    ? parseJson(task.choices, {})
    : (task.choices ?? {});
  const changes: string[] = [];

  next.profession = next.profession && typeof next.profession === 'object' ? next.profession : { class: next.class || '' };
  next.spells = next.spells && typeof next.spells === 'object' ? next.spells : { cantrips: [], spellSlots: {}, custom: [] };
  next.spells.cantrips = Array.isArray(next.spells.cantrips) ? next.spells.cantrips : [];
  next.spells.custom = Array.isArray(next.spells.custom) ? next.spells.custom : [];
  next.spells.spellSlots = next.spells.spellSlots && typeof next.spells.spellSlots === 'object' ? next.spells.spellSlots : {};
  next.features = Array.isArray(next.features) ? next.features : [];
  next.abilities = next.abilities && typeof next.abilities === 'object' ? next.abilities : {};

  if (typeof choices.subclass === 'string' && choices.subclass.trim()) {
    next.profession.subclass = choices.subclass.trim();
    changes.push(`子职业 → ${choices.subclass.trim()}`);
  }

  if (choices.abilityScores && typeof choices.abilityScores === 'object') {
    for (const key of ABILITY_KEYS) {
      const increment = choices.abilityScores[key];
      if (typeof increment !== 'number' || increment === 0) continue;
      const ability = next.abilities[key] && typeof next.abilities[key] === 'object' ? next.abilities[key] : { score: 10, modifier: 0 };
      const before = typeof ability.score === 'number' ? ability.score : 10;
      const after = Math.min(before + increment, 20);
      next.abilities[key] = { score: after, modifier: modifierOf(after) };
      changes.push(`${ABILITY_LABELS[key] ?? key} ${before} → ${after}`);
    }
  }

  const existingNames = new Set(next.features.map((feature: any) => normalizeName(feature?.name ?? '')));
  const featureChoices = choices.featureChoices && typeof choices.featureChoices === 'object' ? choices.featureChoices : {};
  const taskItems = typeof task.items === 'string' ? parseJson(task.items, []) : (task.items ?? []);
  const correctionItems = (Array.isArray(taskItems) ? taskItems : []).filter(
    (item: any) => item?.kind === 'feature-choice' && item?.system && item?.containerName,
  );
  for (const item of correctionItems) {
    const picked = Array.isArray(featureChoices[item.id]) ? featureChoices[item.id].map((value: any) => String(value)) : [];
    const selected = new Set(picked);
    const optionNames = new Set((Array.isArray(item.options) ? item.options : []).map((option: any) => String(option?.id ?? '')));
    const removed: string[] = [];
    next.features = next.features.filter((feature: any) => {
      if (feature?.systemKind !== 'member' || feature?.system !== item.system) return true;
      if (optionNames.size > 0 && !optionNames.has(String(feature?.name ?? ''))) return true;
      if (selected.has(String(feature?.name ?? ''))) return true;
      removed.push(String(feature?.name ?? ''));
      return false;
    });
    for (const name of removed) existingNames.delete(normalizeName(name));
    for (const name of picked) {
      if (!name || existingNames.has(normalizeName(name))) continue;
      const option = (Array.isArray(item.options) ? item.options : []).find((candidate: any) => candidate?.id === name);
      next.features.push({
        id: crypto.randomUUID(),
        name,
        description: typeof option?.description === 'string' ? option.description : '',
        category: '职业特性',
        source: option?.source || (next.profession.subclass || next.profession.class || '职业'),
        level: Number(option?.level) || Number(milestone.level) || task.target_level || 1,
        role: option?.role,
        system: option?.system || item.system,
        systemKind: 'member',
      });
      existingNames.add(normalizeName(name));
    }
    changes.push(`校正${item.system}：保留 ${picked.length} 项${removed.length > 0 ? `，移除 ${removed.length} 项` : ''}`);
  }
  const refs = [
    ...(Array.isArray(milestone.classFeatures) ? milestone.classFeatures : []).map((ref: any, index: number) => ({ ref, itemId: `class-feature-${index}`, source: 'class' })),
    ...(Array.isArray(milestone.subclassFeatures) ? milestone.subclassFeatures : []).map((ref: any, index: number) => ({ ref, itemId: `subclass-feature-${index}`, source: 'subclass' })),
  ];
  refs.forEach(({ ref, itemId, source }: any) => {
    const name = typeof ref?.name === 'string' ? ref.name.trim() : '';
    if (!name) return;
    const picked = featureChoices[itemId];
    const chosen = Array.isArray(picked) && picked.length > 0 ? String(picked[0]) : undefined;
    if (!existingNames.has(normalizeName(name))) {
      next.features.push({
        id: crypto.randomUUID(),
        name,
        description: typeof ref.description === 'string' ? ref.description : '',
        category: '职业特性',
        source: source === 'subclass' ? (next.profession.subclass || '子职业') : (next.profession.class || '职业'),
        level: Number(milestone.level) || task.target_level || 1,
        role: ref.role,
        system: ref.system,
        systemKind: ref.systemKind,
        chosenForm: chosen,
      });
      existingNames.add(normalizeName(name));
      changes.push(`获得特性：${name}`);
    }

    // 体系容器：把玩家本等级实际选择的成员落成独立卡上条目（不再按 options 全量展开）
    if (ref.systemKind !== 'container' || !Array.isArray(ref.options) || !Array.isArray(picked)) return;
    for (const raw of picked) {
      const optionName = typeof raw === 'string' ? raw.trim() : '';
      if (!optionName || existingNames.has(normalizeName(optionName))) continue;
      const option = ref.options.find((candidate: any) => candidate?.name === optionName);
      next.features.push({
        id: crypto.randomUUID(),
        name: optionName,
        description: typeof option?.description === 'string' ? option.description : '',
        category: '职业特性',
        source: source === 'subclass' ? (next.profession.subclass || '子职业') : (next.profession.class || '职业'),
        level: Number(option?.level) || Number(milestone.level) || task.target_level || 1,
        role: option?.role ?? ref.role,
        system: option?.system ?? ref.system,
        systemKind: 'member',
      });
      existingNames.add(normalizeName(optionName));
      changes.push(`获得${ref.system || name}：${optionName}`);
    }
  });

  if (Array.isArray(choices.cantrips) && choices.cantrips.length > 0) {
    const limit = typeof milestone.cantripsKnown === 'number' ? milestone.cantripsKnown : undefined;
    const existing = new Set(next.spells.cantrips);
    for (const name of choices.cantrips) {
      if (typeof name !== 'string' || !name.trim()) continue;
      const trimmed = name.trim();
      if (existing.has(trimmed)) continue;
      if (limit != null && next.spells.cantrips.length >= limit) break;
      next.spells.cantrips.push(trimmed);
      existing.add(trimmed);
      changes.push(`习得戏法：${trimmed}`);
    }
  }

  if (Array.isArray(choices.spells) && choices.spells.length > 0) {
    const limit = typeof milestone.spellsKnown === 'number' ? milestone.spellsKnown : undefined;
    const existing = new Set(next.spells.custom);
    for (const name of choices.spells) {
      if (typeof name !== 'string' || !name.trim()) continue;
      const trimmed = name.trim();
      if (existing.has(trimmed)) continue;
      if (limit != null && next.spells.custom.length >= limit) break;
      next.spells.custom.push(trimmed);
      existing.add(trimmed);
      changes.push(`习得法术：${trimmed}`);
    }
  }

  if (milestone.spellSlots && typeof milestone.spellSlots === 'object') {
    for (const [level, max] of Object.entries(milestone.spellSlots)) {
      const key = `level${level}`;
      const nextMax = Number(max);
      if (!Number.isInteger(nextMax) || nextMax < 0) continue;
      const slot = next.spells.spellSlots[key] && typeof next.spells.spellSlots[key] === 'object'
        ? next.spells.spellSlots[key]
        : { max: 0, used: 0 };
      const used = Math.min(typeof slot.used === 'number' ? slot.used : 0, nextMax);
      next.spells.spellSlots[key] = { max: nextMax, used };
    }
    changes.push('法术位上限同步');
  }

  if (milestone.hpGain && typeof milestone.hpGain.conMod === 'number') {
    const die = Number(milestone.hitDie) || Number(milestone.hpGain.hitDie) || 0;
    const conMod = Number(milestone.hpGain.conMod) || 0;
    const roll = typeof choices.hpRoll === 'number' && Number.isFinite(choices.hpRoll)
      ? Math.trunc(choices.hpRoll)
      : null;
    if (roll != null && roll >= 1 && (die === 0 || roll <= die)) {
      // 5e 规则：每级生命值至少 +1（即使体质为负也不减血）
      const gain = Math.max(1, roll + conMod);
      next.maxHp = (typeof next.maxHp === 'number' ? next.maxHp : 0) + gain;
      next.currentHp = Math.min((typeof next.currentHp === 'number' ? next.currentHp : 0) + gain, next.maxHp);
      const conText = conMod === 0 ? '' : conMod > 0 ? ` + ${conMod}` : ` - ${Math.abs(conMod)}`;
      changes.push(`生命值上限 +${gain}（d${die || '?'} 掷出 ${roll}${conText} 体质）`);
    } else if (typeof milestone.hpGain.fixed === 'number') {
      // 兼容历史任务快照：没有掷骰时回退到旧版固定值
      const gain = milestone.hpGain.fixed;
      next.maxHp = (typeof next.maxHp === 'number' ? next.maxHp : 0) + gain;
      next.currentHp = Math.min((typeof next.currentHp === 'number' ? next.currentHp : 0) + gain, next.maxHp);
      changes.push(`生命值上限 +${gain}（旧任务固定值）`);
    }
  }

  if (typeof milestone.hitDie === 'number' && milestone.hitDie > 0) {
    next.hitDice = next.hitDice && typeof next.hitDice === 'object' ? next.hitDice : { type: `d${milestone.hitDie}`, total: 1, used: 0 };
    next.hitDice.type = `d${milestone.hitDie}`;
    next.hitDice.total = task.target_level;
    next.hitDice.used = Math.min(typeof next.hitDice.used === 'number' ? next.hitDice.used : 0, task.target_level);
  }

  const previousLevel = Number(next.level) || 0;
  next.level = task.target_level;
  next.proficiencyBonus = typeof milestone.proficiencyBonus === 'number' ? milestone.proficiencyBonus : next.proficiencyBonus;
  if (previousLevel !== Number(task.target_level)) changes.push(`等级 → ${task.target_level}`);
  else changes.push('校正任务完成（等级不变）');

  return { character: next, changes };
}

export function applyGrowthTaskToCharacterById(character: any, task: any): any {
  return applyGrowthTaskToCharacter(character, task).character;
}
