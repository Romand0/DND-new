import npcTemplateStore from '@/data/npcTemplateStore';
import type { SearchDoc, SearchProvider } from '../types';

const DESCRIPTION_LIMIT = 4000;

function clip(text: string | undefined): string {
  return (text ?? '').slice(0, DESCRIPTION_LIMIT);
}

const npcProvider: SearchProvider = {
  id: 'npc',
  label: '怪物图鉴',
  roles: ['dm'],
  async load() {
    // 走 store 的合并视图而非云端原始行：种子怪物的稳定 id 是 templateId（slug），
    // 云端旧快照行的 id 是随机 uuid，直接用原始行会导致详情页按 slug 查不到（怪物模板不存在）。
    const items = await npcTemplateStore.fetchAll();
    return (items ?? [])
      .filter((item) => item && item.id && item.name)
      .map<SearchDoc>((item) => ({
        providerId: 'npc',
        id: item.id,
        title: item.name,
        subtitle: [item.cr ? `CR ${item.cr}` : '', item.type, item.creatureSize].filter(Boolean).join(' · '),
        route: `/monsters/${encodeURIComponent(item.id)}`,
        fields: [
          { key: 'cr', label: '挑战等级', text: item.cr ?? '', weight: 25 },
          { key: 'type', label: '类型', text: [item.type, item.creatureSize].filter(Boolean).join(' '), weight: 25 },
          { key: 'templateId', label: '模板 ID', text: item.templateId ?? '', weight: 25 },
          { key: 'description', label: '描述', text: clip(item.description), weight: 10 },
          { key: 'features', label: '特性', text: clip(item.features), weight: 10 },
          { key: 'attacks', label: '攻击', text: (item.attacks ?? []).map((attack) => attack.name).join(' '), weight: 10 },
        ],
        meta: {
          cr: item.cr,
          source: item.source,
        },
        updatedAt: item.updatedAt,
      }));
  },
};

export default npcProvider;
