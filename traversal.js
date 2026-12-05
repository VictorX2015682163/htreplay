import * as THREE from './vendor/three.module.js';
import { routes } from './routes.js';
import {loadPack} from './knives.js';

const v = p => new THREE.Vector3(...p);
export async function buildTraversalMeshes() {
  const group = new THREE.Group();
  group.name = 'Ladders and ziplines';
  const pack = await loadPack('../traversal/routes.mesh.gz');
  const {assets,instances} = pack.header;
  const loader = new THREE.TextureLoader(), textures = new Map();
  const up = new THREE.Vector3(0,1,0);
  for(const [name,[positions,uv,indices,texture]] of Object.entries(assets)) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(pack.array(Float32Array,positions),3));
    geometry.setAttribute('uv',new THREE.BufferAttribute(pack.array(Float32Array,uv),2));
    geometry.setIndex(new THREE.BufferAttribute(pack.array(Uint16Array,indices),1));
    geometry.computeVertexNormals();
    if(!textures.has(texture)){
      const image=await loader.loadAsync(new URL('./assets/traversal/'+texture,import.meta.url).href);
      image.flipY=false;
      image.colorSpace=THREE.SRGBColorSpace;
      image.wrapS=image.wrapT=THREE.RepeatWrapping;
      image.anisotropy=4;
      textures.set(texture,image);
    }
    const transforms=[];
    for(const [asset,position,yaw,scale] of instances) {
      if(asset!==name)continue;
      const rotation=new THREE.Quaternion().setFromAxisAngle(up,-THREE.MathUtils.degToRad(yaw));
      transforms.push(new THREE.Matrix4().compose(v(position),rotation,v([scale[0],scale[2],scale[1]])));
    }
    if(name==='SM_Vertical_03'||name==='SM_Horizontal_03') {
      for(const route of routes.filter(r=>r.kind===(name==='SM_Vertical_03'?'vertical':'horizontal'))) {
        const start=v(route.rail[0]),axis=v(route.rail[1]).sub(start),length=axis.length();
        const rotation=new THREE.Quaternion().setFromUnitVectors(up,axis.normalize());
        transforms.push(new THREE.Matrix4().compose(start,rotation,new THREE.Vector3(1,length,1)));
      }
    }
    const material=new THREE.MeshStandardMaterial({map:textures.get(texture),roughness:.75,side:THREE.DoubleSide});
    const mesh=new THREE.InstancedMesh(geometry,material,transforms.length);
    transforms.forEach((transform,index)=>mesh.setMatrixAt(index,transform));
    mesh.name=name;
    group.add(mesh);
  }
  return group;
}

export function nearbyRoute(feet) {
  let nearest=null, best=Infinity;
  for(const route of routes) {
    for(const reverse of [false,true]) {
      const [x,y,z]=reverse?route.end:route.start;
      const d=Math.hypot(feet.x-x,feet.y-y,feet.z-z);
      if(d<=route.radius && d<best) {nearest={route,reverse};best=d;}
    }
  }
  return nearest;
}

export function beginRide(feet, entry) {
  const {route,reverse}=entry;
  const routePoints=reverse ? [...route.path].reverse() : route.path;
  const points=[feet.clone(),...routePoints.map(v),v(reverse?route.start:route.end)];
  const ride={route,points,next:1,reverse,elapsed:0};
  measure(ride);
  return ride;
}

export function advanceRide(feet,ride,dt) {
  ride.elapsed=Math.min(ride.duration,ride.elapsed+dt);
  let remaining=ride.route.speed*dt;
  while(ride.next<ride.points.length) {
    const target=ride.points[ride.next];
    const segment=target.clone().sub(feet);
    const length=segment.length();
    if(length>remaining) { feet.addScaledVector(segment,remaining/length); return false; }
    feet.copy(target); remaining-=length; ++ride.next;
  }
  return true;
}

