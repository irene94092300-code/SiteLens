import { metric,projectArea } from './quant-geometry.js';
import { heightBands,heightStats,heightReading,sceneHeight,solarPosition,shadowVector,shadowFootprint,geographicShadows,assumptionMeters } from './environment.js';
import { downloadExport } from './exports.js';

export function connectEnvironment({map,current,buildings}) {
  const $=id=>document.getElementById(id), value=id=>$(id).value, checked=id=>$(id).checked;
  const host=$('env-canvas'), frame=$('map').parentElement;
  const palette={};
  let view,opening=false,request=0,queued=0,statistics,sun,details;
  const assumedMeters=()=>assumptionMeters(value('env-assumption-mode'),value('env-assumed'),value('env-demo-levels'),value('env-demo-floor'));
  $('env-date').value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  for(const band of heightBands){
    const label=document.createElement('label'), color=document.createElement('input');
    label.textContent=band.label;
    color.type='color';color.value=band.color;color.setAttribute('aria-label',band.label+'顏色');
    palette[band.key]=color;
    color.oninput=()=>update(true);
    label.append(color);$('env-colors').append(label);
  }
  function colors(){return Object.fromEntries(heightBands.map(b=>[b.key,palette[b.key].value]));}
  function style(feature,effective) {
    if(!checked('env-height')||checked('be-figure'))return null;
    const record={properties:{...feature.properties,manualHeight:effective?.manual,estimatedHeight:effective?.estimate}};
    return {fillColor:palette[heightReading(record).band].value,fillOpacity:Number(value('env-opacity'))/100};
  }
  function renderStats(data) {
    statistics=heightStats(data);
    const fmt=(v)=>v==null?'無法計算':`${v.toFixed(1)} m`;
    $('env-stats').textContent=`有效 ${statistics.valid}／${statistics.total} 棟 · 原始 ${statistics.original} · 人工 ${statistics.manual} · 樓層推估 ${statistics.estimated} · 未知 ${statistics.unknown}。平均 ${fmt(statistics.average)}，最高 ${fmt(statistics.max)}（合計三種有效來源）。`;
    const max=Math.max(1,...Object.values(statistics.bands));
    const rows=heightBands.map(b=>{
      const row=document.createElement('div'), swatch=document.createElement('i');
      row.className='env-band';
      swatch.style.background=palette[b.key].value;
      swatch.style.width=`${statistics.bands[b.key]/max*100}%`;
      row.append(`${b.label} · ${statistics.bands[b.key]} 棟`,swatch);
      return row;
    });
    $('env-bars').replaceChildren(...rows);
  }
  function prepare() {
    const {site,design}=current(), projection=metric(site);
    const data=buildings(), context=map.environmentContext();
    const assume=checked('env-assume'), input=assumedMeters();
    const zone=value('env-zone');
    sun=solarPosition({lat:site.lat,lng:site.lng,date:value('env-date'),time:value('env-time'),offset:zone===''?NaN:Number(zone)});
    const sectors=['北','東北','東','東南','南','西南','西','西北'];
    $('env-sun').textContent=sun?`太陽方位 ${sun.azimuth==null?'天頂方向不適用':sun.azimuth.toFixed(1)+'° '+sectors[Math.round(sun.azimuth/45)%8]} · 高度角 ${sun.altitude.toFixed(1)}° · ${sun.above?'在地平線上':'在地平線下'}`:'請輸入有效日期、時間及 UTC 時差。';
    const ink=colors(), shadowShapes=[], solids=[], green=[], roads=[];
    const designShapes=projectArea(design?.geometry,projection);
    let assumed=0,clipped=0,skipped=0;
    const needsModel=Boolean(view), needsShadow=checked('env-shadow')&&sun?.above;
    if(needsModel||needsShadow) for(const f of data){
      try{
        const geometry=projectArea(f.geometry,projection);
        if(!geometry.length||geometry.some(poly=>poly.some(r=>r.length<4||r.some(p=>p.some(x=>!Number.isFinite(x)))))){skipped++;continue;}
        const use=sceneHeight(f,assume,input);
        if(use.source==='假設示意')assumed++;
        const height=use.meters??0;
        if(needsModel)solids.push({geometry,height,color:value('env-style')==='height'?ink[use.band]:height?'#f8f6ef':ink.unknown,elevation:.06});
        if(needsShadow&&height){
          const vector=shadowVector(sun,height);
          if(vector){shadowShapes.push(shadowFootprint(geometry,vector));if(vector.clipped)clipped++;}
        }
      }catch{skipped++;}
    }
    if(!needsModel&&!needsShadow&&assume&&input!=null)assumed=statistics.unknown;
    if(needsModel){
      for(const f of context.green){const geometry=projectArea(f.geometry,projection);if(geometry.length)green.push({geometry,color:'#b8c3af',height:0,elevation:.005});}
      for(const f of context.roads){const g=f.geometry;for(const line of g.type==='MultiLineString'?g.coordinates:[g.coordinates])roads.push(line.map(projection.to));}
    }
    const horizontal=sun?Math.hypot(sun.east,sun.north):0;
    const direction=checked('env-direction')&&sun?.above&&sun.azimuth!=null&&horizontal>0
      ? [[0,0],[sun.east*85/horizontal,sun.north*85/horizontal]] : [];
    map.showSun(geographicShadows(shadowShapes,projection),direction.map(p=>projection.from(p).reverse()));
    const bounds={minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity};
    for(const [x,y] of [...designShapes,...solids.flatMap(s=>s.geometry)].flat(2)){
      bounds.minX=Math.min(bounds.minX,x);bounds.minY=Math.min(bounds.minY,y);
      bounds.maxX=Math.max(bounds.maxX,x);bounds.maxY=Math.max(bounds.maxY,y);
    }
    if(!Number.isFinite(bounds.minX))Object.assign(bounds,{minX:-50,minY:-50,maxX:50,maxY:50});
    details={assumed,clipped,skipped,total:data.length};
    return {buildings:solids,site:designShapes,roads,green,bounds,sun,direction,
      shadows:shadowShapes.map(geometry=>({geometry,height:0,color:'#9b9a9b',elevation:.036}))};
  }
  function refresh(reset=false) {
    queued=0;
    const data=buildings();
    renderStats(data);
    const model=prepare();
    if(view)details.skipped+=view.setData(model,reset);
    const meters=assumedMeters();
    const active=checked('env-assume')&&meters!=null;
    const dataScope=map.environmentContext().coverage?.query;
    const now=current();
    const previous=dataScope&&(Math.abs(dataScope.lat-now.site.lat)>1e-6 || Math.abs(dataScope.lng-now.site.lng)>1e-6 || dataScope.radius!==now.radius);
    $('env-coverage').textContent=previous
      ? `目前仍顯示前一份建築資料（${dataScope.name??'先前基地'}，${dataScope.radius} m）。如需新基地資料，請重新開始分析。`:'';
    $('env-assumption-status').textContent=`目前未知高度 ${statistics.unknown} 棟。示意${active?`已啟用：${meters} m，套用至 ${statistics.unknown} 棟`:checked('env-assume')?'已勾選，請填入有效示意值':'已關閉'}。`;
    $('env-ready').textContent=!statistics.total?'請先取得基地周邊建築資料。':
      !statistics.valid&&!active?'目前建築高度資料不足，請補充高度或啟用示意高度。':
      `模擬高度：有效 ${statistics.valid} 棟、示意 ${active?statistics.unknown:0} 棟。${view?'目前顯示 3D。':'目前顯示 2D，可直接查看平面陰影或切換至 3D。'}`;
    $('env-detail').textContent=[
      details.assumed ? `部分建築使用假設高度，僅供量體與陰影示意。共 ${details.assumed} 棟。` : '',
      checked('env-assume')&&meters==null?'請輸入有效的正值，示意總高度不得超過 1,000 m。':'',
      details.clipped?`${details.clipped} 棟陰影超過 350 m，已截短。`:'',
      checked('env-shadow')&&sun?.above&&!model.shadows.length?'目前無可繪製陰影的有效高度。':'',
      details.skipped?`略過 ${details.skipped} 筆無法可靠呈現的輪廓或投影。`:'',
      details.total>400?'目前場景超過 400 棟，操作若變慢可先縮小查詢範圍。':''
    ].filter(Boolean).join(' ');
  }
  function update(repaint=false) {
    if(repaint)map.refreshBuildings();
    if(!queued)queued=requestAnimationFrame(()=>refresh());
  }
  function close() {
    request++;opening=false;
    view?.close();view=undefined;
    host.hidden=true;frame.hidden=false;$('env-open').textContent='切換至 3D';
    $('env-cameras').hidden=true;
    $('env-view-status').textContent='目前顯示 2D 地圖。';
    requestAnimationFrame(()=>map.leaflet.invalidateSize());
    update();
  }
  $('env-open').onclick=async()=>{
    if(view||opening){close();return;}
    const id=++request;opening=true;$('env-open').textContent='取消載入 3D';$('env-view-status').textContent='正在載入本機 3D 模組…';
    try {
      const {createMassing}=await import('./massing.js');
      if(request!==id)return;
      host.hidden=false;frame.hidden=true;
      view=createMassing(host,()=>{close();$('env-view-status').textContent='WebGL 已中斷，已返回 2D。';});
      opening=false;$('env-open').textContent='回到 2D';$('env-cameras').hidden=false;
      $('env-view-status').textContent='拖曳旋轉 · 按住 Shift 拖曳平移 · 滾輪縮放 · 俯視為北向上';
      refresh(true);
    } catch {
      if(id!==request)return;
      close();$('env-view-status').textContent='3D 模組或 WebGL 無法使用，已返回 2D。高度與 2D 陰影仍可操作。';
    }
  };
  $('env-reset-view').onclick=()=>view?.reset();
  $('env-top-view').onclick=()=>view?.reset(true);
  $('env-height').onchange=()=>{
    if(checked('env-height')&&checked('be-figure')){
      $('be-figure').checked=false;$('be-figure').dispatchEvent(new Event('input'));
    }
    if(!checked('be-mode'))$('be-map-mode').textContent=checked('env-height')?'建築高度':checked('be-figure')?'建築虛實':'都市機能';
    update(true);
  };
  $('be-figure').addEventListener('input',()=>{
    if(checked('be-figure')&&checked('env-height')){$('env-height').checked=false;update(true);}
  });
  $('env-opacity').oninput=()=>update(true);
  $('env-reset-colors').onclick=()=>{
    for(const band of heightBands)palette[band.key].value=band.color;
    $('env-opacity').value='78';update(true);
  };
  for(const id of ['env-date','env-zone','env-assume','env-assumed','env-demo-levels','env-demo-floor','env-style','env-direction','env-shadow']) $(id).oninput=()=>update();
  function assumptionMode(){
    const byLevels=value('env-assumption-mode')==='levels';
    $('env-assumed-direct').hidden=byLevels;
    $('env-assumed-levels').hidden=!byLevels;
    update();
  }
  $('env-assumption-mode').onchange=assumptionMode;
  $('env-clear-assumption').onclick=()=>{
    $('env-assume').checked=false;
    $('env-assumption-mode').value='direct';
    for(const id of ['env-assumed','env-demo-levels','env-demo-floor'])$(id).value='';
    assumptionMode();
  };
  for(const [id,time] of [['env-morning','09:00'],['env-noon','12:00'],['env-afternoon','15:00']]) $(id).onclick=()=>{
    $('env-time').value=time;minutes();update();
  };
  function minutes(){const [h,m]=value('env-time').split(':').map(Number);if(Number.isFinite(h+m))$('env-slider').value=String(h*60+m);}
  $('env-time').oninput=()=>{minutes();update();};
  $('env-slider').oninput=()=>{
    const m=Number(value('env-slider'));
    $('env-time').value=`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
    update();
  };
  for(const [id,day] of [['env-spring','03-20'],['env-summer','06-21'],['env-winter','12-21']]) $(id).onclick=()=>{
    $('env-date').value=`${value('env-date').slice(0,4)||'2026'}-${day}`;update();
  };
  $('env-save').onclick=()=>downloadExport({name:'sitelens-environment.json',mime:'application/json',
    text:JSON.stringify({site:current().site,statistics,colors:colors(),opacity:Number(value('env-opacity'))/100,date:value('env-date'),
      time:value('env-time'),utcOffset:value('env-zone'),sun,assumedHeight:checked('env-assume')?assumedMeters():null,
      style:value('env-style'),view:view?.view()??null,details,limitations:'平地、垂直量體、350 公尺影長上限。假設高度僅用於展示。'},null,2)});
  minutes();update();
  return {update,style, colors,
    output(){
      if(queued){cancelAnimationFrame(queued);refresh();}
      return {statistics,sun,details,date:value('env-date'),time:value('env-time'),zone:value('env-zone'),
        shadow:checked('env-shadow'),active:Boolean(view),capture:()=>view?.capture()};
    }
  };
}

