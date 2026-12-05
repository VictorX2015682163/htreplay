import * as T from './vendor/three.module.js';

const directory = new URL('./assets/equipment/', import.meta.url);
const names = {
  claire:'疾风', david:'乌鲁鲁', dragon:'威龙', elio:'无名', hack:'骇爪', kai:'红狼',
  landon:'银翼', rashid:'比特', roy:'蜂医', sineva:'深蓝', terry:'牧羊人', zoya:'蛊'
};
export const armCatalog = [
  ...Object.entries(names).map(([id,name])=>({id:'SK_FP_s7_'+id,name})),
  ...['露娜','蝶','旅人','液氮','德穆兰'].map((name,i)=>({id:'SK_FP_operator_0'+(i+1),name})),
  ...[['RoyOriginal','蜂医 · 原版'],['DragonRed','威龙 · Red'],['HackArk','骇爪 · Ark'],
      ['HackInk','骇爪 · Ink'],['KaiRed','红狼 · Red'],['LunaArk','露娜 · Ark'],
      ['TerryRed','牧羊人 · Red'],['ZoyaArk','蛊 · Ark']].map(([id,name])=>({id:'SK_'+id,name}))
];
const cache = new Map();
async function readPack(id) {
  if (!cache.has(id)) {
    const task = (async()=>{
      const response = await fetch(new URL(id+'.gz',directory));
      if (!response.ok) throw Error('第一人称资源加载失败 '+id);
      const buffer = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const length = new DataView(buffer).getUint32(0,true);
      const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,length)));
      return {header, array:(type,[offset,count])=>new type(buffer,4+length+offset,count)};
    })();
    cache.set(id,task);
    task.catch(()=>cache.delete(id));
  }
  return cache.get(id);
}
const loader = new T.TextureLoader(), materials = new Map();
async function getMaterial(file) {
  const key = file;
  if (!materials.has(key)) {
    const task=(async()=>{
      const map=file ? await loader.loadAsync(new URL(file,directory).href) : null;
      if (map) {
        map.colorSpace=T.SRGBColorSpace;
        map.flipY=false;
        map.wrapS=map.wrapT=T.RepeatWrapping;
      }
      return new T.MeshStandardMaterial({color: map?0xffffff:0x555853,
        map, side:T.DoubleSide, metalness:.12, roughness:.78, fog:false});
    })();
    materials.set(key,task);
    task.catch(()=>materials.delete(key));
  }
  return materials.get(key);
}
async function loadArms(id) {
  const pack=await readPack(id),h=pack.header;
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(pack.array(Float32Array,h.position),3));
  geometry.setAttribute('normal',new T.BufferAttribute(pack.array(Int8Array,h.normal),3,true));
  geometry.setAttribute('uv',new T.Float16BufferAttribute(pack.array(Uint16Array,h.uv),2));
  geometry.setIndex(new T.BufferAttribute(pack.array(Uint16Array,h.index),1));
  const mats=await Promise.all(h.parts.map(([offset,count,texture],i)=>{
    geometry.addGroup(offset,count,i);
    return getMaterial(texture);
  }));
  geometry.setAttribute('skinIndex',new T.BufferAttribute(pack.array(Uint8Array,h.jointsBuffer),4));
  geometry.setAttribute('skinWeight',new T.BufferAttribute(pack.array(Uint8Array,h.weights),4,true));
  const rig=new T.SkinnedMesh(geometry,mats);
  const rest=pack.array(Float32Array,h.rest);
  const bones=h.joints.map((name,i)=>{
    const bone=new T.Bone();
    bone.name=name;
    bone.position.fromArray(rest,i*10+4);
    bone.quaternion.fromArray(rest,i*10);
    bone.scale.fromArray(rest,i*10+7);
    bone.updateMatrix();
    return bone;
  });
  // Supplied animation frames are in component space. Preserve each mesh's own
  // bind pose, including accessory joints that inherit the nearest animated arm.
  bones.forEach((bone,i)=>{
    const parent=h.parents[i];
    bone.matrixWorld.copy(bone.matrix);
    if (parent>=0) bone.matrixWorld.premultiply(bones[parent].matrixWorld);
  });
  rig.bindMode=T.DetachedBindMode;
  rig.bind(new T.Skeleton(bones),new T.Matrix4());
  rig.frustumCulled=false;
  rig.userData.parents=h.parents;
  return rig;
}

