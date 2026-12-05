import * as THREE from './vendor/three.module.js';
import {fitKnifeArms} from './equipment.js';
import {knifeMaterials} from './knife-materials.js';

const assetRoot = new URL('./assets/knives/', import.meta.url);
const catalog = [
  ['Polaris','北极星','#a99ee5'], ['DarkStar','暗星','#daba72'],
  ['Tactical','战术匕首','#78837e'], ['RedOwl','赤枭','#bf533e'],
  ['Executioner','处刑者','#ce7359'], ['Chainsaw','电锯惊魂','#d68043'],
  ['BlackSea','黑海','#7a8ebe'], ['BlackScar','黑伤','#d66660'],
  ['BlackHawk','黑鹰','#ab956e'], ['Mercy','怜悯','#b4ae99'],
  ['DragonTooth','龙牙','#d5b671'], ['Elegy','挽歌','#bb705b'],
  ['Creed','信条','#a8a29a'], ['ShadowEdge','影锋','#d6b45f'],
  ['Reborn','重塑','#9c9cae'], ['FallingStar','坠星者','#b8a2cb']
];
export const knifeCatalog = catalog.map(([id,name,color]) => ({
  id, name, color, preview: new URL(id+'-preview.webp',assetRoot).href
}));

const binaryFiles = new Map();
export function loadPack(name) {
  if (!binaryFiles.has(name)) {
    const loading = (async () => {
      const response = await fetch(new URL(name,assetRoot));
      if (!response.ok) throw new Error('无法读取刀具资源 '+name);
      const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
      const buffer = await new Response(stream).arrayBuffer();
      const length = new DataView(buffer).getUint32(0,true);
      const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,length)));
      return {header, array(type,[offset,count]) {return new type(buffer,4+length+offset,count);}};
    })();
    binaryFiles.set(name,loading);
    loading.catch(() => binaryFiles.delete(name));
  }
  return binaryFiles.get(name);
}

const materials = new Map();
const textureLoader = new THREE.TextureLoader();
const textures = new Map();

function readTexture(path, colorSpace, reflection = false) {
  if (!path) return null;
  if (!textures.has(path)) {
    const task = textureLoader.loadAsync(new URL(path, assetRoot).href).then(texture => {
      texture.colorSpace = colorSpace;
      if (reflection) {
        texture.mapping = THREE.EquirectangularReflectionMapping;
      } else {
        texture.flipY = false;
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.anisotropy = 4;
      }
      return texture;
    });
    textures.set(path, task);
    task.catch(() => textures.delete(path));
  }
  return textures.get(path);
}

async function buildMaterial(file, finish) {
  const detail = knifeMaterials[finish] || {};
  const [map, normal, emission, orm, environment] = await Promise.all([
    readTexture(file, THREE.SRGBColorSpace),
    detail.normal && readTexture('detail/' + detail.normal, THREE.NoColorSpace),
    detail.emissive && readTexture('detail/' + detail.emissive, THREE.SRGBColorSpace),
    detail.orm && readTexture('detail/' + detail.orm, THREE.NoColorSpace),
    detail.orm && readTexture('detail/facility-reflection.webp', THREE.SRGBColorSpace, true)
  ]);
  const glow = new THREE.Color().fromArray(detail.glow || [1, 1, 1]);
  if (detail.unlit) {
    return new THREE.MeshBasicMaterial({map: emission || null, color: glow, side: THREE.DoubleSide, fog: false});
  }
  const material = new THREE.MeshStandardMaterial({
    map, color: new THREE.Color().fromArray(detail.tint || [1, 1, 1]),
    metalness: orm ? 1 : .16, roughness: orm ? 1 : .68,
    metalnessMap: orm || null, roughnessMap: orm || null, aoMap: orm || null,
    envMap: environment || null, normalMap: normal || null,
    toneMapped: Boolean(orm || emission),
    emissiveMap: emission || null, emissive: emission ? glow : 0x000000,
    opacity: detail.opacity ?? 1, transparent: detail.opacity !== undefined,
    depthWrite: detail.opacity === undefined, side: THREE.DoubleSide, fog: false
  });
  if (normal) {
    // The viewmodel changes handedness under the camera. Keep the source
    // tangent basis valid for both the mirrored rig and the inventory camera.
    material.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <normal_vertex>',
        THREE.ShaderChunk.normal_vertex.replace(' * tangent.w', ' * tangent.w * sign(determinant(mat3(modelMatrix)))'));
    };
  }
  return material;
}

