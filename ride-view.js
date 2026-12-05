import * as THREE from './vendor/three.module.js';
import {loadPack, makeClips, geometryFrom} from './knives.js';

export async function createRideView(camera) {
  const [rig, armsA, armsB, motion] = await Promise.all(
    ['Polaris.mesh', 'armsA.mesh', 'armsB.mesh', '../traversal/hands.motion.gz'].map(loadPack)
  );
  const group = new THREE.Group();
  const bones = rig.header.rest.map((pose, index) => {
    const bone = new THREE.Bone();
    bone.name = 'joint' + index;
    bone.position.fromArray(pose,4);
    bone.quaternion.fromArray(pose);
    bone.scale.fromArray(pose,7);
    return bone;
  });
  bones.forEach((bone,i) => (bones[rig.header.parents[i]] || group).add(bone));
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  for (const data of [armsA,armsB]) {
    const {geometry,material} = await geometryFrom(data,data.header);
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.bind(skeleton);
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  // The supplied tracks are camera-relative component poses. Flatten the rig
  // after taking its inverse bind matrices so each track drives its joint directly.
  bones.forEach(bone => group.attach(bone));
  group.rotation.x = Math.PI / 2;
  group.scale.set(.01,.01,-.01);
  group.visible = false;
  camera.add(group);
  const mixer = new THREE.AnimationMixer(group);
  const actions = Object.fromEntries(Object.entries(makeClips('traversal',motion)).map(([name,clip])=>[name,mixer.clipAction(clip)]));
  let previousAction;
  function update(state) {
    group.visible=['ladder','vertical','horizontal'].includes(state.ride?.kind);
    if(!group.visible) {
      previousAction?.stop();
      previousAction=null;
      return;
    }
    const {elapsed,remaining,reverse} = state.rideProgress;
    let name, t;
    if(state.ride.kind === 'ladder') {
      const start = reverse ? 'ClimbLadderRoofStart' : 'ClimbLadderLandStart';
      const finish = reverse ? 'ClimbLadderLandEndR' : 'ClimbLadderRoofEndL';
      const startTime=actions[start].getClip().duration, endTime=actions[finish].getClip().duration;
      if(elapsed<startTime){name=start;t=elapsed;}
      else if(remaining<endTime){name=finish;t=endTime-remaining;}
      else {
        name='ClimbLadderUP';
        const loop=actions[name].getClip().duration;
        t=(elapsed-startTime)%loop;
        if(reverse) t=loop-t;
      }
    } else {
      const startTime=actions.ZipLineStart.getClip().duration;
      name=elapsed<startTime?'ZipLineStart':'ZipLine_Loop';
      t=elapsed<startTime?elapsed:(elapsed-startTime)%actions[name].getClip().duration;
    }
    const current=actions[name];
    if(current!==previousAction){
      previousAction?.stop();
      current.reset().setLoop(THREE.LoopOnce,1).play();
      current.clampWhenFinished=true;
      previousAction=current;
    }
    current.time=t;
    mixer.update(0);
  }
  return {group,update};
}

export function createRideAudio() {
  const sound = name => new Audio(new URL('./assets/traversal/SW_Zipline_'+name+'.wav',import.meta.url));
  const attach=sound('Attach'),loop=sound('Loop'),detach=sound('Detach');
  loop.loop=true;
  let riding=false;
  const play=a=>{a.play().catch(()=>{});};
  const stop=a=>{a.pause();a.currentTime=0;};
  attach.addEventListener('ended',()=>{if(riding)play(loop);});
  function update(route) {
    const onZip=route?.kind==='vertical'||route?.kind==='horizontal';
    if(onZip===riding)return;
    riding=onZip;
    if(riding){stop(detach);play(attach);}
    else{stop(attach);stop(loop);play(detach);}
  }
  function pause(){riding=false;[attach,loop,detach].forEach(stop);}
  return {update,pause};
}
