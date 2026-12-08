import { geographic, union } from './quant-geometry.js';
import { heightMeters, recordedBuilding } from './height-data.js';
export { heightMeters };

export const heightBands=[
  {key:'low',label:'0–未滿 6 m',color:'#DCE5E4',limit:6},
  {key:'mid',label:'6–未滿 12 m',color:'#BACDCE',limit:12},
  {key:'twelve',label:'12–未滿 24 m',color:'#91AAB4',limit:24},
  {key:'twentyfour',label:'24–未滿 36 m',color:'#688796',limit:36},
  {key:'high',label:'36 m 以上',color:'#405F73',limit:Infinity},
  {key:'unknown',label:'未知高度',color:'#C5C5BF'}
];

export function heightBand(value) {
  const meters=heightMeters(value);
  return meters==null?heightBands.at(-1):heightBands.find(b=>meters<b.limit);
}
export function heightReading(feature) {
  const p=feature.properties??{};
  const values=[
    ['人工調查',heightMeters(p.manualHeight)],
    ['推估',heightMeters(p.estimatedHeight)],
    ['原始記錄',recordedBuilding(p).meters]
  ];
  const first=values.find(([,v])=>v!=null&&v!=='');
  const meters=heightMeters(first?.[1]);
  return {meters,source:meters==null?'未知':first[0],band:heightBand(meters).key};
}
export function sceneHeight(feature, assume, input) {
  const data=heightReading(feature);
  if(data.meters!=null||!assume)return data;
  const meters=heightMeters(input);
  return meters==null?data:{meters,source:'假設示意',band:'unknown'};
}
export function assumptionMeters(mode,height,levels,perLevel) {
  if(mode!=='levels')return heightMeters(height);
  const count=Number(levels), per=heightMeters(perLevel);
  return Number.isInteger(count)&&count>0&&count<=300&&per!=null
    ? heightMeters(Number((count*per).toFixed(3))) : null;
}
export function heightStats(features) {
  const rows=features.map(heightReading);
  const known=rows.filter(r=>r.meters!=null);
  return {
    total:rows.length,valid:known.length,manual:known.filter(r=>r.source==='人工調查').length,
    estimated:known.filter(r=>r.source==='推估').length,original:known.filter(r=>r.source==='原始記錄').length,
    unknown:rows.length-known.length,average:known.length?known.reduce((sum,r)=>sum+r.meters,0)/known.length:null,
    max:known.length?Math.max(...known.map(r=>r.meters)):null,
    bands:Object.fromEntries(heightBands.map(b=>[b.key,rows.filter(r=>r.band===b.key).length]))
  };
}

const rad=Math.PI/180;
const wrap=(n,max)=>((n%max)+max)%max;
export function solarPosition({lat,lng,date,time,offset}) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(time)||
     ![lat,lng,offset].every(Number.isFinite)||Math.abs(lat)>90||Math.abs(lng)>180||offset< -12||offset>14) return null;
  const [year,month,day]=date.split('-').map(Number),[hour,minute]=time.split(':').map(Number);
  const calendar=new Date(`${date}T00:00:00Z`);
  if(calendar.getUTCMonth()+1!==month||calendar.getUTCDate()!==day||hour>23||minute>59)return null;
  const start=Date.parse(`${String(year).padStart(4,'0')}-01-01T00:00:00Z`);
  const leap=year%4===0&&(year%100!==0||year%400===0);
  const gamma=2*Math.PI/(leap?366:365)*((calendar-start)/86400000+(hour+minute/60-12)/24);
  const eq=229.18*(.000075+.001868*Math.cos(gamma)-.032077*Math.sin(gamma)-.014615*Math.cos(2*gamma)-.040849*Math.sin(2*gamma));
  const dec=.006918-.399912*Math.cos(gamma)+.070257*Math.sin(gamma)-.006758*Math.cos(2*gamma)+.000907*Math.sin(2*gamma)-.002697*Math.cos(3*gamma)+.00148*Math.sin(3*gamma);
  const ha=(wrap(hour*60+minute+eq+4*lng-60*offset,1440)/4-180)*rad;
  const phi=lat*rad;
  const east=-Math.cos(dec)*Math.sin(ha);
  const north=Math.cos(phi)*Math.sin(dec)-Math.sin(phi)*Math.cos(dec)*Math.cos(ha);
  const up=Math.sin(phi)*Math.sin(dec)+Math.cos(phi)*Math.cos(dec)*Math.cos(ha);
  const altitude=Math.asin(Math.min(1,Math.max(-1,up)))/rad;
  const azimuth=Math.hypot(east,north)<1e-10?null:wrap(Math.atan2(east,north)/rad,360);
  return {azimuth,altitude,east,north,up,above:altitude>0};
}
export const shadowLimit=350;
export function shadowVector(sun,height) {
  if(!sun?.above||height==null)return null;
  const horizontal=Math.hypot(sun.east,sun.north);
  if(horizontal<1e-10)return null;
  const length=height*horizontal/sun.up;
  const used=Math.min(length,shadowLimit);
  return {east:-sun.east/horizontal*used,north:-sun.north/horizontal*used,length,clipped:length>shadowLimit};
}

export function shadowFootprint(multipolygon,vector) {
  const shift=([x,y])=>[x+vector.east,y+vector.north];
  const translated=multipolygon.map(poly=>poly.map(r=>r.map(shift)));
  const swept=[];
  for(const polygon of multipolygon)for(const ring of polygon)for(let i=1;i<ring.length;i++){
    const a=ring[i-1],b=ring[i];
    if(Math.abs((b[0]-a[0])*vector.north-(b[1]-a[1])*vector.east)<1e-8)continue;
    swept.push([[a,b,shift(b),shift(a),a]]);
  }
  return union([multipolygon,translated,swept]);
}
export function geographicShadows(shadows,projection) {
  return shadows.map(g=>({type:'Feature',properties:{},geometry:geographic(g,projection)}));
}

