import { distanceMeters } from './analysis.js';
import { footprintArea } from './buildings.js';

export const polygons = (g) => g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
const rad=Math.PI/180, unit=6371000*rad;
const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const edges=(r)=>r.slice(1).map((p,i)=>[r[i],p]);
const area2=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
function intersects(a,b,c,d) {
  if (Math.max(a[0],b[0])<Math.min(c[0],d[0]) || Math.max(c[0],d[0])<Math.min(a[0],b[0]) ||
      Math.max(a[1],b[1])<Math.min(c[1],d[1]) || Math.max(c[1],d[1])<Math.min(a[1],b[1])) return false;
  return area2(a,b,c)*area2(a,b,d)<=0 && area2(c,d,a)*area2(c,d,b)<=0;
}
function inside(p,r) {
  let value=false;
  for(const [a,b] of edges(r)) {
    if ((a[1]>p[1]) !== (b[1]>p[1]) && p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) value=!value;
  }
  return value;
}
const contains=(p,poly)=>inside(p,poly[0])&&!poly.slice(1).some(r=>inside(p,r));
const meets=(a,b)=>edges(a).some(([x,y])=>edges(b).some(([u,v])=>intersects(x,y,u,v)));

export function validateSite(g) {
  if (!['Polygon','MultiPolygon'].includes(g?.type)) throw new Error('基地須為 Polygon 或 MultiPolygon。');
  const list=polygons(g);
  if(!Array.isArray(list)||!list.length) throw new Error('基地沒有幾何。');
  for(const poly of list) {
    if(!Array.isArray(poly)||!poly.length) throw new Error('基地缺少外環。');
    for(const ring of poly) {
      if(!Array.isArray(ring)||ring.length<4) throw new Error('每個環至少需要三個不同頂點。');
      if(!ring.every(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85))
        throw new Error('座標超出支援範圍。請先轉為 WGS 84 十進制度，經度在前、緯度在後。');
      if(!same(ring[0],ring.at(-1))) throw new Error('多邊形未閉合。');
      const segments=edges(ring);
      for(let i=0;i<segments.length;i++) {
        const [a,b]=segments[i];
        if(same(a,b)) throw new Error('存在連續重複頂點。');
        if(Math.abs(a[0]-b[0])>180) throw new Error('本版未支援跨換日線基地。');
        for(let j=i+2;j<segments.length;j++) {
          if(i===0&&j===segments.length-1) continue;
          if(intersects(a,b,...segments[j])) throw new Error('多邊形有自我交叉或頂點接觸。');
        }
      }
      if(!ring.slice(2,-1).some(p=>area2(ring[0],ring[1],p)!==0)) throw new Error('多邊形零面積或頂點共線。');
    }
    const [outer,...holes]=poly;
    for(const [i,h] of holes.entries()) {
      if(!inside(h[0],outer)||meets(h,outer)||holes.slice(0,i).some(r=>meets(h,r)||inside(h[0],r)||inside(r[0],h)))
        throw new Error('孔洞與外環或其他孔洞交叉、接觸、重疊或位於外部。');
    }
  }
  for(const [i,a] of list.entries()) for(const b of list.slice(0,i)) {
    if(a.some(r=>b.some(s=>meets(r,s)))||contains(a[0][0],b)||contains(b[0][0],a)) throw new Error('MultiPolygon 區塊重疊或接觸。');
  }
  if(!(footprintArea(g)>0)) throw new Error('基地面積須大於零。');
  return g;
}

export function siteCandidates(input) {
  if(input?.crs) throw new Error('請先轉為標準 WGS 84 GeoJSON，移除舊式 CRS 欄位。');
  const items=input?.type==='FeatureCollection'?input.features:[input];
  if(!Array.isArray(items)) throw new Error('GeoJSON FeatureCollection 格式錯誤。');
  const options=items.flatMap((f,i)=>{
    const geometry=f?.type==='Feature'?f.geometry:f;
    if(f?.properties?.role==='analysis'||!['Polygon','MultiPolygon'].includes(geometry?.type)) return [];
    if(f.crs||geometry.crs) throw new Error('請先轉為標準 WGS 84 GeoJSON。');
    return [{ name:String(f?.properties?.name||`基地 ${i+1}`), geometry }];
  });
  if(!options.length) throw new Error('檔案中沒有可匯入的基地面。');
  return options;
}

