export const palettes = {
  '住宅':'#D6C49C', '商業':'#C79573', '教育':'#829BAE', '醫療':'#A49BB7', '公共設施':'#AD7770',
  '文化與娛樂':'#B8A4C5', '宗教':'#A89B8B', '產業與辦公':'#788C96', '複合使用':'#AD91AE', '未知機能':'#C5C5BF'
};
export const storageKey = 'sitelens.building-edits.v1';
export const groupFor = (category) => category.startsWith('複合使用') ? '複合使用' : category;

export function buildingIdentity(feature) {
  const p = feature.properties;
  const osm = ['way', 'relation'].includes(p.osm_type) && p.osm_id != null;
  const geometry = JSON.stringify(feature.geometry);
  const id = osm ? [p.osm_type, String(p.osm_id)] : [p.source ?? '', feature.id ?? geometry];
  return { key: JSON.stringify([osm ? 'osm' : 'local', ...id]), geometry };
}

export function effectiveBuilding(feature, edits, originalUse) {
  const { key, geometry } = buildingIdentity(feature);
  const stored = edits.get(key);
  const edit = stored?.geometry === geometry ? stored : undefined;
  const p = feature.properties;
  const recorded=recordedBuilding(p);
  const levels = buildingLevels(edit?.levels) ?? recorded.levels;
  const original = recorded.raw;
  const estimate = edit?.heightMode === 'estimate' && levels != null
    ? heightMeters(Math.round(levels * edit.floorHeight * 1000) / 1000) : null;
  const manual = edit?.heightMode === 'manual' ? edit.height : null;
  const heightMode = heightMeters(manual) != null ? '人工調查' : estimate != null ? '推估' : recorded.meters != null ? '原始記錄' : '未知';
  return { key, geometry, edit, originalCategory: originalUse.category,
    category: edit?.category ?? originalUse.category, original, levels, estimate, manual, heightMode,
    height: heightMeters(manual) ?? estimate ?? recorded.meters };
}

export function validateEdit(record) {
  if (!record || typeof record.key !== 'string' || typeof record.geometry !== 'string') throw new Error('人工修正缺少建築識別或輪廓。');
  const { key, geometry, category, levels, heightMode, height, floorHeight, source = '', note = '', at } = record;
  if (category !== undefined && !Object.hasOwn(palettes, category)) throw new Error('建築機能分類無效。');
  if (levels !== undefined && (!Number.isSafeInteger(levels) || levels < 1)) throw new Error('樓層數須為正整數。');
  if (heightMode !== undefined && !['manual', 'estimate'].includes(heightMode)) throw new Error('高度類型無效。');
  const positive = (n) => Number.isFinite(n) && n > 0;
  if (heightMode === 'manual' && !positive(height)) throw new Error('高度須大於 0 公尺。');
  if (heightMode === 'estimate' && !positive(floorHeight)) throw new Error('推估須填寫大於 0 的每層高度。');
  if (typeof source !== 'string' || typeof note !== 'string' || typeof at !== 'string' || !Number.isFinite(Date.parse(at))) throw new Error('修改來源、備註或時間無效。');
  return { key, geometry, category, levels, heightMode, height: heightMode === 'manual' ? height : undefined,
    floorHeight: heightMode === 'estimate' ? floorHeight : undefined, source, note, at };
}

export function readEditFile(data) {
  if (data?.type !== 'SiteLensBuildingEdits' || data.version !== 1 || !Array.isArray(data.edits)) {
    throw new Error('請選擇 SiteLens 人工修正 JSON。');
  }
  const entries = data.edits.map(validateEdit);
  if (new Set(entries.map(({ key }) => key)).size !== entries.length) throw new Error('同一建築在檔案中出現多筆修正。');
  return entries;
}

import { buildingLevels, heightMeters, recordedBuilding } from './height-data.js';

