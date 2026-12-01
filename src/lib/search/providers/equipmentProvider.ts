import { fetchAllEquipments } from '@/lib/api';
import type { EquipmentItem } from '@/types/equipment';
import type { SearchDoc, SearchProvider } from '../types';

const DESCRIPTION_LIMIT = 4000;

function clip(text: string | undefined): string {
  return (text ?? '').slice(0, DESCRIPTION_LIMIT);
}

function tagText(tags: EquipmentItem['tags']): string {
  return (tags ?? []).map((tag) => `${tag.key} ${tag.value}`).join(' ');
}

const equipmentProvider: SearchProvider = {
  id: 'equipment',
  label: '装备库',
  roles: ['guest', 'player', 'dm'],
  async load() {
    const items = await fetchAllEquipments<EquipmentItem[]>();
    return (items ?? [])
      .filter((item) => item && item.id && item.name)
      .map<SearchDoc>((item) => ({
        providerId: 'equipment',
        id: item.id,
        title: item.name,
        titleEn: item.nameEn,
        subtitle: [item.category, item.subtype, item.rarity].filter(Boolean).join(' · '),
        route: `/equipment/${encodeURIComponent(item.id)}`,
        fields: [
          { key: 'category', label: '分类', text: [item.category, item.subtype].filter(Boolean).join(' '), weight: 25 },
          { key: 'rarity', label: '稀有度', text: item.rarity ?? '', weight: 25 },
          { key: 'properties', label: '属性', text: (item.properties ?? []).join(' '), weight: 25 },
          { key: 'tags', label: '标签', text: tagText(item.tags), weight: 25 },
          { key: 'description', label: '描述', text: clip(item.description), weight: 10 },
        ],
        meta: {
          category: item.category,
          rarity: item.rarity,
          source: item.source,
        },
      }));
  },
};

export default equipmentProvider;