export function grabLadder(feet,yaw) {
  const facing=new THREE.Vector2(-Math.sin(yaw),-Math.cos(yaw));
  for(const route of routes) {
    if(route.kind!=='ladder')continue;
    const [x,bottom,z]=route.path[0],top=route.path[1][1];
    if(feet.y<bottom-.25 || feet.y>top-.10)continue;
    const angle=THREE.MathUtils.degToRad(route.angle);
    if(facing.dot(new THREE.Vector2(Math.cos(angle),Math.sin(angle)))<.45)continue;
    if(Math.hypot(feet.x-x,feet.z-z)>.78)continue;
    const entry={route,reverse:false};
    const ride=beginRide(feet,entry);
    ride.points[1].y=Math.max(bottom,feet.y);
    ride.manual=true;
    measure(ride);
    return ride;
  }
  return null;
}

function measure(ride) {
  const length=ride.points.slice(1).reduce((sum,p,i)=>sum+p.distanceTo(ride.points[i]),0);
  ride.duration=length/ride.route.speed;
}

// Probe the leading face, the top and the far landing separately. A tall wall,
// unsupported edge, or blocked headspace keeps the ordinary jump available.
export function findLedge(world,feet,yaw,running,body,radius) {
  if(!world.floorAt || !world.blocked)return null;
  const dx=-Math.sin(yaw), dz=-Math.cos(yaw);
  const at=(d,y)=>new THREE.Vector3(feet.x+dx*d,y,feet.z+dz*d);
  const support=(p,ceiling)=>world.floorAt(p.x,p.z,ceiling,false);
  function supported(p) {
    return [[0,0],[dx*.16,dz*.16],[-dx*.16,-dz*.16],[-dz*.16,dx*.16],[dz*.16,-dx*.16]]
      .every(([x,z])=>Math.abs(world.floorAt(p.x+x,p.z+z,p.y+.07,false)-p.y)<.13);
  }
  let top=-Infinity,edge;
  for(let d=.2;d<=1.16;d+=.08){
    const p=at(d,feet.y),h=support(p,feet.y+1.87);
    if(h-feet.y<.49 || h-feet.y>1.85)continue;
    if(!world.blocked(p.x,feet.y+.02,p.z,body,radius))continue;
    top=h;edge=d;break;
  }
  if(!Number.isFinite(top))return null;
  const high=top+.065;
  const route=[feet.clone(),at(0,high)];
  let landing,climb=false;
  // Find the first fully supported landing beyond the obstacle. Deep tops
  // are climbed onto. Very narrow rails may only be crossed.
  for(let d=edge+.24;d<=edge+1.70;d+=.09){
    const p=at(d,0);p.y=support(p,top+.08);
    if(!Number.isFinite(p.y)||p.y<feet.y-.55 ||p.y>top+.08)continue;
    const onTop=Math.abs(top-p.y)<.15;
    if(onTop && d<edge+.63)continue;
    if(!supported(p)||world.blocked(p.x,p.y+.025,p.z,body,radius))continue;
    if(onTop){if(!landing){landing=p;climb=true;}continue;}
    landing=p;climb=false;break;
  }
  if(!landing)return null;
  route.push(new THREE.Vector3(landing.x,high,landing.z),landing);
  for(let i=1;i<route.length;i++){
    const a=route[i-1],b=route[i],samples=Math.ceil(a.distanceTo(b)/.07);
    for(let j=1;j<=samples;j++) {
      const p=a.clone().lerp(b,j/samples);
      if(world.blocked(p.x,p.y+.025,p.z,body,radius))return null;
    }
  }
  // Durations from the local SuppliedTraversal clips (rounded to display frames).
  const height=top-feet.y,tier=height<=.75?60:height<=1.05?90:height<=1.50?120:180;
  const duration=tier===60?.6:tier===90?(running?.8:climb?1:1.267):tier===120?1.5:climb?2:2.167;
  const points=route.filter((p,i)=>i===0||p.distanceToSquared(route[i-1])>1e-6);
  const length=points.slice(1).reduce((sum,p,i)=>sum+p.distanceTo(points[i]),0);
  const clip='AR_M_3P_'+(climb?'Climb':'Valut')+tier+(running&&tier!==180?'Run':'Stand');
  return {route:{name:climb?'攀爬':'翻越',kind:climb?'climb':'vault',speed:length/duration,clip},points,next:1,elapsed:0,duration,reverse:false};
}
