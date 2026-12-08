import * as THREE from './vendor/three.module.js';
import {createWorld} from './world.js?v=mapqa1';
import {loadLocalLights} from './local-lights.js';
import {createPlayer} from './player.js?v=loot2';
import {createContainerSearch} from './container-search.js?v=loot1';
import {createRideView,createRideAudio} from './ride-view.js';
import {buildTraversalMeshes} from './traversal.js';
import {createKnifeView} from './knives.js';
import {createTraversalArms} from './equipment.js';

const renderLevels = [
 {scale:1, distance:480, detailDistance:64, sceneryScale:.76},
 {scale:.8, distance:360, detailDistance:45, sceneryScale:.55},
 {scale:.62, distance:260, detailDistance:32, sceneryScale:.38},
 {scale:.48, distance:190, detailDistance:24, sceneryScale:.27}
];

export async function createSession({canvas,onPause,onHud,onError,onFps=()=>{},onProgress=()=>{},canSearch=()=>false,initialKnife,initialArms=null}){
 const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(72,1,.045,1800);
 scene.add(camera);
 scene.background=new THREE.Color(0xbacbd3);
 scene.fog=new THREE.FogExp2(0xc5d3d3,.00128);
 const sky=new THREE.Mesh(new THREE.SphereGeometry(1390,32,20),new THREE.ShaderMaterial({
  side:THREE.BackSide,depthWrite:false,fog:false,uniforms:{sun:{value:new THREE.Vector3(-.48,.49,-.72).normalize()}},
  vertexShader:'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w;}',
  fragmentShader:`varying vec3 vDir;uniform vec3 sun;
  void main(){vec3 d=normalize(vDir);float h=max(0.,d.y);
  vec3 c=mix(vec3(.78,.83,.81),vec3(.29,.49,.64),pow(h,.58));
  float g=max(0.,dot(d,sun));c+=vec3(.23,.19,.12)*pow(g,18.)+vec3(.6,.56,.43)*smoothstep(.9989,.9998,g);
  gl_FragColor=vec4(c,1.);}`
 }));
 // Draw the sky after opaque geometry so its shader only fills uncovered pixels.
 sky.renderOrder=1;scene.add(sky);
 const fill=new THREE.HemisphereLight(0xe7f2ff,0xc6b498,1.65);
 scene.add(fill);
 const sun=new THREE.DirectionalLight(0xffedcf,2.05);sun.position.set(-360,540,-275);scene.add(sun);
 let world;
 try{world=await createWorld(scene,onProgress)}catch(error){sky.geometry.dispose();sky.material.dispose();renderer.dispose();throw error}
 onProgress({stage:'equipment'});
 const [traversalMeshes,updateLocalLights]=await Promise.all([buildTraversalMeshes(),loadLocalLights(scene)]);
 scene.add(traversalMeshes);
 // Give the hands and blade a fresh depth buffer and a close near plane.
 const foreground=new THREE.Scene(),viewCamera=new THREE.PerspectiveCamera(72,1,.01,5);
 const viewSun=sun.clone();
 foreground.add(viewCamera,fill.clone(),viewSun,viewSun.target);
 const knives=createKnifeView(viewCamera);
 const rideView=await createRideView(viewCamera), rideAudio=createRideAudio();
 const traversalArms=createTraversalArms(viewCamera);
 let currentKnife=initialKnife,currentArms=initialArms;
 const setArms=async(id)=>{
   await Promise.all([traversalArms.setArms(id),knives.setArms(id)]);
   currentArms=id;
 };
 const inspect=()=>{if(!search.open&&!player.state.ride)knives.inspect()};
 const swing=()=>{if(!search.open&&!player.state.ride)knives.swing()};
 canvas.addEventListener('contextmenu',event=>{if(active)event.preventDefault()});

 renderer.autoClear=false;
 let respawnSpot=null,lastHud=0,last=0,frame=0,active=false;
 let renderLevel=0, timeSample=null, sampledFrames=0, slowSamples=0, fastSamples=0;
 let visibleLevel=-1, textureRevision=-1;
 const visibilityOrigin=new THREE.Vector3(Infinity,Infinity,Infinity);
 function respawn(){
  if(!respawnSpot)return;
  player.teleport(respawnSpot.position,respawnSpot.yaw,respawnSpot.pitch);
  visibleLevel=-1;
 }
 const player=createPlayer({camera,canvas,world,onPause,onUse,onAction(type){if(type==='swing')swing();else if(type==='respawn')respawn()}});
 try{await knives.setKnife(initialKnife);if(initialArms)await setArms(initialArms)}catch(error){player.dispose();world.dispose();sky.geometry.dispose();sky.material.dispose();renderer.dispose();throw error}
 const search=createContainerSearch(resumeInput=>{
   player.setInputBlocked(false);
   if(resumeInput&&active){canvas.focus({preventScroll:true});player.lock();}
 });
 function aimedContainer(){return canSearch()&&!search.open ? world.aimedContainer(camera) : null;}
 function onUse(){
   const target=aimedContainer();
   if(!target)return false;
   player.setInputBlocked(true);
   thumb.style.transform='';
   for(const button of document.querySelectorAll('.touch-keys button.on'))button.classList.remove('on');
   search.show(target);
   onHud(player.feet,player.state,null,true);
   return true;
 }
 function resize(){
  const w=window.innerWidth,h=window.innerHeight;
  const ratio=Math.min(window.devicePixelRatio,1.5,1480/w,Math.sqrt(1380000/(w*h)));
  renderer.setDrawingBufferSize(w,h,ratio*renderLevels[renderLevel].scale);
  camera.aspect=w/h;camera.updateProjectionMatrix();
  viewCamera.aspect=camera.aspect;viewCamera.updateProjectionMatrix();
 }
 function resetFrameStats(){
  timeSample=null;sampledFrames=0;slowSamples=0;fastSamples=0;onFps(null);
 }
 function sampleFrame(now){
  if(timeSample===null){timeSample=now;return;}
  sampledFrames++;
  const duration=now-timeSample;
  if(duration<500)return;
  const fps=1000*sampledFrames/duration;
  onFps(fps);
  timeSample=now;sampledFrames=0;

  slowSamples=fps<48 ? slowSamples+1 : 0;
  fastSamples=fps>=57 ? fastSamples+1 : 0;
  if(renderLevel<renderLevels.length-1 && slowSamples>=2){
   renderLevel++;slowSamples=0;fastSamples=0;resize();
  }else if(renderLevel>0 && fastSamples>=8){
   // Restore detail after sustained recovery, including when Chrome lifts an FPS cap.
   renderLevel--;fastSamples=0;resize();
  }
 }
 function updateHands(dt,state){
  traversalArms.update(state);
  rideView.update(currentArms ? {} : state);
  knives.group.visible=!state.ride;
  if(!knives.group.visible)knives.silence();
  knives.update(dt,{moving:state.speed>.45,running:state.speed>3.3,sprinting:state.speed>6.2});
 }
 function drawHands(){
  if(knives.group.visible || rideView.group.visible || traversalArms.group.visible){
   viewCamera.quaternion.copy(camera.quaternion);
   renderer.clearDepth();
   const toneMapping=renderer.toneMapping;
   if(knives.group.visible)renderer.toneMapping=THREE.ACESFilmicToneMapping;
   renderer.render(foreground,viewCamera);
   renderer.toneMapping=toneMapping;
  }
 }
 let follow=null;
 function draw(now){
  if(!active)return;
  const elapsed=last?(now-last)/1000:1/60;last=now;
  const dt=Math.min(elapsed,.09);
  sampleFrame(now);
  player.update(dt);const state=player.state;
  rideAudio.update(state.ride);updateHands(dt,state);
  follow?.(player.feet,state,now);
  sky.position.copy(camera.position);updateLocalLights(camera.position);
  const level=renderLevels[renderLevel];
  const revision = world.textureRevision();
  if(textureRevision!==revision || visibleLevel!==renderLevel || visibilityOrigin.distanceToSquared(camera.position)>16){
   world.updateVisibility(camera.position,level.distance,level);
   visibilityOrigin.copy(camera.position);visibleLevel=renderLevel;textureRevision=revision;
  }
  scene.fog.density=THREE.MathUtils.damp(scene.fog.density,1.25/level.distance,4,dt);
  renderer.render(scene,camera);
  if(!follow)drawHands();
  if(now-lastHud>125){onHud(player.feet,state,state.ride?null:aimedContainer(),search.open);lastHud=now}
  frame=requestAnimationFrame(draw);
 }
 function spawn(p){
  // The original route records include exact floor height. Official spawn records
  // have only X/Y, so resolve a standing capsule against locally decoded geometry.
  let x=p.x,z=p.z,y=p.y;
  if(y===undefined){
   let candidate=null;
   for(const [dx,dz] of [[0,0],[1.5,0],[-1.5,0],[0,1.5],[0,-1.5],[3,3],[-3,-3],[5,0],[0,5],[-5,0]]){
    let xx=x+dx,zz=z+dz,ceil=45;
    for(let n=0;n<12;n++){
     const level=world.floorAt(xx,zz,ceil);if(!Number.isFinite(level))break;
     if(!world.blocked(xx,level+.03,zz,1.77)){candidate={x:xx,y:level,z:zz};break}ceil=level-.18;
    }
    if(candidate)break;
   }
   if(!candidate)throw new Error('当前位置缺少可站立地面，请选择其他出发位置。');
   ({x,y,z}=candidate);
  }
  if(p.heading!==undefined){
   respawnSpot={position:[x,y+.035,z],yaw:p.heading,pitch:p.pitch};
   respawn();return;
  }
  // Prefer a clear approach when the map's spawn faces a nearby wall.
  const intended=Math.atan2(x+110,z-15);
  let yaw=intended,best=-Infinity;
  for(const offset of [0,.45,-.45,.9,-.9,1.55,-1.55,2.2,-2.2,Math.PI]){
   const angle=intended+offset;
   let clearance=0,ground=y;
   for(let d=.6;d<=12;d+=.8){
    const xx=x-Math.sin(angle)*d,zz=z-Math.cos(angle)*d;
    const next=world.floorAt(xx,zz,ground+.46);
    if(!Number.isFinite(next)||next<ground-.95||world.blocked(xx,next+.035,zz,1.77))break;
    ground=next;clearance=d;
   }
   const score=clearance-Math.abs(offset)*.85;
   if(score>best){yaw=angle;best=score}
   if(offset===0&&clearance>11)break;
  }
  respawnSpot={position:[x,y+.035,z],yaw};respawn();
 }
 function pause(){knives.setAudioEnabled(false);rideAudio.pause();active=false;cancelAnimationFrame(frame);player.setActive(false);search.dismiss(false);resetFrameStats()}
 function resume(){knives.setAudioEnabled(true);active=true;last=0;visibleLevel=-1;resetFrameStats();resize();player.setActive(true);canvas.focus({preventScroll:true});player.lock();cancelAnimationFrame(frame);frame=requestAnimationFrame(draw)}
 const touch=(id,fn)=>document.getElementById(id).addEventListener('click',fn);
 touch('touchProne',player.toggleProne);touch('touchUse',player.use);touch('touchJump',player.jump);touch('touchSwing',swing);touch('touchInspect',inspect);
 for(const [id,action] of [['touchSprint',player.sprint],['touchCrouch',player.crouch]]){
  const button=document.getElementById(id);
  for(const evt of ['pointerdown','pointerup','pointercancel','lostpointercapture']){
   button.addEventListener(evt,e=>{
    const held=evt==='pointerdown';
    if(held)button.setPointerCapture(e.pointerId);
    action(held);button.classList.toggle('on',held);
   });
  }
 }
 const joy=document.getElementById('joy'),thumb=joy.firstElementChild;
 function stick(e){const r=joy.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2;const div=Math.max(27,Math.hypot(x,y));player.stick(x/div,y/div);thumb.style.transform='translate('+x/div*26+'px,'+y/div*26+'px)'}
 joy.addEventListener('pointerdown',e=>{joy.setPointerCapture(e.pointerId);stick(e)});joy.addEventListener('pointermove',e=>{if(joy.hasPointerCapture(e.pointerId))stick(e)});
 joy.addEventListener('lostpointercapture',()=>{player.stick(0,0);thumb.style.transform=''});
 window.addEventListener('resize',()=>{if(active)resize()});
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();pause();onError('显卡连接已中断，请刷新页面重新进入跑图。')});
 return {scene,world,camera,renderer,resize,sky,fill,player,updateLocalLights,
   get renderQuality(){return renderLevels[renderLevel]},sampleFrame,resetFrameStats,
   setFollow(fn){follow=fn;},
   replayHands(frame,dt){
     const state={ride:frame.ride||null,rideProgress:frame.rideProgress||null,speed:frame.motionSpeed||0};
     updateHands(dt,state);drawHands();
   },
   spawn,resume,pause,respawn,inspect,swing,setKnife:async id=>{await knives.setKnife(id);currentKnife=id},
   get searching(){return search.open},
   get loadout(){return {knife:currentKnife,arms:currentArms}},setArms};
}
