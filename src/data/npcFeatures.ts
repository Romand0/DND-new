// NPC 图鉴模板 → 角色卡 Feature[] 适配层。
// 战斗面板（CombatantInfoPanel）对无角色卡的参战者按 templateId 反查图鉴模板，
// 把结构化 traits（缺失时回退 features 原文）映射为可点击使用的 Feature 卡片；
// 点击后复用 handleFeatureUse 的路由：已接引擎的特性走引擎，其余 manual 通道跳转手动记录。
import type { Feature } from '@/types/character';
import type { NpcTemplate } from '@/types/combat';
import { deriveFeatureActivation, deriveFeatureRole } from '@/data/featureRole';

/**
 * 模板特性 → Feature 列表。名称保留图鉴原文（中英粘连），保证能力解析口径与图鉴一致：
 * 引擎注册表按精确名匹配，粘连名不会误命中原有 PC 特性，从而稳定回退 manual 手动记录。
 */
export function npcTemplateFeatures(template: NpcTemplate | null | undefined): Feature[] {
  if (!template) return [];
  const baseId = template.templateId || template.id || 'npc';
  const toFeature = (name: string, description: string, index: number | string): Feature => {
    const feature: Feature = {
      id: `npc-feat-${baseId}-${index}`,
      name,
      description,
      category: '怪物特性',
      source: '怪物图鉴',
    };
    feature.role = deriveFeatureRole(feature);
    feature.activation = deriveFeatureActivation(feature);
    return feature;
  };

  const traits = (template.traits ?? []).filter(t => (t?.name ?? '').trim().length > 0);
  if (traits.length > 0) {
    return traits.map((t, i) => toFeature(t.name.trim(), t.text ?? '', i));
  }

  // 结构化 traits 缺失（旧数据/仅原文）时回退 features 原文整体一条
  const raw = template.features?.trim();
  if (raw) return [toFeature(template.name, raw, 'features')];
  return [];
}
