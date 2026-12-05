import * as THREE from './vendor/three.module.js';
import {loadOperatorMotion,createOperatorAnimator} from './operator-motion.js';

const resources = new Map(), materials = new Map();
const root = new URL('./assets/operators/', import.meta.url);

async function readModel(id) {
  const response = await fetch(new URL(id + '.mesh', root));
  if (!response.ok) throw new Error('角色模型读取失败');
  const buffer = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const size = new DataView(buffer).getUint32(0,true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,size)));
  const array = (Type,[offset,length]) => new Type(buffer,4+size+offset,length);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(array(Float32Array,h.position),3));
  geometry.setAttribute('normal',new THREE.BufferAttribute(array(Int8Array,h.normal),3,true));
  geometry.setAttribute('uv',new THREE.Float16BufferAttribute(array(Uint16Array,h.uv),2));
  geometry.setAttribute('skinIndex',new THREE.BufferAttribute(array(Uint8Array,h.joint),4));
  geometry.setAttribute('skinWeight',new THREE.BufferAttribute(array(Uint8Array,h.weight),4,true));
  geometry.setIndex(new THREE.BufferAttribute(array(h.u32?Uint32Array:Uint16Array,h.index),1));
  const loader = new THREE.TextureLoader();
  const slots = await Promise.all(h.parts.map(async (part,i) => {
    geometry.addGroup(part.start,part.count,i);
    const key = part.texture + '/' + part.hair;
    if (!materials.has(key)) materials.set(key,(async () => {
      const map = part.texture ? await loader.loadAsync(new URL(part.texture,root).href) : null;
      if(map){map.colorSpace=THREE.SRGBColorSpace; map.flipY=false; map.wrapS=map.wrapT=THREE.RepeatWrapping;}
      return new THREE.MeshStandardMaterial({map,color:map?0xffffff:0x767e81,roughness:.85,side:THREE.DoubleSide,alphaTest:part.hair?.38:0});
    })().catch(error=>{materials.delete(key);throw error}));
    return materials.get(key);
  }));
  return {geometry,slots,h};
}

export async function createOperator(id) {
  if(!resources.has(id)) resources.set(id,readModel(id).catch(e=>{resources.delete(id);throw e}));
  const [{geometry,slots,h},motions]=await Promise.all([resources.get(id),loadOperatorMotion()]);
  const root=new THREE.Group(), rig=new THREE.Group(),mesh=new THREE.SkinnedMesh(geometry,slots);
  const bones=h.bones.map(([name])=>Object.assign(new THREE.Bone(),{name}));
  function pose(values){
    for(let i=0;i<bones.length;i++){const b=bones[i],v=values[i];b.quaternion.fromArray(v);b.position.fromArray(v,4);b.scale.fromArray(v,7);}
  }
  pose(h.rest);
  h.bones.forEach(([,parent],i)=>(parent<0?rig:bones[parent]).add(bones[i]));
  rig.add(mesh);rig.updateMatrixWorld(true);mesh.bind(new THREE.Skeleton(bones));mesh.frustumCulled=false;
  rig.rotation.x=-Math.PI/2;rig.scale.setScalar(.01);root.add(rig);
  const animator=createOperatorAnimator(bones,h,motions);
  let stance,animated=false;
  function setPose(value){if(stance===value&&!animated)return;animated=false;stance=value;pose(h.poses[value]||h.poses.Standing);}
  const chest=bones.find(b=>b.name==='Spine2'),neck=bones.find(b=>b.name==='Neck');
  const chestRest=new THREE.Quaternion(),neckRest=new THREE.Quaternion();
  function look(yaw,pitch,lean){
    if(!chest||!neck)return;
    chestRest.fromArray((h.poses[stance]||h.poses.Standing)[bones.indexOf(chest)]);
    neckRest.fromArray((h.poses[stance]||h.poses.Standing)[bones.indexOf(neck)]);
    chest.quaternion.copy(chestRest);neck.quaternion.copy(neckRest);
    chest.rotateX(lean*.17);neck.rotateY(-Math.max(-1.2,Math.min(1.2,yaw)));neck.rotateZ(Math.max(-.9,Math.min(.9,pitch)));
  }
  setPose('Standing');
  return {root,setPose,bones,look,setFrame(frame){
    if(animator.apply(frame))animated=true;else setPose(frame.pose);
  },dispose(){mesh.skeleton.dispose();root.removeFromParent()}};
}