function materialFor(file, finish = file) {
  if (!materials.has(finish)) {
    const task = buildMaterial(file, finish);
    materials.set(finish, task);
    task.catch(() => materials.delete(finish));
  }
  return materials.get(finish);
}

const sharedGeometry = new Map();
export async function geometryFrom(pack,p) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pack.array(Float32Array,p.position),3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(pack.array(Int8Array,p.normal),3,true));
  if (p.tangent) geometry.setAttribute('tangent', new THREE.BufferAttribute(pack.array(Int8Array,p.tangent),4,true));
  geometry.setAttribute('uv', new THREE.Float16BufferAttribute(pack.array(Uint16Array,p.uv),2));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(pack.array(Uint8Array,p.joint),4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(pack.array(Uint8Array,p.weight),4,true));
  geometry.setIndex(new THREE.BufferAttribute(pack.array(Uint16Array,p.index),1));
  return {geometry,material:await materialFor(p.texture,p.finish)};
}
export function makeClips(id, pack) {
  const clips = {};
  for (const [name,[duration,frames,channels]] of Object.entries(pack.header)) {
    const tracks = [];
    for (const [index,property,offset,length] of channels) {
      // RedOwl's grip fits at its bind scale. The scale track shrinks the ring away from the finger.
      if (id === 'RedOwl' && index === 77 && property === 's') continue;
      // Keep ShadowEdge at its bind size by dropping the 1.25× Knife_Root scale.
      if (id === 'ShadowEdge' && index === 77 && property === 's') continue;
      const rotation = property==='q';
      const size = rotation ? 4 : 3;
      const raw = pack.array(rotation ? Int16Array : Float32Array,[offset,length]);
      const values = rotation ? Float32Array.from(raw,v=>v/32767) : raw;
      const count = length/size;
      const times = Float32Array.from({length:count},(_,i)=>duration*i/(frames-1));
      const trackName = 'joint'+index+'.'+({q:'quaternion',t:'position',s:'scale'}[property]);
      const Track = rotation ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
      tracks.push(new Track(trackName,times,values));
    }
    clips[name] = new THREE.AnimationClip(name,duration,tracks);
  }
  return clips;
}
async function loadViewmodel(id) {
  const [pack,motion] = await Promise.all([loadPack(id+'.mesh'),loadPack(id+'.motion')]);
  const {parents,rest,parts} = pack.header;
  const figure = new THREE.Group();
  const bones = rest.map((pose,i) => {
    const bone = new THREE.Bone();
    bone.name = 'joint'+i;
    bone.quaternion.fromArray(pose);
    bone.position.fromArray(pose,4);
    bone.scale.fromArray(pose,7);
    return bone;
  });
  for (let i=0;i<bones.length;i++) (parents[i]<0 ? figure : bones[parents[i]]).add(bones[i]);
  figure.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const inspectParts = [], hands=[];
  const sources = await Promise.all(parts.map(async part => {
    if (part.shared) {
      if (!sharedGeometry.has(part.shared)) {
        const task = loadPack(part.shared+'.mesh').then(data => geometryFrom(data,data.header));
        sharedGeometry.set(part.shared,task);
        task.catch(() => sharedGeometry.delete(part.shared));
      }
      return sharedGeometry.get(part.shared);
    }
    return geometryFrom(pack,part);
  }));
  for (const [i, part] of parts.entries()) {
    const source = sources[i];
    const mesh = new THREE.SkinnedMesh(source.geometry,source.material);
    mesh.bind(skeleton);
    if(part.shared)hands.push(mesh);
    mesh.frustumCulled = false;
    if (part.inspectOnly) {
      mesh.visible = false;
      inspectParts.push(mesh);
    }
    figure.add(mesh);
  }
  // Move the bound rig as a unit to keep the saw's rear grip in frame.
  if (id==='Chainsaw') {
    figure.position.set(0,-8,1);
    figure.rotation.x=-.16;
  }
  const mixer = new THREE.AnimationMixer(figure);
  const clips = makeClips(id, motion);
  const actions = Object.fromEntries(Object.entries(clips).map(([name,clip])=>[name,mixer.clipAction(clip)]));
  return {figure,mixer,actions,inspectParts,hands,bones,names:pack.header.joints,inverses:skeleton.boneInverses};
}

