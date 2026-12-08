import { labels, colors, spatialPopup } from './spatial.js';
import { downloadExport } from './exports.js';

export function connectSpatialLayers(map, { openInfo, getSite, onBasemap, getCore }) {
  const byId=(id)=>document.getElementById(id);
  const settings={};
  const layers={};
  let data={roads:[],traffic:[],green:[]};
  let outlines=[];
  let coverage;
  let solo='';
  let figure=false;
  const visible=(kind)=>!solo || solo===kind;
  const panes={green:370,roads:410,traffic:430,context:350};
  for(const [name,z] of Object.entries(panes)) map.createPane('b2-'+name).style.zIndex=z;
  const background=L.geoJSON(null,{pane:'b2-context',interactive:false,
    filter:(f)=>f.geometry.type!=='Point',
    style(f){
      const ink=f.properties.kind==='building'?'#D3D0C8':f.properties.kind==='road'?'#E1DDD4':
        f.properties.category==='河流及水域'?'#C1D0D3':'#D7DFD0';
      return {color:ink,fillColor:ink,fillOpacity:1,weight:2};
    }
  });
  function textNode(tag,text) {
    const node=document.createElement(tag);node.textContent=text;return node;
  }
  function renderLegend() {
    const legend=byId('b2-legend');
    legend.replaceChildren();
    const summaries=[];
    for (const kind of Object.keys(labels)) {
      const enabled=(settings[kind].enabled.checked || solo===kind) && visible(kind) && !(figure && kind==='traffic');
      const groups=new Map();
      for (const { properties:p } of data[kind]) groups.set(p.category,(groups.get(p.category)??0)+1);
      summaries.push(`${labels[kind]} ${data[kind].length} 筆${groups.size ? '（'+[...groups].map(([g,n])=>g+' '+n).join('、')+'）':''}`);
      if(!enabled || !groups.size) continue;
      const block=document.createElement('section');
      block.append(textNode('strong',labels[kind]));
      for(const [category,count] of groups) {
        const style=settings[kind].classes[category];
        if(!style.show.checked) continue;
        const row=textNode('div',`${category} · ${count} 筆`);
        const swatch=document.createElement('i');
        swatch.className='building-key';
        swatch.style.background=style.ink.value;
        swatch.style.opacity=Number(style.alpha.value)/100;
        row.prepend(swatch);
        block.append(row);
      }
      if(block.children.length>1) legend.append(block);
    }
    const core=getCore();
    const heightOn=byId('env-height').checked&&!figure;
    for(const [id,name] of [['buildings',heightOn?'建築高度 · 圖例見高度與環境':'都市機能／建築虛實'],['points','設施點位'],['range','距離與生活圈']]) {
      if(!visible(id) || !core[id] || (figure && id==='points')) continue;
      const block=document.createElement('section');
      block.append(textNode('strong',name));
      if(id==='buildings' && !figure && !heightOn) {
        const categories=byId('be-legend').cloneNode(true);
        categories.removeAttribute('id');
        categories.querySelectorAll('[data-map-hidden="true"]').forEach((row)=>row.remove());
        block.append(categories);
      }
      legend.append(block);
    }
    byId('b2-counts').textContent=summaries.join('；')+'。道路以 OSM 線物件計數。綠地以地物計數。';
  }
  function render() {
    for(const kind of Object.keys(labels)) {
      const layer=layers[kind], config=settings[kind];
      layer.clearLayers();
      if((config.enabled.checked || solo===kind) && visible(kind) && !(figure && kind==='traffic')) {
        layer.addData(data[kind].filter(f=>config.classes[f.properties.category].show.checked));
        layer.addTo(map);
      } else layer.remove();
    }
    background.clearLayers();
    const base=byId('b2-basemap').value;
    if(base==='simple' && !figure) background.addData([...data.green,...outlines,...data.roads]).addTo(map);
    else background.remove();
    byId('b2-coverage').textContent=base==='simple' ? (coverage?.query
      ? `簡約背景只使用已取得向量 · ${coverage.query.name ?? '基地'} · ${coverage.query.radius} 公尺`
      : '簡約背景只使用已載入向量，目前沒有已知的查詢涵蓋範圍。') : '';
    renderLegend();
  }
  function options(kind,f) {
    const group=settings[kind].classes[f.properties.category];
    const opacity=Number(group.alpha.value)/100;
    return { color:group.ink.value,fillColor:group.ink.value,opacity,fillOpacity: f.geometry.type==='Point'?opacity:opacity*0.55,
      weight:kind==='roads' ? 4 : 2, stroke:f.geometry.type.endsWith('Polygon') ? settings[kind].outline.checked : true };
  }
  for(const kind of Object.keys(labels)) {
    const root=byId('b2-controls');
    const d=document.createElement('details');
    d.append(textNode('summary',labels[kind]));
    function input(label,type,value,aria=label) {
      const wrap=textNode('label',label);
      const el=document.createElement('input');
      el.type=type;
      el.setAttribute('aria-label',aria);
      if(type==='checkbox') {el.defaultChecked=value;el.checked=value;}
      else {el.defaultValue=value;el.value=value;}
      if(type==='range') {el.min='0';el.max='100';}
      wrap.append(el);
      d.append(wrap);
      return el;
    }
    const enabled=input('顯示圖層','checkbox',true,`顯示${labels[kind]}`);
    const names=input('顯示名稱','checkbox',false,`顯示${labels[kind]}名稱`);
    const outline=kind==='green' ? input('顯示面外框','checkbox',true) : {checked:true};
    const size=kind==='traffic' ? input('節點大小','range','40') : {value:'40'};
    const classes={};
    for(const [category,ink] of Object.entries(colors[kind])) {
      const row=document.createElement('div');
      row.className='building-style-row b2-style-row';
      const show=input(category,'checkbox',true,category);
      const color=input('','color',ink,`${category}顏色`);
      const alpha=input('','range','80',`${category}透明度`);
      row.append(show.parentElement,color.parentElement,alpha.parentElement);
      d.append(row);
      classes[category]={show,ink:color,alpha};
    }
    const reset=textNode('button','恢復預設樣式');reset.type='button';
    reset.onclick=()=>{
      for(const el of d.querySelectorAll('input')) {
        if(el.type==='checkbox') el.checked=el.defaultChecked;
        else el.value=el.defaultValue;
      }
      render();
    };
    const save=textNode('button','下載 GeoJSON');save.type='button';
    save.onclick=()=>downloadExport({name:`sitelens-${kind}.geojson`,mime:'application/geo+json',
      text:JSON.stringify({type:'FeatureCollection',features:data[kind],coverage,derivedFrom:kind==='traffic'?'facilities':kind},null,2)});
    d.append(reset,save);
    d.addEventListener('input',render);
    root.append(d);
    settings[kind]={enabled,names,outline,size,classes};
    layers[kind]=L.geoJSON(null,{
      pane:'b2-'+kind, style:f=>options(kind,f),
      pointToLayer:(f,pt)=>L.circleMarker(pt,{...options(kind,f),pane:'b2-'+kind,radius:kind==='traffic'?3+Number(size.value)/10:4}),
      onEachFeature(f,layer){
        layer.on('click',({latlng})=>openInfo(latlng,spatialPopup(f,getSite())));
        if(names.checked && !figure && f.properties.name) layer.bindTooltip(textNode('span',f.properties.name),{permanent:true,direction:'center'});
      }
    });
  }
  byId('b2-settings-export').onclick=()=>{
    const values=Object.fromEntries(Object.entries(settings).map(([kind,s])=>[kind,{
      visible:s.enabled.checked, names:s.names.checked,outline:s.outline.checked,size:Number(s.size.value),
      categories:Object.fromEntries(Object.entries(s.classes).map(([name,v])=>[name,{visible:v.show.checked,color:v.ink.value,opacity:Number(v.alpha.value)/100}]))
    }]));
    downloadExport({name:'sitelens-layer-settings.json',mime:'application/json',text:JSON.stringify({basemap:byId('b2-basemap').value,solo,figure,core:getCore(),layers:values},null,2)});
  };
  byId('b2-basemap').onchange=()=>{onBasemap();render();};
  return {
    setData(next,buildings,scope){data=next;outlines=buildings;coverage=scope;render();},
    setSolo(value){solo=value;render();},
    setFigure(value){figure=value;render();},
    output(kind,onlyVisible=false){
      if(onlyVisible&&!map.hasLayer(layers[kind]))return [];
      return data[kind].filter(f=>!onlyVisible||settings[kind].classes[f.properties.category].show.checked)
        .map(f=>({geometry:f.geometry,label:f.properties.category,group:kind==='green'?
          (f.properties.category==='河流及水域'?'water':'green-space'):kind==='traffic'?'facilities':'roads',style:options(kind,f)}));
    },
    legend:renderLegend
  };
}

