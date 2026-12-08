import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSite,measureSite,siteCandidates,siteSvg,localProjection } from '../src/site-geometry.js';
import { bufferSite,inScope,circleGeometry } from '../src/site-scope.js';
import { coversQuery,buildQuery } from '../src/osm-api.js';
const d=180/(Math.PI*6371000);
const ring=(x,y,w,h)=>[[x,y],[x+w*d,y],[x+w*d,y+h*d],[x,y+h*d],[x,y]];
const area=(...coordinates)=>({type:'Polygon',coordinates});
const square=area(ring(0,0,100,100));

test('100 公尺正方形、孔洞及 MultiPolygon 測量',()=>{
 const base=measureSite(validateSite(square));assert.ok(Math.abs(base.area-10000)<.01);
 assert.ok(Math.abs(base.outer-400)<.001);assert.equal(base.edges.length,4);
 const withHole=area(square.coordinates[0],ring(20*d,20*d,20,20));
 const m=measureSite(validateSite(withHole));assert.ok(Math.abs(m.area-9600)<.01);assert.ok(Math.abs(m.holes-80)<.001);
 assert.ok(inScope({geometry:{type:'Point',coordinates:m.representative}},withHole));
 const multi={type:'MultiPolygon',coordinates:[withHole.coordinates,[ring(150*d,0,10,10)]]};
 assert.ok(Math.abs(measureSite(validateSite(multi)).area-9700)<.01);
 const local=localProjection([120,24]); assert.ok(local([120.0001,24])[0]>10);
});
test('拒絕蝴蝶結、退化環、不閉合、超界、孔洞接觸及多區塊交叉',()=>{
 const invalid=[
  area([[0,0],[1,1],[0,1],[1,0],[0,0]]),
  area([[0,0],[1,0],[2,0],[0,0]]),
  area([[0,0],[1,0],[1,1],[0,1]]),
  area(ring(200000,0,100,100)),
  area(square.coordinates[0],ring(0,0,10,10)),
  {type:'MultiPolygon',coordinates:[square.coordinates,[ring(50*d,50*d,100,100)]]}
 ];
 invalid.forEach(g=>assert.throws(()=>validateSite(g)));
});
test('GeoJSON 多候選保留與北向 SVG 向量輸出',()=>{
 const a={type:'Feature',geometry:square,properties:{name:'核對基地'}};
 assert.equal(siteCandidates({type:'FeatureCollection',features:[a,{...a,properties:{role:'analysis'}}]}).length,1);
 assert.equal(siteCandidates(square)[0].geometry,square);
 assert.match(siteSvg(square,measureSite(square),true),/<path .*fill-rule="evenodd"/);
 assert.match(siteSvg(square,measureSite(square),true),/units per meter/);
 assert.match(siteSvg(square,measureSite(square),true),/100\.00 m/);
 assert.doesNotMatch(siteSvg(square,measureSite(square),false),/<image/);
});
test('狹長、凹形、多區塊緩衝；穿越線與包圍面依交集納入',()=>{
 const concave=area([[0,0],[100*d,0],[100*d,10*d],[10*d,10*d],[10*d,100*d],[0,100*d],[0,0]]);
 const b=bufferSite({geometry:validateSite(concave)},10);
 assert.ok(b.radius>65);
 assert.ok(!inScope({geometry:{type:'Point',coordinates:[70*d,70*d]}},b.geometry));
 assert.ok(inScope({geometry:{type:'LineString',coordinates:[[-50*d,4*d],[150*d,4*d]]}},b.geometry));
 assert.ok(inScope({geometry:area(ring(-100*d,-100*d,300,300))},b.geometry));
 const multi={type:'MultiPolygon',coordinates:[square.coordinates,[ring(110*d,0,10,10)]]};
 assert.equal(bufferSite({geometry:validateSite(multi)},20).geometry.type,'Polygon');
});
test('圓形與緩衝快取隔離並查詢候選圓',()=>{
 const current={lat:0,lng:0,radius:100,roads:true};
 const b=bufferSite({geometry:square},100);
 const next={...current,scope:b.geometry,siteVersion:'1',queryLat:b.lat,queryLng:b.lng,queryRadius:b.radius};
 assert.equal(coversQuery(current,next),false);assert.equal(coversQuery(next,next),true);
 assert.equal(coversQuery(next,{...next,siteVersion:'2'}),false);
 assert.ok(buildQuery(next).includes(`around:${b.radius},${b.lat},${b.lng}`));
 assert.equal(validateSite(circleGeometry(current)).type,'Polygon');
});
