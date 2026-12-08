import { metric } from './quant-geometry.js';

export const titles = { all:'綜合分析', buildings:'建築機能', roads:'道路交通', green:'綠地分布',
  figure:'灰階虛實', height:'建築高度', distance:'距離生活圈', directions:'八方位',
  shadows:'2D 日照陰影', boundary:'基地邊界及分析範圍' };
export const paper = '#f7f5ef';
export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const ink = '#535850';
const n = value => Number(value.toFixed(2));
const txt = (x,y,value,size=16,attrs='') => `<text x="${x}" y="${y}" font-size="${size}" ${attrs}>${escape(value)}</text>`;
const rect = (x,y,w,h,fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
const points = g => g?.type==='GeometryCollection' ? g.geometries.flatMap(points) :
  Array.isArray(g?.coordinates) ? coordinates(g.coordinates) : [];
function coordinates(array) {
  return typeof array[0]==='number' ? [array] : array.flatMap(coordinates);
}
function shape(g, project, style) {
  if (!g) return '';
  const line = (coords, close=false) => coords.length ? 'M'+coords.map(p=>project(p).join(',')).join('L')+(close?'Z':'') : '';
  const polygon = rings => rings.map(ring=>line(ring,true)).join('');
  const fill = escape(style.fillColor ?? style.color ?? ink);
  const stroke = style.stroke===false ? 'none' : escape(style.color ?? ink);
  const shared = `stroke="${stroke}" stroke-width="${style.weight ?? 1}" stroke-opacity="${style.opacity ?? 1}"`;
  const point = coordinate => {
    const [x,y]=project(coordinate);
    return `<circle cx="${x}" cy="${y}" r="${style.radius ?? 4}" fill="${fill}" fill-opacity="${style.fillOpacity ?? 1}" ${shared}/>`;
  };
  const path = (d, area=false) => `<path d="${d}" fill="${area?fill:'none'}" fill-opacity="${style.fillOpacity ?? .5}" fill-rule="evenodd" ${shared}${style.dashArray?' stroke-dasharray="'+escape(style.dashArray)+'"':''}/>`;
  switch(g.type) {
    case 'Point': return point(g.coordinates);
    case 'MultiPoint': return g.coordinates.map(point).join('');
    case 'LineString': return path(line(g.coordinates));
    case 'MultiLineString': return path(g.coordinates.map(r=>line(r)).join(''));
    case 'Polygon': return path(polygon(g.coordinates),true);
    case 'MultiPolygon': return path(g.coordinates.map(polygon).join(''),true);
    case 'GeometryCollection': return g.geometries.map(item=>shape(item,project,style)).join('');
    default: return '';
  }
}
export function scaleLength(target) {
  const base=10**Math.floor(Math.log10(target));
  return ([5,2,1].find(v=>v*base<=target)??1)*base;
}
export function viewOf(site, geometries, width, height) {
  const base=metric(site);
  const projection={to:([lng,lat])=>base.to([lng+360*Math.round((site.lng-lng)/360),lat])};
  const bounds=[0,0,0,0];
  for(const g of geometries) for(const coordinate of points(g)) {
    const [x,y]=projection.to(coordinate);
    bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
    bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
  }
  const [x1,y1,x2,y2]=bounds;
  const scale=Math.min(width/Math.max(20,x2-x1),height/Math.max(20,y2-y1));
  return {project:c=>{
    const [x,y]=projection.to(c);
    return [n(width/2+(x-(x1+x2)/2)*scale),n(height/2-(y-(y1+y2)/2)*scale)];
  },scale};
}
export function wrapText(text, limit) {
  const lines=[];
  for(const paragraph of String(text??'').split('\n')) {
    const chars=Array.from(paragraph);
    for(let start=0;start<chars.length;){
      let end=Math.min(start+limit,chars.length);
      if(end<chars.length&&/[A-Za-z0-9\-/.]/.test(chars[end-1])&&/[A-Za-z0-9\-/.]/.test(chars[end])){
        while(end>start+limit/2&&/[A-Za-z0-9:\-/.]/.test(chars[end-1]))end--;
        if(end<=start+limit/2)end=start+limit;
      }
      lines.push(chars.slice(start,end).join('').trim());start=end;
    }
  }
  return lines;
}
const group=(id,body,attrs='')=>`<g id="${id}"${attrs?' '+attrs:''}>${body}</g>`;
const svg=(w,h,body,dimensions='')=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" ${dimensions} font-family="Microsoft JhengHei, Noto Sans CJK TC, sans-serif" fill="${ink}">${body}</svg>`;
const layerOrder=['analysis-range','green-space','water','shadows','buildings','roads','facilities','directions','site-boundary','site-center'];
export function renderPanel(model, key, { width=1100, height=760, complete=true, transparent=false, prefix='', sharedMapBottom }={}) {
  const {site,range,boundary,source,limitations}=model;
  const layers=model.maps[key]??[];
  if(!layers.length && key!=='boundary' && key!=='distance') throw new Error(model.messages?.[key]??'目前沒有可輸出的分析資料。');
  const entries=[...layers];
  if((key==='distance'||!entries.some(item=>item.group==='analysis-range')) && range && key!=='all'){
    entries.unshift({group:'analysis-range',geometry:range,label:'分析範圍',style:model.rangeStyle??{color:'#829bae',fillOpacity:.045,dashArray:'6 4'}});
  }
  if(boundary&&(key!=='all'||model.boundaryVisible!==false)) entries.push({group:'site-boundary',geometry:boundary,label:'設計基地',style:model.boundaryStyle??{color:'#ad7770',fillOpacity:.04,weight:2}});
  entries.push({group:'site-center',geometry:{type:'Point',coordinates:[site.lng,site.lat]},label:'基地中心',style:{color:'#ad7770',radius:4}});
  const legend=[...new Map(entries.filter(item=>item.label).map(item=>[item.label,item.style.fillColor??item.style.color??ink]))];
  const legendCols=Math.max(2,Math.floor(width/135));
  const legendRows=Math.ceil(legend.length/legendCols);
  const notes=wrapText([source,model.messages?.[key],...(complete?[limitations]:[])].filter(Boolean).join('\n'),Math.floor(width/10));
  const mapTop=complete?55:12;
  const legendTop=sharedMapBottom==null?height-notes.length*14-legendRows*17-12:sharedMapBottom+25;
  const mapBottom=complete?legendTop-25:height-12-notes.length*14;
  const {project,scale}=viewOf(site,[range,boundary],width-48,Math.max(40,mapBottom-mapTop-32));
  const projectMap=coord=>{const [x,y]=project(coord);return [n(x+24),n(y+mapTop+16)];};
  const clip=prefix+'map-window';
  const getId=id=>prefix+id;
  const features=layerOrder.map(id=>group(getId(id),entries.filter(item=>item.group===id).map(item=>shape(item.geometry,projectMap,item.style)).join(''))).join('');
  const m=scaleLength(100/scale), length=n(m*scale);
  const decorations=complete?
    group(getId('labels'),txt(14,25,titles[key],21,'font-weight="bold"')+txt(14,45,site.name+' · '+model.scope,12))+
    group(getId('north'),txt(width-28,mapTop+14,'N',14,'text-anchor="middle"')+`<path d="M${width-28},${mapTop+19} l-5,17 h10 Z"/>`)+
    group(getId('scale-bar'),`<path d="M16,${mapBottom-3} v-5 h${length} v5" fill="none" stroke="${ink}" data-meters="${m}"/>`+txt(16,mapBottom+11,m+' m',11))+
    group(getId('legend'),legend.map(([label,color],i)=>{
      const x=14+(i%legendCols)*(width-22)/legendCols,y=legendTop+Math.floor(i/legendCols)*17;
      return rect(x,y-8,9,9,escape(color))+txt(x+13,y,label,11);
    }).join('')):'';
  const footer=notes.map((line,i)=>txt(14,height-(notes.length-i-1)*14-7,line,11)).join('');
  return (transparent?'':rect(0,0,width,height,paper))+
    `<title>${escape(site.name+' · '+titles[key])}</title><desc>${escape([source,model.messages?.[key],limitations].filter(Boolean).join('。'))}</desc>`+
    `<defs><clipPath id="${clip}"><rect x="10" y="${mapTop}" width="${width-20}" height="${mapBottom-mapTop}"/></clipPath></defs>`+
    `<g clip-path="url(#${clip})">${features}</g>`+decorations+footer;
}
export function singleSvg(model,key,options) {
  return svg(1100,760,renderPanel(model,key,options),'width="1100" height="760"');
}
export function boardSvg(model, {portrait,keys,sections}) {
  if(keys.length>6)throw new Error('每張圖板最多選擇 6 張圖。請分開輸出以維持可讀性。');
  if(!keys.length&&!sections.length)throw new Error('請至少選擇一張分析圖或一項統計。');
  const [w,h]=portrait?[990,1400]:[1400,990];
  const [mmw,mmh]=portrait?[297,420]:[420,297];
  const columns=keys.length<=1?1:portrait||keys.length===4?2:Math.min(3,keys.length);
  const rows=Math.ceil(keys.length/columns);
  const notes=wrapText(model.source+'\n'+model.limitations,Math.floor((w-60)/12));
  const boxes=sections.map(s=>({title:s.title,lines:s.lines.flatMap(line=>wrapText(line,Math.floor((w/2-50)/12)))}));
  const statRows=[];
  for(let i=0;i<boxes.length;i+=2)statRows.push(boxes.slice(i,i+2));
  const statHeight=statRows.reduce((total,row)=>total+40+Math.max(...row.map(box=>box.lines.length))*15,0);
  const available=h-124-statHeight-notes.length*15;
  if((rows&&available/rows<245) || available<0) throw new Error('圖面與統計內容過多。請減少選取項目，或分成多張圖板。');
  const cellW=(w-60-(columns-1)*12)/columns, cellH=rows?Math.min(570,available/rows-10):0;
  const maxLegendRows=Math.max(1,...keys.map(k=>Math.ceil((new Set(model.maps[k].map(item=>item.label).filter(Boolean)).size+3)/5)));
  const maxNotes=Math.max(0,...keys.map(k=>wrapText(model.messages?.[k],72).length));
  const renderHeight=cellH*720/cellW;
  const panelBottom=renderHeight-maxLegendRows*17-maxNotes*14-37;
  if(rows&&panelBottom<120)throw new Error('圖例或說明太多，請減少分析圖或統計項目。');
  let result=rect(0,0,w,h,paper)+txt(30,35,'SiteLens · 成果圖板',16)+txt(30,70,model.site.name,30,'font-weight="bold"')+
    txt(30,93,model.scope+' · '+model.site.lat.toFixed(5)+', '+model.site.lng.toFixed(5),13);
  result+=keys.map((key,i)=>{
    const x=30+(i%columns)*(cellW+12),y=105+Math.floor(i/columns)*(cellH+10);
    const factor=cellW/720;
    return group('panel-'+key,renderPanel({...model,source:'',limitations:''},key,{width:720,height:renderHeight,prefix:key+'-',transparent:true,sharedMapBottom:panelBottom}),
      `transform="translate(${x},${y}) scale(${factor})"`);
  }).join('');
  let y=116+rows*(cellH+10);
  for(const row of statRows){
    row.forEach(({title,lines},i)=>{
      const x=34+i*(w-60)/2;
      result+=txt(x,y,title,15,'font-weight="bold"')+lines.map((line,j)=>txt(x,y+20+j*15,line,12)).join('');
    });
    y+=40+Math.max(...row.map(box=>box.lines.length))*15;
  }
  result+=rect(30,h-notes.length*15-23,w-60,1,'#c9c6bd')+notes.map((line,i)=>txt(30,h-(notes.length-i)*15,line,11)).join('');
  return svg(w,h,result,`width="${mmw}mm" height="${mmh}mm"`);
}
export function pngOf(svgText,width,height) {
  const url=URL.createObjectURL(new Blob([svgText],{type:'image/svg+xml;charset=utf-8'}));
  return new Promise((resolve,reject)=>{
    const image=new Image();
    image.onload=()=>{
      try{
        const canvas=document.createElement('canvas');
        canvas.width=width;canvas.height=height;
        canvas.getContext('2d').drawImage(image,0,0,width,height);
        canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('瀏覽器無法產生 PNG。')),'image/png');
      }catch(error){reject(error);}
      finally{URL.revokeObjectURL(url);}
    };
    image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('分析圖無法轉換為 PNG。'));};
    image.src=url;
  });
}
export function outputName(site,kind,extension) {
  const safe=value=>String(value).replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/g,'').slice(0,80);
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).replaceAll('-','');
  return `SiteLens_${safe(site.name)||'基地'}_${safe(kind)}_${date}.${extension}`;
}
