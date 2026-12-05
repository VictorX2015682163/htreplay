import * as THREE from './vendor/three.module.js';
import {createOperator} from './operators.js';

const teamColors={A:0x99e76e,B:0xf38477,C:0x76c3fa,D:0xe9bd66};
const up=new THREE.Vector3(0,1,0);
export function createStudioView(session,notify){
  const {scene,world,camera,renderer,sky}=session, group=new THREE.Group(),objects=new Map();
  const ray=new THREE.Raycaster(),v=new THREE.Vector3(),direction=new THREE.Vector3();
  scene.add(group);group.visible=false;
  let active=false,mode='free',scale=150,focus=new THREE.Vector3(-110,12,0),settings={fov:65,sensitivity:1,bright:false},lastStamp=0;
  let lastQuality=null,lastDistance=0;
  const ortho=new THREE.OrthographicCamera(-200,200,150,-150,.1,2000);
  function viewCam(){return mode==='top'?ortho:camera;}
  function setCamera(){
    camera.rotation.order='YXZ'; camera.fov=settings.fov;camera.updateProjectionMatrix();
    const aspect=camera.aspect;Object.assign(ortho,{left:-scale*aspect,right:scale*aspect,top:scale,bottom:-scale});
    ortho.position.copy(focus).addScaledVector(up,650);ortho.up.set(0,0,-1);ortho.lookAt(focus);ortho.updateProjectionMatrix();
  }
  function overview(){focus.set(-108,10,5);scale=270;camera.position.set(-106,195,202);camera.lookAt(focus);setCamera();}
  function center(o){if(!o)return;focus.set(o.x,o.y+.8,o.z);scale=Math.min(scale,28);camera.position.copy(focus).add(new THREE.Vector3(4,3.5,6));camera.lookAt(focus);setCamera();}
  function clearShapes(entry){
    entry.route=null;entry.measure=[];
    for(const child of [...entry.shapes.children]){child.geometry?.dispose();child.material?.map?.dispose();child.material?.dispose();entry.shapes.remove(child);}
  }
  function line(points,color,entry){
    const obj=new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),new THREE.LineBasicMaterial({color}));
    entry.shapes.add(obj);return obj;
  }
  function routeStrip(points,color,owner,centimetres,dashed){
    const coordinates=[],half=(centimetres||12)/200;let travelled=0;
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],dx=b.x-a.x,dz=b.z-a.z,length=a.distanceTo(b),horizontal=Math.hypot(dx,dz);
      if(horizontal<.001)continue;
      const ex=-dz/horizontal*half,ez=dx/horizontal*half;
      function vertex(d,side){const f=d/length;coordinates.push(a.x+dx*f+ex*side,a.y+(b.y-a.y)*f,a.z+dz*f+ez*side);}
      for(let d=0;d<length;){
        const phase=(travelled+d) % 1, next=dashed?Math.min(length,d+Math.max(.001,(phase<.65?.65:1)-phase)):length;
        if(!dashed||phase<.65){vertex(d,-1);vertex(next,-1);vertex(next,1);vertex(d,-1);vertex(next,1);vertex(d,1);}
        d=next;
      }
      travelled+=length;
    }
    const geom=new THREE.BufferGeometry();geom.setAttribute('position',new THREE.Float32BufferAttribute(coordinates,3));
    const mesh=new THREE.Mesh(geom,new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide}));owner.shapes.add(mesh);return mesh;
  }
  function label(text,color){
    const c=document.createElement('canvas');c.width=Math.max(100,Math.min(480,40+text.length*34));c.height=64;const ctx=c.getContext('2d');ctx.fillStyle='rgba(13,20,17,.8)';ctx.fillRect(0,0,c.width,64);
    ctx.fillStyle=color;ctx.font='bold 30px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,c.width/2,32,c.width-8);
    const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;
    const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map,depthTest:false}));sprite.renderOrder=5;return sprite;
  }
  function sync(list,selected,draft,display){
    const ids=new Set(list.map(o=>o.id));
    for(const [id,e] of objects)if(!ids.has(id)){clearShapes(e);e.operator?.dispose();group.remove(e.root);objects.delete(id);}
    for(const o of list){
      let e=objects.get(o.id);if(!e){e={root:new THREE.Group(),shapes:new THREE.Group()};e.root.add(e.shapes);objects.set(o.id,e);group.add(e.root);}
      e.object=o;e.root.visible=!o.hidden;e.root.position.set(o.x,o.y,o.z);e.root.userData.objectId=o.id;
      if(o.kind==='actor'&&e.model!==o.model){
        e.operator?.dispose();e.operator=null;e.model=o.model;
        createOperator(o.model).then(operator=>{if(objects.get(o.id)!==e||e.model!==o.model){operator.dispose();return;}e.operator=operator;e.root.add(operator.root);transform(o.id,e.object);}).catch(err=>{e.model=null;notify(err.message)});
      }
      clearShapes(e);const color=new THREE.Color(o.color||teamColors[o.team]||0xffc969),selectedHere=o.id===selected;
      const ringRadius=o.kind==='smoke'?o.radius:o.kind==='actor'?.6:.85;
      const circle=Array.from({length:65},(_,i)=>new THREE.Vector3(Math.sin(i*Math.PI/32)*ringRadius,.09,Math.cos(i*Math.PI/32)*ringRadius));
      const ring=line(circle,selectedHere?0xffffff:color,e);ring.userData.objectId=o.id;
      if(o.kind==='smoke'){
        const shape=new THREE.Mesh(new THREE.CylinderGeometry(o.radius,o.radius,o.height,32),new THREE.MeshBasicMaterial({color,transparent:true,opacity:o.opacity,depthWrite:false,side:THREE.DoubleSide}));
        shape.position.y=o.height/2;e.shapes.add(shape);
      }
      if(o.kind==='marker'){
        const pin=new THREE.Mesh(new THREE.OctahedronGeometry(.42),new THREE.MeshBasicMaterial({color}));pin.position.y=.92;e.shapes.add(pin);
      }
      if(display.names){const caption=o.kind==='smoke'&&display.distances&&o.showDistance!==false?o.name+' · '+o.radius+' m × '+o.height+' m':o.name;e.tag=label(caption,'#'+color.getHexString());e.tag.position.y=o.kind==='smoke'?o.height+.5:2.5;e.shapes.add(e.tag);}else e.tag=null;
      if(o.kind==='actor'){
        const points=draft&&selectedHere?draft:o.route;
        if(points.length){
          const points3=[new THREE.Vector3(0,.12,0),...points.map(p=>new THREE.Vector3(p.x-o.x,p.y-o.y+.12,p.z-o.z))];e.route=routeStrip(points3,color,e,o.lineWidth,o.dashed);
          if(display.distances&&o.showDistance!==false){
            let total=0;for(let i=1;i<points3.length;i++){const dist=points3[i].distanceTo(points3[i-1]);total+=dist;const l=label(dist.toFixed(1)+' m','#e1e9de');l.position.copy(points3[i-1]).lerp(points3[i],.5).y+=.45;e.shapes.add(l);e.measure.push(l);}
            const l=label('全长 '+total.toFixed(1)+' m','#dcf7ca');l.position.copy(points3.at(-1)).y+=.95;e.shapes.add(l);e.measure.push(l);
          }
          if(selectedHere)for(const p of points3.slice(1)){const dot=new THREE.Mesh(new THREE.SphereGeometry(.22,8,6),new THREE.MeshBasicMaterial({color}));dot.userData.routeNode=true;dot.position.copy(p);e.shapes.add(dot);}
        }
        if(display.lines||o.sight||o.showFov){
          const eye=new THREE.Vector3(o.x,o.y+(o.pose==='Prone'?.45:o.pose==='Crouching'?1.05:1.63),o.z);
          const forward=new THREE.Vector3(-Math.sin(o.yaw+o.lookYaw)*Math.cos(o.pitch),Math.sin(o.pitch),-Math.cos(o.yaw+o.lookYaw)*Math.cos(o.pitch));
          ray.set(eye,forward);ray.far=o.reach;
          const hit=ray.intersectObjects(world.group.children.filter(m=>m.isMesh&&m.visible),false)[0];
          const a=eye.clone().sub(e.root.position);const reach=hit?.distance??o.reach;
          if(display.lines||o.sight)line([a,a.clone().addScaledVector(forward,reach)],color,e);
          if(display.distances&&o.showDistance!==false){const l=label((hit?'命中 ':'未命中 ')+reach.toFixed(1)+' m','#dcf7ca');l.position.copy(a).addScaledVector(forward,reach*.5);e.shapes.add(l);e.measure.push(l);}
          if(o.showFov){const points=[a];for(let i=0;i<=24;i++)points.push(a.clone().addScaledVector(forward.clone().applyAxisAngle(up,(i/24-.5)*(o.viewFov||65)*Math.PI/180),reach));points.push(a);line(points,color,e);}
        }
      }
      transform(o.id,o);
    }
  }
  function transform(id,p){
    const e=objects.get(id);if(!e)return;e.root.position.set(p.x,p.y,p.z);
    if(e.route){
      const offset=e.route.position.set(e.object.x-p.x,e.object.y-p.y,e.object.z-p.z);
      for(const marker of [...e.measure,...e.shapes.children.filter(c=>c.userData.routeNode)]){marker.userData.origin??=marker.position.clone();marker.position.copy(marker.userData.origin).add(offset);}
    }
    if(e.operator){e.operator.root.rotation.y=p.yaw;if(p.motionTime===undefined){e.operator.setPose(p.pose);e.operator.look(p.lookYaw||0,p.pitch||0,p.pose==='Prone'?0:p.lean||0);}else e.operator.setFrame(p);}
  }
  function aimAt(p){mode='first';camera.position.set(p.x,p.y+(p.pose==='Prone'?.45:p.pose==='Crouching'?1.05:1.63),p.z);
    camera.rotation.set(p.pitch||0,p.yaw+(p.lookYaw||0),-(p.lean||0)*.17,'YXZ');}
  function pick(x,y,onlyFloor=false){
    const canvas=renderer.domElement,r=canvas.getBoundingClientRect(),cam=viewCam();cam.updateMatrixWorld();ray.far=2000;
    ray.setFromCamera({x:2*(x-r.left)/r.width-1,y:1-2*(y-r.top)/r.height},cam);
    if(!onlyFloor)for(const hit of ray.intersectObjects(group.children,true)){
      let n=hit.object;while(n&&n!==group){if(n.userData.objectId&&objects.get(n.userData.objectId)?.root.visible)return {id:n.userData.objectId};n=n.parent;}
    }
    const hits=ray.intersectObjects(world.group.children.filter(m=>m.isMesh&&m.visible),false);
    const hit=hits.find(h=>Math.abs(h.face?.normal.y||0)>.55);
    return hit?{x:hit.point.x,y:hit.point.y,z:hit.point.z}:null;
  }
  function render(now){
    if(!active)return;const cam=viewCam();sky.position.copy(cam.position);session.fill.intensity=settings.bright?2.25:1.65;
    session.updateLocalLights(cam.position);
    const quality=session.renderQuality;
    const distance=mode==='top' ? Math.max(180,scale*Math.hypot(camera.aspect,1)+50) : quality.distance+100;
    if(lastQuality!==quality || lastDistance!==distance || now-lastStamp>160){
      if(mode==='top')world.updateVisibility(focus,distance,{detailDistance:scale>70?0:quality.detailDistance,sceneryScale:quality.sceneryScale});
      else world.updateVisibility(camera.position,distance,quality);
      lastQuality=quality;lastDistance=distance;lastStamp=now;
    }
    scene.fog.density=mode==='top'?.00128:1.25/distance;
    cam.updateMatrixWorld();for(const e of objects.values()){const k=mode==='top'?scale*.009:Math.max(.30,cam.position.distanceTo(e.root.position)*.012);if(e.tag)e.tag.scale.set(e.tag.material.map.image.width/64*.72*k,.72*k,1);for(const l of e.measure||[])l.scale.set(4*k,.65*k,1);}
    const sceneFog=scene.fog;if(mode==='top')scene.fog=null;
    try{renderer.clear();renderer.render(scene,cam);}finally{scene.fog=sceneFog;}
  }
  return {sync,render,pick,transform,center,overview,aimAt,get mode(){return mode;},get settings(){return settings;},
    follow(id,p,s,now){
      const state={...p,pose:s.prone?'Prone':s.crouching?'Crouching':'Standing',motionSpeed:s.speed,motionAngle:0,motionTime:now/1000,yaw:s.yaw,...session.player.motionFrame()};
      transform(id,state);const eye=new THREE.Vector3(p.x,p.y+1.35,p.z);
      const offset=new THREE.Vector3(Math.sin(s.yaw)*3.6,1.25,Math.cos(s.yaw)*3.6);
      ray.set(eye,offset.clone().normalize());ray.far=offset.length();const wall=ray.intersectObjects(world.group.children.filter(m=>m.isMesh&&m.visible),false)[0];
      if(wall)offset.setLength(Math.max(.12,wall.distance-.16));camera.position.copy(eye).add(offset);camera.lookAt(eye);
    },
    selectedVisible(id,value){const e=objects.get(id);if(e)e.root.visible=value&&!e.object.hidden;},
    show(){active=true;group.visible=true;session.resize();overview();mode='free';setCamera();},
    hide(){active=false;group.visible=false;session.fill.intensity=1.65;},
    resize(){session.resize();setCamera();}, configure(options){Object.assign(settings,options);setCamera();},
    toggle(){if(mode==='top'){mode='free';}else{if(mode==='first')center({x:camera.position.x,y:camera.position.y,z:camera.position.z});mode='top';}setCamera();},
    bookmark(){return {mode,focus:focus.toArray(),scale,position:camera.position.toArray(),rotation:camera.rotation.toArray().slice(0,3)};},
    restore(b){mode=b.mode;focus.fromArray(b.focus);scale=b.scale;camera.position.fromArray(b.position);camera.rotation.set(...b.rotation,'YXZ');setCamera();},
    look(dx,dy){if(mode==='top'){focus.x-=dx*scale*2/innerHeight;focus.z-=dy*scale*2/innerHeight;setCamera();}else{camera.rotation.y-=dx*.003*settings.sensitivity;camera.rotation.x=THREE.MathUtils.clamp(camera.rotation.x-dy*.003*settings.sensitivity,-1.55,1.55);}},
    move(x,y,z){if(mode==='top'){focus.x+=x;focus.z+=z;setCamera();return;}if(mode==='first')return;camera.getWorldDirection(direction);v.set(1,0,0).applyQuaternion(camera.quaternion);camera.position.addScaledVector(v,x).addScaledVector(direction,-z);camera.position.y+=y;},
    zoom(delta){if(mode==='top'){scale=THREE.MathUtils.clamp(scale*Math.exp(delta*.001),2,650);setCamera();}else if(mode==='first'){camera.fov=THREE.MathUtils.clamp(camera.fov*Math.exp(delta*.001),15,120);camera.updateProjectionMatrix();}else{camera.getWorldDirection(v);camera.position.addScaledVector(v,-delta*.025);}}
  };
}
