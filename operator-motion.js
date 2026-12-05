import * as THREE from './vendor/three.module.js';

let pending;
export function loadOperatorMotion() {
  if(!pending) pending=(async()=>{
    const res=await fetch(new URL('./assets/operators/locomotion.motion.gz',import.meta.url));
    if(!res.ok)throw Error('角色动作读取失败');
    const buffer=await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const size=new DataView(buffer).getUint32(0,true);
    const {joints,clips}=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,size)));
    for(const [name,[duration,frames,offset,stride]] of Object.entries(clips)) {
      clips[name]={duration,frames,stride,values:new Int16Array(buffer,4+size+offset,frames*(3+4*joints.length))};
    }
    return {joints,clips};
  })().catch(error=>{pending=null;throw error;});
  return pending;
}

const mapping={pelvis:'Hips',spine_01:'Spine',spine_02:'Spine1',spine_03:'Spine2',neck_01:'Neck',head:'Head'};
for(const [suffix,side] of [['l','Left'],['r','Right']]) {
  for(const [joint,part] of Object.entries({clavicle:'Shoulder',upperarm:'Arm',lowerarm:'ForeArm',hand:'Hand',thigh:'UpLeg',calf:'Leg',foot:'Foot',ball:'ToeBase'}))
    mapping[joint+'_'+suffix]=side+part;
}
const directions=['F','FR','R','BR','B','BL','L','FL'];
function selectClip(frame) {
  if(frame.motion)return frame.motion;
  if(frame.status==='倒地待救')return 'unarmed_3P_Battlefield_DyingIdle';
  if(frame.status==='正在救援')return 'M_3P_BAT_Rescue_Loop';
  if(frame.status==='正在被救')return 'M_3P_BAT_Rescued_Loop3';
  if(frame.status==='已获救'&&frame.pose==='Standing'&&frame.motionTime<1)return 'M_3P_BAT_Rescued_End3';
  if(!frame.motionSpeed||frame.motionSpeed<.15)return null;
  const d=directions[(Math.round((frame.motionAngle||0)/(Math.PI/4))+8)%8];
  if(frame.pose==='Prone')return 'AR_M_3P_Prone_Move'+d;
  if(frame.pose==='Crouching')return 'AR_M_3P_crouch_Walk_'+d;
  if(frame.motionSpeed>=5.85 && ['FL','F','FR'].includes(d))return 'AR_M_3P_'+(d==='F'?'SprintFNew':'sprint'+d);
  return 'AR_M_3P_'+(frame.motionSpeed>3.4?'Run':'Walk')+d;
}

export function createOperatorAnimator(bones,h,bank) {
  const sourceIdle=bank.clips.ar_m_3p_idle, count=bank.joints.length, stride=3+4*count;
  const quat=new THREE.Quaternion(),next=new THREE.Quaternion(),local=new THREE.Quaternion();
  const bindings=[];
  const globals=[];
  for(let i=0;i<bones.length;i++){
    const parent=h.bones[i][1],name=bones[i].name;
    const rest=new THREE.Quaternion().fromArray(h.rest[i]);
    const parentWorld=parent<0?new THREE.Quaternion():globals[parent];
    globals[i]=parentWorld.clone().multiply(rest);
    const j=bank.joints.findIndex(joint=>mapping[joint]===name);
    if(j<0)continue;
    const reference=new THREE.Quaternion().fromArray(sourceIdle.values,3+j*4).normalize();
    bindings.push({i,j,parentWorld,inverse:parentWorld.clone().invert(),reference:reference.invert()});
  }
  const hips=bones.find(b=>b.name==='Hips'),hipIndex=bones.indexOf(hips);
  const hipParent=hipIndex>=0?h.bones[hipIndex][1]:-1;
  const toHipParent=hipParent<0?new THREE.Quaternion():globals[hipParent].clone().invert();
  const shift=new THREE.Vector3(),footPoint=new THREE.Vector3();
  const feet=bones.filter(b=>/^(Left|Right)(Foot|ToeBase)$/.test(b.name));
  function apply(frame) {
    let name=selectClip(frame)?.toLowerCase();
    if(!name||!bank.clips[name])return false;
    const clip=bank.clips[name];
    const clock=frame.motionTime||0;
    const loop=frame.motionLoop!==false,phase=loop?clock%clip.duration:Math.min(clock,clip.duration);
    const t=Math.max(0,phase/clip.duration)*(clip.frames-1),first=Math.floor(t),last=Math.min(first+1,clip.frames-1);
    const a=first*stride,b=last*stride,u=t-first;
    // The shipped body clips encode normalized model-axis rotation deltas.
    // Rebase against the authored standing pose of each operator.
    for(const {i,j,parentWorld,inverse,reference} of bindings){
      quat.fromArray(clip.values,a+3+j*4).normalize();
      next.fromArray(clip.values,b+3+j*4).normalize();
      quat.slerp(next,u).multiply(reference);
      local.copy(inverse).multiply(quat).multiply(parentWorld);
      bones[i].quaternion.fromArray(h.poses.Standing[i]).premultiply(local);
    }
    if(hips) {
      hips.position.fromArray(h.poses.Standing[hipIndex],4);
      // Frame root shifts are in metres, quantized at 0.1 mm. The rig is in cm.
      for(let k=0;k<3;k++)shift.setComponent(k,(THREE.MathUtils.lerp(clip.values[a+k],clip.values[b+k],u)-sourceIdle.values[k])*.01);
      hips.position.add(shift.applyQuaternion(toHipParent));
      // Resolve the soles in model space after retargeting leg lengths.
      if(!/jump|climb|valut|zipline/i.test(name) && feet.length) {
        let floor=Infinity;
        for(const foot of feet){
          footPoint.set(0,0,0);
          for(let joint=foot;joint?.isBone;joint=joint.parent)
            footPoint.multiply(joint.scale).applyQuaternion(joint.quaternion).add(joint.position);
          floor=Math.min(floor,footPoint.z-(foot.name.includes('Toe')?2:7));
        }
        hips.position.add(shift.set(0,0,-floor).applyQuaternion(toHipParent));
      }
    }
    return true;
  }
  return {apply};
}
