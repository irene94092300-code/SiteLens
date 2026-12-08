import { titles,singleSvg,boardSvg,pngOf,outputName,paper } from './board-render.js';
import { regionNames,sectionNames,statsSections,statisticSheets } from './board-stats.js';
import { heightBands,heightReading } from './environment.js';
import { circleGeometry } from './site-scope.js';
import { downloadExport } from './exports.js';

const defaultMaps=['buildings','roads','green','figure'];
const defaultSections=['site','buildings','roads','green'];
const sourceKinds={buildings:'建築',facilities:'設施',roads:'道路',green:'綠地'};
const localDate=value=>{
  const date=new Date(value??NaN);
  return Number.isFinite(+date)?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',dateStyle:'short'}).format(date):'日期未提供';
};
const osmCredit='© OpenStreetMap contributors · ODbL · openstreetmap.org/copyright';
const shadowLimit='日照為簡化量體、平坦地面模擬，影長上限 350 m。';
const solarLabel=env=>`${env.date||'日期未設定'} ${env.time||'時間未設定'} · ${env.zone===''?'時區未設定':'UTC'+(Number(env.zone)>=0?'+':'')+env.zone}`;
const limitation='公開地圖收錄可能不完整。建築覆蓋率與法定建蔽率口徑不同，直線距離與步行距離口徑不同。';

function makeModel({site,radius,design,query,buildingEditor,quantitative,map,environment,dataset}){
  const env=environment.output(), features=buildingEditor.statBuildings();
  const live=map.outputLayers(), coverage=map.environmentContext().coverage;
  const result=quantitative.output();
  const range=query.invalidScope?null:query.scope??circleGeometry({...site,radius});
  const scope=query.invalidScope?'尚無有效分析範圍':`${query.scope?'基地邊界緩衝':'基地中心圓'} · ${radius} m`;
  const building=(label,style)=>features.map(f=>({group:'buildings',geometry:f.geometry,label:label(f),style:style(f)}));
  const category=f=>f.properties.effectiveCategory;
  const band=f=>heightBands.find(b=>b.key===heightReading(f).band);
  const colors=environment.colors();
  const byId=id=>document.getElementById(id);
  const heightStyle=f=>({color:'#625d54',fillColor:colors[band(f).key],fillOpacity:Number(byId('env-opacity').value)/100});
  const circles=(result?.comparisons??[]).filter(x=>x.total.geometry&&x.radius<radius).map(x=>({
    group:'analysis-range',geometry:x.total.geometry,label:'生活圈 · '+x.radius+' m',
    style:{color:'#829bae',fillOpacity:.012,dashArray:'5 4'}
  }));
  const directions=(result?.sectors??[]).filter(x=>x.geometry&&x.m2>0).map((x,i)=>({
    group:'directions',geometry:x.geometry,label:x.name,style:{color:'#687e8d',fillColor:i%2?'#a5b7b7':'#c2d1cc',fillOpacity:.45}
  }));
  const coverageWarning=coverage?.query&&(Math.abs(coverage.query.lat-site.lat)>1e-6||Math.abs(coverage.query.lng-site.lng)>1e-6||coverage.query.radius!==radius)
    ? '已載入來源與目前基地或分析距離不同，圖面可能只有部分涵蓋。':'';
  const statuses=Object.entries(result?.regions.full?.status??{}).filter(([,status])=>status.state!=='ready')
    .map(([k])=>({buildings:'建築',roads:'道路',green:'綠地',points:'設施'}[k]??k));
  const sourceItems=Object.entries(coverage?.sources??{}).map(([kind,p])=>`${sourceKinds[kind]??kind} ${localDate(p.fetched_at)}${p.partial?'（部分）':''}`);
  const origin=coverage?.offline?'真實離線快照 · '+osmCredit:osmCredit;
  const source=[
    sourceItems.length?`${origin} · ${sourceItems.join('、')}`:
      features.length?'建築向量：'+[...new Set(features.map(f=>[f.properties.source,localDate(f.properties.fetched_at)].filter(Boolean).join(' · ')))].slice(0,4).join('、'):'',
    dataset?`設施點位：${dataset.filename}${dataset.records.some(p=>p.simulated)?'（含模擬資料）':''}`:''
  ].filter(Boolean).join('；')||'尚未載入地理來源。';
  const solar=solarLabel(env);
  const assumed=env.details?.assumed?`含 ${env.details.assumed} 棟示意高度，僅供初步模擬。`:'';
  return {site,range,boundary:design?.geometry,boundaryVisible:byId('site-visible').checked,
    boundaryStyle:{color:byId('site-ink').value,fillColor:byId('site-fill').value,fillOpacity:Number(byId('site-opacity').value)/100,weight:2},
    rangeStyle:query.scope?{color:byId('site-buffer-ink').value,fillColor:byId('site-buffer-ink').value,fillOpacity:Number(byId('site-buffer-opacity').value)/100,dashArray:'6 4'}:undefined,scope,source,result,env,solar,assumed,heights:env.statistics,
    limitations:[limitation,coverageWarning,statuses.length?`完整分析範圍資料狀態待確認：${statuses.join('、')}。`:'',
      features.length?'高度依原始記錄、人工調查及樓層推估，未知值留空。':''].filter(Boolean).join(' '),
    maps:{
      all:[...live.visible,...(query.scope?[{group:'analysis-range',geometry:query.scope,label:'分析範圍',style:{color:byId('site-buffer-ink').value,fillColor:byId('site-buffer-ink').value,fillOpacity:Number(byId('site-buffer-opacity').value)/100,dashArray:'6 4'}}]:[])],
      buildings:building(category,buildingEditor.outputStyle),
      roads:live.roads,green:live.green,
      figure:building(()=> '建築輪廓',()=>({color:'#737771',fillColor:byId('be-figure-ink').value,fillOpacity:Number(byId('be-figure-opacity').value)/100})),
      height:building(f=>band(f).label,heightStyle),distance:[...circles,...live.points],directions,
      shadows:live.shadows.length?[...live.shadows,...building(()=> '建築輪廓',()=>({color:'#5e655d',fillColor:'#c4c1b5',fillOpacity:.65}))]:[],boundary:[]
    },
    messages:{
      shadows:live.shadows.length?`${solar}。 ${shadowLimit} ${assumed}`:'目前沒有陰影輪廓。請先載入建築、設定有效或示意高度，再於日間開啟陰影。',
      all:live.shadows.length?`${solar}。 ${shadowLimit} ${assumed}`:'',
      directions:directions.length?'圖中顯示 C 階段的八方位分區。':'目前沒有可用的八方位分區，請確認定量分析已更新。'
    },
    buildingHeights:features.map(f=>{
      const reading=heightReading(f), p=f.properties;
      return [f.id??p.osm_id,reading.meters,reading.source,p.tags?.height??p.tags?.['building:height']??p.height,p.manualHeight,p.estimatedHeight];
    })
  };
}