export const edgeDistance=(a,b)=>distanceMeters({lng:a[0],lat:a[1]},{longitude:b[0],latitude:b[1]});
function representative(list) {
  let best, width=0;
  for(const poly of list) {
    const ys=[...new Set(poly.flat().map(p=>p[1]))].sort((a,b)=>a-b);
    for(let i=1;i<ys.length;i++) {
      const y=(ys[i-1]+ys[i])/2;
      const xs=poly.flatMap(r=>edges(r).filter(([a,b])=>(a[1]>y)!==(b[1]>y))
        .map(([a,b])=>a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]))).sort((a,b)=>a-b);
      for(let j=1;j<xs.length;j+=2) {
        const w=(xs[j]-xs[j-1])*Math.cos(y*rad);
        if(w>width){width=w;best=[(xs[j]+xs[j-1])/2,y];}
      }
    }
  }
  return best;
}

export function measureSite(g) {
  const list=polygons(g);
  const measurements=list.flatMap((poly,i)=>poly.flatMap((r,j)=>edges(r).map(([a,b],k)=>({
    a,b,from:`${i+1}.${j+1}.${k+1}`,to:`${i+1}.${j+1}.${(k+1)%(r.length-1)+1}`,
    hole:j>0,meters:edgeDistance(a,b)
  }))));
  const length=(hole)=>measurements.filter(e=>e.hole===hole).reduce((sum,e)=>sum+e.meters,0);
  const outer=length(false),holes=length(true);
  return { area:footprintArea(g),outer,holes,total:outer+holes,vertices:measurements.length,
    edges:measurements,representative:representative(list) };
}

export function localProjection([lng,lat]) {
  return ([x,y])=>[(x-lng)*unit*Math.cos(lat*rad),(y-lat)*unit];
}

export function siteSvg(g,m,dimensions) {
  const project=localProjection(m.representative);
  const projected=polygons(g).map(poly=>poly.map(r=>r.map(project)));
  const pts=projected.flat(2);
  const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
  const minX=Math.min(...xs), maxY=Math.max(...ys);
  const width=Math.max(...xs)-minX,height=maxY-Math.min(...ys);
  const scale=700/Math.max(width,height);
  const point=(p)=>[(p[0]-minX)*scale+75,(maxY-p[1])*scale+75];
  const paths=projected.map(poly=>`<path d="${poly.map(r=>`M ${r.map(p=>point(p).join(',')).join(' L ')} Z`).join(' ')}" fill="#ad7770" fill-opacity=".2" stroke="#ad7770" fill-rule="evenodd"/>`);
  const valid=dimensions?m.edges.flatMap(({a,b,from,meters})=>{
    const [x,y]=point(project(a)),[u,v]=point(project(b));
    return [`<text x="${x+4}" y="${y-5}">${from}</text>`,`<text x="${(x+u)/2}" y="${(y+v)/2+13}">${meters.toFixed(2)} m</text>`];
  }):[];
  const scaleMeters=10**Math.floor(Math.log10(Math.max(width,height)/4));
  const y=height*scale+111;
  if(dimensions) valid.push(`<line x1="75" y1="${y}" x2="${75+scaleMeters*scale}" y2="${y}" stroke="#41443e"/><text x="75" y="${y+15}">${scaleMeters} m · 北向上</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width*scale+150} ${height*scale+150}"><metadata>WGS 84 local equirectangular; origin=${m.representative.join(',')}; ${scale} SVG units per meter; north up</metadata>${paths.join('')}<g font-size="12" fill="#41443e">${valid.join('')}</g></svg>`;
}

