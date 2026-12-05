import {Vector3} from './vendor/three.module.js';
import {findLedge} from './traversal.js';

// Time is in seconds and positions are the same metre coordinates used by the map.
export function sample(frames,t) {
  let lo=0,hi=frames.length-1;
  while(lo<hi){const mid=(lo+hi)>>1;if(frames[mid].t<t)lo=mid+1;else hi=mid;}
  const b=frames[lo],a=frames[Math.max(0,lo-1)];
  const u=b.t>a.t?Math.min(1,Math.max(0,(t-a.t)/(b.t-a.t))):0;
  const yaw=a.yaw+Math.atan2(Math.sin(b.yaw-a.yaw),Math.cos(b.yaw-a.yaw))*u;
  const duration=b.t-a.t,dx=b.x-a.x,dz=b.z-a.z;
  const moving=duration>0&&t<frames.at(-1).t&&t>=frames[0].t;
  const motionSpeed=moving?Math.hypot(dx,dz)/duration:0;
  const motionAngle=Math.atan2(dx*Math.cos(yaw)-dz*Math.sin(yaw),-dx*Math.sin(yaw)-dz*Math.cos(yaw));
  const keyframe=u<1?a:b;
  return {...keyframe,motionSpeed,motionAngle,motionTime:keyframe.motionClock!==undefined?keyframe.motionClock+(t-keyframe.t):Math.max(0,t),x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u,z:a.z+(b.z-a.z)*u,yaw,
    pitch:(a.pitch||0)+((b.pitch||0)-(a.pitch||0))*u};
}
export function trimFrames(frames,start,end){
  return [{...sample(frames,start),t:start},...frames.filter(f=>f.t>start&&f.t<end),{...sample(frames,end),t:end}].map(f=>({...f,t:f.t-start}));
}
export function buildTracks(actors,world,source='auto'){
  const tracks=new Map();
  function appendRoute(frames,points,speed){
    for(const target of points){
      let last=frames.at(-1);
      const distance=()=>Math.hypot(target.x-last.x,target.z-last.z);
      const height=last.pose==='Prone'?.65:last.pose==='Crouching'?1.15:1.77;
      while(distance()>.015){
        const remaining=distance(),fraction=Math.min(.38/remaining,1);
        const dx=target.x-last.x,dz=target.z-last.z,yaw=Math.atan2(-dx,-dz);
        const x=last.x+dx*fraction,z=last.z+dz*fraction;
        const floor=world.floorAt(x,z,last.y+.49,true);
        if(!Number.isFinite(floor)||floor<last.y-1.2||world.blocked(x,floor+.04,z,height)){
          const origin=new Vector3(last.x,last.y,last.z);
          const ledge=last.pose==='Standing'?findLedge(world,origin,yaw,speed>3.3,height,.31):null;
          const landing=ledge?.points.at(-1);
          const after=landing?Math.hypot(target.x-landing.x,target.z-landing.z):Infinity;
          if(!ledge||after>=remaining-.12||landing.clone().sub(origin).length()>remaining+.3){
            frames.push({...last,t:last.t+.01,status:'受阻'});return false;
          }
          let elapsed=0;const start=last.t;
          for(let i=0;i<ledge.points.length;i++){
            const v=ledge.points[i];if(i)elapsed+=v.distanceTo(ledge.points[i-1])/ledge.route.speed;
            last={x:v.x,y:v.y,z:v.z,yaw,pitch:0,t:start+elapsed,pose:'Standing',status:ledge.route.name,
              motion:ledge.route.clip,motionClock:elapsed,motionLoop:false,ride:{kind:ledge.route.kind},
              rideProgress:{elapsed,remaining:ledge.duration-elapsed}};
            frames.push(last);
          }
          continue;
        }
        const t=last.t+Math.hypot(x-last.x,floor-last.y,z-last.z)/speed;
        last={x,y:floor,z,yaw,pitch:0,t,pose:last.pose,status:'跑动中'};frames.push(last);
      }
      if(Number.isFinite(target.y)&&Math.abs(last.y-target.y)>.9){frames.push({...last,t:last.t+.01,status:'受阻'});return false;}
      if(target.wait>0){last.status='等待';frames.push({...last,t:last.t+target.wait,status:'跑动中'});}
    }
    return true;
  }
  for(const actor of actors){
    const first={x:actor.x,y:actor.y,z:actor.z,yaw:actor.yaw,pitch:actor.pitch||0,pose:actor.pose,t:0,status:actor.downed?'倒地待救':'等待'};
    const frames=[first];tracks.set(actor.id,frames);
    if(actor.downed&&source==='auto'){first.pose='Prone';continue;}
    if(actor.delay)frames.push({...first,t:actor.delay});
    if(source==='record')frames.length=0;
    if(source!=='route'&&actor.recording?.length&&(source==='record'||actor.useRecording))
      frames.push(...actor.recording.map(f=>({...f,t:f.t+(source==='record'?0:actor.delay),status:'录制回看'})));
    else if(source!=='record')appendRoute(frames,actor.route,actor.speed);
  }
  if(source==='auto')for(const actor of actors){
    const patient=actors.find(o=>o.id===actor.rescue&&o.team===actor.team&&o.downed);
    if(!patient||actor.downed)continue;
    const frames=tracks.get(actor.id),a=frames.at(-1);if(a.status==='受阻')continue;
    const d=Math.hypot(patient.x-a.x,patient.z-a.z),k=d>0?Math.max(0,(d-1)/d):0;
    if(!appendRoute(frames,[{x:a.x+(patient.x-a.x)*k,z:a.z+(patient.z-a.z)*k}],actor.speed))continue;
    const arrived=frames.at(-1);if(Math.abs(patient.y-arrived.y)>1.2){arrived.status='受阻';continue;}
    const end=arrived.t+actor.rescueTime;arrived.pose='Crouching';arrived.status='正在救援';arrived.motionClock=0;
    frames.push({...arrived,t:end,pose:actor.pose,status:'已获救'});
    const other=tracks.get(patient.id);if(other.length===1||end<other.at(-1).t){
      other.splice(1);other.push({...other[0],t:arrived.t,status:'正在被救',motionClock:0},{...other[0],t:end,pose:'Standing',status:'已获救',motionClock:0});
    }
  }
  return tracks;
}
