import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { buildQuery, coversQuery, fetchOsm, normalizePlaces, searchPlaces } from '../src/osm-api.js';
import { convertOsm, visibleOsm } from '../src/osm-geometry.js';

const context = {};
runInNewContext(await readFile(new URL('../vendor/osmtogeojson.js', import.meta.url), 'utf8'), context);
const convert = context.osmtogeojson;
const center = { name: '示範基地', lat: 24, lng: 120, radius: 500, buildings: true, facilities: true };
const ring = (x, y, size) => [[x,y],[x+size,y],[x+size,y+size],[x,y+size],[x,y]]
  .map(([lon, lat]) => ({ lon, lat }));
const fixture = { elements: [
  { type: 'node', id: 1, lat: 24, lon: 120, tags: { amenity: 'school' } },
  { type: 'node', id: 1, lat: 24, lon: 120, tags: { amenity: 'school' } },
  { type: 'way', id: 2, geometry: ring(119.999, 23.999, .0005), tags: { building: 'yes', 'building:height': '12' } },
  { type: 'way', id: 3, geometry: [{ lon: 120, lat: 24 }, { lon: 120.001, lat: 24 }], tags: { highway: 'residential' } },
  { type: 'relation', id: 4, tags: { type: 'multipolygon', building: 'yes' }, members: [
    { type: 'way', ref: 41, role: 'outer', geometry: ring(120, 24, .0015) },
    { type: 'way', ref: 42, role: 'inner', geometry: ring(120.0003, 24.0003, .0003) },
    { type: 'way', ref: 43, role: 'outer', geometry: ring(120.002, 24, .0003) }
  ] }
] };

test('查詢限制、地址多結果與查無符合結果、快取範圍', () => {
  const query = buildQuery(center);
  assert.match(query, /around:500,24,120/);
  assert.match(query, /multipolygon/);
  assert.match(query, /out geom/);
  assert.throws(() => buildQuery({ ...center, radius: 1001 }), /查詢範圍/);
  assert.equal(coversQuery(center, { ...center, radius: 300 }), true);
  assert.equal(coversQuery(center, { ...center, lng: 120.01, radius: 300 }), false);
  assert.equal(coversQuery({ ...center, facilities: false }, center), false);
  assert.deepEqual(normalizePlaces([]), []);
  assert.equal(normalizePlaces([{ display_name: '地址', lat: '24', lon: '120' }, { display_name: '地標', lat: '25', lon: '121' }]).length, 2);
  assert.throws(() => normalizePlaces({}), /格式/);
});

test('轉換點、線、面、多重面及孔洞，保留未知屬性、排除重複', () => {
  const result = convertOsm(fixture, convert, '2026-12-07T00:00:00Z');
  assert.equal(result.facilities.length, 1);
  assert.equal(result.facilities[0].properties.category, '教育');
  assert.equal(result.facilities[0].properties.name, null);
  assert.equal(result.features.find(({ id }) => id === 'way/3').geometry.type, 'LineString');
  assert.equal(result.buildings.find(({ id }) => id === 'way/2').geometry.type, 'Polygon');
  assert.equal(result.buildings.find(({ id }) => id === 'way/2').properties.height, '12');
  assert.equal(result.buildings.find(({ id }) => id === 'way/2').properties.height_source, 'building:height');
  const multi = result.buildings.find(({ id }) => id === 'relation/4');
  assert.equal(multi.geometry.type, 'MultiPolygon');
  assert.ok(multi.geometry.coordinates.some((polygon) => polygon.length === 2));
  assert.equal(multi.properties.height, null);
  assert.equal(visibleOsm(result, center).outlines.length, 2);
  assert.equal(visibleOsm(result, { ...center, lat: 24.00045, lng: 120.00045, radius: 1 }).outlines.length, 0);
  assert.equal(convertOsm({ ...fixture, remark: 'timeout' }, convert, '').partial, true);
});

test('模擬網路回應，涵蓋成功、空白、取消、逾時、頻率限制和格式錯誤', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(fixture));
  assert.equal((await fetchOsm(center)).elements.length, 5);
  mock.mock.mockImplementation(async () => Response.json({ elements: [] }));
  assert.deepEqual((await fetchOsm(center)).elements, []);
  mock.mock.mockImplementation(async () => new Response(null, { status: 429 }));
  await assert.rejects(fetchOsm(center), /頻繁/);
  await assert.rejects(searchPlaces('模擬地址錯誤'), /頻繁/);
  mock.mock.mockImplementation(async () => new Response(null, { status: 504 }));
  await assert.rejects(fetchOsm(center), /逾時/);
  mock.mock.mockImplementation(async () => Response.json({}));
  await assert.rejects(fetchOsm(center), /elements/);
  mock.mock.mockImplementation(async () => new Response('<title>OSM3S Response</title>runtime error'));
  await assert.rejects(fetchOsm({ ...center, provider: 'alternate' }), /服務端執行出錯/);
  mock.mock.mockImplementation((_, { signal }) => Promise.reject(signal.reason));
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(fetchOsm(center, abort.signal), { name: 'AbortError' });
});
