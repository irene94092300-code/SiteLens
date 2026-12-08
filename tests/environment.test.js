import {test} from 'node:test';
import assert from 'node:assert/strict';
import {heightBand,heightStats,sceneHeight,heightReading,solarPosition,shadowVector,shadowFootprint,assumptionMeters} from '../src/environment.js';
import { effectiveBuilding, buildingIdentity } from '../src/building-edits.js';
import { recordedBuilding } from '../src/height-data.js';
import {area,contains,metric} from '../src/quant-geometry.js';

const feature=(properties)=>({properties});
test('高度別名、英呎英吋、小數與無效值，屋頂與部件資料不當整棟高度',()=>{
 assert.equal(heightReading(feature({tags:{'building:height':"30' 6\""}})).meters,9.2964);
 assert.equal(heightReading(feature({tags:{height:'12,5 m'}})).meters,12.5);
 assert.equal(heightReading(feature({tags:{height:'-4', 'building:height':'14 meters'}})).meters,14);
 assert.equal(heightReading(feature({tags:{height:'3-5', 'roof:height':'4', min_height:'2'}})).meters,null);
 assert.equal(heightReading(feature({height:'10',tags:{'building:part':'yes'}})).meters,null);
 assert.equal(recordedBuilding({tags:{'building:part':'yes','building:levels':'3'}}).levels,null);
});
test('已知樓層可以人工推估，來源與原始資料分離，不跨 OSM 建築套用',()=>{
 const f={id:'way/1',properties:{osm_type:'way',osm_id:1,tags:{'building:levels':'3'}}};
 const ident=buildingIdentity(f);
 const edits=new Map([[ident.key,{geometry:ident.geometry,heightMode:'estimate',floorHeight:3.2}]]);
 const result=effectiveBuilding(f,edits,{category:'住宅'});
 assert.equal(result.estimate,9.6);
 assert.equal(result.heightMode,'推估');
 assert.equal(f.properties.height,undefined);
 assert.equal(effectiveBuilding({...f,properties:{...f.properties,osm_id:2}},edits,{category:'住宅'}).height,null);
});
test('示意設定可直接填入或以樓層計算，只供缺高度建築使用',()=>{
 assert.equal(assumptionMeters('levels','',3,3.2),9.6);
 assert.equal(assumptionMeters('levels','',3.5,3.2),null);
 assert.equal(assumptionMeters('levels','',0,3.2),null);
 assert.equal(assumptionMeters('direct',12,'',''),12);
 assert.equal(sceneHeight(feature({height:8}),true,9.6).meters,8);
});
test('高度分級邊界、來源、未知及示意值不寫回',()=>{
 assert.deepEqual([null,0,5.9,6,12,24,36,1001].map(x=>heightBand(x).key),['unknown','unknown','low','mid','twelve','twentyfour','high','unknown']);
 const manual=feature({height:'12 m',manualHeight:15});
 const estimated=feature({height:'12 m',estimatedHeight:16});
 const unknown=feature({height:-1});
 assert.equal(heightReading(manual).source,'人工調查');
 assert.equal(heightReading(estimated).source,'推估');
 assert.equal(heightReading(feature({height:'30 ft'})).meters,9.144);
 assert.equal(sceneHeight(unknown,false,9).meters,null);
 assert.equal(sceneHeight(unknown,true,9).source,'假設示意');
 assert.equal(unknown.properties.height,-1);
 assert.equal(heightStats([unknown]).average,null);
 assert.equal(heightStats([manual,estimated,unknown]).valid,2);
});
test('臺中冬至固定時刻太陽上午偏東、下午偏西，午夜在地平線下',()=>{
 const location={lat:24.1794,lng:120.6461,date:'2026-12-21',offset:8};
 const morning=solarPosition({...location,time:'09:00'}),noon=solarPosition({...location,time:'12:00'}),
 afternoon=solarPosition({...location,time:'15:00'}),midnight=solarPosition({...location,time:'00:00'});
 assert.ok(morning.azimuth>90&&morning.azimuth<180);
 assert.ok(noon.azimuth>175&&noon.azimuth<185);
 assert.ok(noon.altitude>41&&noon.altitude<44);
 assert.ok(afternoon.azimuth>180&&afternoon.azimuth<270);
 assert.equal(midnight.above,false);
 assert.equal(shadowVector(midnight,10),null);
 assert.equal(solarPosition({...location,time:'12:00',date:'2026-02-30'}),null);
 assert.ok(Math.abs(solarPosition({...location,time:'04:00',offset:0}).altitude-noon.altitude)<.1);
});
test('向北方 45 度太陽的陰影向南，沿完整輪廓連續投影',()=>{
 const vector=shadowVector({above:true,east:0,north:Math.SQRT1_2,up:Math.SQRT1_2},10);
 assert.equal(vector.length,10);assert.equal(vector.north,-10);
 const projected=shadowFootprint([[[[0,0],[10,0],[10,10],[0,10],[0,0]]]],vector);
 assert.equal(area(projected),200);assert.ok(contains(projected,[5,-5]));
 assert.equal(shadowVector({above:true,east:1,north:0,up:.001},10).clipped,true);
 const base=metric({lat:24,lng:120});
 const [x,y]=base.to([120.001,24.001]);
 assert.ok(x>100&&x<103&&y>111&&y<112);
});

