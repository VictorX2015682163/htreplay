import {icons,glyph} from './icons.js';
import {createAtlas,spawns,travel,regions,drawMini} from './atlas.js?v=loot3';
import {searchSpawn} from './container-map.js?v=loot3';
import {knifeCatalog} from './knives.js';
import {armCatalog} from './equipment.js';
const $=id=>document.getElementById(id);
const fpsDisplay=$('fps');
function updateFps(value){
 const text=(value===null ? '—' : value<1 ? '<1' : Math.round(value))+' FPS';
 if(fpsDisplay.textContent!==text)fpsDisplay.textContent=text;
}
icons();
let selected=spawns[0],seenSpawn=null,knifeIndex=0,session=null,loading=false,playing=false,dialog='',returnFocus=null,lastPos=null,toastTimer=0;
try{const stored=localStorage.getItem('replay-studio-knife');knifeIndex=Math.max(0,knifeCatalog.findIndex(k=>k.id===stored))}catch{}
let selectedArms='';
try{
 const key='replay-studio-equipment';
 const saved=JSON.parse(localStorage.getItem(key)||'{}');
 if(armCatalog.some(a=>a.id===saved.arms))selectedArms=saved.arms;
 if(Object.keys(saved).some(name=>name!=='arms'))localStorage.setItem(key,JSON.stringify({arms:selectedArms}));
}catch{}
function gearControls(box){
 const row=document.createElement('div');row.className='gear-selectors';box.append(row);
 const label=document.createElement('label'),select=document.createElement('select');
 label.textContent='第一人称手臂';
 select.add(new Option('默认',''));
 for(const {id,name} of armCatalog)select.add(new Option(name,id));
 select.value=selectedArms;label.append(select);row.append(label);
 select.onchange=async()=>{
   const next=select.value;select.disabled=true;
   try{
     if(session)await session.setArms(next||null);
     selectedArms=next;
     try{localStorage.setItem('replay-studio-equipment',JSON.stringify({arms:selectedArms}))}catch{}
   }catch(error){select.value=selectedArms;toast('手臂载入失败。'+error.message)}
   finally{select.disabled=false}
 };
}
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4400)}
const atlas=createAtlas({onChoose:choose,coords:$('coords')});
function choose(p,pan=true){
 selected=p;atlas.select(p);if(pan)atlas.focus(p);$('spawnName').textContent=p.name;
 $('coords').textContent='X '+Math.round(p.x*100+680000)+'  /  Y '+Math.round(p.z*100-455000);
 $('spawnMenu').hidden=true;$('spawnBtn').setAttribute('aria-expanded','false');updateStart();
}
function updateStart(){$('start').querySelector('span').textContent=session&&seenSpawn===selected.id?'继续跑图':'开始跑图'}
function refreshKnife(){
 const knife=knifeCatalog[knifeIndex];$('knifeName').textContent=knife.name;$('knifeEnglish').textContent=knife.id.replace(/([a-z])([A-Z])/g,'$1 $2').toUpperCase();
 $('knifePreview').src=knife.preview;$('knifePreview').alt=knife.name+'刀具模型预览';
 $('weaponCount').textContent=String(knifeIndex+1).padStart(2,'0')+' / '+knifeCatalog.length;$('hudKnife').textContent=knife.name;
}
async function equip(index){
 const previous=knifeIndex;knifeIndex=(index+knifeCatalog.length)%knifeCatalog.length;const knife=knifeCatalog[knifeIndex];refreshKnife();
 try{if(session)await session.setKnife(knife.id);if(knifeCatalog[knifeIndex].id===knife.id){try{localStorage.setItem('replay-studio-knife',knife.id)}catch{}}}
 catch(e){knifeIndex=previous;refreshKnife();toast('刀具载入失败，请重新选择。');console.error(e)}
}
let resumeAfterGear=false;
function openDialog(type){
 if(playing){resumeAfterGear=type==='gear';pause()}
 if($('overlay').hidden)returnFocus=document.activeElement;
 dialog=type;$('overlay').hidden=false;$('dialogTitle').textContent=type==='gear'?'刀具库':'操作指南';$('dialogEn').textContent=type==='gear'?'EQUIPMENT / 16':'FIELD MANUAL';
 $('navArmory').classList.toggle('active',type==='gear');$('navMap').classList.toggle('active',type!=='gear');
 const box=$('dialogContent');box.replaceChildren();
 if(type==='gear'){
  gearControls(box);
  const grid=document.createElement('div');grid.className='knife-grid';
  knifeCatalog.forEach((k,i)=>{const b=document.createElement('button');b.className='knife-tile'+(i===knifeIndex?' chosen':'');b.title='装备'+k.name;b.setAttribute('aria-pressed',i===knifeIndex);b.innerHTML='<span class="tile-art"><img src="'+k.preview+'" alt=""></span><span class="tile-info"><strong>'+k.name+'</strong><em>'+(i===knifeIndex?'已装备':String(i+1).padStart(2,'0'))+'</em></span>';b.onclick=async()=>{await equip(i);closeDialog()};grid.append(b)});box.append(grid);
 }else{
  const controls=[['前后左右移动',['W','A','S','D']],['观察四周',['鼠标']],['按住冲刺',['Shift']],['跳跃 / 自动翻越',['Space']],['按住蹲下 / 切换蹲姿',['Ctrl','C']],['切换卧姿',['Z']],['左右探头',['Q','E']],['攀梯 / 搭乘或脱离滑索',['F']],['对准附近容器搜索',['F / 互动']],['抓梯后上爬 / 松手',['W','Space']],['挥刀',['左键']],['检视刀具',['G']],['刀具库 / 快速换刀',['K','滚轮']],['战术地图 / 暂停',['M','P','Esc']]];
  const list=document.createElement('div');list.className='guides';for(const [name,keys] of controls){const item=document.createElement('div');item.innerHTML='<span>'+name+'</span><span>'+keys.map(key=>'<kbd>'+key+'</kbd>').join('')+'</span>';list.append(item)}box.append(list);
  const src=document.createElement('div');src.className='sources';src.innerHTML='三维场景、刀具与路线来自本地《航天复盘》。俯视底图与区域坐标来自<a href="https://df.qq.com/cp/a20240729directory/?map=htjd" target="_blank" rel="noopener">《三角洲行动》官方地图工具</a>。';box.append(src);
 }
 $('closeOverlay').focus({preventScroll:true});
}
function closeDialog(){dialog='';$('overlay').hidden=true;$('navArmory').classList.remove('active');$('navMap').classList.add('active');returnFocus?.focus?.({preventScroll:true});if(resumeAfterGear){resumeAfterGear=false;start()}}
$('overlay').addEventListener('click',e=>{if(e.target===$('overlay'))closeDialog()});$('closeOverlay').onclick=closeDialog;
for(const id of ['openGear','navArmory'])$(id).onclick=()=>openDialog('gear');
for(const id of ['allControls','helpBtn'])$(id).onclick=()=>openDialog('help');
$('navMap').onclick=()=>{if(dialog)closeDialog();$('atlas').focus({preventScroll:true})};
$('prevKnife').onclick=()=>equip(knifeIndex-1);$('nextKnife').onclick=()=>equip(knifeIndex+1);
function togglePopup(id,btn){const open=$(id).hidden;closePopups();$(id).hidden=!open;$(btn).setAttribute('aria-expanded',String(open))}
function closePopups(){for(const [id,btn] of [['layerMenu','layerBtn'],['spawnMenu','spawnBtn']]){$(id).hidden=true;$(btn).setAttribute('aria-expanded','false')}}
$('layerBtn').onclick=()=>togglePopup('layerMenu','layerBtn');
$('spawnBtn').onclick=()=>{const menu=$('spawnMenu');menu.replaceChildren();for(const p of [...spawns,searchSpawn,...travel]){
 const b=document.createElement('button');b.textContent=p.name+(p.kind==='zip'?' · 滑索':p.kind==='ladder'?' · 梯子':'');b.setAttribute('aria-current',String(p.id===selected.id));b.onclick=()=>choose(p);menu.append(b)
}togglePopup('spawnMenu','spawnBtn')};
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#spawnMenu,#spawnBtn,#layerMenu,#layerBtn'))closePopups()});
$('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else toast('当前浏览器不支持网页全屏。')}catch{toast('当前浏览器未开启全屏。')}};
const touchPointer=matchMedia('(pointer: coarse)');
function updateHud(p,state,target,searching){
 lastPos={x:p.x,y:p.y,z:p.z,yaw:state.yaw};
 const deg=(Math.round(-state.yaw*180/Math.PI)%360+360)%360;
 $('compass').textContent=['N','NE','E','SE','S','SW','W','NW'][Math.round(deg/45)%8]+'  |  '+String(deg).padStart(3,'0')+'°';
 const place=regions.reduce((a,b)=>Math.hypot(b[1]-p.x,b[2]-p.z)<Math.hypot(a[1]-p.x,a[2]-p.z)?b:a);
 $('hudLocation').textContent=place[0];$('moveState').textContent=state.ride?state.ride.name:state.prone?'卧姿':state.crouching?'蹲姿':state.speed>6?'冲刺':state.speed>.4?'移动':'自由跑图';
 const hint=$('rideHint');hint.hidden=searching||!(target||state.near||state.ride);
 if(target)hint.textContent=(touchPointer.matches?'互动':'F')+'  搜索 · '+target.type;
 else if(state.ride){
  const r=state.ride;
  hint.textContent=r.kind==='ladder'?(state.rideProgress.manual?'按住 W 攀爬 · ':'')+'空格松手 · '+r.name:
    r.kind==='climb'||r.kind==='vault'?r.name+'中':'F 脱离滑索 · '+r.name;
 }
 else if(state.near)hint.textContent='F  '+(state.near.kind==='ladder'?'攀梯':'搭乘滑索')+' · '+state.near.name;
 drawMini($('mini'),p,state.yaw);
}
function pause(){
 if(!playing)return;playing=false;session?.pause();$('playScreen').hidden=true;$('start').focus({preventScroll:true});
 if(session){const p=session.player.feet;lastPos={x:p.x,y:p.y,z:p.z,yaw:session.player.state.yaw};atlas.player(lastPos)}
 updateStart();
}
let studio=null;
function loadProgress(progress) {
 const label=$('loadingText'),meter=$('loadingMeter');
 if(progress.stage==='download'){
   const mb=n=>(n/1000000).toFixed(1);
   label.textContent=progress.total ? '地图资源 '+mb(progress.loaded)+' / '+mb(progress.total)+' MB'+(progress.retrying?' · 正在重试连接':'') : '正在下载地图资源…';
   if(progress.total){meter.max=progress.total;meter.value=Math.min(progress.loaded,progress.total);}
   else meter.removeAttribute('value');
 }else{
   const messages={decode:'地图下载完成，正在解压并建立碰撞模型…',scenery:'正在准备场景材质…',equipment:'正在准备刀具与动作…'};
   label.textContent=messages[progress.stage]||'正在准备场景与装备…';
   meter.removeAttribute('value');
 }
}
async function ensureSession(){
  if(!session){$('loading').hidden=false;loadProgress({stage:'prepare'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const {createSession}=await import('./scene.js?v=loot3');
   session=await createSession({canvas:$('gameCanvas'),initialKnife:knifeCatalog[knifeIndex].id,initialArms:selectedArms||null,canSearch:()=>playing,onPause:()=>studio?.active?studio.onUnlock():pause(),onHud:updateHud,onFps:updateFps,onProgress:loadProgress,onError:message=>{if(studio?.active)studio.exit();else pause();toast(message)}})}
}
$('navStudio').onclick=async()=>{
 if(loading||playing||studio?.active)return;
 loading=true;$('loading').hidden=false;
 try{
  await ensureSession();
  if(!studio){const {createStudio}=await import('./studio.js');studio=await createStudio(session,{notify:toast,onExit:()=>{
    $('playScreen').hidden=true;seenSpawn=null;updateStart();$('navStudio').focus();
  }});}
  $('playScreen').hidden=false;studio.open();
 }catch(error){console.error(error);$('playScreen').hidden=true;toast('工作台载入失败。'+error.message);}
 finally{loading=false;$('loading').hidden=true;}
};
async function start(){
 if(loading||playing)return;closePopups();loading=true;
 try{
  await ensureSession();
  if(session.loadout.arms!==(selectedArms||null))await session.setArms(selectedArms||null);
  if(session.loadout.knife!==knifeCatalog[knifeIndex].id)await session.setKnife(knifeCatalog[knifeIndex].id);
  if(seenSpawn!==selected.id){session.spawn(selected);seenSpawn=selected.id}
  playing=true;$('playScreen').hidden=false;$('loading').hidden=true;session.resume();updateHud(session.player.feet,session.player.state);
 }catch(e){console.error(e);playing=false;$('playScreen').hidden=true;toast(e.message?.includes('WebGL')?'浏览器未能启动 WebGL，请开启硬件加速后刷新。':('跑图载入失败。'+(e.message||'请重试。')))}
 finally{loading=false;$('loading').hidden=true;updateStart()}
}
$('start').onclick=start;$('mini').width=164;$('mini').height=164;$('miniMap').onclick=pause;$('tacBtn').onclick=pause;
$('startSearch').onclick=()=>{
 if(loading||playing||studio?.active)return;
 if(seenSpawn===searchSpawn.id)seenSpawn=null;
 choose(searchSpawn);start();
};
document.addEventListener('keydown',e=>{
 if(studio?.active||session?.searching||e.ctrlKey||e.metaKey||e.altKey)return;
 if(dialog){if(e.key==='Escape')closeDialog();else if(e.key==='Tab'){const focus=[...$('overlay').querySelectorAll('button,select,a[href]')],first=focus[0],last=focus.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}return}
 if(playing&&!e.repeat){if(e.code==='KeyM'||e.code==='KeyP'||e.key==='Escape')pause();else if(e.code==='KeyG')session.inspect();else if(e.code==='KeyK')openDialog('gear')}
 else if(e.code==='KeyP'&&session&&!loading&&!e.repeat)start();
 else if(e.key==='Escape')closePopups();
});
let lastWheel=0;$('gameCanvas').addEventListener('wheel',e=>{if(!playing)return;e.preventDefault();if(performance.now()-lastWheel>240){equip(knifeIndex+Math.sign(e.deltaY));lastWheel=performance.now()}},{passive:false});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)pause()});
choose(selected,false);refreshKnife();
