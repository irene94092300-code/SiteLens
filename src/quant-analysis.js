import { circleGeometry,bufferSite } from './site-scope.js';
import { measureSite } from './site-geometry.js';
import { validGeometry } from './spatial.js';
import { metric,projectArea,geographic,intersection,difference,union,area,areaEdges,contains,clippedLength,geometryParts,shortest,direction } from './quant-geometry.js';

const missing=(x)=>x==null||x==='';
const ratio=(n,d)=>d>0&&n!=null?n/d:null;
const tolerance=(a)=>Math.max(0.01,a*1e-7);
const group=(rows,fn)=>Object.groupBy(rows,fn);
const sum=(values)=>values.reduce((a,b)=>a+b,0);
const directions=['北','東北','東','東南','南','西南','西','西北'];
const sourceKeys={buildings:'buildings',roads:'roads',green:'green',points:'facilities'};
const countFlags=(rows,fn)=>({count:rows.filter(fn).length,total:rows.length,ratio:ratio(rows.filter(fn).length,rows.length)});
const fieldStat=(rows,key)=>countFlags(rows,r=>missing(r.feature.properties[key]??r.feature.properties.tags?.[key]));
const opposite=(indicator)=>({count:indicator.total-indicator.count,total:indicator.total,
  ratio:ratio(indicator.total-indicator.count,indicator.total)});
const segmentKey=(a,b)=>[JSON.stringify(a),JSON.stringify(b)].sort().join('|');

function prepare(features,p,kind) {
  const ids=new Set(), geometries=new Set(), lineKeys=new Set(), rows=[];
  let excluded=0,invalid=0,partsExcluded=0;
  for(const feature of features??[]) {
    const props=feature.properties??{};
    if(!validGeometry(feature.geometry)){excluded++;invalid++;continue;}
    if(kind==='buildings'&&props.tags?.['building:part']&&props.tags['building:part']!=='no') {excluded++;partsExcluded++;continue;}
    const id=props.osm_type&&props.osm_id!=null?`${props.osm_type}/${props.osm_id}`:feature.id==null?null:`${props.source??''}/${feature.id}`;
    const geometry=JSON.stringify(feature.geometry);
    const geometryKey=kind==='points'?`${geometry}|${props.category}|${props.name}`:geometry;
    // 同形但異分類的建築保留，讓占地可標示機能衝突。
    const conflictKey=kind==='buildings'?`${geometryKey}|${props.effectiveCategory??props.category}`:geometryKey;
    if((id&&ids.has(id))||geometries.has(conflictKey)){excluded++;continue;}
    if(id) ids.add(id);
    geometries.add(conflictKey);
    const parts=geometryParts(feature.geometry,p);
    if(kind==='roads'){
      parts.lines=parts.lines.flatMap(line=>line.slice(1).flatMap((b,i)=>{
        const a=line[i], key=segmentKey(a,b);
        if(lineKeys.has(key))return [];
        lineKeys.add(key);
        return [[a,b]];
      }));
      if(!parts.lines.length){excluded++;continue;}
    }
    const category=props.effectiveCategory??props.category??'未知';
    rows.push({feature,parts,category});
  }
  return {rows,excluded,invalid,partsExcluded};
}

function buildingStats(rows,region,denominator,projection) {
  const hits=rows.flatMap(r=>{
    const clipped=intersection(r.parts.area,region);
    return area(clipped)>1e-7?[{...r,clipped}]:[];
  });
  const groups=group(hits,r=>r.category);
  const classAreas=Object.entries(groups).map(([name,items])=>({name,geometry:union(items.map(r=>r.clipped)),count:items.length}));
  let covered=[], conflict=[];
  for(const entry of classAreas){
    conflict=union([conflict,intersection(covered,entry.geometry)]);
    covered=union([covered,entry.geometry]);
  }
  const total=area(covered), conflictArea=area(conflict);
  const table=classAreas.map(({name,geometry,count})=>{
    const m2=area(difference(geometry,conflict));
    return {name,count,countShare:ratio(count,hits.length),m2,buildingShare:ratio(m2,total),regionShare:ratio(m2,denominator)};
  });
  if(conflictArea>1e-7) table.push({name:'分類衝突',count:null,countShare:null,m2:conflictArea,buildingShare:ratio(conflictArea,total),regionShare:ratio(conflictArea,denominator)});
  return {objectCount:hits.length,m2:total,coverage:ratio(total,denominator),unmappedM2:denominator-total,
    conflictM2:conflictArea,conflictGeometry:conflictArea>1e-7?geographic(conflict,projection):null,
    unknownCount:hits.filter(r=>r.category==='未知機能').length,
    editedCount:hits.filter(r=>r.feature.properties.editedCategory||r.feature.properties.editedAt).length,table};
}

