import { synthesize } from './quant-summary.js';
import { csv,downloadExport } from './exports.js';

const names={full:'完整分析範圍',site:'設計基地內部',around:'周邊環境'};
const states={ready:'已涵蓋',partial:'來源部分成功',absent:'尚未取得',insufficient:'來源涵蓋不足',failed:'查詢失敗'};
const metrics={
  facilities:{name:'設施筆數',value:r=>r.points?.count},
  building:{name:'建築覆蓋率 %',value:r=>r.buildings==null?null:r.buildings.coverage*100},
  green:{name:'綠地覆蓋率 %',value:r=>r.green?.coverage==null?null:r.green.coverage*100},
  roads:{name:'道路密度 km/km²',value:r=>r.roads?.density},
  commercial:{name:'商業設施筆數',value:r=>r.points?(r.points.table.find(row=>row.name==='商業')?.count??0):null},
  residential:{name:'住宅占地 m²',value:r=>r.buildings?(r.buildings.table.find(row=>row.name==='住宅')?.m2??0):null},
  schools:{name:'教育設施筆數',value:r=>r.points?(r.points.table.find(row=>row.name==='教育')?.count??0):null}
};
const n=(value)=>value==null?'—':Number(value.toFixed(2)).toLocaleString('zh-TW');
const pct=(value)=>value==null?'—':`${n(value*100)}%`;
const row=(label,value)=>[label,value];
const metricRows=(r)=>[
 row('統計區域面積（m²）',n(r.m2)),row('建築物件數',n(r.buildings?.objectCount)),
 row('已辨識建築聯集（m²）',n(r.buildings?.m2)),row('依目前資料的建築覆蓋率',pct(r.buildings?.coverage)),
 row('未被已知建築輪廓覆蓋（m²）',n(r.buildings?.unmappedM2)),
 row('有效綠地、開放空間及水域聯集（m²）',n(r.green?.m2)),row('道路中心線長度（m）',n(r.roads?.meters)),
 row('道路網密度（km/km²）',n(r.roads?.density)),row('設施點位筆數',n(r.points?.count))
];
const el=(tag,text)=>{const node=document.createElement(tag);if(text!=null)node.textContent=text;return node;};
function table(root,heads,rows) {
  const wrap=el('div');wrap.className='table-scroll';
  const result=el('table'), tr=el('tr');
  tr.append(...heads.map(value=>el('th',value)));
  const header=el('thead');header.append(tr);
  const body=el('tbody');
  for(const values of rows){
    const r=el('tr');
    for(const value of values){const td=el('td');if(value instanceof Node)td.append(value);else td.textContent=value??'—';r.append(td);}
    body.append(r);
  }
  result.append(header,body);wrap.append(result);root.append(wrap);
}
function action(label,fn) {const node=el('button',label);node.type='button';node.onclick=fn;return node;}
function bars(root,rows,title,highlight) {
  root.append(el('h3',title));
  const max=Math.max(0,...rows.map(r=>r.value??0));
  for(const r of rows){
    const line=el('div');line.className='quant-bar-row';
    line.append(r.geometry?action(r.name,()=>highlight(r.geometry)):el('span',r.name));
    const track=el('span');track.className='quant-track';
    const ink=el('i');ink.style.width=`${max&&r.value!=null?r.value/max*100:0}%`;ink.style.background=r.color??'#81908a';
    track.append(ink);line.append(track,el('strong',r.value==null?'未取得／不適用':n(r.value)));root.append(line);
  }
}
function donut(root,rows,title) {
  const sum=rows.reduce((total,r)=>total+(r.value??0),0);
  if(!sum)return;
  root.append(el('h3',title));
  const figure=el('div');figure.className='quant-donut';figure.setAttribute('role','img');figure.setAttribute('aria-label',title);
  let offset=0;
  figure.style.background=`conic-gradient(${rows.filter(r=>r.value>0).map(r=>{
    const start=offset;offset+=r.value/sum*100;
    return `${r.color??'#81908a'} ${start}% ${offset}%`;
  }).join(',')})`;
  root.append(figure);
}
function rose(root,rows,highlight) {
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 180 180');
  svg.classList.add('quant-rose');svg.setAttribute('aria-label','八方位同尺度玫瑰圖');
  const limit=Math.max(0,...rows.map(r=>r.value??0));
  const at=(distance,angle)=>[90+distance*Math.sin(angle),90-distance*Math.cos(angle)];
  rows.forEach((r,i)=>{
    const angle=i*Math.PI/4, outer=limit&&r.value!=null?r.value/limit*63:0;
    const path=document.createElementNS(ns,'path');
    const a=at(outer,angle-.36),b=at(outer,angle+.36);
    path.setAttribute('d',`M90,90 L${a.join(',')} A${outer},${outer} 0 0,1 ${b.join(',')}Z`);
    path.setAttribute('fill',r.value==null?'#dad9d4':'#829bae');path.setAttribute('stroke','#fff');
    path.addEventListener('click',()=>highlight(r.geometry));svg.append(path);
    const text=document.createElementNS(ns,'text'),pos=at(78,angle);
    text.setAttribute('x',pos[0]);text.setAttribute('y',pos[1]);text.setAttribute('text-anchor','middle');
    text.textContent=r.name;text.addEventListener('click',()=>highlight(r.geometry));svg.append(text);
  });
  root.append(svg);
}
function flatten(obj,prefix='') {
  return Object.entries(obj??{}).flatMap(([key,value])=>{
    if(['geometry','conflictGeometry','feature','footprints','table'].includes(key))return [];
    const path=prefix?`${prefix}.${key}`:key;
    return value!==null&&typeof value==='object'&&!Array.isArray(value)?flatten(value,path):[[path,Array.isArray(value)?JSON.stringify(value):value]];
  });
}

