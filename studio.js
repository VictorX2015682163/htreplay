import {createStudioView} from './studio-view.js';
import {sample,trimFrames,buildTracks} from './rehearsal.js';
import {knifeCatalog} from './knives.js';
import {armCatalog} from './equipment.js';

const key='space-city.studio.v1.', fresh=()=>({version:1,map:'SpaceCity',name:'未命名复盘',objects:[],bookmarks:[]});
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n)),id=()=>crypto.randomUUID(),copy=structuredClone;
const poses=[['Standing','站立'],['Crouching','蹲下'],['Prone','卧倒']];
function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function button(text,fn,disabled=false){const b=node('button',text);b.type='button';b.onclick=fn;b.disabled=disabled;return b;}
function row(...items){const r=node('div',undefined,'studio-row');r.append(...items);return r;}
function field(name,input){input.setAttribute('aria-label',name);const l=node('label');l.append(node('span',name),input);return l;}
function select(options,value,change){const el=node('select');for(const [v,t] of options){const opt=node('option',t);opt.value=v;el.append(opt);}el.value=value;el.onchange=()=>change(el.value);return el;}
function input(type,value,change,min,max,step){const el=node('input');el.type=type;
  if(type==='checkbox')el.checked=!!value;else el.value=value;
  if(min!==undefined)Object.assign(el,{min,max,step});
  el.onchange=()=>{if(type==='number'&&(!Number.isFinite(el.valueAsNumber)||!el.checkValidity())){el.value=value;return;}change(type==='checkbox'?el.checked:type==='number'?el.valueAsNumber:el.value);};return el;}
