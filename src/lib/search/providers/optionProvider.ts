import { fetchAllOptions } from '@/lib/api';
import type { CharacterOption, OptionCategory, OptionTrait } from '@/types/characterOption';
import type { SearchDoc, SearchProvider } from '../types';

const DESCRIPTION_LIMIT = 4000;

const CATEGORY_LABEL: Record<OptionCategory, string> = {
  race: '种族',
  subrace: '亚种',
  background: '背景',
  class: '职业',
  subclass: '子职业',
};

function clip(text: string | undefined): string {
  return (text ?? '').slice(0, DESCRIPTION_LIMIT);
}

function flattenTraits(traits: OptionTrait[] | undefined): string {
  if (!traits?.length) return '';
  const parts: string[] = [];
  for (const trait of traits) {
    parts.push(trait.name, trait.nameEn, trait.text);
    if (trait.options?.length) parts.push(flattenTraits(trait.options));
  }
  return clip(parts.filter(Boolean).join(' '));
}

const optionProvider: SearchProvider = {
  id: 'options',
  label: '角色选项',
  roles: ['guest', 'player', 'dm'],
  async load() {
    const items = await fetchAllOptions<CharacterOption[]>();
    return (items ?? [])
      .filter((item) => item && item.id && item.name)
      .map<SearchDoc>((item) => ({
        providerId: 'options',
        id: item.id,
        title: item.name,
        titleEn: item.nameEn,
        subtitle: [CATEGORY_LABEL[item.category], item.parentName].filter(Boolean).join(' · '),
        route: `/options?category=${encodeURIComponent(item.category)}&highlight=${encodeURIComponent(item.id)}`,
        fields: [
          { key: 'category', label: '分类', text: CATEGORY_LABEL[item.category] ?? item.category, weight: 25 },
          { key: 'parent', label: '所属', text: item.parentName ?? '', weight: 25 },
          { key: 'traits', label: '特质', text: flattenTraits(item.traits), weight: 10 },
          { key: 'description', label: '描述', text: clip(item.description), weight: 10 },
        ],
        meta: {
          category: item.category,
          parentName: item.parentName,
          source: item.source,
        },
        updatedAt: item.updatedAt,
      }));
  },
};

export default optionProvider;
