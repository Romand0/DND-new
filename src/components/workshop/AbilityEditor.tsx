import { useState } from 'react';
import { X, Sparkles } from 'lucide-react';
import type {
  Feature,
  FeatureActivation,
  FeaturePoolFormula,
  FeatureResourceKind,
  FeatureRole,
} from '@/types/character';
import type { WorkshopAbility } from '@/types/workshop';
import { FEATURE_RENDER_ORDER, FEATURE_ROLE_META } from '@/data/featureRole';

interface Props {
  ability?: WorkshopAbility | null;
  onSave: (ability: WorkshopAbility) => void | Promise<void>;
  onClose: () => void;
  loading?: boolean;
}

const ABILITY_CATEGORIES = [
  { value: 'feat', label: '专长' },
  { value: 'class-feature', label: '职业能力' },
  { value: 'racial-trait', label: '种族特性' },
  { value: 'other', label: '其他' },
];

const ACTIVATIONS: { value: '' | FeatureActivation; label: string }[] = [
  { value: '', label: '未指定' },
  { value: 'action', label: '动作' },
  { value: 'bonus', label: '附赠动作' },
  { value: 'reaction', label: '反应' },
  { value: 'free', label: '自由动作' },
];

const RESOURCES: { value: '' | FeatureResourceKind; label: string }[] = [
  { value: '', label: '未指定' },
  { value: 'pool', label: '池消耗' },
  { value: 'toggle', label: '状态切换' },
  { value: 'manual', label: '手动裁定' },
];

const POOL_TYPES: { value: FeaturePoolFormula['type']; label: string }[] = [
  { value: 'fixed', label: '固定值' },
  { value: 'classLevel', label: '职业等级 × 系数' },
  { value: 'abilityMod', label: '属性调整 + 加值' },
  { value: 'levelTiers', label: '等级档位' },
];

const inputClass =
  'w-full px-3 py-2 rounded-lg border bg-transparent text-sm outline-none dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary';
const labelClass = 'block text-xs font-medium mb-1 dark:text-text-dark-muted light:text-text-light-muted';