function read(name,otherwise){const value=localStorage.getItem(key+name);return value?JSON.parse(value):otherwise;}
function tlabel(t){return t.toFixed(2)+' 秒';}
export async function createStudio(session,{onExit,notify}){
  const roles=await (await fetch('./assets/operators/catalog.json')).json();
  const view=createStudioView(session,notify),canvas=session.renderer.domElement;
  const host=node('section',undefined,'studio');host.setAttribute('aria-label','复盘工作台');host.hidden=true;
  host.innerHTML='<header class="studio-bar"></header><aside class="studio-left"></aside><aside class="studio-right"></aside><section class="studio-time" hidden></section><footer class="studio-status"></footer><button class="studio-show" hidden>返回编辑</button>';
  document.getElementById('playScreen').append(host);
  const [bar,left,right,timebar,status,show]=host.children;
  let plan=fresh(),selection=null,tool='select',draft=null,active=false,manual=null,replay=null,dirty=false,storedName=null;
  let undo=[],redo=[],savedCamera,raf=0,prev=0,drag=null,routeNode=0,clockText,slider,frameTimes=[],rate=1,storedError=false;
  let inspectCamera=null,placement=null;
  let display={names:true,lines:false,distances:false,snap:0,cameraSpeed:18},held=new Set(),library=false;
  const chosen=()=>plan.objects.find(o=>o.id===selection),cams=()=>plan.bookmarks;
  const canEdit=()=>active&&!replay&&!manual;
  const editable=()=>canEdit()&&chosen()&&!chosen().locked;
  const say=t=>{status.textContent=t;};
  function write(name,value){try{localStorage.setItem(key+name,JSON.stringify(value));storedError=false;return true;}catch{if(!storedError)notify('浏览器存储已满或不可用，本次修改仍在工作台中。');storedError=true;return false;}}
  try{
    const saved=read('camera',{});if(Number.isFinite(saved.speed))display.cameraSpeed=clamp(saved.speed,1,100);
    const options={};if(Number.isFinite(saved.fov))options.fov=clamp(saved.fov,45,120);if(Number.isFinite(saved.sensitivity))options.sensitivity=clamp(saved.sensitivity,.1,3);
    if(typeof saved.bright==='boolean')options.bright=saved.bright;view.configure(options);
  }catch{}
  function cameraPreference(options){view.configure(options);write('camera',{...view.settings,speed:display.cameraSpeed});}
  function backup(){write('backup',{plan,storedName});}
  function changed(before){if(before){undo.push(before);if(undo.length>48)undo.shift();redo=[];}dirty=true;backup();paint();}
  function edit(fn){if(!canEdit())return;const prev=copy(plan);fn();changed(prev);}
  function restoreHistory(from,to){if(!canEdit()||!from.length)return;leaveFirst();to.push(plan);plan=from.pop();draft=null;tool='select';dirty=true;backup();paint();}
  function save(asNew=false){
    if(draft){say('先完成或取消当前路线，再保存方案。');return false;}
    const name=(asNew?prompt('另存复盘',plan.name+' 副本'):plan.name)?.trim();if(!name)return false;
    if(name.length>128||/[\x00-\x1f]/.test(name)){say('方案名称最多 128 字，且不能含控制字符。');return false;}
    let saves;try{saves=read('saves',{});}catch{notify('已有存档无法读取，当前编辑内容仍然保留。');return false;}if(Object.hasOwn(saves,name)&&(name!==storedName||asNew)&&!confirm('覆盖已有方案「'+name+'」？'))return false;
    const stored={...plan,name};Object.defineProperty(saves,name,{value:stored,enumerable:true,configurable:true,writable:true});
    if(!write('saves',saves))return false;plan.name=name;storedName=name;dirty=false;backup();paint();say('已保存「'+name+'」。');return true;
  }
  function canReplace(){
    if(!dirty)return true;
    if(confirm('保存当前复盘后继续？'))return save();
    return confirm('放弃当前未保存的修改并继续？');
  }
  function replace(p,name=null,isDirty=false){leaveFirst();if(!p||p.map!=='SpaceCity'||!Array.isArray(p.objects)||!Array.isArray(p.bookmarks)){notify('这份方案无法在航天基地读取。');return;}
    plan=copy(p);
    for(const actor of plan.objects.filter(o=>o.kind==='actor')){
      delete actor.rifle;
      for(const frame of actor.recording||[]){delete frame.rifle;delete frame.aim;}
    }
    selection=null;draft=null;tool='select';undo=[];redo=[];dirty=isDirty;storedName=name;library=false;backup();paint();}
  function setTool(value){
    if(!canEdit())return;leaveFirst();if(value==='route'&&(!editable()||chosen().kind!=='actor')){say('先选择一个可编辑的角色。');return;}
    draft=value==='route'?copy(chosen().route):null;tool=value;placement=['actor','marker','smoke'].includes(value)?make(value,{x:0,y:0,z:0}):null;paint();
  }
  function useRoute(o,source){
    const route=source.route.map(p=>({...p,x:p.x-source.x+o.x,y:p.y-source.y+o.y,z:p.z-source.z+o.z}));
    edit(()=>{o.route=route;routeNode=0;});
  }
  function propsSet(o,k,value){
    if(o.locked&&k!=='locked'&&k!=='hidden')return;
    edit(()=>{o[k]=value;if(k==='team'||k==='downed'){
      for(const actor of plan.objects){if(!actor.rescue)continue;const target=plan.objects.find(v=>v.id===actor.rescue);
        if(!target?.downed||actor.downed||target.team!==actor.team)actor.rescue=null;}
    }});
  }
  function make(kind,p){
    const name=kind==='actor'?roles[0][1]:kind==='smoke'?'标准烟雾':'地点标记';
    const o={id:id(),kind,name,hidden:false,locked:false,notes:'',...p,yaw:0};
    if(kind==='actor')Object.assign(o,{model:roles[0][0],knife:knifeCatalog[0].id,team:'A',pose:'Standing',pitch:0,lookYaw:0,lean:0,sight:false,showFov:false,showDistance:true,viewFov:65,dashed:false,lineWidth:12,reach:50,speed:4.5,sprint:6.75,delay:0,route:[],recording:[],useRecording:true,downed:false,rescue:null,rescueTime:5});
    if(kind==='smoke')Object.assign(o,{radius:4.5,height:3,opacity:.35,showDistance:true,color:'#b5c4bc'});
    if(kind==='marker')Object.assign(o,{mark:'地点',color:'#f5c763'});
    return o;
  }
  function leaveFirst(){if(inspectCamera){view.restore(inspectCamera.camera);view.selectedVisible(inspectCamera.id,true);inspectCamera=null;}}
  function selectId(value){leaveFirst();selection=value;routeNode=0;draft=null;tool='select';paint();}
  function remove(){if(!editable())return;leaveFirst();const target=selection;edit(()=>{plan.objects=plan.objects.filter(o=>o.id!==target);for(const o of plan.objects)if(o.rescue===target)o.rescue=null;selection=null;draft=null;tool='select';});}
  function duplicate(){if(!editable()||plan.objects.length>=2048)return;edit(()=>{const o=copy(chosen());o.id=id();o.name+=' 副本';plan.objects.push(o);selection=o.id;});}
  function routeDone(){if(!draft?.length){say('路线至少需要一个途经点。');return;}edit(()=>{chosen().route=draft;draft=null;tool='select';});}
  function inspectFields(o){
    const change=(k,v)=>propsSet(o,k,v),text=(k,l)=>field(l,input('text',o[k],v=>change(k,v))),num=(k,l,min,max,step=.1)=>field(l,input('number',+(o[k]??(k==='viewFov'?65:k==='lineWidth'?12:0)).toFixed(3),v=>change(k,v),min,max,step)),bool=(k,l)=>field(l,input('checkbox',o[k],v=>change(k,v)));
    right.append(text('name','对象名称'),row(bool('locked','锁定'),bool('hidden','隐藏')));
    if(o.locked){right.append(node('p','解锁后可修改对象。'));return;}
    right.append(row(num('x','X / 米',-2000,2500,'any'),num('z','Y / 米',-2000,2500,'any')),num('y','高度 / 米',-200,600,'any'));
    if(o.kind==='actor'){
      right.append(field('角色模型',select(roles,o.model,v=>edit(()=>{if(o.name===roles.find(r=>r[0]===o.model)?.[1])o.name=roles.find(r=>r[0]===v)[1];o.model=v;}))),
        field('姿态',select(poses,o.pose,v=>change('pose',v))),field('刀具',select(knifeCatalog.map(k=>[k.id,k.name]),o.knife,v=>change('knife',v))),
        field('第一人称手臂',select([['','随角色模型'],...armCatalog.map(a=>[a.id,a.name])],o.arms||'',v=>change('arms',v))),
        field('身体朝向 / °',input('number',Math.round(o.yaw*180/Math.PI),v=>change('yaw',v*Math.PI/180),-360,360,1)),
        field('侧身',select([['-1','左探头'],['0','居中'],['1','右探头']],String(o.lean||0),v=>change('lean',+v))),bool('sight','显示观察线'),bool('showFov','显示视野范围'),num('viewFov','视野角度 / °',5,175,1),bool('showDistance','显示距离'),bool('dashed','虚线路线'),num('lineWidth','线宽 / 厘米',1,100,1),num('reach','观察距离 / 米',1,500),
        field('视线偏航 / °',input('number',Math.round(o.lookYaw*180/Math.PI),v=>change('lookYaw',v*Math.PI/180),-180,180,1)),
        field('视线俯仰 / °',input('number',Math.round(o.pitch*180/Math.PI),v=>change('pitch',v*Math.PI/180),-85,85,1)));
      right.append(node('h3','角色路线'),row(button(o.route.length?'续画路线':'放置路线',()=>setTool('route')),button('重画',()=>{setTool('route');draft=[];paint();},!o.route.length),button('清除',()=>change('route',[]),!o.route.length)));
      const reusable=plan.objects.filter(v=>v.kind==='actor'&&v.id!==o.id&&v.route?.length);
      if(reusable.length)right.append(field('使用已有路线',select([['','选择角色路线'],...reusable.map(v=>[v.id,v.name])],'',k=>{const source=reusable.find(v=>v.id===k);if(source)useRoute(o,source);})));
      if(o.route.length){
        routeNode=Math.min(o.route.length-1,routeNode);const p=o.route[routeNode];
        right.append(field('途经点',select(o.route.map((_,i)=>[String(i),'节点 '+(i+1)]),String(routeNode),v=>{routeNode=+v;paint();})),
          row(field('X',input('number',p.x,v=>edit(()=>p.x=v),-2000,2500,'any')),field('Y',input('number',p.z,v=>edit(()=>p.z=v),-2000,2500,'any'))),
          field('节点高度',input('number',p.y,v=>edit(()=>p.y=v),-200,600,'any')),field('停留 / 秒',input('number',p.wait||0,v=>edit(()=>p.wait=v),0,120,.1)),
          row(button('插入节点',()=>edit(()=>{if(o.route.length>=4095)return;const next=o.route[routeNode+1]||p;o.route.splice(++routeNode,0,{x:(p.x+next.x)/2,y:(p.y+next.y)/2,z:(p.z+next.z)/2,wait:0});})),button('删除节点',()=>edit(()=>o.route.splice(routeNode,1))),button('反转',()=>edit(()=>{const first={x:o.x,y:o.y,z:o.z,wait:0},last=o.route.pop();Object.assign(o,{x:last.x,y:last.y,z:last.z});o.route.reverse().push(first);}))));
      }
      right.append(node('h3','角色跑图'),row(button('手动跑图',()=>startManual(false)),button('录制跑图',()=>startManual(true))),row(button('沿路线跑图',()=>play([o],'route'),!o.route.length),button('重演 / 裁剪',()=>play([o],'record'),!o.recording.length),button('清除录制',()=>{if(confirm('清除该角色的跑图录制？'))change('recording',[]);},!o.recording.length)),
        bool('useRecording','一起跑图时使用录制'),row(num('speed','基础速度',1,9,.01),num('sprint','冲刺速度',1,15,.01)),
        row(...[['默认',4.50,6.75],['持刀',6.4,6.4]].map(([t,s,r])=>button(t,()=>edit(()=>{o.speed=s;o.sprint=r;})))),
        node('h3','队伍与救援'),field('队伍',select(['A','B','C','D'].map(v=>[v,v+' 队']),o.team,v=>change('team',v))),bool('downed','演练开始时倒地'),
        field('救援对象',select([['','无'],...plan.objects.filter(p=>p.kind==='actor'&&p.id!==o.id&&p.team===o.team&&p.downed&&!p.hidden).map(p=>[p.id,p.name])],o.rescue||'',v=>change('rescue',v||null))),row(num('delay','出发延时 / 秒',0,120),num('rescueTime','救援用时 / 秒',.1,120)));
    }else if(o.kind==='smoke')right.append(bool('showDistance','显示尺寸'),num('radius','半径 / 米',1,20),num('height','高度 / 米',1,20),num('opacity','不透明度',0,1,.05));
    else right.append(field('标记类型',select(['地点','进攻','防守','注意','集合'].map(x=>[x,x]),o.mark,v=>edit(()=>{o.mark=v;o.name=v+'标记';}))));
    right.append(field('颜色',input('color',o.color||'#99e76e',v=>change('color',v))),text('notes','备注'),row(button('定位',()=>view.center(o)),button('复制',duplicate),button('删除',remove)));
  }
  function paint(){
    if(!active)return;view.sync(plan.objects,selection,draft,display);if(inspectCamera)view.selectedVisible(inspectCamera.id,false);if(replay||manual)return;
    bar.replaceChildren(node('strong','航天复盘'),input('text',plan.name,v=>edit(()=>plan.name=v.trim()||'未命名复盘')),node('small',dirty?'未保存':storedName?'已保存':'未存档'),
      button('新建',()=>{if(canReplace())replace(fresh());}),button('保存',()=>save()),button('另存',()=>save(true)),button('读取',()=>{library=!library;paint();}),button('撤销',()=>restoreHistory(undo,redo),!undo.length),button('重做',()=>restoreHistory(redo,undo),!redo.length),
      button(view.mode==='top'?'自由视角':'俯视视角',toggleEditorCamera),button('角色视角',toggleFirst,!chosen()||chosen().kind!=='actor'),button('帮助',help),button('截图',screenshot),button('演示',presentation),button('返回地图',exit));
    left.replaceChildren(node('h3',library?'读取复盘':'编辑工具'));right.replaceChildren(node('h3','对象属性'));timebar.hidden=true;
    if(library){let saves;try{saves=read('saves',{});}catch{saves={};say('存档读取失败。');}
      for(const [name,p] of Object.entries(saves))left.append(row(button(name,()=>{if(canReplace())replace(p,name);}),button('删除',()=>{if(confirm('删除存档「'+name+'」？')){delete saves[name];if(write('saves',saves)){if(storedName===name){storedName=null;dirty=true;}paint();}}})));
      if(!Object.keys(saves).length)left.append(node('p','还没有已保存的复盘'));left.append(button('返回工具',()=>{library=false;paint();}));
    }else{
      const tools=row();for(const [value,name] of [['select','选择'],['actor','角色'],['marker','标记'],['smoke','烟雾']]){const b=button(name,()=>setTool(value));b.setAttribute('aria-pressed',String(tool===value));tools.append(b);}left.append(tools,
        button('一起跑图',()=>play(plan.objects.filter(o=>o.kind==='actor'&&!o.hidden),'auto')),node('h3','复盘对象'));
      if(!plan.objects.length)left.append(node('p','选择「角色」，再点击地面放置。'));
      for(const o of plan.objects){const b=button((o.hidden?'◌ ':'')+o.name+(o.kind==='actor'?' · '+o.team+' 队':''),()=>selectId(o.id));b.classList.add('object-item');b.setAttribute('aria-pressed',String(o.id===selection));left.append(b);}
      left.append(node('h3','相机书签'),row(button('保存当前视角',()=>{if(cams().length<128)edit(()=>cams().push({name:'视角 '+(cams().length+1),...view.bookmark()}));}),button('地图总览',()=>view.overview())));
      cams().forEach((c,i)=>left.append(row(button(c.name,()=>{view.restore(c);paint();}),button('×',()=>edit(()=>cams().splice(i,1))))));
      left.append(node('h3','相机设置'),field('视野角度',input('number',view.settings.fov,v=>cameraPreference({fov:v}),45,120,1)),field('移动速度',input('number',display.cameraSpeed,v=>{display.cameraSpeed=v;cameraPreference({});},1,100,1)),
        field('鼠标灵敏度',input('number',view.settings.sensitivity,v=>cameraPreference({sensitivity:v}),.1,3,.1)),field('暗部增强',input('checkbox',view.settings.bright,v=>cameraPreference({bright:v}))),
        field('显示名称标签',input('checkbox',display.names,v=>{display.names=v;paint();})),field('显示所有观察线',input('checkbox',display.lines,v=>{display.lines=v;paint();})),
        field('显示距离 / 尺寸',input('checkbox',display.distances,v=>{display.distances=v;paint();})),field('网格吸附 / 米',input('number',display.snap,v=>display.snap=v,0,20,.1)),button('恢复自动备份',()=>{const b=read('backup',null);if(b&&canReplace())replace(b.plan,b.storedName,true);else if(!b)notify('还没有自动备份。');}),
        button('清空复盘对象',()=>{if(plan.objects.length&&confirm('清空角色、路线、标记和烟雾？'))edit(()=>{plan.objects=[];selection=null;});}));
    }
    const o=chosen();if(placement&&placement.kind===tool){
      const v=placement;right.append(node('p','准备放置 · '+({actor:'角色',marker:'地点标记',smoke:'烟雾范围'})[v.kind]));
      if(v.kind==='actor')right.append(field('角色模型',select(roles,v.model,k=>{v.model=k;v.name=roles.find(r=>r[0]===k)[1];})),field('姿态',select(poses,v.pose,k=>v.pose=k)),field('队伍',select(['A','B','C','D'].map(k=>[k,k+' 队']),v.team,k=>v.team=k)));
      if(v.kind==='marker')right.append(field('标记类型',select(['地点','进攻','防守','注意','集合'].map(x=>[x,x]),v.mark,k=>{v.mark=k;v.name=k+'标记';})));
      if(v.kind==='smoke')right.append(field('半径 / 米',input('number',v.radius,k=>v.radius=k,1,20,.1)),field('高度 / 米',input('number',v.height,k=>v.height=k,1,20,.1)));
      right.append(field('颜色',input('color',v.color||'#99e76e',k=>v.color=k)));
    }else if(draft){right.append(node('p',(draft.length+1)+' 个节点'),row(button('完成',routeDone,!draft.length),button('撤回末点',()=>{draft.pop();paint();},!draft.length),button('取消',()=>setTool('select'))));}
    else if(o)inspectFields(o);else right.append(node('p','在地图或对象列表中选择对象。'));
    say(draft?'点击地面添加途经点 · Enter 完成 · Backspace 撤回 · Esc 取消':tool==='select'?'右键拖动观察 · 右键 + WASD 漫游 · Tab 切换视角':tool==='turn'?'左键拖动转向 · Shift 吸附 15°':tool==='aim'?'点击地面指定观察目标':'点击地面放置'+({actor:'角色',marker:'标记',smoke:'烟雾'}[tool]||'对象'));
  }
  function toggleEditorCamera(){leaveFirst();view.toggle();paint();}
  function toggleFirst(){const o=chosen();if(inspectCamera){leaveFirst();}else if(o?.kind==='actor'&&!o.hidden){inspectCamera={id:o.id,camera:view.bookmark()};view.aimAt(o);view.selectedVisible(o.id,false);}}
  function help(){const box=node('dialog');box.className='studio-help';box.append(node('h2','操作帮助'));
    for(const [title,detail] of [['场景编辑','1 选择，2 角色，3 绘制角色路线，4 地点标记，5 烟雾范围。左键放置或拖动对象，Shift 拖动保持高度。'],['视角','右键拖动观察，右键 + WASD 漫游，Q / E 升降。Tab 切换俯视，F 定位，V 切换角色视角。'],['角色与路线','R 转向，T 指定观察目标。绘制时 Enter 完成，Backspace 撤回末点，Esc 取消。'],['录制与演练','选择角色后可录制、重演或裁剪。P 暂停，左右方向键逐帧回看，M 标记，Esc 结束。'],['方案','Ctrl+S 保存，Ctrl+Z 撤销，Ctrl+Y 重做，Ctrl+D 复制。存档保存在当前浏览器。']])box.append(node('h3',title),node('p',detail));
    box.addEventListener('keydown',e=>{if(e.key==='Escape'||e.key==='F1'){e.preventDefault();e.stopPropagation();box.close();}});box.append(button('关闭',()=>box.close()));box.addEventListener('close',()=>box.remove(),{once:true});host.append(box);box.showModal();}
  function presentation(){const on=!host.classList.contains('present');host.classList.toggle('present',on);show.hidden=!on;}
  show.onclick=presentation;
  function screenshot(){
    if(!manual)view.render(performance.now());const out=node('canvas');out.width=canvas.width;out.height=canvas.height;
    const ctx=out.getContext('2d');ctx.drawImage(canvas,0,0);const ratio=out.width/innerWidth;
    if(!host.classList.contains('present')){
      ctx.scale(ratio,ratio);
      for(const el of [bar,left,right,timebar,status].filter(el=>!el.hidden&&el.offsetWidth)){
        const r=el.getBoundingClientRect();ctx.save();ctx.beginPath();ctx.rect(r.x,r.y,r.width,r.height);ctx.clip();ctx.fillStyle='#18201bec';ctx.fillRect(r.x,r.y,r.width,r.height);
        for(const child of el.querySelectorAll('strong,small,h3,button,input,select,p,label>span')){const b=child.getBoundingClientRect();ctx.fillStyle='#e4ecd9';ctx.font='12px sans-serif';ctx.fillText(child.selectedOptions?.[0]?.text||child.value||child.textContent,b.x+2,b.y+b.height*.64,b.width-3);}
        if(el===status)ctx.fillText(status.textContent,r.x+5,r.y+18);ctx.restore();
      }
    }
    out.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),a=node('a');a.href=url;a.download=plan.name+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
  }
  function snapped(p){if(!display.snap)return p;const x=Math.round(p.x/display.snap)*display.snap,z=Math.round(p.z/display.snap)*display.snap,y=session.world.floorAt(x,z,p.y+.5,true);return {x,y:Number.isFinite(y)?y:p.y,z};}
  function clickMap(e){
    if(!canEdit())return;
    if(tool==='select'){const hit=view.pick(e.clientX,e.clientY);selectId(hit?.id||null);return;}
    let p=view.pick(e.clientX,e.clientY,true);if(!p){say('此处没有可放置的地面。');return;}p=snapped(p);
    if(tool==='route'){if(draft.length>=4095)return;draft.push({...p,wait:0});paint();return;}
    if(tool==='aim'&&editable()){const o=chosen(),dx=p.x-o.x,dz=p.z-o.z;edit(()=>{o.lookYaw=Math.atan2(-dx,-dz)-o.yaw;o.pitch=Math.atan2(p.y-(o.y+1.63),Math.hypot(dx,dz));o.sight=true;});return;}
    if(!['actor','marker','smoke'].includes(tool)||plan.objects.length>=2048)return;
    edit(()=>{const o=placement?{...copy(placement),...p,id:id()}:make(tool,p);plan.objects.push(o);selection=o.id;if(tool==='actor'){tool='select';placement=null;}});
  }
  canvas.addEventListener('contextmenu',e=>{if(active)e.preventDefault();});
  canvas.addEventListener('pointerdown',e=>{
    if(!active||manual||e.button>2)return;if(inspectCamera&&e.button===2&&chosen()?.locked)return;
    canvas.focus();canvas.setPointerCapture(e.pointerId);
    const hit=canEdit()&&tool==='select'&&e.button===0?view.pick(e.clientX,e.clientY):null;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,look:e.button===2,moved:false,object:hit?.id,before:null};
  });
  canvas.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId||!active||manual)return;
    const dx=e.clientX-drag.lastX,dy=e.clientY-drag.lastY;drag.lastX=e.clientX;drag.lastY=e.clientY;
    if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>4)drag.moved=true;
    if(drag.look){view.look(dx,dy);if(inspectCamera&&chosen()&&!chosen().locked){drag.before??=copy(plan);chosen().lookYaw=session.camera.rotation.y-chosen().yaw;chosen().pitch=session.camera.rotation.x;}return;}
    if(drag.moved&&tool==='select'&&!drag.object&&e.pointerType==='touch'){view.look(dx,dy);return;}
    if(!canEdit()||!drag.moved)return;
    const o=tool==='turn'?chosen():plan.objects.find(o=>o.id===drag.object);if(!o||o.locked)return;
    if(!drag.before)drag.before=copy(plan);selection=o.id;
    if(tool==='turn'){const original=drag.before.objects.find(x=>x.id===o.id);let a=original.yaw+(e.clientX-drag.x)*.016;o.yaw=e.shiftKey?Math.round(a/(Math.PI/12))*Math.PI/12:a;}
    else{const p=view.pick(e.clientX,e.clientY,true);if(!p)return;const at=snapped(p);if(e.shiftKey)at.y=o.y;Object.assign(o,at);}
    view.sync(plan.objects,selection,draft,display);
  });
  const release=e=>{if(!drag||drag.id!==e.pointerId)return;const d=drag;drag=null;if(d.before)changed(d.before);else if(!d.look&&!d.moved&&e.type==='pointerup')clickMap(e);};
  canvas.addEventListener('pointerup',release);canvas.addEventListener('pointercancel',release);
  canvas.addEventListener('wheel',e=>{if(active&&!manual){e.preventDefault();view.zoom(e.deltaY);}},{passive:false});
  function startManual(record){
    const o=chosen();if(!editable()||o.hidden||o.downed||o.kind!=='actor')return;if(record&&o.recording.length&&!confirm('重新录制并替换这段跑图？'))return;leaveFirst();
    const floor=session.world.floorAt(o.x,o.z,o.y+.48,true);
    if(!Number.isFinite(floor)||session.world.blocked(o.x,floor+.04,o.z,1.77)){say('起点缺少可站立空间，请移动角色。');return;}
    savedCamera=view.bookmark();manual={o,record,frames:[],t:0,paused:true,starting:true};const run=manual;
    (async()=>{
      await session.setArms(o.arms||'SK_FP_'+o.model);
      if(manual!==run)return;
      await session.setKnife(o.knife);
    })().then(()=>{
      if(manual!==run)return;run.starting=false;
      session.player.teleport([o.x,floor+.035,o.z],o.yaw);session.player.setSpeeds(o.speed,o.sprint);
      run.paused=false;view.selectedVisible(o.id,false);session.resume();manualUI();recordFrame();
    }).catch(e=>{if(manual===run)stopManual();notify(e.message);});
  }
  function manualUI(){host.classList.add('running');bar.replaceChildren(node('strong',manual.record?'录制跑图':'手动跑图'),button(manual.paused?'继续':'暂停',pauseManual),button(manual.follow?'第一视角':'跟随视角',toggleFollow),button(manual.record?'结束录制并保存':'停止跑图',stopManual));clockText=node('span');bar.append(clockText);say('WASD 移动 · P 暂停 / 继续 · Esc 结束');}
  function manualKnifeMenu(){
    if(!manual||manual.starting)return;
    const run=manual;
    if(run.menu){run.menu.close();return}
    const resume=!run.paused;
    if(resume)pauseManual();
    const menu=node('dialog',undefined,'studio-knife-menu');
    menu.setAttribute('aria-label','更换刀具');run.menu=menu;
    menu.append(row(node('strong','更换刀具'),button('关闭',()=>menu.close())));
    const grid=node('div',undefined,'knife-grid');menu.append(grid);
    for(const knife of knifeCatalog){
      const tile=button('',async()=>{
        if(run.busy)return;run.busy=true;
        try{
          await session.setKnife(knife.id);
          if(manual===run){run.o.knife=knife.id;dirty=true;backup();menu.close()}
        }catch(error){notify(error.message)}
        finally{run.busy=false}
      });
      tile.title=knife.name;tile.className='knife-tile'+(knife.id===run.o.knife?' chosen':'');
      const art=node('span',undefined,'tile-art'),img=node('img');img.src=knife.preview;img.alt='';
      art.append(img);tile.append(art,node('span',knife.name,'tile-info'));grid.append(tile);
    }
    menu.onclose=()=>{run.menu=null;menu.remove();if(manual===run&&resume&&run.paused)pauseManual()};
    host.append(menu);menu.showModal();
  }
  function toggleFollow(){if(!manual||manual.starting)return;manual.follow=!manual.follow;view.selectedVisible(manual.o.id,manual.follow);
    session.setFollow(manual.follow?(p,s,now)=>view.follow(manual.o.id,p,s,now):null);manualUI();}
  function pauseManual(){if(!manual||manual.starting)return;manual.paused=!manual.paused;if(manual.paused)session.pause();else session.resume();manualUI();}
  function recordFrame(){
    if(!manual||manual.starting||!manual.record)return;const p=session.player.feet,s=session.player.state;
    const f={t:manual.t,x:p.x,y:p.y,z:p.z,yaw:s.yaw,pitch:s.pitch,pose:s.prone?'Prone':s.crouching?'Crouching':'Standing'};
    const motion=session.player.motionFrame();if(motion)Object.assign(f,motion);
    f.lean=s.lean;if(s.ride){f.ride={id:s.ride.id,kind:s.ride.kind};f.rideProgress=s.rideProgress;}
    if(!s.grounded&&!s.ride){f.motion=s.speed>.5?'AR_M_3P_RunJumploop':'AR_M_3P_StandJumpLoop';f.motionClock=manual.t;}
    const last=manual.frames.at(-1);if(last&&Math.abs(last.t-f.t)<.001)Object.assign(last,f);else manual.frames.push(f);
  }
  function stopManual(){
    if(!manual)return;recordFrame();const run=manual;manual=null;run.menu?.close();session.pause();session.player.setSpeeds(4.5,6.75);
    host.classList.remove('running');view.restore(savedCamera);
    if(run.record&&run.frames.length>=2&&run.t>=.1){edit(()=>{run.o.recording=run.frames;run.o.useRecording=true;});say('已为'+run.o.name+'保留 '+tlabel(run.t)+'录制。');}else paint();
  }
  function play(actors,source){
    if(!canEdit()||draft)return;leaveFirst();
    actors=actors.filter(o=>!o.hidden&&o.kind==='actor');if(source==='auto')actors=actors.filter(o=>o.downed||o.rescue||o.route.length||o.useRecording&&o.recording.length);
    if(!actors.length){say('请先为角色设置路线、录制或救援。');return;}
    const tracks=buildTracks(actors,session.world,source);
    const length=Math.max(...Array.from(tracks.values(),f=>f.at(-1).t),0);
    if(length<=0){say('当前角色没有可播放的轨迹。');return;}
    savedCamera=view.bookmark();replay={actors,tracks,source,t:0,end:length,running:true,marks:[],start:0,stop:length,pausedActors:new Map(),first:source==='record'};
    if(source==='record'){
      const run=replay,o=actors[0];(async()=>{await session.setArms(o.arms||'SK_FP_'+o.model);if(replay!==run)return;await session.setKnife(o.knife);run.ready=true;})().catch(e=>notify(e.message));
    }
    host.classList.add('review');bar.replaceChildren(node('strong',source==='record'?'查看 / 裁剪录制':'一起跑图'),button('切换视角',toggleView),button('停止',stopReplay),button('截图',screenshot));
    left.replaceChildren(node('h3','角色演练条'));for(const a of actors){const b=button(a.name,()=>{const m=replay.pausedActors,v=m.get(a.id)||{offset:0};if(v.since===undefined)v.since=replay.t;else{v.offset+=replay.t-v.since;delete v.since;}m.set(a.id,v);replay.end=Math.max(...replay.actors.map(a=>replay.tracks.get(a.id).at(-1).t+(m.get(a.id)?.offset||0)));b.setAttribute('aria-pressed',String(v.since!==undefined));});left.append(b);}
    right.replaceChildren();timeline();frameTimes=source==='record'?tracks.get(actors[0].id).map(f=>f.t):[];drawReplay();
  }
  function drawReplay(){
    for(const a of replay.actors){
      const hold=replay.pausedActors.get(a.id),t=(hold?.since??replay.t)-(hold?.offset||0);
      const p=sample(replay.tracks.get(a.id),Math.max(0,t));p.time=t;view.transform(a.id,p);
      if(replay.first&&a===replay.actors[0]){view.aimAt(p);view.selectedVisible(a.id,false);}
    }
    slider.value=replay.t;clockText.textContent=tlabel(replay.t)+' / '+tlabel(replay.end);
    const a=replay.actors[0],f=sample(replay.tracks.get(a.id),replay.t);
    say(a.name+' · '+(f.status||'录制回看')+'　 P 播放 / 暂停 · M 标记 · Esc 返回');
  }
  function toggleView(){if(replay?.first){replay.first=false;view.selectedVisible(replay.actors[0].id,true);view.restore(savedCamera);}else if(replay?.source==='record'&&view.mode==='top'){replay.first=true;}else view.toggle();}
  function pauseReplay(){if(replay.t>=replay.end){replay.t=0;replay.pausedActors.clear();}replay.running=!replay.running;timeline();}
  function step(delta){replay.running=false;const t=replay.t;replay.t=frameTimes.length?(delta>0?frameTimes.find(v=>v>t+.0001)??replay.end:frameTimes.findLast(v=>v<t-.0001)??0):clamp(t+delta/30,0,replay.end);timeline();drawReplay();}
  function mark(){const marks=replay.marks,index=marks.findIndex(t=>Math.abs(t-replay.t)<.05);if(index>=0)marks.splice(index,1);else if(marks.length<32)marks.push(replay.t);timeline();}
  function timeline(){
    timebar.hidden=false;slider=input('range',replay.t,()=>{});Object.assign(slider,{min:0,max:replay.end,step:.001});slider.setAttribute('aria-label','回看时间');slider.oninput=()=>{replay.t=+slider.value;replay.running=false;replay.pausedActors.clear();drawReplay();};slider.onchange=()=>timeline();
    clockText=node('span',tlabel(replay.t)+' / '+tlabel(replay.end));timebar.replaceChildren(row(button(replay.running?'暂停':'播放',pauseReplay),button('上一帧',()=>step(-1)),button('下一帧',()=>step(1)),clockText,
      select([.25,.5,1,1.5,2].map(v=>[String(v),v+'×']),String(rate),v=>rate=+v),button('标记',mark)),slider);
    if(replay.marks.length)timebar.append(row(...replay.marks.map(t=>button(tlabel(t),()=>{replay.t=t;replay.running=false;timeline();}))));
    if(replay.source==='record')timebar.append(row(node('span','保留 '+tlabel(replay.start)+' — '+tlabel(replay.stop)),button('设为起点',()=>{if(replay.stop-replay.t>=.1){replay.start=replay.t;timeline();}}),button('设为终点',()=>{if(replay.t-replay.start>=.1){replay.stop=replay.t;timeline();}}),button('重置',()=>{replay.start=0;replay.stop=replay.end;timeline();}),button('应用裁剪',()=>{
      const {actors,start,stop}=replay;stopReplay();edit(()=>{actors[0].recording=trimFrames(actors[0].recording,start,stop);});
    })));
  }
  function stopReplay(){if(!replay)return;replay=null;host.classList.remove('review');view.restore(savedCamera);paint();}
  function frame(now){
    if(!active)return;const dt=prev?Math.min((now-prev)/1000,.1):0;prev=now;
    if(manual){if(!manual.paused&&!manual.starting){manual.t+=dt;if(manual.t-(manual.frames.at(-1)?.t??0)>=.05)recordFrame();clockText.textContent=tlabel(manual.t);}}
    else{
      if(replay){if(replay.running){replay.t+=dt*rate;if([...replay.pausedActors.values()].some(v=>v.since!==undefined))replay.end=Math.max(replay.end,replay.t+.01);if(replay.t>=replay.end){replay.t=replay.end;replay.running=false;timeline();}}drawReplay();}
      if(drag?.look){const speed=display.cameraSpeed*dt*(held.has('ShiftLeft')?3:1);view.move((held.has('KeyD')-held.has('KeyA'))*speed,(held.has('KeyE')-held.has('KeyQ'))*speed,(held.has('KeyS')-held.has('KeyW'))*speed);}
      session.sampleFrame(now);view.render(now);if(replay?.first&&replay.ready)session.replayHands(sample(replay.tracks.get(replay.actors[0].id),replay.t),replay.running?dt*rate:0);
    }
    raf=requestAnimationFrame(frame);
  }
  function exit(){leaveFirst();if(manual)stopManual();if(replay)stopReplay();if(draft)setTool('select');active=false;held.clear();drag=null;cancelAnimationFrame(raf);view.hide();host.hidden=true;host.classList.remove('present');show.hidden=true;document.getElementById('playScreen').classList.remove('studio-open');onExit();}
  function open(){active=true;prev=0;session.resetFrameStats();host.hidden=false;document.getElementById('playScreen').classList.add('studio-open');view.show();paint();raf=requestAnimationFrame(frame);}
  canvas.addEventListener('touchstart',e=>{if(active&&!manual&&e.touches.length===2){drag=null;}},{passive:true});
  let pinch=null;
  canvas.addEventListener('touchmove',e=>{
    if(!active||manual||e.touches.length!==2){pinch=null;return;}
    const [a,b]=e.touches,next=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
    if(pinch!==null&&next>0)view.zoom(Math.log(pinch/next)*1000);pinch=next;
  },{passive:true});
  canvas.addEventListener('touchend',()=>{pinch=null;},{passive:true});
  function shortcut(e){
    if(!active||e.repeat||e.isComposing||manual?.menu||host.querySelector('dialog[open]'))return;const cmd=e.ctrlKey||e.metaKey;
    if(e.target.closest?.('input,select,textarea')&&!(cmd&&e.code==='KeyS')&&e.code!=='Escape')return;
    if(drag?.look){held.add(e.code);return;}
    let fn;
    if(manual){fn=({F1:()=>{if(!manual.paused)pauseManual();help();},Escape:stopManual,KeyP:pauseManual,KeyK:manualKnifeMenu,KeyV:toggleFollow,KeyG:()=>{if(!manual.paused)session.inspect()}})[e.code];}
    else if(replay){fn=({Escape:stopReplay,KeyP:pauseReplay,Tab:toggleView,KeyM:mark,ArrowLeft:()=>step(-1),ArrowRight:()=>step(1)})[e.code];}
    else if(cmd)fn=({KeyS:()=>save(),KeyD:duplicate,KeyZ:()=>e.shiftKey?restoreHistory(redo,undo):restoreHistory(undo,redo),KeyY:()=>restoreHistory(redo,undo)})[e.code];
    else fn=({Digit1:()=>setTool('select'),Digit2:()=>setTool('actor'),Digit3:()=>setTool('route'),Digit4:()=>setTool('marker'),Digit5:()=>setTool('smoke'),
      Delete:remove,Backspace:()=>{if(draft){draft.pop();paint();}},Enter:()=>{if(draft)routeDone();},Tab:toggleEditorCamera,
      KeyF:()=>view.center(chosen()),KeyR:()=>{if(editable())setTool(tool==='turn'?'select':'turn');},KeyT:()=>{if(editable()&&chosen().kind==='actor')setTool(tool==='aim'?'select':'aim');},
      KeyV:toggleFirst,
      Escape:()=>{if(host.classList.contains('present'))presentation();else if(tool!=='select')setTool('select');else exit();},F10:presentation,F1:help})[e.code];
    if(fn){e.preventDefault();e.stopImmediatePropagation();fn();}
  }
  window.addEventListener('keydown',shortcut,true);window.addEventListener('keyup',e=>held.delete(e.code));window.addEventListener('blur',()=>{held.clear();drag=null;if(manual&&!manual.paused)pauseManual();});
  window.addEventListener('resize',()=>{if(active&&!manual)view.resize();});
  return {open,exit,get active(){return active;},onUnlock(){if(manual&&!manual.paused)stopManual();}};
}
