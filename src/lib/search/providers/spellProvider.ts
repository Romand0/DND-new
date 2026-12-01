import { fetchAllSpells } from '@/lib/api';
import type { Spell } from '@/types/spell';
import type { SearchDoc, SearchProvider } from '../types';

const DESCRIPTION_LIMIT = 4000;

function clip(text: string | undefined): string {
  return (text ?? '').slice(0, DESCRIPTION_LIMIT);
}

function levelLabel(level: number): string {
  return level === 0 ? '戏法' : `${level} 环`;
}

const spellProvider: SearchProvider = {
  id: 'spells',
  label: '法术库',
  roles: ['guest', 'player', 'dm'],
  async load() {
    const items = await fetchAllSpells<Spell[]>();
    return (items ?? [])
      .filter((item) => item && item.id && item.name)
      .map<SearchDoc>((item) => ({
        providerId: 'spells',
        id: item.id,
        title: item.name,
        subtitle: [levelLabel(item.level), item.school].filter(Boolean).join(' · '),
        route: `/spells/${encodeURIComponent(item.id)}`,
        fields: [
          { key: 'level', label: '环级', text: levelLabel(item.level), weight: 25 },
          { key: 'school', label: '学派', text: item.school ?? '', weight: 25 },
          { key: 'classes', label: '职业', text: (item.classes ?? []).join(' '), weight: 25 },
          { key: 'material', label: '材料', text: clip(item.materialInfo), weight: 25 },
          { key: 'description', label: '描述', text: clip(item.description), weight: 10 },
          { key: 'heightened', label: '升阶', text: clip(item.heightenedEffect), weight: 10 },
        ],
        meta: {
          level: item.level,
          school: item.school,
          source: item.source,
        },
      }));
  },
};

export default spellProvider;