function greenStats(rows,region,denominator) {
  const hits=rows.flatMap(r=>{
    const full=area(r.parts.area), clipped=intersection(r.parts.area,region);
    return area(clipped)>1e-7?[{...r,full,clipped}]:[];
  });
  const kinds={
    vegetation:r=>['草地','森林及自然植被'].includes(r.category),
    parks:r=>['公園','草地','森林及自然植被','運動及遊憩空間','其他開放空間'].includes(r.category),
    public:r=>['yes','public','designated','permissive'].includes(r.feature.properties.tags?.access),
    water:r=>r.category==='河流及水域',
    restricted:r=>['private','no','customers','permit','destination','delivery'].includes(r.feature.properties.tags?.access),
    unknown:r=>!r.feature.properties.tags?.access
  };
  const metrics=Object.fromEntries(Object.entries(kinds).map(([name,test])=>{
    const selected=hits.filter(test);
    const m2=selected.length?area(union(selected.map(r=>r.clipped))):null;
    return [name,{m2,share:ratio(m2,denominator)}];
  }));
  const m2=hits.length?area(union(hits.map(r=>r.clipped))):null;
  const table=Object.entries(group(hits,h=>h.category)).map(([name,items])=>({
    name,objects:items.length,m2:area(union(items.map(r=>r.clipped)))
  }));
  return {m2,coverage:ratio(m2,denominator),metrics,table,
    footprints:hits.map(({feature,full,clipped})=>({id:feature.id??null,name:feature.properties.name??null,fullM2:full,clippedM2:area(clipped)}))};
}

function roadStats(rows,region,denominator,exclude) {
  const hits=[], boundary=areaEdges(region);
  for(const r of rows){
    const meters=clippedLength(r.parts.lines,region,boundary,exclude);
    if(meters>1e-7)hits.push({...r,meters});
  }
  const meters=sum(hits.map(r=>r.meters));
  const table=Object.entries(group(hits,r=>r.category)).map(([name,items])=>{
    const length=sum(items.map(r=>r.meters));
    return {name,objects:items.length,meters:length,share:ratio(length,meters)};
  });
  const car=hits.filter(r=>['高速及快速道路','主要道路','次要道路','地區道路','住宅道路及巷弄'].includes(r.category));
  const walk=hits.filter(r=>r.category==='人行步道');
  return {meters,objects:hits.length,density:ratio(meters*1000,denominator),
    vehicleDensity:ratio(sum(car.map(r=>r.meters))*1000,denominator),
    pedestrianDensity:ratio(sum(walk.map(r=>r.meters))*1000,denominator),table};
}

const targetGroups=['公車站','捷運站','火車站','公園','醫療','教育','商業','公共設施'];
function nearest(rows,site,region,origin) {
  const center={area:[],lines:[],points:[[0,0]]};
  const source=[...rows.points.rows.filter(r=>contains(region,r.parts.points[0])), ...rows.green.rows.filter(r=>r.category==='公園'&&(
    (r.parts.area.length&&area(intersection(r.parts.area,region))>0)||r.parts.points.some(p=>contains(region,p))||clippedLength(r.parts.lines,region)>0))];
  return targetGroups.map(category=>{
    const options=source.filter(r=>r.category===category).map(r=>({
      category,name:r.feature.properties.name??'名稱未標示',center:shortest(center,r.parts),
      site:site.length?shortest({area:site,lines:[],points:[]},r.parts):null,
      source:r.feature.properties.source??null, fetchedAt:r.feature.properties.fetched_at??null,feature:r.feature
    })).filter(r=>r.center!=null);
    const metric=origin==='site'&&site.length?'site':'center';
    return {category,basis:metric,result:options.sort((a,b)=>a[metric]-b[metric])[0]??null};
  });
}

