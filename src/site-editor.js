import { edgeDistance, measureSite, siteCandidates, siteSvg, validateSite } from './site-geometry.js';
import { downloadExport } from './exports.js';

const store='sitelens.site.v1';
const fixed=(n)=>n.toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2});
const storageSettings=['site-visible','site-vertices','site-lengths','site-ink','site-fill','site-opacity','site-text','site-size','site-snap','site-snap-size','site-analysis','site-buffer-ink','site-buffer-opacity'];
export function connectSite({ wrapper, current, setCenter, notify, setDistance }) {
  const map=wrapper.leaflet, $=(id)=>document.getElementById(id);
  const on=(id,event,fn)=>$(id).addEventListener(event,fn);
  const group=L.layerGroup().addTo(map), drawLayer=L.layerGroup().addTo(map), labels=L.layerGroup().addTo(map);
  const bufferLayer=L.geoJSON(null,{interactive:false}).addTo(map);
  let site, previous, draft, mode='', measurement, choices=[];
  let snapGrid, hover, frame, loadMessage='', analysis, importVersion=0;
  const value=(id)=>$(id).value;
  const checked=(id)=>$(id).checked;
  const message=(text)=>{$('boundary-status').textContent=text;};

  try {
    const saved=JSON.parse(localStorage.getItem(store));
    if(saved) {
      if(saved.site) {validateSite(saved.site.geometry);site=saved.site;}
      for(const id of storageSettings) if(saved.settings?.[id]!==undefined) {
        if($(id).type==='checkbox') $(id).checked=Boolean(saved.settings[id]);
        else $(id).value=saved.settings[id];
      }
      if(saved.distance>0 && saved.distance<=100000) setDistance(saved.distance);
      if(Number.isFinite(saved.center?.lat)&&Number.isFinite(saved.center?.lng)&&Math.abs(saved.center.lat)<=85&&Math.abs(saved.center.lng)<=180)
        setCenter(saved.center);
    }
  } catch {loadMessage='本機基地資料無法讀取，已略過。';}

  function save() {
    const settings=Object.fromEntries(storageSettings.map(id=>[id,$(id).type==='checkbox'?checked(id):value(id)]));
    const {lat,lng,name,radius}=current();
    try {localStorage.setItem(store,JSON.stringify({site,settings,distance:radius,center:{lat,lng,name}}));}
    catch {message('瀏覽器無法保存基地，請下載 GeoJSON 備份。');}
  }

  function dim(text,point) {
    const span=document.createElement('span');
    span.className='site-dimension';
    span.style.color=value('site-text');
    span.style.fontSize=value('site-size')+'px';
    span.textContent=text;
    return L.marker(point,{interactive:false,keyboard:false,icon:L.divIcon({className:'site-dimension-icon',html:span,iconSize:[0,0]})});
  }
  const latlng=([lng,lat])=>L.latLng(lat,lng);
  const xy=(p)=>[p.lng,p.lat];
  const mid=(a,b)=>latlng([(a[0]+b[0])/2,(a[1]+b[1])/2]);
  function labelEdges(edges) {
    const used=new Set();
    for(const {a,b,from,meters} of edges) {
      const point=map.latLngToContainerPoint(latlng(a));
      if(checked('site-vertices')&&mode!=='edit') dim(from,latlng(a)).addTo(labels);
      if(!checked('site-lengths')||point.distanceTo(map.latLngToContainerPoint(latlng(b)))<35) continue;
      const middle=mid(a,b), pixel=map.latLngToContainerPoint(middle);
      const cell=`${Math.round(pixel.x/65)},${Math.round(pixel.y/20)}`;
      if(!used.has(cell)) {used.add(cell);dim(`${fixed(meters)} m`,middle).addTo(labels);}
    }
  }

  function measurePanel(m) {
    const dl=$('site-measures');
    if (!site && !m) {dl.textContent='尚未建立基地。';return;}
    dl.textContent=m ? `${site?.name ?? '草稿基地'} · ${fixed(m.area)} m²（${fixed(m.area/3.305785)} 坪） · 外周長 ${fixed(m.outer)} m · 孔洞 ${fixed(m.holes)} m · 全部邊界 ${fixed(m.total)} m · ${m.vertices} 個頂點\n基地內部代表點 ${m.representative[1].toFixed(6)}, ${m.representative[0].toFixed(6)}\n${site?.source ?? ''}${site ? ` · 建立 ${new Date(site.created).toLocaleString('zh-TW')} · 修改 ${new Date(site.updated).toLocaleString('zh-TW')}` : ''}` : '草稿未形成有效基地。';
    const rows=m?.edges.map(({from,to,meters,hole})=>{
      const li=document.createElement('li');li.textContent=`${from}－${to}：${fixed(meters)} m${hole?'（孔洞）':''}`;return li;
    })??[];
    $('site-edges').replaceChildren(...rows);
  }

  const geometry=()=>draft?.length>=3 ? {type:'Polygon',coordinates:[[...draft,draft[0]]]} : null;
  function render() {
    group.clearLayers();drawLayer.clearLayers();labels.clearLayers();hover=null;
    if(site && checked('site-visible') && !mode) {
      L.geoJSON(site.geometry,{interactive:false,style:{color:value('site-ink'),fillColor:value('site-fill'),fillOpacity:Number(value('site-opacity'))/100,weight:2}}).addTo(group);
      labelEdges(measurement.edges);
    }
    if(mode && draft.length) {
      const g=geometry();
      L.polyline(draft.map(latlng),{interactive:false,color:value('site-ink'),weight:2}).addTo(drawLayer);
      if(g) L.geoJSON(g,{interactive:false,style:{color:value('site-ink'),fillColor:value('site-fill'),fillOpacity:.15,dashArray:'3 5'}}).addTo(drawLayer);
      draft.forEach((point,i)=>{
        if(mode==='draw') {
          L.circleMarker(latlng(point),{radius:4,color:value('site-ink'),fillColor:'white',fillOpacity:1,interactive:false}).addTo(drawLayer);
          if(checked('site-vertices')) dim(String(i+1),latlng(point)).addTo(labels);
          return;
        }
        const marker=L.marker(latlng(point),{draggable:true,icon:L.divIcon({className:'site-handle',html:String(i+1),iconSize:[20,20]})}).addTo(drawLayer);
        marker.on('drag',()=>{
          const next=snapped(marker.getLatLng(),i);
          draft[i]=xy(next);
          updateMeasure();
          preview.setLatLngs([...draft,draft[0]].map(latlng));
          labels.clearLayers();
          try {labelEdges(measureSite(validateSite(geometry())).edges);} catch { /* invalid draft remains visible */ }
        }).on('dragend',()=>{snapGrid=null;render();});
        marker.on('contextmenu',()=>{if(draft.length<=3){message('基地至少需要三個頂點。');return;}draft.splice(i,1);render();});
        const insert=L.marker(mid(point,draft[(i+1)%draft.length]),{icon:L.divIcon({className:'site-handle site-insert',html:'+',iconSize:[17,17]})}).addTo(drawLayer);
        insert.on('click',(e)=>{L.DomEvent.stopPropagation(e);draft.splice(i+1,0,xy(insert.getLatLng()));render();});
      });
    }
    preview=L.polyline([],{interactive:false,color:'#ad7770',dashArray:'4 4',weight:2}).addTo(drawLayer);
    if(mode){
      const sequence=mode==='edit' ? [...draft,draft[0]] : draft;
      const steps=sequence.slice(1).map((b,i)=>({a:sequence[i],b,from:String(i+1),meters:edgeDistance(sequence[i],b)}));
      labelEdges(steps);
    }
    updateMeasure();
    for(const id of ['site-fit','site-center','site-clear','site-svg','site-svg-dims','site-export','site-copy']) $(id).disabled=!site||Boolean(mode);
    $('site-edit').disabled=!site||Boolean(mode)||site.geometry.type!=='Polygon'||site.geometry.coordinates.length!==1;
    $('site-finish').disabled=!mode;
    $('site-cancel').disabled=!mode;
    $('site-pop').disabled=mode!=='draw'||!draft?.length;
    $('site-undo').disabled=previous===undefined||Boolean(mode);
    $('site-draw').disabled=Boolean(mode);
    $('site-analysis').querySelector('[value=buffer]').disabled=!site;
    $('site-mode-text').textContent=mode==='draw'?'基地繪製中':mode==='edit'?'基地編輯中':'一般瀏覽';
    if(site && !mode) $('boundary-name').value=site.name;
  }

  function updateMeasure() {
    if(mode){
      try {measurePanel(measureSite(validateSite(geometry())));}
      catch {measurePanel(null);}
    } else measurePanel(measurement);
  }

  let preview;
  function createGrid() {
    const cells=new Map();
    const add=(p,index)=>{
      const point=map.latLngToContainerPoint(latlng(p));
      const width=map.getSize();
      if(point.x< -30||point.y< -30||point.x>width.x+30||point.y>width.y+30) return;
      const key=`${Math.floor(point.x/32)},${Math.floor(point.y/32)}`;
      if(!cells.has(key))cells.set(key,[]);
      cells.get(key).push({p,point,index});
    };
    function visit(coords) {
      if(Array.isArray(coords)&&typeof coords[0]==='number') add(coords,-1);
      else if(Array.isArray(coords)) coords.forEach(visit);
    }
    for(const f of wrapper.snapFeatures()) visit(f.geometry?.coordinates);
    if(site && mode!=='edit') visit(site.geometry.coordinates);
    draft?.forEach(add);
    return cells;
  }

  function snapped(input, skip=-2) {
    if(!checked('site-snap')) return input;
    const position=map.latLngToContainerPoint(input);
    if(!snapGrid) snapGrid=createGrid();
    const size=Number(value('site-snap-size'));
    let closest, distance=size;
    const x=Math.floor(position.x/32), y=Math.floor(position.y/32);
    for(let dx=-1;dx<=1;dx++) for(let dy=-1;dy<=1;dy++) {
      for(const candidate of snapGrid.get(`${x+dx},${y+dy}`)??[]) {
        if(candidate.index===skip) continue;
        const d=candidate.point.distanceTo(position);
        if(d<=distance){closest=candidate;distance=d;}
      }
    }
    return closest?latlng(closest.p):input;
  }
  function move(e) {
    if(!mode) return;
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{
      if(mode!=='draw'||!draft.length) return;
      const point=snapped(e.latlng.wrap());
      preview.setLatLngs([latlng(draft.at(-1)),point]);
      hover?.remove();
      hover=dim(`${fixed(edgeDistance(draft.at(-1),xy(point)))} m`,point).addTo(drawLayer);
      if(!point.equals(e.latlng)) hover.getElement()?.classList.add('site-snapped');
    });
  }
  map.on('mousemove',move);
  map.on('moveend zoomend',()=>{snapGrid=null;render();});
  function stop() {
    if(!mode)return;
    mode='';draft=undefined;snapGrid=null;
    wrapper.setSiteTool(undefined);
    map.doubleClickZoom.enable();
    render();
  }
  function begin(next) {
    if(mode) return;
    if(next==='draw'&&site&&!confirm('完成新輪廓後取代目前基地？')) return;
    if(checked('be-mode')) {
      $('be-mode').checked=false;$('be-mode').dispatchEvent(new Event('change'));
    }
    if($('pick').getAttribute('aria-pressed')==='true') $('pick').click();
    mode=next;draft=next==='edit'?structuredClone(site.geometry.coordinates[0].slice(0,-1)):[];
    map.doubleClickZoom.disable();
    wrapper.setSiteTool((p)=>{
      if(mode!=='draw') return;
      const next=xy(snapped(p));
      if(draft.length>=3&&map.latLngToContainerPoint(latlng(draft[0])).distanceTo(map.latLngToContainerPoint(p))<=Number(value('site-snap-size'))) {finish();return;}
      draft.push(next);snapGrid=null;render();
    });
    message(next==='draw'?'點選頂點後完成，可按 Esc 取消。':'拖曳圓點，點 ＋ 加點，右鍵刪點。確認後才儲存。');
    render();
  }
  function refreshAnalysis() {
    analysis=undefined;
    bufferLayer.clearLayers();
    if (!site) $('site-analysis').value='circle';
    wrapper.setStudyMode(value('site-analysis')==='buffer',value('site-buffer-ink'),Number(value('site-buffer-opacity'))/100);
    if(value('site-analysis')==='buffer'&&site) {
      try {
        analysis=wrapper.buildBuffer(site,current().radius);
        if(checked('show-circle')) bufferLayer.addData(analysis.geometry).setStyle({
          color:value('site-buffer-ink'),fillColor:value('site-buffer-ink'),fillOpacity:Number(value('site-buffer-opacity'))/100,dashArray:'6 5',weight:2,interactive:false
        });
        $('site-buffer-status').textContent=`緩衝 ${current().radius} m · 候選查詢半徑 ${Math.ceil(analysis.radius)} m。${analysis.radius>1000?'超出既有 1,000 m API 圓半徑上限，請減少緩衝距離。':''}`;
      } catch(e) {$('site-buffer-status').textContent=e.message;}
    } else $('site-buffer-status').textContent='以分析中心及半徑計算。';
  }

  function commit(newSite) {
    previous=site??null;site=newSite;
    measurement=site?measureSite(site.geometry):null;
    stop();render();refreshAnalysis();save();notify();
  }
  function finish() {
    try {
      const g=validateSite(geometry());
      const now=new Date().toISOString();
      commit({id:mode==='edit'?site.id:crypto.randomUUID(),name:value('boundary-name').trim()||'設計基地',geometry:g,
        source:mode==='edit'?site.source:'使用者繪製',created:mode==='edit'?site.created:now,updated:now,version:crypto.randomUUID()});
      message('已儲存基地。');
    } catch(e) {message(e.message);}
  }
  for(const [id,fn] of [
    ['site-draw',()=>begin('draw')],['site-edit',()=>begin('edit')],['site-finish',finish],
    ['site-cancel',()=>{stop();message('已取消，保留確認過的基地。');}],
    ['site-pop',()=>{draft.pop();snapGrid=null;render();}],
    ['site-fit',()=>map.fitBounds(L.geoJSON(site.geometry).getBounds(),{maxZoom:19})],
    ['site-center',()=>setCenter({lng:measurement.representative[0],lat:measurement.representative[1]})],
    ['site-clear',()=>{if(confirm('清除目前基地？資料可復原。'))commit(undefined);}],
    ['site-undo',()=>{const restored=previous;commit(restored??undefined);previous=undefined;render();}],
    ['site-svg',()=>downloadExport({name:'sitelens-site.svg',mime:'image/svg+xml',text:siteSvg(site.geometry,measurement,false)})],
    ['site-svg-dims',()=>downloadExport({name:'sitelens-site-dimensions.svg',mime:'image/svg+xml',text:siteSvg(site.geometry,measurement,true)})],
    ['site-copy',async()=>{try{await navigator.clipboard.writeText($('site-measures').textContent+'\n'+$('site-edges').innerText);message('已複製基地資訊。');}catch{message('無法存取剪貼簿，請手動選取文字。');}}]
  ]) on(id,'click',fn);
  document.addEventListener('keydown',(e)=>{if(e.key==='Escape'&&mode){stop();message('已取消基地草稿。');}});
  for(const id of ['pick','be-mode']) $(id).addEventListener('click',(e)=>{
    if(mode){e.preventDefault();e.stopImmediatePropagation();message('請先完成或取消基地操作。');}
  },true);
  for(const id of storageSettings) on(id,'input',()=>{render();refreshAnalysis();save();if(id==='site-analysis')notify();});
  on('show-circle','change',refreshAnalysis);
  on('boundary-name','change',()=>{if(site&&!mode){site={...site,name:value('boundary-name').trim()||site.name,updated:new Date().toISOString()};save();render();}});
  on('site-file','change',async(e)=>{
    const file=e.target.files[0];e.target.value='';
    if(!file||mode)return;
    const attempt=++importVersion;
    try {
      const contents=await file.text();
      if(mode||attempt!==importVersion)return;
      choices=siteCandidates(JSON.parse(contents.replace(/^\uFEFF/,'')));
      $('site-choices').replaceChildren(...choices.map(({name},i)=>new Option(name,String(i))));
      $('site-import-choice').hidden=choices.length===1;
      if(choices.length===1) importChoice(file.name);
      else {$('site-import-choice').dataset.file=file.name;message('請選擇一個基地後匯入。');}
    }catch(error){message(error.message);}
  });
  function importChoice(filename){
    try{
      const next=choices[Number(value('site-choices'))];
      validateSite(next.geometry);
      if(site&&!confirm('取代目前基地？'))return;
      const now=new Date().toISOString();
      commit({...next,id:crypto.randomUUID(),source:`使用者匯入：${filename}`,created:now,updated:now,version:crypto.randomUUID()});
      $('site-import-choice').hidden=true;$('site-fit').click();
    }catch(error){message(error.message);}
  }
  on('site-choose','click',()=>importChoice($('site-import-choice').dataset.file));
  on('site-export','click',()=>{
    const choice=value('site-export-type'), features=[], q=current();
    if(choice!=='analysis') features.push({type:'Feature',geometry:site.geometry,properties:{...site,geometry:undefined,role:'site',crs_name:'WGS 84',measurements:measurement,measurement_method:'球面面積與球面邊距，僅供設計參考'}});
    if(choice!=='site'){
      const g=value('site-analysis')==='buffer'?analysis?.geometry:wrapper.circleGeometry(q);
      if(!g){message('目前沒有可用分析範圍。');return;}
      features.push({type:'Feature',geometry:g,properties:{role:'analysis',mode:value('site-analysis'),radius_m:q.radius,center:[q.lng,q.lat],site_id:site.id,site_version:site.version}});
    }
    downloadExport({name:'sitelens-site.geojson',mime:'application/geo+json',text:JSON.stringify({type:'FeatureCollection',features},null,2)});
  });

  measurement=site?measureSite(site.geometry):null;
  render();refreshAnalysis();if(loadMessage)message(loadMessage);
  if(site) map.fitBounds(L.geoJSON(site.geometry).getBounds(),{maxZoom:19});
  return {
    design:()=>site,
    changed(){snapGrid=null;refreshAnalysis();save();},
    query(){
      if(value('site-analysis')!=='buffer')return {};
      if(!analysis) return { invalidScope:true };
      return { scope:analysis.geometry,siteVersion:site.version,queryLat:analysis.lat,queryLng:analysis.lng,queryRadius:analysis.radius };
    }
  };
}