export function connectBoard(getContext){
  const $=id=>document.getElementById(id), value=id=>$(id).value;
  const status=$('output-status');
  const addChoices=(id,options,defaults)=>{
    for(const [key,title] of Object.entries(options)){
      const input=document.createElement('input'), label=document.createElement('label');
      input.type='checkbox';input.value=key;input.checked=defaults.includes(key);
      label.append(input,title);$(id).append(label);
    }
  };
  for(const [key,title] of Object.entries(titles)) $('output-map').add(new Option(title,key));
  for(const [key,label] of Object.entries(regionNames)) $('board-region').add(new Option(label,key));
  $('board-region').value='full';
  addChoices('board-maps',Object.fromEntries(Object.entries(titles).filter(([k])=>k!=='all')),defaultMaps);
  addChoices('board-stats',sectionNames,defaultSections);
  const checked=id=>[...$(id).querySelectorAll('input:checked')].map(e=>e.value);
  const current=()=>makeModel(getContext());
  const save=(site,kind,ext,text,mime)=>downloadExport({name:outputName(site,kind,ext),mime,text});
  const doTask=callback=>async event=>{
    const button=event.currentTarget;
    button.disabled=true;status.textContent='正在產生成果…';
    try{status.textContent=await callback();}
    catch(error){status.textContent=error.message;}
    finally{button.disabled=false;}
  };
  const requireMap=(model,key)=>{
    if(['boundary','distance'].includes(key)&&!model.range&&!model.boundary) throw new Error('目前沒有有效的分析範圍。');
  };
  const mapsReady=(model,key)=>model.maps[key]?.length||['boundary','distance'].includes(key)&&(model.range||model.boundary);
  const renderBoard=()=>{
    const model=current();
    const requested=checked('board-maps'), keys=requested.filter(k=>mapsReady(model,k));
    const skipped=requested.filter(k=>!keys.includes(k));
    const portrait=value('board-layout')==='portrait';
    const name=value('board-name').trim();
    const graph=name?{...model,site:{...model.site,name}}:model;
    const withShadow=keys.includes('shadows');
    const scene=withShadow?{...graph,limitations:graph.limitations+` ${graph.solar}。 ${shadowLimit} ${graph.assumed}`}:graph;
    const sections=statsSections(scene,checked('board-stats'),value('board-region'));
    const svg=boardSvg(scene,{portrait,keys,sections});
    return {svg,site:scene.site,portrait,skipped};
  };
  let previewUrl;
  const preview=(svg)=>{
    if(previewUrl)URL.revokeObjectURL(previewUrl);
    previewUrl=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));
    $('board-preview-image').src=previewUrl;$('board-preview-image').hidden=false;
  };
  function boardNotice(skipped){
    return skipped.length?' 已略過沒有可用資料的圖面：'+skipped.map(k=>titles[k]).join('、')+'。':'';
  }
  for(const ext of ['png','svg']) $('output-'+ext).onclick=doTask(async()=>{
    const model=current(),key=value('output-map');
    requireMap(model,key);
    const complete=value('output-content')==='full';
    const svg=singleSvg(model,key,{complete,transparent:!complete});
    const edge=Number(value('output-size'));
    const blob=ext==='png'?await pngOf(svg,edge,Math.round(edge*760/1100)):svg;
    save(model.site,titles[key],ext,blob,ext==='png'?'image/png':'image/svg+xml');
    return '已產生'+titles[key]+' '+ext.toUpperCase()+'。外部底圖可能受到匯出限制，本次將使用簡約向量底圖。';
  });
  $('board-preview').onclick=doTask(()=>{
    const {svg,skipped}=renderBoard();preview(svg);
    return '已更新圖板預覽。'+boardNotice(skipped);
  });
  for(const ext of ['png','svg']) $('board-'+ext).onclick=doTask(async()=>{
    const {svg,site,portrait,skipped}=renderBoard();preview(svg);
    const high=value('board-dpi')==='300';
    const [w,h]=high?[4961,3508]:[2480,1754];
    const blob=ext==='png'?await pngOf(svg,portrait?h:w,portrait?w:h):svg;
    save(site,portrait?'A3直式':'A3橫式',ext,blob,ext==='png'?'image/png':'image/svg+xml');
    return '已產生 A3 '+ext.toUpperCase()+'。'+boardNotice(skipped);
  });
  const export3d=async()=>{
    const model=current();
    if(!model.env.active)throw new Error('請先在「日照與陰影」切換至 3D。');
    const shot=model.env.capture(), canvas=document.createElement('canvas');
    canvas.width=Math.max(shot.width,900);canvas.height=Math.round(shot.height*canvas.width/shot.width)+124;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle=paper;ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(shot,0,0,canvas.width,canvas.height-124);
    ctx.fillStyle='#535850';
    ctx.font='21px Microsoft JhengHei, sans-serif';
    const y=canvas.height-97;
    ctx.fillText(model.site.name+' · 3D 量體',18,y,canvas.width-36);
    ctx.font='15px Microsoft JhengHei, sans-serif';
    ctx.fillText(model.solar+(model.env.shadow?' · 陰影啟用':' · 陰影關閉')+' · '+model.assumed,18,y+24,canvas.width-36);
    ctx.fillText(shadowLimit,18,y+46,canvas.width-36);
    ctx.fillText(model.source,18,y+68,canvas.width-36);
    const png=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('無法擷取 3D 畫面。')),'image/png'));
    save(model.site,'3D量體_'+model.env.date+'_'+model.env.time.replace(':',''), 'png',png,'image/png');
    return '已產生目前 3D 視角的 PNG。';
  };
  $('output-3d').onclick=doTask(export3d);
  $('env-shot').onclick=doTask(async()=>{
    try{const message=await export3d();$('env-shot-status').textContent=message;return message;}
    catch(error){$('env-shot-status').textContent=error.message;throw error;}
  });
  $('output-xlsx').onclick=doTask(async()=>{
    const model=current();
    if(!model.result)throw new Error('定量分析尚未更新。請稍候，或重新計算。');
    const {workbook}=await import('./workbook.js');
    const file=workbook(statisticSheets(model));
    save(model.site,'空間統計','xlsx',file,file.type);
    return '已產生多工作表 Excel。';
  });
}