// Knife viewmodels have a camera-relative bind frame. Align the selected arms
// at the shared Root, then apply the animated motion relative to each joint's
// original bind transform. Extra skin joints retain their own local transform.
export async function fitKnifeArms(id,figure,sourceBones,names,sourceInverses) {
  const skin=await loadArms(id);
  const targets=skin.skeleton.bones, targetNames=targets.map(b=>b.name);
  const sourceRoot=names.indexOf('Root'),targetRoot=targetNames.indexOf('Root');
  const alignment=sourceInverses[sourceRoot].clone().invert().multiply(skin.skeleton.boneInverses[targetRoot]);
  const offsets=targets.map((b,i)=>{
    const source=names.indexOf(b.name);
    if(source<0)return null;
    const offset=sourceInverses[source].clone().multiply(alignment).multiply(b.matrixWorld);
    return {source,offset};
  });
  figure.add(skin);
  const inverseFigure=new T.Matrix4();
  return {
    update(){
      figure.updateWorldMatrix(true,true);
      inverseFigure.copy(figure.matrixWorld).invert();
      targets.forEach((bone,i)=>{
        const match=offsets[i];
        if(match)bone.matrixWorld.copy(inverseFigure).multiply(sourceBones[match.source].matrixWorld).multiply(match.offset);
        else {
          bone.matrixWorld.copy(bone.matrix);
          const parent=skin.userData.parents[i];
          if(parent>=0)bone.matrixWorld.premultiply(targets[parent].matrixWorld);
        }
      });
    },
    dispose(){figure.remove(skin);skin.geometry.dispose();skin.skeleton.dispose()}
  };
}

const traversalClips = {
  zipStart:'AR_M_1P_ZipLineStart', zip:'AR_M_1P_ZipLine_Loop',
  ladderStart:'Unarmed_M_1P_ClimbLadderLandStart',
  ladderDownStart:'Unarmed_M_1P_ClimbLadderRoofStart',
  ladder:'Unarmed_M_1P_ClimbLadderUP',
  roofEnd:'Unarmed_M_1P_ClimbLadderRoofEndL', landEnd:'Unarmed_M_1P_ClimbLadderLandEndR'
};

export function createTraversalArms(camera) {
  const group=new T.Group();
  group.matrixAutoUpdate=false;
  // Source poses use forward +Y, right -X and up +Z, in centimetres.
  group.matrix.set(-.01,0,0,0, 0,0,.01,0, 0,-.01,0,0, 0,0,0,1);
  group.visible=false;
  camera.add(group);

  let rig=null, clips, generation=0;
  async function setArms(id) {
    const request=++generation;
    let next=null;
    if(id) {
      if(!armCatalog.some(a=>a.id===id))throw Error('未知手臂模型 '+id);
      const pack=await readPack('traversal-motion');
      clips??=Object.fromEntries(Object.entries(traversalClips).map(([id,name])=>{
        const clip=pack.header.clips[name];
        return [id,{...clip,p:pack.array(Float32Array,clip.positions),q:pack.array(Int16Array,clip.rotations)}];
      }));
      next=await loadArms(id);
      next.userData.trackIds=next.skeleton.bones.map(b=>pack.header.joints.indexOf(b.name));
      next.userData.trackCount=pack.header.joints.length;
    }
    if(request!==generation){
      next?.geometry.dispose();next?.skeleton.dispose();return;
    }
    if(rig){
      group.remove(rig);rig.geometry.dispose();rig.skeleton.dispose();
    }
    rig=next;
    if(rig)group.add(rig);
    group.visible=false;
  }

  const pos=new T.Vector3(), otherPos=new T.Vector3();
  const q=new T.Quaternion(), otherQ=new T.Quaternion(), one=new T.Vector3(1,1,1);
  function update({ride,rideProgress}){
    group.visible=Boolean(rig&&rideProgress&&['ladder','horizontal','vertical'].includes(ride?.kind));
    if(!group.visible)return;
    const {elapsed,remaining,reverse}=rideProgress, ladder=ride.kind==='ladder';
    const start=clips[ladder ? reverse?'ladderDownStart':'ladderStart' : 'zipStart'];
    let clip=start,time=elapsed;
    if(elapsed>=start.duration){
      const finish=ladder ? clips[reverse?'landEnd':'roofEnd'] : null;
      if(finish&&remaining<finish.duration){
        clip=finish;time=finish.duration-remaining;
      }else{
        clip=clips[ladder?'ladder':'zip'];
        time=(elapsed-start.duration)%clip.duration;
        if(ladder&&reverse)time=clip.duration-time;
      }
    }
    const sample=T.MathUtils.clamp(time/clip.duration,0,1)*(clip.frames-1);
    const a=Math.floor(sample),b=Math.min(clip.frames-1,a+1),alpha=sample-a;
    const {trackIds,trackCount,parents}=rig.userData;
    rig.skeleton.bones.forEach((bone,i)=>{
      const track=trackIds[i];
      if(track>=0){
        const ai=a*trackCount+track,bi=b*trackCount+track;
        pos.fromArray(clip.p,ai*3).lerp(otherPos.fromArray(clip.p,bi*3),alpha);
        q.fromArray(clip.q,ai*4).normalize().slerp(otherQ.fromArray(clip.q,bi*4).normalize(),alpha);
        bone.matrixWorld.compose(pos,q,one);
      }else{
        bone.matrixWorld.copy(bone.matrix);
        if(parents[i]>=0)bone.matrixWorld.premultiply(rig.skeleton.bones[parents[i]].matrixWorld);
      }
    });
  }
  return {group,setArms,update};
}