function buildDefaultAbility(): WorkshopAbility {
  return {
    id: `temp-${Date.now()}`,
    campaignId: '',
    name: '',
    nameEn: '',
    category: 'feat',
    source: '',
    description: '',
    feature: {
      name: '',
      description: '',
      category: '专长',
    },
    tags: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export default function AbilityEditor({ ability, onSave, onClose, loading = false }: Props) {
  const base = ability ?? buildDefaultAbility();
  const baseFeature = (base.feature || {}) as Feature;

  const [name, setName] = useState(base.name || baseFeature.name || '');
  const [nameEn, setNameEn] = useState(base.nameEn || '');
  const [category, setCategory] = useState(base.category || 'feat');
  const [source, setSource] = useState(base.source || baseFeature.source || '');
  const [description, setDescription] = useState(base.description || baseFeature.description || '');
  const [level, setLevel] = useState<string>(baseFeature.level != null ? String(baseFeature.level) : '');
  const [role, setRole] = useState<'' | FeatureRole>(baseFeature.role || '');
  const [activation, setActivation] = useState<'' | FeatureActivation>(baseFeature.activation || '');
  const [resource, setResource] = useState<'' | FeatureResourceKind>(baseFeature.resource || '');
  const [pool, setPool] = useState(baseFeature.pool || '');
  const [cost, setCost] = useState<string>(baseFeature.cost != null ? String(baseFeature.cost) : '');
  const [poolType, setPoolType] = useState<FeaturePoolFormula['type']>(
    baseFeature.poolFormula?.type || 'fixed',
  );
  const [poolValue, setPoolValue] = useState<string>(
    baseFeature.poolFormula?.value != null ? String(baseFeature.poolFormula.value) : '',
  );
  const [poolMultiplier, setPoolMultiplier] = useState<string>(
    baseFeature.poolFormula?.multiplier != null ? String(baseFeature.poolFormula.multiplier) : '',
  );
  const [poolPlus, setPoolPlus] = useState<string>(
    baseFeature.poolFormula?.plus != null ? String(baseFeature.poolFormula.plus) : '',
  );
  const [poolFloor, setPoolFloor] = useState<string>(
    baseFeature.poolFormula?.floor != null ? String(baseFeature.poolFormula.floor) : '',
  );
  const [restKind, setRestKind] = useState<'short' | 'long'>(
    baseFeature.poolFormula?.restKind || 'long',
  );
  const [error, setError] = useState('');

  const handleSubmit = async () => {
    if (!name.trim()) {
      setError('请填写名称');
      return;
    }
    if (!description.trim()) {
      setError('请填写描述');
      return;
    }

    const feature: Feature = {
      name: name.trim(),
      description: description.trim(),
      category: ABILITY_CATEGORIES.find((c) => c.value === category)?.label || category,
      source: source || undefined,
      level: level ? Number(level) : undefined,
      role: role || undefined,
      activation: activation || undefined,
      resource: resource || undefined,
      pool: resource === 'pool' && pool ? pool : undefined,
      cost: resource === 'pool' && cost ? Number(cost) : undefined,
    };

    if (resource === 'pool') {
      const formula: FeaturePoolFormula = { type: poolType, restKind };
      if (poolType === 'fixed' && poolValue) formula.value = Number(poolValue);
      if (poolType === 'classLevel') {
        if (poolMultiplier) formula.multiplier = Number(poolMultiplier);
        if (poolValue) formula.value = Number(poolValue);
      }
      if (poolType === 'abilityMod') {
        if (poolPlus) formula.plus = Number(poolPlus);
      }
      if (poolType === 'levelTiers' && poolValue) formula.value = Number(poolValue);
      if (poolFloor) formula.floor = Number(poolFloor);
      feature.poolFormula = formula;
    }

    const next: WorkshopAbility = {
      ...base,
      name: name.trim(),
      nameEn: nameEn.trim() || undefined,
      category,
      source,
      description: description.trim(),
      feature,
      tags: base.tags || [],
      updatedAt: Date.now(),
    };
    await onSave(next);
  };

  return (
    <div className="fixed inset-0 bg-black/50 light:bg-black/35 flex items-center justify-center z-50 p-4">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border dark:bg-card-dark dark:border-border-dark light:bg-card-light light:border-border-light">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b dark:border-border-dark light:border-border-light">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-bold dark:text-text-dark light:text-text-light">
              {ability ? '编辑技能模板' : '新建技能模板'}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 dark:text-text-dark light:text-text-light light:hover:bg-bg-light-3"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {error && <div className="p-3 rounded-lg bg-danger/20 text-danger text-sm">{error}</div>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>名称 *</label>
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="如：战术激励" />
            </div>
            <div>
              <label className={labelClass}>英文名</label>
              <input value={nameEn} onChange={(e) => setNameEn(e.target.value)} className={inputClass} placeholder="可选" />
            </div>
            <div>
              <label className={labelClass}>分类</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
                {ABILITY_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>来源</label>
              <input value={source} onChange={(e) => setSource(e.target.value)} className={inputClass} placeholder="如：自制扩展" />
            </div>
          </div>

          <div>
            <label className={labelClass}>描述 *</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              className={`${inputClass} resize-y`}
              placeholder="能力效果、触发条件与限制"
            />
          </div>

          <div className="rounded-lg border p-3 space-y-3 dark:border-border-dark light:border-border-light">
            <div className="text-xs font-semibold dark:text-text-dark light:text-text-light">机械字段</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={labelClass}>生效等级</label>
                <input type="number" value={level} onChange={(e) => setLevel(e.target.value)} className={inputClass} placeholder="可选" />
              </div>
              <div>
                <label className={labelClass}>作用方式</label>
                <select value={role} onChange={(e) => setRole(e.target.value as '' | FeatureRole)} className={inputClass}>
                  <option value="">自动派生</option>
                  {FEATURE_RENDER_ORDER.map((r) => (
                    <option key={r} value={r}>{FEATURE_ROLE_META[r].label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>施法形态</label>
                <select value={activation} onChange={(e) => setActivation(e.target.value as '' | FeatureActivation)} className={inputClass}>
                  {ACTIVATIONS.map((a) => (
                    <option key={a.value} value={a.value}>{a.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>资源模型</label>
                <select value={resource} onChange={(e) => setResource(e.target.value as '' | FeatureResourceKind)} className={inputClass}>
                  {RESOURCES.map((r) => (
                    <option key={r.value} value={r.value}>{r.label}</option>
                  ))}
                </select>
              </div>
              {resource === 'pool' && (
                <>
                  <div>
                    <label className={labelClass}>池名称</label>
                    <input value={pool} onChange={(e) => setPool(e.target.value)} className={inputClass} placeholder="可选" />
                  </div>
                  <div>
                    <label className={labelClass}>单次消耗</label>
                    <input type="number" value={cost} onChange={(e) => setCost(e.target.value)} className={inputClass} placeholder="默认 1" />
                  </div>
                </>
              )}
            </div>

            {resource === 'pool' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t dark:border-border-dark light:border-border-light">
                <div>
                  <label className={labelClass}>池量公式</label>
                  <select value={poolType} onChange={(e) => setPoolType(e.target.value as FeaturePoolFormula['type'])} className={inputClass}>
                    {POOL_TYPES.map((p) => (
                      <option key={p.value} value={p.value}>{p.label}</option>
                    ))}
                  </select>
                </div>
                {(poolType === 'fixed' || poolType === 'classLevel' || poolType === 'levelTiers') && (
                  <div>
                    <label className={labelClass}>{poolType === 'classLevel' ? '基础值' : '数值'}</label>
                    <input type="number" value={poolValue} onChange={(e) => setPoolValue(e.target.value)} className={inputClass} />
                  </div>
                )}
                {poolType === 'classLevel' && (
                  <div>
                    <label className={labelClass}>等级系数</label>
                    <input type="number" value={poolMultiplier} onChange={(e) => setPoolMultiplier(e.target.value)} className={inputClass} placeholder="默认 1" />
                  </div>
                )}
                {poolType === 'abilityMod' && (
                  <div>
                    <label className={labelClass}>加值</label>
                    <input type="number" value={poolPlus} onChange={(e) => setPoolPlus(e.target.value)} className={inputClass} />
                  </div>
                )}
                <div>
                  <label className={labelClass}>下限</label>
                  <input type="number" value={poolFloor} onChange={(e) => setPoolFloor(e.target.value)} className={inputClass} placeholder="可选" />
                </div>
                <div>
                  <label className={labelClass}>恢复时机</label>
                  <select value={restKind} onChange={(e) => setRestKind(e.target.value as 'short' | 'long')} className={inputClass}>
                    <option value="short">短休</option>
                    <option value="long">长休</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t dark:border-border-dark light:border-border-light">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light"
          >
            取消
          </button>
          <button
            onClick={handleSubmit}
            disabled={loading}
            className="px-4 py-2 rounded-lg bg-primary text-white text-sm hover:bg-primary-dark disabled:opacity-50"
          >
            {loading ? '保存中...' : '保存'}
          </button>
        </div>
      </div>
    </div>
  );
}
