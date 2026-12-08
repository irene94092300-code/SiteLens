import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardSvg, singleSvg, scaleLength, viewOf } from '../src/board-render.js';
import { circleGeometry } from '../src/site-scope.js';
import { statisticSheets, statsSections } from '../src/board-stats.js';
import { workbook } from '../src/workbook.js';

const site={name:'基地 <甲> & 乙',lat:24,lng:120};
const ring=[[120,24],[120.00015,24],[120.00015,24.00015],[120,24.00015],[120,24]];
const hole=[[120.00003,24.00003],[120.0001,24.00003],[120.0001,24.0001],[120.00003,24.0001],[120.00003,24.00003]];
const geometry={type:'MultiPolygon',coordinates:[[ring,hole],[ring.map(([x,y])=>[x-.00025,y])]]};
const models=()=>({site,range:circleGeometry({...site,radius:100}),scope:'中心圓 100 m',source:'© OpenStreetMap contributors · 2026-12-07',
  limitations:'示意高度只用於模擬。', maps:{buildings:[{group:'buildings',geometry,label:'住宅',style:{fillColor:'#abc123',fillOpacity:.56}}]},
  result:{sectors:[],comparisons:[],nearest:[],analysisScope:{radius:100},
    dataQuality:{buildings:{unknownUse:{},unknownHeight:{}},green:{unknownAccess:{}}},
    regions:{full:{m2:1000,buildings:{objectCount:3,m2:420,coverage:.42,table:[{name:'住宅',count:3,countShare:1,m2:420,regionShare:.42}]}}}}});

test('純 SVG 保留多面和孔洞，完整 SVG 增加配色圖例、北向、依圖幅計算的比例尺及來源',()=>{
  const model=models(), pristine=JSON.stringify(model);
  const pure=singleSvg(model,'buildings',{complete:false,transparent:true});
  assert.match(pure,/<g id="buildings"><path d="M[^"]+ZM[^"]+ZM[^"]+Z"/);
  assert.match(pure,/fill="#abc123" fill-opacity="0.56" fill-rule="evenodd"/);
  assert.doesNotMatch(pure,/<image|id="legend"/);
  assert.doesNotMatch(pure,/<rect x="0" y="0"/);
  const full=singleSvg(model,'buildings');
  assert.match(full,/id="legend".*#abc123.*住宅/);
  assert.match(full,/&lt;甲&gt; &amp;/);
  assert.match(full,/OpenStreetMap/);
  assert.match(full,/id="north"/);
  const meters=Number(full.match(/data-meters="(\d+)"/)[1]);
  model.range=circleGeometry({...site,radius:1000});
  const wide=Number(singleSvg(model,'buildings').match(/data-meters="(\d+)"/)[1]);
  assert(wide>meters);
  model.range=circleGeometry({...site,radius:100});
  assert.equal(JSON.stringify(model),pristine);
  assert.equal(scaleLength(28),20);
  assert(viewOf({lat:0,lng:179.9999},[circleGeometry({lat:0,lng:179.9999,radius:100})],200,200).scale>.99);
});

test('A3 實體方向、勾選圖面、定量值與資料限制',()=>{
  const model=models(), sections=statsSections(model,['buildings'],'full');
  for(const portrait of [true,false]){
    const image=boardSvg(model,{portrait,keys:['buildings'],sections});
    assert(image.includes(portrait?'width="297mm" height="420mm"':'width="420mm" height="297mm"'));
    assert.match(image,/id="panel-buildings"/);
    assert.doesNotMatch(image,/id="panel-roads"/);
    assert.match(image,/42%/);
    assert.match(image,/示意高度只用於模擬/);
  }
  assert.throws(()=>boardSvg(model,{keys:Array(7).fill('buildings'),sections}),/最多/);
});

test('工作簿為 ZIP OOXML，含 10 份工作表、百分比數值、純文字及缺失值',async()=>{
  const model=models();model.site={...model.site,name:'=1+1'};
  const tables=statisticSheets(model);
  const data=Buffer.from(await workbook(tables).arrayBuffer());
  assert.equal(data.readUInt32LE(0),0x04034b50);
  const end=data.length-22;
  assert.equal(data.readUInt32LE(end),0x06054b50);
  assert.equal(data.readUInt16LE(end+10),15);
  const files={};let offset=0;
  while(data.readUInt32LE(offset)===0x04034b50) {
    const size=data.readUInt32LE(offset+18),nameLength=data.readUInt16LE(offset+26),start=offset+30;
    files[data.toString('utf8',start,start+nameLength)]=data.toString('utf8',start+nameLength,start+nameLength+size);
    offset=start+nameLength+size;
  }
  assert.equal(Object.keys(files).filter(name=>/^xl\/worksheets/.test(name)).length,10);
  assert.match(files['xl/worksheets/sheet1.xml'],/t="inlineStr"><is><t xml:space="preserve">=1\+1/);
  assert.match(files['xl/worksheets/sheet1.xml'],/<c r="C7" s="2"><v>0\.42<\/v><\/c>/);
  assert.doesNotMatch(files['xl/worksheets/sheet1.xml'],/<f>|r="D7"/);
  assert.match(files['xl/worksheets/sheet10.xml'],/示意高度/);
});
