import clipping from '../vendor/polygon-clipping.js';
import { polygons } from './site-geometry.js';

export const polygonal = (g)=>['Polygon','MultiPolygon'].includes(g?.type);
const unit=Math.PI*6371000/180;
export function metric({lng,lat}) {
  const x=unit*Math.cos(lat*Math.PI/180);
  return { to:([a,b])=>[(a-lng)*x,(b-lat)*unit], from:([a,b])=>[a/x+lng,b/unit+lat] };
}
export const projectArea=(g,p)=>polygonal(g)?polygons(g).map(poly=>poly.map(r=>r.map(p.to))):[];
export const geographic=(multi,p)=>({type:'MultiPolygon',coordinates:multi.map(poly=>poly.map(r=>r.map(p.from)))});
export const intersection=(a,b)=>a.length&&b.length?clipping.intersection(a,b):[];
export const difference=(a,b)=>a.length&&b.length?clipping.difference(a,b):a;
export const union=(items)=>items.some(a=>a.length)?clipping.union(...items.filter(a=>a.length)):[];
export const segments=(r)=>r.slice(1).map((p,i)=>[r[i],p]);
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const dist=(a,b)=>Math.hypot(...sub(a,b));
const lerp=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const eps=1e-8;
export function area(g) {
  const ringArea=(r)=>Math.abs(segments(r).reduce((n,[a,b])=>n+cross(a,b),0))/2;
  return g.reduce((n,[r,...holes])=>n+ringArea(r)-holes.reduce((s,h)=>s+ringArea(h),0),0);
}
export function pointSegment(p,a,b) {
  const v=sub(b,a);
  const length=dot(v,v);
  return length?dist(p,lerp(a,b,Math.max(0,Math.min(1,dot(sub(p,a),v)/length)))):dist(p,a);
}
function ray(p,r) {
  let inside=false;
  for(const [a,b] of segments(r)){
    if(pointSegment(p,a,b)<eps) return 2;
    if((a[1]>p[1])!==(b[1]>p[1]) && p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) inside=!inside;
  }
  return inside?1:0;
}
export function contains(g,p) {
  return g.some(([r,...holes])=>ray(p,r)>0&&!holes.some(h=>ray(p,h)===1));
}
function cuts(a,b,c,d) {
  const v=sub(b,a),w=sub(d,c), delta=sub(c,a), det=cross(v,w), length=dot(v,v);
  if(!length) return [];
  if(Math.abs(det)<eps){
    if(Math.abs(cross(delta,v))>=eps) return [];
    return [dot(delta,v)/length,dot(sub(d,a),v)/length].filter(t=>t>=0&&t<=1);
  }
  const t=cross(delta,w)/det, u=cross(delta,v)/det;
  return t>=0&&t<=1&&u>=0&&u<=1?[t]:[];
}
export const areaEdges=(g)=>g.flatMap(poly=>poly.flatMap(segments));
export function clippedLength(lines,g,boundary=areaEdges(g),exclude=[]) {
  let length=0;
  for(const line of lines) for(const [a,b] of segments(line)){
    const stops=[0,1,...boundary.flatMap(([c,d])=>cuts(a,b,c,d))].sort((x,y)=>x-y);
    for(let i=1;i<stops.length;i++){
      const alpha=stops[i-1], beta=stops[i];
      if(beta-alpha<eps) continue;
      const middle=lerp(a,b,(alpha+beta)/2);
      if(contains(g,middle) && !contains(exclude,middle)) length+=dist(a,b)*(beta-alpha);
    }
  }
  return length;
}
export function geometryParts(g,p) {
  if(polygonal(g)) return {area:projectArea(g,p),lines:[],points:[]};
  if(g.type==='Point') return {area:[],lines:[],points:[p.to(g.coordinates)]};
  return {area:[],lines:(g.type==='LineString'?[g.coordinates]:g.coordinates).map(l=>l.map(p.to)),points:[]};
}
export function shortest(a,b) {
  const aEdges=[...areaEdges(a.area),...a.lines.flatMap(segments)],bEdges=[...areaEdges(b.area),...b.lines.flatMap(segments)];
  const aPts=[...a.points,...aEdges.map(([p])=>p)],bPts=[...b.points,...bEdges.map(([p])=>p)];
  if(aPts.some(p=>contains(b.area,p))||bPts.some(p=>contains(a.area,p))) return 0;
  let minimum=Infinity;
  for(const [p,q] of aEdges) for(const [u,v] of bEdges){
    if(cuts(p,q,u,v).length || [pointSegment(p,u,v),pointSegment(q,u,v),pointSegment(u,p,q),pointSegment(v,p,q)].some(d=>d<eps)) return 0;
    minimum=Math.min(minimum,pointSegment(p,u,v),pointSegment(q,u,v),pointSegment(u,p,q),pointSegment(v,p,q));
  }
  for(const p of a.points){
    for(const q of b.points) minimum=Math.min(minimum,dist(p,q));
    for(const [u,v] of bEdges) minimum=Math.min(minimum,pointSegment(p,u,v));
  }
  for(const q of b.points) for(const [u,v] of aEdges) minimum=Math.min(minimum,pointSegment(q,u,v));
  return Number.isFinite(minimum)?minimum:null;
}
export function bearing([x,y]) {
  if(Math.hypot(x,y)<eps) return null;
  return (Math.atan2(x,y)*180/Math.PI+360)%360;
}
export const direction=(point)=>{const v=bearing(point);return v===null?null:Math.floor((v+22.5)/45)%8;};