export function createKnifeView(camera) {
  const group = new THREE.Group();
  group.name = 'First-person knives';
  // Source camera axes are right X, forward -Y, up Z, in centimetres.
  group.rotation.x = Math.PI/2;
  group.scale.set(.01,.01,-.01);
  camera.add(group);
  const models = new Map();
  let model,selected,activeId,action=null,locked=false,combo=0,alternate=false;

  let currentSound=null, audioEnabled=true, armId=null, armGeneration=0, fittedArms=null;
  function silence(){
    if(currentSound){currentSound.pause();currentSound=null}
  }
  function sound(name){
    silence();
    if(!audioEnabled || !['Equip','Inspect','InspectAlt','Swing1','Swing2','Swing3'].includes(name))return;
    if(name==='Equip'&&['Polaris','BlackSea'].includes(activeId))return;
    const a=new Audio(new URL('audio/'+activeId+'-'+name+'.mp3',assetRoot));
    a.volume=.68;currentSound=a;
    a.play().catch(()=>{});
  }
  async function refreshArms(){
    const generation=++armGeneration,target=model;
    if(!target)return;
    const next=armId ? await fitKnifeArms(armId,target.figure,target.bones,target.names,target.inverses) : null;
    if(generation!==armGeneration){next?.dispose();return}
    fittedArms?.dispose();fittedArms=next;
    for(const hand of target.hands)hand.visible=!next;
    next?.update();
  }
  async function setArms(id){armId=id;await refreshArms()}

  function play(name,once=false,fade=.12) {
    const next = model?.actions[name];
    if (!next || (!once && next===action)) return false;
    const previous = action;
    if (previous===next && once) previous.stop();
    next.reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    next.clampWhenFinished = once;
    next.enabled = true;
    next.setEffectiveWeight(1).setEffectiveTimeScale(1).play();
    if (previous && previous!==next) previous.crossFadeTo(next,fade,false);
    if(once)sound(name);
    action = next;
    locked = once;
    for (const mesh of model.inspectParts) mesh.visible = name==='Inspect' || name==='InspectAlt';
    return true;
  }
  async function setKnife(id) {
    if (typeof id==='number') id=knifeCatalog[id]?.id;
    if (!knifeCatalog.some(k=>k.id===id)) return;
    selected = id;
    if (activeId===id) return;
    if (!models.has(id)) {
      const loading = loadViewmodel(id);
      models.set(id,loading);
      loading.catch(()=>models.delete(id));
    }
    const loaded = await models.get(id);
    if (selected!==id || activeId===id) return;
    const previousModel=model;
    if(group.visible && previousModel?.actions.Unequip && play('Unequip',true,.05)){
      const duration=previousModel.actions.Unequip.getClip().duration;
      await new Promise(resolve=>setTimeout(resolve,duration*1000));
      if(selected!==id || activeId===id)return;
    }
    activeId = id;
    const switching = model && model!==loaded;
    if (model) {
      model.mixer.stopAllAction();
      group.remove(model.figure);
      for(const hand of model.hands)hand.visible=true;
    }
    model = loaded;
    group.add(model.figure);
    action=null;locked=false;combo=0;alternate=false;
    if (!switching || !play('Equip',true,0)) play('Idle',false,0);
    await refreshArms();
  }
  function update(dt,{moving=false,running=false,sprinting=false}={}) {
    if (!model || !group.visible) return;
    if (locked && action.time>=action.getClip().duration-.04) locked=false;
    if (!locked) {
      const candidates = sprinting ? ['Sprint','Run','Walk'] : running ? ['Run','Walk','Sprint'] : moving ? ['Walk','Run','Sprint'] : [];
      play(candidates.find(n=>model.actions[n]) || 'Idle');
    }
    model.mixer.update(Math.min(.1,dt));
    fittedArms?.update();
  }
  function swing() {
    if (!model) return;
    const swings=['Swing1','Swing2','Swing3'].filter(n=>model.actions[n]);
    if (!swings.length) return;
    if (action?.getClip().name.startsWith('Swing') && action.time<.2) return;
    play(swings[combo++%swings.length],true,.06);
  }
  function inspect() {
    if (!model) return;
    alternate=!alternate;
    play(alternate || !model.actions.InspectAlt ? 'Inspect' : 'InspectAlt',true);
  }
  return {group,setKnife,setArms,silence,swing,inspect,update,setAudioEnabled(enabled){audioEnabled=enabled;if(!enabled)silence()}};
}
