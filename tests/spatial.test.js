import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { buildQuery,coversQuery } from '../src/osm-api.js';
import { convertOsm,visibleOsm } from '../src/osm-geometry.js';
import { roadClass, greenClass, trafficClass, validGeometry, featureDistance, publicAccess } from '../src/spatial.js';

const q={lat:24.1794,lng:120.6461,radius:100};
const ctx={};
runInNewContext(await readFile(new URL('../vendor/osmtogeojson.js',import.meta.url),'utf8'),ctx);

test('道路綠地帶入同一個基地與範圍，快取須同類別且覆蓋新範圍',()=>{
  assert.match(buildQuery({...q,roads:true}), /way\["highway"\].*around:100,24.1794,120.6461/);
  assert.match(buildQuery({...q,green:true}), /nwr\["leisure".*around:100,24.1794,120.6461/);
  assert.equal(coversQuery({...q,roads:true},{...q,green:true}),false);
  assert.equal(coversQuery({...q,roads:true},{...q,lat:22.6,roads:true}),false);
  assert.equal(coversQuery({...q,roads:true},{...q,radius:60,roads:true}),true);
});
test('分類遵守標籤與通行權限，未知保留',()=>{
  assert.equal(roadClass('trunk_link'),'高速及快速道路');
  assert.equal(roadClass('path'),'其他道路');
  assert.equal(roadClass('cycleway'),'自行車道');
  assert.equal(greenClass({natural:'wood'}),'森林及自然植被');
  assert.equal(greenClass({natural:'water'}),'河流及水域');
  assert.equal(trafficClass({amenity:'bicycle_rental'}),'自行車租借站');
  assert.equal(publicAccess(undefined),'未知');
  assert.match(publicAccess('private'),/限制/);
});
const p=(lon,lat)=>({lon,lat});
const ring=(x,y,r)=>[p(x,y),p(x+r,y),p(x+r,y+r),p(x,y+r),p(x,y)];
test('道路、河流、綠地孔洞和交通點保留原始幾何與屬性',()=>{
  const elements=[
    {type:'way',id:11,tags:{highway:'secondary',lanes:'2'},geometry:[p(120.646,24.1794),p(120.647,24.1794)]},
    {type:'way',id:12,tags:{waterway:'stream'},geometry:[p(120.646,24.1793),p(120.647,24.1793)]},
    {type:'node',id:13,tags:{highway:'bus_stop'},lon:120.6461,lat:24.1794},
    {type:'relation',id:14,tags:{type:'multipolygon',leisure:'park'},members:[
      {type:'way',ref:41,role:'outer',geometry:ring(120.646,24.1792,.0004)},
      {type:'way',ref:42,role:'inner',geometry:ring(120.64615,24.1793,.00005)},
      {type:'way',ref:43,role:'outer',geometry:ring(120.6466,24.1793,.0001)}
    ]}
  ];
  const result=convertOsm({elements},ctx.osmtogeojson,'2026-12-07T00:00:00Z');
  const view=visibleOsm(result,{...q,facilities:true,roads:true,green:true});
  assert.equal(view.roads[0].properties.tags.lanes,'2');
  assert.equal(featureDistance(view.roads[0].geometry,q),0);
  assert.equal(view.points.length,1);
  assert.equal(view.green.find(f=>f.id==='way/12').geometry.type,'LineString');
  const geo=view.green.find(f=>f.id==='relation/14').geometry;
  assert.equal(geo.type,'MultiPolygon');
  assert.ok(geo.coordinates.some(poly=>poly.length===2));
  assert.equal(validGeometry({type:'Polygon',coordinates:[[[0,0],[1,0],[1,1],[2,2]]]}),false);
});
