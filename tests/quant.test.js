import {test} from 'node:test';
import assert from 'node:assert/strict';
import {area,intersection,difference,union,clippedLength,shortest,bearing,direction,contains} from '../src/quant-geometry.js';
import {analyzeQuant} from '../src/quant-analysis.js';
import {synthesize} from '../src/quant-summary.js';
const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
test('核心裁切：交集、聯集、差集與孔洞面積',()=>{
 const a=[[rect(0,0,10,10)]], b=[[rect(5,0,10,10)]];
 assert.equal(area(intersection(a,b)),50);assert.equal(area(union([a,b])),150);assert.equal(area(difference(a,b)),50);
 const holes=[[a[0][0],rect(2,2,6,6)]];
 assert.equal(area(holes),64);assert.ok(Math.abs(clippedLength([[[-5,5],[15,5]]],holes)-4)<1e-8);
 assert.ok(Math.abs(clippedLength([[[-5,5],[15,5],[15,6],[-5,6]]],holes)-8)<1e-8);
});
const current={lat:0,lng:0,radius:100,name:'固定核算'};
const d=180/(Math.PI*6371000);
const shape=(x,y,w,h)=>({type:'Polygon',coordinates:[rect(x*d,y*d,w*d,h*d)]});
const f=(id,geometry,category,tags={})=>({type:'Feature',id,geometry,properties:{category,tags}});
test('C1 基地內外分母、分類衝突、建築去重、道路與綠地裁切',()=>{
 const design={geometry:shape(-10,-10,20,20)};
 const input={coverage:{query:current,sources:{buildings:{},roads:{},green:{},facilities:{}}},
 buildings:[f(1,shape(-10,-10,14,20),'住宅'),f(2,shape(0,-10,14,20),'商業'),f(3,shape(-10,-10,1,1),'住宅',{'building:part':'yes'})],
 roads:[f(5,{type:'LineString',coordinates:[[-20*d,0],[20*d,0]]},'主要道路')],
 green:[f(6,shape(-10,-10,10,10),'公園'),f(7,shape(-5,-10,10,10),'草地'),f(8,{type:'Point',coordinates:[0,0]},'公園')],
 points:[]};
 const result=analyzeQuant({current,design,input,widths:[100]});
 const {site,full,around}=result.regions;
 assert.ok(Math.abs(site.m2-400)<.001);
 assert.ok(Math.abs(site.buildings.m2-400)<.001);
 assert.ok(Math.abs(site.buildings.conflictM2-80)<.001);
 assert.equal(full.buildings.objectCount,2);assert.equal(around.buildings.objectCount,1);
 assert.ok(Math.abs(site.green.m2-150)<.001);
 assert.ok(Math.abs(site.roads.meters-20)<.001);
 assert.ok(Math.abs(site.roads.density-50)<.001);
 assert.equal(site.green.metrics.public.m2,null);
 assert.equal(full.points.count,0);
 assert.deepEqual(result.warnings,[]);
});

test('C2 點線面最短距離、方位線歸屬與孔洞',()=>{
 const point=(p)=>({area:[],lines:[],points:[p]});
 const poly={area:[[rect(0,0,10,10),rect(2,2,6,6)]],lines:[],points:[]};
 assert.equal(shortest(point([5,5]),poly),3);
 assert.equal(shortest(point([1,1]),poly),0);
 assert.equal(shortest(point([3,4]),point([0,0])),5);
 assert.equal(shortest(poly,{area:[],lines:[[[15,0],[15,10]]],points:[]}),5);
 assert.equal(shortest(poly,{area:[[rect(20,0,10,10)]],lines:[],points:[]}),10);
 assert.equal(shortest(poly,{area:[],lines:[[[-5,5],[15,5]]],points:[]}),0);
 assert.deepEqual([[0,1],[1,1],[1,0],[1,-1],[0,-1],[-1,-1],[-1,0],[-1,1]].map(direction),[0,1,2,3,4,5,6,7]);
 assert.equal(direction([Math.tan(Math.PI/8),1]),1);
 assert.equal(bearing([0,0]),null);
});

test('C3 空結果、缺少來源、失敗與品質分母如實保留',()=>{
 const result=analyzeQuant({current,design:{geometry:shape(0,0,150,15)},widths:[100],input:{
  coverage:{query:current,sources:{buildings:{},facilities:{}},failures:{roads:'固定逾時'}},
  buildings:[f(1,shape(0,0,10,10),'未知機能')],roads:[],green:[],points:[]
 }});
 assert.equal(result.regions.site.buildings,null);
 assert.ok(result.missingSiteM2>0);
 assert.equal(result.regions.full.points.count,0);
 assert.equal(result.regions.full.status.roads.state,'failed');
 assert.equal(result.dataQuality.buildings.unknownUse.ratio,1);
 assert.equal(result.dataQuality.points.missingName.ratio,null);
 const summary=synthesize(result,'all','full');
 assert.match(summary,/未知機能比例 100%/);
 assert.match(summary,/近期查詢有失敗/);
 assert.doesNotMatch(summary,/沒有道路|入口必須/);
 assert.doesNotMatch(synthesize(result,'all','full',false,false),/現地調查建議/);
});

test('C2 區間不重複點位、超出涵蓋留空、最近設施與八方位',()=>{
 const current={lat:0,lng:0,radius:300};
 const input={coverage:{query:current,sources:{facilities:{}}},points:[
  f(1,{type:'Point',coordinates:[0,0]},'商業'),
  f(2,{type:'Point',coordinates:[0,100*d]},'公車站'),
  f(3,{type:'Point',coordinates:[180*d,0]},'捷運站')
 ]};
 const result=analyzeQuant({current,input,widths:[100,300,500]});
 assert.equal(result.regions.site,null);
 assert.equal(result.comparisons[0].band.points.count,2);
 assert.equal(result.comparisons[1].band.points.count,1);
 assert.equal(result.comparisons[2].total.points,null);
 assert.equal(result.atOrigin,1);
 assert.equal(result.sectors[0].points.count,1);
 assert.equal(result.sectors[2].points.count,1);
 assert.equal(result.nearest[0].state,'observed');
 assert.equal(result.nearest.find(r=>r.category==='公園').state,'unknown');
});