export function connectQuant({ getContext, getPalette, highlight, highlightBuilding }) {
  const byId=(id)=>document.getElementById(id);
  const val=(id)=>byId(id).value;
  let input,worker,result,timer;
  const panel=byId('quant-content'), status=byId('quant-status');
  const highlightRegion=(geometry)=>highlight({type:'Feature',geometry,properties:{}},false);
  let failureContext;
  function cancel() {
    clearTimeout(timer);
    worker?.terminate();worker=undefined;
    byId('quant-cancel').disabled=true;
  }
  function update() {
    cancel();
    status.textContent=result?'正在更新。下方暫留上一份統計，匯出暫停。':'準備統計…';
    byId('quant-export').disabled=true;
    byId('quant-cancel').disabled=false;
    timer=setTimeout(()=>{
      const {current,design,buildings}=getContext();
      const request={current,design,input:input?{...input,buildings}:failureContext?{coverage:{failures:failureContext}}:undefined,distanceBasis:val('quant-distance')};
      const running=new Worker(new URL('./quant-worker.js',import.meta.url),{type:'module'});
      worker=running;
      const failed=(error)=>{
        if(worker!==running)return;
        cancel();status.textContent=`統計未完成。${error}${result?' 下方保留上次結果。':''}`;
      };
      running.onerror=(error)=>failed(error.message);
      running.onmessage=({data})=>{
        if(worker!==running)return;
        if(data.error){failed(data.error);return;}
        result=data.result;
        result.calculationMetadata.elapsedMs=Math.round(data.elapsed);
        cancel();byId('quant-export').disabled=false;
        directionOverlay();
        status.textContent=`已更新 · 本機計算 ${Math.round(data.elapsed)} ms。`;
        render();
      };
      running.postMessage(request);
    },100);
  }

  function render() {
    if(!result)return;
    const key=val('quant-region'), section=val('quant-section');
    const r=result.regions[key];
    byId('quant-distance').querySelector('[value=site]').disabled=!result.site;
    for(const scope of ['site','around']) byId('quant-region').querySelector(`[value=${scope}]`).disabled=!result.site;
    panel.replaceChildren();
    for(const warning of result.warnings) panel.append(el('p',warning));
    if(!r){panel.append(el('p','尚未建立基地，請選完整分析範圍。'));return;}
    if(Object.values(r.status).some(s=>s.state!=='ready')) panel.append(el('p','部分資料類型未取得、未涵蓋或僅部分成功。— 表示無可用數值或不適用。'));
    if(section==='overview'){
      table(panel,['指標','結果'],metricRows(r));
      table(panel,['來源','範圍狀態'],Object.entries(r.status).map(([k,s])=>[k,states[s.state]]));
      bars(panel,['site','around','full'].map(k=>({name:names[k],value:result.regions[k]?.buildings?.coverage==null?null:result.regions[k].buildings.coverage*100,geometry:result.regions[k]?.geometry})),
        '建築覆蓋率比較（%）',highlightRegion);
      panel.append(el('p','未被已知輪廓覆蓋的區域用途仍待查證。'));
    }else if(section==='buildings'){
      if(!r.buildings){panel.append(el('p','建築資料未涵蓋此區或目前未取得。'));return;}
      const colors=getPalette();
      const toBar=(field)=>r.buildings.table.map(x=>({name:x.name,value:x[field],color:colors[x.name]??'#ad7770'}));
      donut(panel,toBar('count'),'建築物件數圓環圖');
      donut(panel,toBar('m2'),'互斥占地面積圓環圖（含分類衝突）');
      donut(panel,[{value:r.buildings.objectCount-r.buildings.unknownCount,color:'#829bae'},{value:r.buildings.unknownCount,color:'#c5c5bf'}],
        `已知 ${r.buildings.objectCount-r.buildings.unknownCount} 筆／未知 ${r.buildings.unknownCount} 筆`);
      bars(panel,toBar('m2'),'各類占地（m²）',highlightRegion);
      table(panel,['機能','物件數','物件占比','占地 m²','占建築','占區域'],r.buildings.table.map(x=>[
        action(x.name,()=>x.name==='分類衝突'?highlightRegion(r.buildings.conflictGeometry):highlightBuilding(x.name,r.geometry)),n(x.count),pct(x.countShare),n(x.m2),pct(x.buildingShare),pct(x.regionShare)]));
      panel.append(el('p',`人工補充 ${r.buildings.editedCount} 筆，分類衝突 ${n(r.buildings.conflictM2)} m²。計數口徑為相交 OSM 建築物件，與現地獨立棟數可能有差異。`));
    }else if(section==='roads'){
      if(r.roads){
        table(panel,['道路層級','線物件','m','長度占比'],r.roads.table.map(x=>[x.name,x.objects,n(x.meters),pct(x.share)]));
        table(panel,['密度','km/km²'],[['全路網',n(r.roads.density)],['已辨識車行',n(r.roads.vehicleDensity)],['已辨識人行',n(r.roads.pedestrianDensity)]]);
      }else panel.append(el('p','道路來源未取得或涵蓋不足。'));
      if(r.points)table(panel,['設施／交通','數量','占比'],r.points.table.map(x=>[x.name,x.count,pct(x.share)]));
      panel.append(el('p','雙向分離道路沿 OSM 實際線物件計長；密度描述道路中心線，不推估流量。'));
    }else if(section==='green'){
      if(!r.green){panel.append(el('p','綠地來源未取得或涵蓋不足。'));return;}
      const labels={vegetation:'自然植被',parks:'公園及綠地',public:'有公眾使用標記',water:'水域',restricted:'私人或受限',unknown:'使用權限未知'};
      table(panel,['獨立聯集指標','m²','占區域'],Object.entries(r.green.metrics).map(([k,x])=>[labels[k],n(x.m2),pct(x.share)]));
      table(panel,['分類','有效面物件數','分類聯集 m²'],r.green.table.map(x=>[x.name,x.objects,n(x.m2)]));
      table(panel,['地物','完整輪廓 m²','區域內 m²'],r.green.footprints.map(x=>[x.name??'未命名',n(x.fullM2),n(x.clippedM2)]));
      panel.append(el('p','各指標可能重疊，例如公園範圍與草地。點位與線性水域不列入面積。'));
    }else if(section==='distance'){
      panel.append(el('h3','完整分析範圍內最近設施'));
      table(panel,['類別','名稱或狀態','中心 m','基地 m','資料來源／時間'],result.nearest.map(x=>x.result?[
        x.category,action(x.result.name,()=>highlight(x.result.feature,true)),n(x.result.center),n(x.result.site),
        `${x.result.source??'未知'} · ${x.result.fetchedAt??'未知'}`]:[x.category,x.state==='not-found'?'目前已取得的分析資料中未發現此類設施。':'無法判定','—','—','—']));
      panel.append(el('p','兩欄皆為直線最短距離。需要更遠資料時，請設定更大範圍並手動開始分析。'));
      const field=val('quant-interval'),m=metrics[val('quant-metric')];
      const rows=result.comparisons.map(x=>({name:`${field==='band'?x.from:0}–${x.radius} m`,value:m.value(x[field]),geometry:x[field].geometry}));
      bars(panel,rows,m.name,highlightRegion);
      table(panel,['距離','有效面積 m²','建築物件','建築占地 m²','設施點','綠地聯集 m²','道路 m'],result.comparisons.map(x=>{
        const r=x[field];
        return [`${field==='band'?x.from:0}–${x.radius} m`,n(r.m2),n(r.buildings?.objectCount),n(r.buildings?.m2),n(r.points?.count),n(r.green?.m2),n(r.roads?.meters)];
      }));
    }else if(section==='direction'){
      const m=metrics[val('quant-metric')], rows=result.sectors.map(x=>({name:x.name,value:m.value(x),geometry:x.geometry}));
      panel.append(el('p',`完整分析範圍 · 方位基準（緯度／經度） ${result.reference[1].toFixed(6)}／${result.reference[0].toFixed(6)} · 基準點上設施 ${n(result.atOrigin)} 筆。`));
      rose(panel,rows,highlightRegion);
      bars(panel,rows,m.name,highlightRegion);
      table(panel,['方位','面積 m²','建築物件','建築占地 m²','覆蓋率','設施筆數','設施/km²','綠地 m²','道路 m','道路 km/km²'],
        result.sectors.map(x=>[x.name,n(x.m2),n(x.buildings?.objectCount),n(x.buildings?.m2),pct(x.buildings?.coverage),n(x.points?.count),n(x.points?.density),n(x.green?.m2),n(x.roads?.meters),n(x.roads?.density)]));
      panel.append(el('p','跨方位建築可分別列為相交物件，棟數不可直接相加。各方位分母以實際裁切面積為準。'));
    }else if(section==='quality'){
      const labels={knownUse:'機能已知',unknownUse:'未知機能',knownLevels:'樓層已知',unknownLevels:'樓層缺失',knownHeight:'有效高度已知',unknownHeight:'高度缺失',manualHeight:'人工高度',estimatedHeight:'推估高度',
        knownClass:'分類已知',unknownClass:'未分類',width:'寬度缺失',lanes:'車道數缺失',maxspeed:'速限缺失',areas:'有效面幾何',nonAreas:'只有點或線',
        knownAccess:'有通行標記',unknownAccess:'通行權限未知',missingName:'名稱缺失'};
      table(panel,['來源','欄位／幾何指標','筆數','分母','比例'],Object.entries(result.dataQuality).flatMap(([type,stats])=>
        Object.entries(stats).filter(([k])=>k in labels).map(([k,value])=>[type,labels[k],value.count,value.total,pct(value.ratio)])));
      table(panel,['資料','涵蓋狀態','來源時間'],Object.entries(r.status).map(([k,s])=>[k,states[s.state],s.meta?.fetched_at??'—']));
      table(panel,['來源','已排除物件','其中不支援或無效幾何','其中建築部件'],Object.entries(result.dataQuality)
        .map(([k,v])=>[k,v.excluded,v.invalidGeometry,v.excludedBuildingParts]));
      panel.append(el('p','分母為本次已取得且可解析的同類物件。屬性完整度與真實世界收錄程度分開解讀。'));
    }else if(section==='summary'){
      const value=summary();
      const text=el('pre',value);text.className='quant-summary';
      panel.append(text,action('複製摘要',async()=>{
        try{await navigator.clipboard.writeText(value);status.textContent='已複製摘要。';}
        catch{status.textContent='無法使用剪貼簿，請下載文字檔。';}
      }));
    }
  }

  const summary=()=>synthesize(result,val('quant-summary-kind'),val('quant-region'),byId('quant-design').checked,byId('quant-survey').checked);
  for(const id of ['quant-section','quant-region','quant-metric','quant-interval','quant-summary-kind','quant-design','quant-survey']) byId(id).onchange=render;
  byId('quant-distance').onchange=update;
  byId('quant-clear').onclick=()=>{byId('quant-directions').checked=false;highlight();};
  function directionOverlay(){const enabled=byId('quant-directions').checked;if(!result)return;
    highlight(enabled?{type:'FeatureCollection',features:[
      ...result.sectors.filter(s=>s.m2>0).map(s=>({type:'Feature',geometry:s.geometry,properties:{label:s.name}})),
      {type:'Feature',geometry:{type:'Point',coordinates:result.reference},properties:{label:'方位基準'}}
    ]}:null,false);}
  byId('quant-directions').onchange=directionOverlay;
  byId('quant-cancel').onclick=()=>{cancel();status.textContent='已停止本機計算，保留先前結果。';};
  byId('quant-export').onclick=()=>{
    if(!result)return;
    const kind=val('quant-export-kind'), key=val('quant-region'), region=result.regions[key], base='sitelens-space-'+kind;
    if(kind==='json'||kind==='text'){
      downloadExport({name:base+(kind==='json'?'.json':'.txt'),mime:kind==='json'?'application/json':'text/plain;charset=utf-8',
        text:kind==='json'?JSON.stringify({...result,generatedSummary:summary()},null,2):'\uFEFF'+summary()});return;
    }
    const meta={基地:result.analysisScope.name,範圍:names[key],模式:result.analysisScope.scope?'基地緩衝':'中心圓形',
      距離_m:result.analysisScope.radius,統計時間:result.generatedAt,資料來源:JSON.stringify(result.sourceMetadata?.sources??{}),
      限制:result.calculationMetadata.validity,資料狀態:JSON.stringify(region?.status??{})};
    const rows=[];
    const add=(label,obj)=>flatten(obj).forEach(([metric,value])=>rows.push({...meta,分組:label,指標:metric,數值:value??null,狀態:value==null?'未取得或不適用':'有效'}));
    if(kind==='totals')for(const [name,r] of Object.entries(result.regions)){if(r)add(names[name],r);}
    if(kind==='building-count')region?.buildings?.table.forEach(({name,count,countShare})=>add(name,{count,countShare}));
    if(kind==='building-area')region?.buildings?.table.forEach(({name,m2,buildingShare,regionShare})=>add(name,{m2,buildingShare,regionShare}));
    if(kind==='green'){add('綠地聯集',region?.green);region?.green?.table.forEach(({name,...x})=>add(name,x));}
    if(kind==='roads'){add('道路總計',region?.roads);region?.roads?.table.forEach(({name,...x})=>add(name,x));}
    if(kind==='nearest')result.nearest.forEach(({category,result:r,state})=>add(category,r??{state}));
    if(kind==='total'||kind==='band')result.comparisons.forEach(x=>{
      const label=`${kind==='band'?x.from:0}–${x.radius} m`, r=x[kind];
      add(label,r);
      for(const family of ['buildings','roads','green','points']) r[family]?.table.forEach(({name,...x})=>add(`${label}／${name}`,x));
    });
    if(kind==='directions')result.sectors.forEach(s=>{
      add(s.name,s);
      for(const family of ['buildings','points']) s[family]?.table.forEach(({name,...x})=>add(`${s.name}／${name}`,x));
    });
    if(kind==='quality')for(const [name,d] of Object.entries(result.dataQuality))add(name,d);
    if(!rows.length)add(names[key],{數值:null});
    downloadExport({name:base+'.csv',mime:'text/csv;charset=utf-8',text:csv(Object.keys(rows[0]),rows)});
  };
  return {
    update,render,
    output:()=>byId('quant-export').disabled?null:result,
    setData(data){input=data;failureContext=undefined;update();},
    setFailure(failures){failureContext=failures;if(input)input={...input,coverage:{...input.coverage,failures}};update();}
  };
}

