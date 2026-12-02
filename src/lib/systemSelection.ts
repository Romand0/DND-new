// 体系成员选择审计与校正：成长路径与角色卡共用同一份数量规则。
// 超发（老版本全量展开灌卡）或漏发（升级时没选够）都在此收敛到「累计上限」。
import type { Character, Feature } from '@/types/character';
import type { SystemGroup, SystemMember } from '@/data/systemView';
import { collectSystemGroups } from '@/data/systemView';
import { getEffectiveLevel } from '@/lib/experience';
import { systemSelectionTotalLimit } from '@/lib/systemSelectionRules';

export interface SystemSelectionAudit {
  system: string;
  containerName: string;
  source: string;
  limit: number;
  selectedCount: number;
  selectedNames: string[];
  members: SystemMember[];
  over: boolean;
  under: boolean;
}

function isSystemMember(feature: Feature, group: SystemGroup): boolean {
  if (feature.systemKind !== 'member' || feature.system !== group.system) return false;
  const names = new Set(group.members.flatMap((member) => [member.name, member.optionName]));
  return names.has(feature.name);
}

export function createSystemMemberFeature(member: SystemMember): Feature {
  return {
    id: globalThis.crypto.randomUUID(),
    name: member.name,
    description: member.description,
    category: '职业特性',
    source: member.source,
    level: member.level,
    role: member.role,
    system: member.system,
    systemKind: 'member',
    activation: member.activation,
    resource: member.resource,
    poolFormula: member.poolFormula,
    pool: member.pool,
    cost: member.cost,
  };
}

/** 审计当前卡上各受限体系的已选数量；只返回有规则的体系，level 按经验推导。 */
export function auditSystemSelections(character: Character): SystemSelectionAudit[] {
  const level = getEffectiveLevel(character);
  const audits: SystemSelectionAudit[] = [];
  for (const group of collectSystemGroups(character)) {
    const limit = systemSelectionTotalLimit(group.system, level);
    if (limit <= 0) continue;
    const selected = (character.features || []).filter((feature) => isSystemMember(feature, group));
    const selectedNames = Array.from(new Set(selected.map((feature) => feature.name)));
    const selectedCount = selectedNames.length;
    audits.push({
      system: group.system,
      containerName: group.containerName,
      source: group.source,
      limit,
      selectedCount,
      selectedNames,
      members: group.members,
      over: selectedCount > limit,
      under: selectedCount < limit,
    });
  }
  return audits;
}

/** 用给定成员名单替换该体系的卡上成员，保留容器与其它特性；已有成员复用原条目。 */
export function reconcileSystemSelection(
  character: Character,
  audit: SystemSelectionAudit,
  selectedNames: string[],
): Feature[] {
  const group: SystemGroup = {
    system: audit.system,
    containerName: audit.containerName,
    containerText: '',
    source: audit.source,
    members: audit.members,
  };
  const features = character.features || [];
  const selected = new Set(selectedNames);
  const existing = features.filter((feature) => isSystemMember(feature, group));
  const others = features.filter((feature) => !isSystemMember(feature, group));
  const memberByName = new Map(audit.members.map((member) => [member.name, member]));
  const out: Feature[] = [];
  const used = new Set<string>();

  for (const feature of existing) {
    if (!selected.has(feature.name) || used.has(feature.name)) continue;
    out.push(feature);
    used.add(feature.name);
  }
  for (const name of selectedNames) {
    if (used.has(name)) continue;
    const member = memberByName.get(name);
    if (!member) continue;
    out.push(createSystemMemberFeature(member));
    used.add(name);
  }
  return [...others, ...out];
}
