import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildingIdentity, effectiveBuilding, readEditFile, validateEdit, palettes } from '../src/building-edits.js';
const feature = {
  geometry: { type: 'Polygon', coordinates: [[[120,24],[121,24],[121,25],[120,24]]] },
  id: 'way/9', properties: { osm_type: 'way', osm_id: 9, levels: '5', height: null }
};
const original = { category: '未知機能' };
const identity = buildingIdentity(feature);
const date = '2026-12-07T00:00:00.000Z';
const entry = { ...identity, at: date, category: '住宅', heightMode: 'estimate', floorHeight: 3.2 };
const evaluate = (edit, input = feature) => effectiveBuilding(input, new Map([[identity.key, edit]]), original);

test('修正與原始 OSM 資料分存，幾何及來源不符時拒絕套用', () => {
  const result = evaluate(validateEdit(entry));
  assert.equal(result.category, '住宅');
  assert.equal(result.originalCategory, '未知機能');
  assert.equal(palettes[original.category], '#C5C5BF');
  assert.equal(feature.properties.levels, '5');
  assert.equal(evaluate(entry, { ...feature, geometry: { ...feature.geometry, coordinates: [] } }).category, original.category);
  assert.notEqual(buildingIdentity({ ...feature, properties: { source: 'local' } }).key, identity.key);
});

test('高度來源分開，樓層未知無法推估，非法數值拒絕', () => {
  assert.equal(evaluate(entry).estimate, 16);
  assert.equal(evaluate({ ...entry, heightMode: 'manual', height: 14 }).heightMode, '人工調查');
  assert.equal(evaluate(undefined, { ...feature, properties: { ...feature.properties, height: '18' } }).heightMode, '原始記錄');
  assert.equal(evaluate(entry, { ...feature, properties: { ...feature.properties, levels: null } }).heightMode, '未知');
  assert.throws(() => validateEdit({ ...entry, levels: -1 }), /樓層/);
  assert.throws(() => validateEdit({ ...entry, heightMode: 'manual', height: -2 }), /高度/);
  assert.throws(() => validateEdit({ ...entry, floorHeight: 0 }), /高度/);
});

test('調查 JSON 可回讀，重複識別及不合法分類被拒絕', () => {
  const file = { type: 'SiteLensBuildingEdits', version: 1, edits: [entry] };
  assert.deepEqual(readEditFile(JSON.parse(JSON.stringify(file))), [validateEdit(entry)]);
  assert.throws(() => readEditFile({ ...file, edits: [entry, entry] }), /多筆/);
  assert.throws(() => readEditFile({ ...file, edits: [{ ...entry, category: '非法' }] }), /分類/);
});
