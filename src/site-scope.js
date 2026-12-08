import buffer from '../vendor/turf-buffer.js';
import intersects from '../vendor/turf-intersects.js';
import { distanceMeters } from './analysis.js';
import { polygons } from './site-geometry.js';

export function bufferSite(site, meters) {
  const feature=buffer(site.geometry,meters/1000,{steps:24});
  if(!feature?.geometry || !['Polygon','MultiPolygon'].includes(feature.geometry.type)) throw new Error('無法建立有效緩衝範圍。');
  const points=polygons(feature.geometry).flat(2);
  const bounds=points.reduce(([w,s,e,n],[lng,lat])=>[Math.min(w,lng),Math.min(s,lat),Math.max(e,lng),Math.max(n,lat)],
    [Infinity,Infinity,-Infinity,-Infinity]);
  const [w,s,e,n]=bounds;
  if(e-w>180||n>85||s<-85) throw new Error('緩衝範圍超出此地圖支援的座標。');
  const center={lng:(w+e)/2,lat:(s+n)/2};
  const radius=Math.ceil(Math.max(...[[w,s],[w,n],[e,s],[e,n]].map(([longitude,latitude])=>
    distanceMeters(center,{longitude,latitude}))))+1;
  return {geometry:feature.geometry,...center,radius};
}

export function inScope(feature, scope) {
  return intersects(feature.geometry, scope);
}

export function circleGeometry({ lat,lng,radius }) {
  const rad=Math.PI/180,d=radius/6371000,y=lat*rad,x=lng*rad;
  const ring=Array.from({length:96},(_,i)=>{
    const a=2*Math.PI*i/96;
    const v=Math.asin(Math.sin(y)*Math.cos(d)+Math.cos(y)*Math.sin(d)*Math.cos(a));
    const u=x+Math.atan2(Math.sin(a)*Math.sin(d)*Math.cos(y),Math.cos(d)-Math.sin(y)*Math.sin(v));
    return [((u/rad+540)%360)-180,v/rad];
  });
  return {type:'Polygon',coordinates:[[...ring.reverse(),ring[0]]]};
}

export function scopeKey(q) {
  return q.scope ? JSON.stringify([q.siteVersion,q.lat,q.lng,q.radius,q.queryLat,q.queryLng,q.queryRadius,q.scope]) : '';
}

