import { distanceMeters } from './analysis.js';
import { buildingDistance, footprintArea } from './buildings.js';

export const labels = { roads:'道路層級', traffic:'交通節點', green:'綠地與公共開放空間' };
export const colors = {
  roads:{'高速及快速道路':'#945D55','主要道路':'#B87869','次要道路':'#D0A078','地區道路':'#D5BF8C','住宅道路及巷弄':'#B7B5AD','人行步道':'#8FA58F','自行車道':'#819DAA','其他道路':'#C9C9C3'},
  traffic:{'公車站':'#977255','捷運站':'#797596','火車站':'#636e89','停車場':'#829397','自行車租借站':'#758b59','其他交通設施':'#8f887d'},
  green:{'公園':'#91A88B','草地':'#B4C39C','森林及自然植被':'#718D76','廣場':'#C7C0A7','運動及遊憩空間':'#A9B8A0','河流及水域':'#8DAEBB','其他開放空間':'#C7CBB7'}
};

const roadRules = [
 ['高速及快速道路', ['motorway','trunk','motorway_link','trunk_link']], ['主要道路',['primary','primary_link']],
 ['次要道路',['secondary','secondary_link']], ['地區道路',['tertiary','tertiary_link','unclassified']],
 ['住宅道路及巷弄',['residential','living_street','service']], ['人行步道',['pedestrian','footway','steps']],
 ['自行車道',['cycleway']]
];
export const roadClass = (highway) => roadRules.find(([, tags]) => tags.includes(highway))?.[0] ?? '其他道路';

export function greenClass(t) {
  if (t.waterway || ['water','wetland'].includes(t.natural) || ['reservoir','basin'].includes(t.landuse)) return '河流及水域';
  if (t.leisure === 'park') return '公園';
  if (['grass','meadow','grassland'].includes(t.landuse) || t.natural === 'grassland') return '草地';
  if (['wood','scrub','heath'].includes(t.natural) || t.landuse === 'forest') return '森林及自然植被';
  if (t.place === 'square' || (t.highway === 'pedestrian' && t.area === 'yes')) return '廣場';
  if (['pitch','playground','sports_centre','recreation_ground'].includes(t.leisure) || t.landuse === 'recreation_ground') return '運動及遊憩空間';
  if (['garden','nature_reserve','common'].includes(t.leisure)) return '其他開放空間';
  return null;
}

export function trafficClass(t) {
  if (t.amenity === 'bicycle_rental') return '自行車租借站';
  if (['parking','parking_entrance'].includes(t.amenity)) return '停車場';
  if (t.station === 'subway' || t.railway === 'subway_entrance' || t.subway === 'yes') return '捷運站';
  if (['station','halt','tram_stop'].includes(t.railway) || t.train === 'yes') return '火車站';
  if (t.highway === 'bus_stop' || t.amenity === 'bus_station' || t.bus === 'yes') return '公車站';
  return t.public_transport || t.railway || t.amenity === 'ferry_terminal' ? '其他交通設施' : null;
}

export function publicAccess(access) {
  if (['yes','permissive','public','designated'].includes(access)) return `具通行標記（${access}）`;
  return access ? `限制或其他條件（${access}）` : '未知';
}

const validPoint = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0])<=180 && Math.abs(p[1])<=90;
const validLine = (line) => Array.isArray(line) && line.length >= 2 && line.every(validPoint);
const validPoly = (poly) => Array.isArray(poly) && poly.length && poly.every(r => validLine(r) && r.length>=4 && r[0][0]===r.at(-1)[0] && r[0][1]===r.at(-1)[1]);
export function validGeometry(g) {
  const c = g?.coordinates;
  switch(g?.type) {
    case 'Point': return validPoint(c);
    case 'LineString': return validLine(c);
    case 'MultiLineString': return Array.isArray(c) && c.length > 0 && c.every(validLine);
    case 'Polygon': return Boolean(validPoly(c));
    case 'MultiPolygon': return Array.isArray(c) && c.length > 0 && c.every(validPoly);
    default: return false;
  }
}

export function featureDistance(g, site) {
  if (g.type === 'Point') return distanceMeters(site, { longitude:g.coordinates[0], latitude:g.coordinates[1] });
  if (g.type.endsWith('Polygon')) return buildingDistance(g, site);
  const scale = Math.PI * 6371000/180;
  let nearest = Infinity;
  for (const line of g.type === 'LineString' ? [g.coordinates] : g.coordinates) {
    let prev;
    for(const [lon,lat] of line) {
      const x = (((lon-site.lng+540)%360)-180)*scale*Math.cos(site.lat*Math.PI/180), y=(lat-site.lat)*scale;
      if(prev) {
        const dx=x-prev[0],dy=y-prev[1], square=dx*dx+dy*dy;
        const t=square ? Math.max(0,Math.min(1,-(prev[0]*dx+prev[1]*dy)/square)) : 0;
        nearest=Math.min(nearest,Math.hypot(prev[0]+dx*t,prev[1]+dy*t));
      }
      prev=[x,y];
    }
  }
  return nearest;
}

export function spatialPopup(feature, current) {
  const p=feature.properties, g=feature.geometry;
  const container=document.createElement('div');
  const row=(name,value)=>{
    const item=document.createElement('div');
    item.textContent=`${name}：${value || '未知'}`;
    container.append(item);
  };
  row('名稱',p.name ?? (p.kind==='road' ? '未命名道路' : '未命名地物'));
  row('分類',p.category); row('幾何',g.type);
  if(p.kind==='road') {
    for (const [name,key] of [['OSM highway','highway'],['原始寬度','width'],['原始車道數','lanes'],['單行資訊','oneway'],['原始速限','maxspeed']]) row(name,p.tags[key]);
    row('分類口徑','OSM 功能層級，線寬僅供圖面辨識');
  }
  if(p.kind==='green') {
    row('公共使用資訊',publicAccess(p.tags.access));
    if(g.type.endsWith('Polygon')) row('完整輪廓面積',`${Math.round(footprintArea(g)).toLocaleString('zh-TW')} m²（完整輪廓）`);
  }
  row('基地距離',`${Math.round(featureDistance(g, current))} 公尺（${g.type==='Point' ? '球面點距' : '局部投影最近距離'}）`);
  row('來源與取得時間',`${p.source ?? '未知'} · ${p.fetched_at ?? '未知'}`);
  row('分類依據',p.classification_basis);
  const d=document.createElement('details'), s=document.createElement('summary'), pre=document.createElement('pre');
  s.textContent='原始 OSM 標籤'; pre.textContent=JSON.stringify(p.tags,null,2);d.append(s,pre);container.append(d);
  return container;
}

