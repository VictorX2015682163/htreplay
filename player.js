import * as THREE from './vendor/three.module.js';
import { nearbyRoute, beginRide, advanceRide, grabLadder, findLedge } from './traversal.js';

const EYE = 1.63;
const BODY = 1.77;
const RADIUS = .31;
const STEP = .46;
const MAX_AIR_STEP = .09; // Less than a third of the capsule radius.
const controlCodes = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','KeyC','ControlLeft','ControlRight','Space','KeyF','KeyQ','KeyE','KeyZ']);

export function createPlayer({camera, canvas, world={}, onAction=()=>{}, onPause=()=>{}, onUse=()=>false}) {
  const feet = new THREE.Vector3();
  const input = new Set();
  const safeFeet = new THREE.Vector3();
  let safeValid=false, lastClearance=0, safeTimer=0;
  let active=false, inputBlocked=false, yaw=0, pitch=0, speed=0, stride=0, eye=EYE;
  let velocityY=0, grounded=true, ride=null, near=null, dragging=false, dragId=-1;
  let stickX=0,stickY=0,touchSprint=false,touchCrouch=false,prevLocked=false;
  let crouchToggle=false, prone=false, lean=0, stance='stand', speedSettings={walk:4.5,sprint:6.75};
  camera.rotation.order='YXZ';
  const disposers=[];
  const listen=(el,type,fn,opts) => {el.addEventListener(type,fn,opts);disposers.push(()=>el.removeEventListener(type,fn,opts));};
  function look(dx,dy) {
    yaw-=dx*.0023;
    pitch=THREE.MathUtils.clamp(pitch-dy*.0021,-1.48,1.48);
  }
  const floor=(x,z,ceiling,sole=true) => world.floorAt ? world.floorAt(x,z,ceiling,sole) : 0;
  const blocked=(x,y,z,height) => world.blocked ? world.blocked(x,y,z,height,RADIUS) : false;

  function clearInput() {input.clear(); stickX=stickY=0; touchSprint=touchCrouch=false; dragging=false;speed=0;}
  function setActive(value) {
    active=value;
    if(!value) {clearInput(); if(document.pointerLockElement===canvas) document.exitPointerLock();}
  }
  function setInputBlocked(value) {
    inputBlocked=value;
    if(!value)return;
    clearInput();
    prevLocked=false;
    if(document.pointerLockElement===canvas)document.exitPointerLock();
  }
  function lock() {
    if (!active||inputBlocked||matchMedia('(pointer: coarse)').matches) return;
    try {canvas.requestPointerLock?.()?.catch?.(()=>{});} catch {}
  }
  function teleport(p,heading=0,tilt=0){
    feet.set(p[0]??p.x,p[1]??p.y,p[2]??p.z);
    yaw=heading;pitch=tilt;ride=null;velocityY=0;eye=EYE;grounded=true;
    crouchToggle=prone=false;stance='stand';lean=0;
    safeFeet.copy(feet);safeValid=true;safeTimer=0;
    near=nearbyRoute(feet); syncCamera(0);
  }
  function releaseRide(){
    ride=null;near=null;grounded=false;velocityY=0;
  }
  function startRide(value){
    ride=value;grounded=false;velocityY=0;near=null;crouchToggle=prone=false;stance='stand';
    if(ride.route.kind==='ladder')yaw=-Math.PI/2-THREE.MathUtils.degToRad(ride.route.angle);
    onAction('ride',ride.route);
  }
  function use(){
    if(!active||inputBlocked)return;
    if(ride){
      if(ride.route.kind==='horizontal'||ride.route.kind==='vertical')releaseRide();
      return;
    }
    if(onUse())return;
    const entry=nearbyRoute(feet);
    if(entry)startRide(beginRide(feet,entry));
  }
  function motionFrame() {
    if(!ride)return null;
    const {route,elapsed,duration,reverse}=ride,remaining=duration-elapsed;
    const segment=(name,clock,loop=false)=>({motion:name,motionClock:Math.max(0,clock),motionLoop:loop});
    if(route.kind==='climb'||route.kind==='vault')return segment(route.clip,elapsed);
    if(route.kind==='ladder'){
      const start=reverse?.533:.333,end=reverse?.333:.833;
      const name='Unarmed_M_3P_ClimbLadder';
      if(elapsed<start)return segment(name+(reverse?'RoofStart':'LandStart'),elapsed);
      if(remaining<=end)return segment(name+(reverse?'LandEndR':'RoofEndL'),end-remaining);
      const phase=(elapsed-start)%.6;
      return segment(name+'UP',reverse?.6-phase:phase,true);
    }
    return elapsed<1.667?segment('AR_M_3P_ZipLine_Start',elapsed):segment('AR_M_3P_ZipLine_Loop',elapsed-1.667,true);
  }
  const forward=()=>input.has('KeyW')||input.has('ArrowUp')||stickY<-.25;
  function jump(){
    if(!active||inputBlocked)return;
    if(ride){if(ride.route.kind==='ladder')releaseRide();return;}
    if(forward()){
      const ladder=grabLadder(feet,yaw);
      if(ladder){startRide(ladder);return;}
    }
    if(!grounded || stance==='prone')return;
    if(stance==='stand' && !blocked(feet.x,feet.y+.025,feet.z,BODY)) {
      const ledge=findLedge(world,feet,yaw,speed>3.3,BODY,RADIUS);
      if(ledge){startRide(ledge);return;}
    }
    velocityY=6.15;grounded=false;onAction('jump');
  }
  function keydown(e){
    if(!active||inputBlocked||e.metaKey||e.altKey) return;
    if(e.code==='Escape'&&document.pointerLockElement!==canvas) {onPause();return;}
    if(controlCodes.has(e.code)) {e.preventDefault();input.add(e.code);}
    if(e.repeat)return;
    if(e.code==='Space')jump();
    if(e.code==='KeyF'&&!e.ctrlKey)use();
    if(e.code==='KeyC'){crouchToggle=stance==='prone'||!crouchToggle;prone=false;}
    if(e.code==='KeyZ'){prone=!prone;crouchToggle=false;}
    if((e.code==='KeyW'||e.code==='ArrowUp')&&!grounded&&!ride&&velocityY<=0){
      const ladder=grabLadder(feet,yaw);if(ladder)startRide(ladder);
    }
  }
  listen(window,'keydown',keydown);
  listen(window,'keyup',e=>{input.delete(e.code);});
  listen(window,'blur',()=>{clearInput();});
  listen(document,'pointerlockchange',()=>{
    const locked=document.pointerLockElement===canvas;
    if(prevLocked&&!locked&&active&&!inputBlocked) onPause();
    prevLocked=locked;
  });
  listen(document,'mousemove',e=>{if(active&&!inputBlocked&&document.pointerLockElement===canvas) look(e.movementX,e.movementY);});
  let lastX=0,lastY=0;
  listen(canvas,'pointerdown',e=>{
    if(!active||inputBlocked||e.button!==0) return;
    if(document.pointerLockElement===canvas){onAction('swing');return;}
    if(e.pointerType==='mouse') lock();
    dragging=true;dragId=e.pointerId;lastX=e.clientX;lastY=e.clientY;
    try {canvas.setPointerCapture(e.pointerId);} catch {}
  });
  listen(canvas,'pointermove',e=>{
    if(!active||inputBlocked||!dragging||e.pointerId!==dragId||document.pointerLockElement===canvas) return;
    look(e.clientX-lastX,e.clientY-lastY);lastX=e.clientX;lastY=e.clientY;
  });
  const release=e=>{if(e.pointerId===dragId){dragging=false;dragId=-1;}};
  listen(canvas,'pointerup',release);listen(canvas,'pointercancel',release);
  function syncCamera(bob) {
    camera.position.set(feet.x,feet.y+eye+bob,feet.z);
    camera.position.x+=Math.cos(yaw)*lean*.18;camera.position.z-=Math.sin(yaw)*lean*.18;
    camera.rotation.set(pitch,yaw,-lean*.17,'YXZ');
  }
  function moveTo(dx,dz,height){
    const x=feet.x+dx,z=feet.z+dz,limit=world.bounds;
    if(limit&&(x<limit.minX+RADIUS||x>limit.maxX-RADIUS||z<limit.minZ+RADIUS||z>limit.maxZ-RADIUS))return false;
    // Test the forward edge of the sole as well. On an open metal stair the
    // next riser can meet the capsule before the centre is over its tread.
    const distance=Math.hypot(dx,dz);
    let y=feet.y;
    if(grounded){
      let support=floor(x,z,y+STEP);
      const ahead=floor(x+dx/distance*.20,z+dz/distance*.20,y+STEP,false);
      if(ahead>support && ahead>y+.025)support=ahead;
      if(support>y || (support>=y-STEP && velocityY<=0))y=support;
    }
    if(blocked(x,y+.018,z,height)){
      const currentY=feet.y;
      let alternateY=-Infinity;
      if(y<currentY){
        // Keep the capsule above the lip until it has cleared the landing.
        alternateY=currentY;
      }else if(grounded){
        // At a riser, the tread can lie just beyond the capsule's leading edge.
        const reach=RADIUS+.03;
        const tread=floor(x+dx/distance*reach,z+dz/distance*reach,currentY+STEP,false);
        if(tread>Math.max(y,currentY+.025))alternateY=tread;
      }
      if(Number.isFinite(alternateY) && !blocked(x,alternateY+.018,z,height)){
        y=alternateY;
      }else{
        // Moving out of an existing overlap must remain possible along a seam.
        const depth=world.contact?.(x,y+.018,z,height,RADIUS).depth ?? 1;
        if(!lastClearance || depth>=lastClearance-.0001)return false;
      }
    }
    feet.x=x;feet.y=y;feet.z=z;return true;
  }
  function horizontal(dx,dz,height){
    if(Math.abs(dx)+Math.abs(dz)<1e-8)return;
    lastClearance=0;
    if(moveTo(dx,dz,height))return;
    const plane=world.contact?.(feet.x+dx,feet.y+.018,feet.z+dz,height,RADIUS);
    const nx=plane?.nx||0,nz=plane?.nz||0,sq=nx*nx+nz*nz;
    lastClearance=world.contact?.(feet.x,feet.y+.018,feet.z,height,RADIUS).depth||0;
    if(lastClearance && moveTo(dx,dz,height))return;
    const pressing=dx*nx+dz*nz;
    if(sq>.1 && pressing<0){
      const sx=dx-nx*pressing/sq,sz=dz-nz*pressing/sq;
      if(Math.hypot(sx,sz)>.0001 && moveTo(sx,sz,height))return;
    }
    // Preserve axis motion at inside corners, including edge-on stair entries.
    if(dx&&dz){if(!moveTo(dx,0,height))moveTo(0,dz,height)}
  }
  function recover(){
    if(!safeValid){onAction('respawn');return}
    feet.copy(safeFeet);ride=null;velocityY=0;grounded=true;speed=0;
    near=nearbyRoute(feet);syncCamera(0);
  }
  function update(dt) {
    if(!active||inputBlocked) return;
    dt=Math.min(dt,.25);
    if(ride) {
      near=null;
      if((!ride.manual||forward()||ride.next!==2) && advanceRide(feet,ride,dt)) {
        ride=null;grounded=true;velocityY=0;
        const floorY=floor(feet.x,feet.z,feet.y+.19);
        if(Number.isFinite(floorY)&&Math.abs(floorY-feet.y)<.30)feet.y=floorY;
        safeFeet.copy(feet);safeValid=true;
      }
      speed=0;lean=0;eye=THREE.MathUtils.damp(eye,EYE,15,dt);syncCamera(0);return;
    }
    const wantCrouch=touchCrouch||crouchToggle||input.has('ControlLeft')||input.has('ControlRight');
    let nextStance=prone?'prone':wantCrouch?'crouch':'stand';
    if(stance==='prone'&&nextStance!=='prone'&&blocked(feet.x,feet.y+.025,feet.z,1.13)) nextStance='prone';
    if(nextStance==='stand'&&stance!=='stand'&&blocked(feet.x,feet.y+.025,feet.z,BODY)) nextStance='crouch';
    stance=nextStance;
    const height=stance==='prone'?.66:stance==='crouch'?1.13:BODY;
    const fullSpeed=stance==='prone'?1.1:stance==='crouch'?2.4:
      (touchSprint||input.has('ShiftLeft')||input.has('ShiftRight'))?speedSettings.sprint:speedSettings.walk;
    let mx=stickX+Number(input.has('KeyD')||input.has('ArrowRight'))-Number(input.has('KeyA')||input.has('ArrowLeft'));
    let mz=stickY+Number(input.has('KeyS')||input.has('ArrowDown'))-Number(input.has('KeyW')||input.has('ArrowUp'));
    let length=Math.hypot(mx,mz); if(length>1){mx/=length;mz/=length;length=1;}
    const sine=Math.sin(yaw),cosine=Math.cos(yaw);
    const vx=(mx*cosine+mz*sine)*fullSpeed,vz=(-mx*sine+mz*cosine)*fullSpeed;
    const substeps=Math.max(1,Math.ceil(dt/.016));
    const beforeX=feet.x, beforeZ=feet.z;
    for(let i=0;i<substeps;i++){
      const step=dt/substeps;
      horizontal(vx*step,vz*step,height);
      const ground=floor(feet.x,feet.z,feet.y+(grounded?STEP:.04));
      velocityY=Math.max(-42,velocityY-17.5*step);
      const deltaY=velocityY*step;
      const toY=feet.y+deltaY;
      if(velocityY<=0 && ground>=toY-.025){
        feet.y=ground;velocityY=0;grounded=true;
      }else{
        const parts=Math.max(1,Math.ceil(Math.abs(deltaY)/MAX_AIR_STEP));
        grounded=false;
        for(let j=0;j<parts;j++){
          const nextY=feet.y+deltaY/parts;
          const hit=world.contact?.(feet.x,nextY+.012,feet.z,height,RADIUS);
          if(hit && hit.depth>0 && deltaY*hit.ny<0 && Math.abs(hit.ny)>.45){
            grounded=deltaY<0;velocityY=0;break;
          }
          feet.y=nextY;
        }
      }
    }
    if(feet.y<(world.minY??-120) || (!grounded && safeValid && feet.y<safeFeet.y-2 && !Number.isFinite(floor(feet.x,feet.z,feet.y+.04)))){
      recover();return;
    }
    safeTimer-=dt;
    if(grounded && safeTimer<=0){
      safeTimer=.24;
      const centre=floor(feet.x,feet.z,feet.y+.08,false);
      if(Math.abs(centre-feet.y)<.20 && !blocked(feet.x,feet.y+.02,feet.z,height)){
        safeFeet.copy(feet);safeValid=true;
      }
    }
    speed=dt>0?Math.hypot(feet.x-beforeX,feet.z-beforeZ)/dt:0;
    eye=THREE.MathUtils.damp(eye,stance==='prone'?.49:stance==='crouch'?1.02:EYE,15,dt);
    let leanTarget=stance==='prone'?0:Number(input.has('KeyE'))-Number(input.has('KeyQ'));
    if(leanTarget && blocked(feet.x+Math.cos(yaw)*leanTarget*.18,feet.y+.025,feet.z-Math.sin(yaw)*leanTarget*.18,height))leanTarget=0;
    lean=THREE.MathUtils.damp(lean,leanTarget,13,dt);
    if(grounded) stride+=speed*dt*2.35;
    near=nearbyRoute(feet);
    syncCamera(grounded&&speed>.2?Math.sin(stride)*.025:0);
  }

  return {feet,update,setActive,setInputBlocked,teleport,lock,jump,use,motionFrame,
    get state(){return {active,yaw,pitch,speed,stride,grounded,crouching:stance==='crouch',prone:stance==='prone',lean,ride:ride?.route??null,
      rideProgress:ride?{elapsed:ride.elapsed,remaining:ride.duration-ride.elapsed,reverse:ride.reverse,manual:!!ride.manual}:null,near:near?.route??null};},
    setWorld(value){world=value;},
    setSpeeds(walk,sprint){if(Number.isFinite(walk)&&Number.isFinite(sprint)&&walk>0&&sprint>0)speedSettings={walk,sprint};},
    stick(x,y){if(!inputBlocked){stickX=x;stickY=y;}},
    sprint(value){if(!inputBlocked)touchSprint=value;},
    crouch(value){if(!inputBlocked){touchCrouch=value;if(value)prone=false;}},
    toggleProne(){if(active&&!inputBlocked&&!ride){prone=!prone;crouchToggle=false;}},
    swing(){if(active&&!inputBlocked)onAction('swing');},
    dispose(){setActive(false);disposers.forEach(fn=>fn());}
  };
}