export function analyzeQuant({ current, design, input, distanceBasis='center', widths=[100,300,500,800,1000] }) {
  if(Math.abs(current.lat)>85 || Math.abs(current.lng)>180) throw new Error('分析座標超出支援範圍。');
  const p=metric(current), warnings=[];
  const site=projectArea(design?.geometry,p);
  const shape=(radius)=>current.scope && design
    ? bufferSite(design,radius).geometry : circleGeometry({...current,radius});
  const scope=projectArea(current.scope??shape(current.radius),p);
  const coverage=input?.coverage;
  const covered=coverage?.query ? projectArea(coverage.query.scope??circleGeometry(coverage.query),p):[];
  const rows=Object.fromEntries(Object.keys(sourceKeys).map(k=>[k,prepare(input?.[k],p,k)]));
  const source=(key,region)=>{
    const meta=coverage?.sources?.[sourceKeys[key]];
    if(!meta)return {state:coverage?.failures?.[sourceKeys[key]]?'failed':'absent'};
    if(!covered.length||area(difference(region,covered))>tolerance(area(region)))return {state:'insufficient',meta};
    if(meta.partial)return {state:'partial',meta};
    return {state:'ready',meta};
  };
  const scopeArea=area(scope);
  function regionStats(region,{exclude=[], pointTest}={}){
    const m2=area(region), status=Object.fromEntries(Object.keys(rows).map(k=>[k,source(k,region)]));
    const usable=k=>m2>0&&['ready','partial'].includes(status[k].state);
    const buildings=usable('buildings')?buildingStats(rows.buildings.rows,region,m2,p):null;
    const green=usable('green')?greenStats(rows.green.rows,region,m2):null;
    const roads=usable('roads')?roadStats(rows.roads.rows,region,m2,exclude):null;
    const selected=usable('points')?rows.points.rows.filter(r=>contains(region,r.parts.points[0])&&
      !contains(exclude,r.parts.points[0])&&(!pointTest||pointTest(r.parts.points[0]))):null;
    const points=selected?{count:selected.length,density:ratio(selected.length*1e6,m2),
      table:Object.entries(group(selected,r=>r.category)).map(([name,items])=>({name,count:items.length,share:ratio(items.length,selected.length)}))}:null;
    if(buildings && (buildings.m2-m2>tolerance(m2)||Math.abs(sum(buildings.table.map(r=>r.m2))-buildings.m2)>tolerance(buildings.m2)))
      warnings.push(`建築聯集與分類核對異常：區域 ${m2}，聯集 ${buildings.m2}。`);
    if(green?.m2!=null&&green.m2-m2>tolerance(m2)) warnings.push('綠地聯集面積超出統計區域。');
    return {m2,geometry:geographic(region,p),status,buildings,green,roads,points};
  }
  const core={ full:regionStats(scope), site:site.length?regionStats(site):null,
    around:site.length?regionStats(difference(scope,site),{exclude:site}):null };
  const missingSite=area(difference(site,scope));
  if(missingSite>tolerance(area(site)))warnings.push(`目前分析範圍未涵蓋基地 ${missingSite.toFixed(2)} m²，基地資料依來源涵蓋範圍決定是否可計算。`);
  let prior=current.scope?site:[];
  const initial=prior;
  const comparisons=widths.map((radius,i)=>{
    const next=projectArea(shape(radius),p);
    const bands={radius,from:i?widths[i-1]:0,total:regionStats(next),band:regionStats(difference(next,prior),{exclude:prior})};
    prior=next;return bands;
  });
  if(comparisons.length&&Math.abs(sum(comparisons.map(r=>r.band.m2))+area(initial)-comparisons.at(-1).total.m2)>tolerance(comparisons.at(-1).total.m2))
    warnings.push('獨立距離區間面積未能與累計範圍核對。');
  if(comparisons.length){
    const last=comparisons.at(-1), complete=last.total.roads;
    if(complete&&comparisons.every(row=>row.band.roads)){
      const base=initial.length?regionStats(initial).roads?.meters??0:0;
      const distributed=sum(comparisons.map(row=>row.band.roads.meters))+base;
      if(Math.abs(distributed-complete.meters)>tolerance(complete.meters))warnings.push(`道路區間長度核對異常：${distributed} m 與 ${complete.meters} m。`);
    }
  }
  const reference=current.scope&&design ? measureSite(design.geometry).representative : [current.lng,current.lat];
  const anchor=p.to(reference);
  const extent=Math.max(1,...scope.flat(2).map(([x,y])=>Math.hypot(x-anchor[0],y-anchor[1])))*2;
  let previous=[];
  const sectors=directions.map((name,i)=>{
    const vector=(angle)=>[anchor[0]+Math.sin(angle*Math.PI/180)*extent,anchor[1]+Math.cos(angle*Math.PI/180)*extent];
    const wedge=[[[anchor,vector(i*45-22.5),vector(i*45+22.5),anchor]]];
    const partition=intersection(scope,wedge);
    const stats=regionStats(partition,{exclude:previous,pointTest:([x,y])=>direction([x-anchor[0],y-anchor[1]])===i});
    // 方位點位以角度唯一歸屬，與道路共邊排除規則分開。
    if(stats.points){
      const hits=rows.points.rows.filter(r=>{const [x,y]=r.parts.points[0];return contains(scope,[x,y])&&direction([x-anchor[0],y-anchor[1]])===i;});
      stats.points={count:hits.length,density:ratio(hits.length*1e6,stats.m2),table:Object.entries(group(hits,r=>r.category))
        .map(([name,items])=>({name,count:items.length,share:ratio(items.length,hits.length)}))};
    }
    previous=union([previous,partition]);
    return {name,...stats};
  });
  if(Math.abs(sum(sectors.map(r=>r.m2))-scopeArea)>tolerance(scopeArea))warnings.push('八方位面積加總未能與完整範圍核對。');
  const received=(key)=>rows[key].rows;
  const dataQuality={
    buildings:{total:received('buildings').length,excluded:rows.buildings.excluded,
      unknownUse:countFlags(received('buildings'),r=>r.category==='未知機能'),
      unknownLevels:countFlags(received('buildings'),r=>missing(r.feature.properties.effectiveLevels??r.feature.properties.levels)),
      unknownHeight:countFlags(received('buildings'),r=>missing(r.feature.properties.effectiveHeight??r.feature.properties.height)),
      manualHeight:countFlags(received('buildings'),r=>!missing(r.feature.properties.manualHeight)),
      estimatedHeight:countFlags(received('buildings'),r=>!missing(r.feature.properties.estimatedHeight))},
    roads:{total:received('roads').length,excluded:rows.roads.excluded,unknownClass:countFlags(received('roads'),r=>r.category==='其他道路'),
      width:fieldStat(received('roads'),'width'),lanes:fieldStat(received('roads'),'lanes'),maxspeed:fieldStat(received('roads'),'maxspeed')},
    green:{total:received('green').length,excluded:rows.green.excluded,areas:countFlags(received('green'),r=>r.parts.area.length>0),
      unknownAccess:countFlags(received('green'),r=>!r.feature.properties.tags?.access)},
    points:{total:received('points').length,excluded:rows.points.excluded,unknownClass:countFlags(received('points'),r=>['未知','待分類'].includes(r.category)),missingName:fieldStat(received('points'),'name')}
  };
  const { buildings:qb,roads:qr,green:qg,points:qp }=dataQuality;
  qb.knownUse=opposite(qb.unknownUse);
  qb.knownLevels=opposite(qb.unknownLevels);
  qb.knownHeight=opposite(qb.unknownHeight);
  qr.knownClass=opposite(qr.unknownClass);
  qg.nonAreas=opposite(qg.areas);
  qg.knownAccess=opposite(qg.unknownAccess);
  qp.knownClass=opposite(qp.unknownClass);
  for(const key of Object.keys(dataQuality)){
    dataQuality[key].invalidGeometry=rows[key].invalid;
    dataQuality[key].excludedBuildingParts=rows[key].partsExcluded;
  }
  const first=nearest(rows,site,scope,distanceBasis).map(r=>({
    ...r,state:r.result?'observed':core.full.status[r.category==='公園'?'green':'points'].state==='ready'?'not-found':'unknown'
  }));
  return {version:1,generatedAt:new Date().toISOString(),site:design??null,analysisScope:current,sourceMetadata:coverage??null,
    dataVersions:{site:design?.version??null,buildingEditLatest:rows.buildings.rows.map(r=>r.feature.properties.editedAt).filter(Boolean).sort().at(-1)??null},
    buildingAudit:rows.buildings.rows.map(({feature,category})=>({
      id:feature.id??null, effectiveCategory:category, originalCategory:feature.properties.originalCategory??null,
      editedCategory:feature.properties.editedCategory??null, editSource:feature.properties.editSource??null,
      editedAt:feature.properties.editedAt??null, source:feature.properties.source??null
    })),
    regions:core,comparisons,sectors,reference,atOrigin:core.full.points?rows.points.rows.filter(r=>{const [x,y]=r.parts.points[0];return direction([x-anchor[0],y-anchor[1]])===null;}).length:null,
    nearest:first,dataQuality,missingSiteM2:missingSite,warnings:[...new Set(warnings)],
    calculationMetadata:{projection:'基地附近等距圓柱局部公尺近似',length:'m',area:'m²',density:'km/km²',artificialEdits:'依執行時的有效分類及高度',
      validity:'設計尺度估算，資料取得成功與來源幾何涵蓋不代表 OSM 完整收錄'}};
}

