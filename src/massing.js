import * as THREE from '../vendor/three.module.js';

function pathOf(ring, Path) {
  if(ring.length<4 || ring.some(([x,y])=>!Number.isFinite(x)||!Number.isFinite(y))) throw new Error('輪廓含無效座標');
  const path=new Path();
  path.moveTo(...ring[0]);
  for(const point of ring.slice(1,-1)) path.lineTo(...point);
  path.closePath();
  return path;
}

export function createMassing(host,onError) {
  const renderer=new THREE.WebGLRenderer({antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  host.append(renderer.domElement);
  const scene=new THREE.Scene();
  scene.background=new THREE.Color('#eeece5');
  const model=new THREE.Group(),light=new THREE.DirectionalLight('#fff7df',2);
  const fill=new THREE.HemisphereLight('#ffffff','#a7a097',2);
  scene.add(model,light,fill);
  light.position.set(-60,100,-35);
  const camera=new THREE.PerspectiveCamera(42,1,.5,12000);
  const target=new THREE.Vector3();
  let radius=210,phi=.85,theta=.7,home={x:0,z:0,radius:210};
  const events=new AbortController();
  const canvas=renderer.domElement;
  let drag;
  function paint() {
    const width=Math.max(1,host.clientWidth),height=Math.max(1,host.clientHeight);
    renderer.setSize(width,height,false);
    camera.aspect=width/height;
    camera.updateProjectionMatrix();
    const position=new THREE.Vector3().setFromSphericalCoords(radius,phi,theta);
    camera.position.copy(target).add(position);
    camera.lookAt(target);
    renderer.render(scene,camera);
  }
  const resize=new ResizeObserver(paint);
  resize.observe(host);
  const listen=(name,callback,options={})=>canvas.addEventListener(name,callback,{...options,signal:events.signal});
  listen('webglcontextlost',e=>{e.preventDefault();onError();});
  listen('contextmenu',e=>e.preventDefault());
  listen('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,pan:e.shiftKey||e.button!==0};});
  listen('pointerup',()=>{drag=null;});
  listen('pointercancel',()=>{drag=null;});
  listen('pointermove',e=>{
    if(!drag)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(drag.pan){
      const scale=radius*.0015;
      target.x-=scale*(dx*Math.cos(theta)+dy*Math.sin(theta));
      target.z+=scale*(dx*Math.sin(theta)-dy*Math.cos(theta));
    }else{
      theta-=dx*.008;
      phi=Math.max(.02,Math.min(1.5,phi-dy*.008));
    }
    drag.x=e.clientX;drag.y=e.clientY;paint();
  });
  listen('wheel',e=>{e.preventDefault();radius=Math.max(4,Math.min(6000,radius*Math.exp(e.deltaY*.001)));paint();},{passive:false});
  function clear() {
    model.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
    model.clear();
  }
  function polygon(poly,height,color,elevation=0) {
    const [shell,...holes]=poly, shape=pathOf(shell,THREE.Shape);
    shape.holes=holes.map(r=>pathOf(r,THREE.Path));
    const geometry=height?new THREE.ExtrudeGeometry(shape,{depth:height,bevelEnabled:false,steps:1}):new THREE.ShapeGeometry(shape);
    const material=height?new THREE.MeshLambertMaterial({color}):new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide});
    const mesh=new THREE.Mesh(geometry,material);
    mesh.rotation.x=-Math.PI/2;
    mesh.position.y=elevation;
    model.add(mesh);
  }
  function line(coords,color,elevation) {
    const vertices=coords.map(([x,y])=>new THREE.Vector3(x,elevation,-y));
    model.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(vertices),new THREE.LineBasicMaterial({color})));
  }
  function reset(top=false) {
    radius=home.radius;target.set(home.x,0,home.z);
    theta=top?0:.7;phi=top?.001:.85;
    paint();
  }
  return {
    setData(data,resetView=false){
      clear();
      const extent=data.bounds;
      const width=Math.max(extent.maxX-extent.minX,extent.maxY-extent.minY,30);
      home={x:(extent.minX+extent.maxX)/2,z:-(extent.minY+extent.maxY)/2,radius:width*1.75};
      const plane=new THREE.Mesh(new THREE.PlaneGeometry(Math.max(1000,width*3),Math.max(1000,width*3)),new THREE.MeshBasicMaterial({color:'#e8e5da'}));
      plane.rotation.x=-Math.PI/2;
      plane.position.set(home.x,-.06,home.z);model.add(plane);
      if(data.sun?.above)light.position.set(data.sun.east*200,data.sun.up*200,-data.sun.north*200);
      else light.position.set(-60,100,-35);
      let skipped=0;
      for(const item of [...data.green,...data.shadows,...data.buildings]){
        try {for(const poly of item.geometry)polygon(poly,item.height,item.color,item.elevation);}
        catch {skipped++;}
      }
      for(const coords of data.roads)line(coords,'#a6a092',.025);
      for(const poly of data.site)for(const ring of poly)line(ring,'#ad7770',.15);
      if(data.direction.length)line(data.direction,'#a97833',.2);
      if(resetView)reset();else paint();
      return skipped;
    },
    capture(){
      paint();
      const copy=document.createElement('canvas');
      copy.width=canvas.width;copy.height=canvas.height;
      copy.getContext('2d').drawImage(canvas,0,0);
      return copy;
    },
    reset,view:()=>({target:target.toArray(),radius,azimuth:theta,polarAngle:phi}),
    close(){events.abort();resize.disconnect();clear();renderer.dispose();renderer.forceContextLoss();canvas.remove();}
  };
}

