import {glyph} from './icons.js';
import {routes} from './routes.js';
import {containerMarkers} from './container-map.js?v=loot2';

// Official Space City atlas centre, half-extent in metres, and region centres.
// Web coordinates are UE X and Y relative to (680000, -455000) centimetres.
const side=1308.85742188, originX=-106.63-side/2,originZ=85.5025-side/2;
export const regions=[
 ['宿舍区',-341.32,-119.51],['中控区',-118.35,-217.2],['中控桥',-107.1,-128.93],
 ['工业区',131.25,-107.43],['罐装区',158.99,50.94],['离心机室',-169.68,46.65],
 ['浮力室',-157.12,-12.28],['蓝室',-49.48,-34.52],['黑室',-73.32,31.42],
 ['总裁室',-111.95,37.3],['中心花园',-111.54,118.55],['水平试车场',46.13,243.11],['发射区',-213.77,361.48]
];
export const spawns=[
 ['宿舍区北侧',-381.32,-174.54],['宿舍区西侧',-379.69,7.11],['中控区北门',-146.10,-245.39],
 ['工业区东侧',172.47,-98.69],['中控桥东侧',-3.12,-124.00],['工业区北门',91.76,-254.79],
 ['罐装区南侧',117.24,99.72],['发射区平台',-224.67,359.95]
].map(([name,x,z],i)=>({id:'spawn-'+i,name,x,z,kind:'spawn'}));
export const travel=routes.map(r=>({id:r.id,name:r.name,x:r.start[0],z:r.start[2],y:r.start[1],kind:r.kind==='ladder'?'ladder':'zip'}));
export const sheet=new Image();
sheet.src=new URL('./assets/space-city.webp',import.meta.url).href;
const buttons=[...spawns,...travel];
export function createAtlas({onChoose,coords}){
 const canvas=document.getElementById('atlas'),ctx=canvas.getContext('2d'),host=canvas.parentElement,layer=document.getElementById('markerLayer');
 let w=0,h=0,cx=-109,cz=52,zoom=1,unit=1,selected=spawns[0],runner=null,drag=null,queued=false;
 const layers={zones:true,spawns:true,routes:true,containers:true,grid:true};
 const key=point=>point.kind==='spawn'?'spawns':'routes';
 const markers=buttons.map(p=>{
   const button=document.createElement('button');button.className='map-marker '+(p.kind==='spawn'?'spawn':'route '+p.kind);
   button.title=p.name+' · 选择出发位置';button.setAttribute('aria-label',button.title);
   button.innerHTML='<span class="pin"><i>'+glyph(p.kind)+'</i></span><span class="marker-tag" hidden></span>';
   button.lastElementChild.textContent=p.name;
   button.addEventListener('click',()=>onChoose(p));layer.append(button);return {p,button};
 });
 const px=x=>(x-cx)*unit+w/2,pz=z=>(z-cz)*unit+h/2;
 function draw(){
  queued=false;if(!w||!h)return;
  unit=Math.min(w/725,h/668)*zoom;
  ctx.clearRect(0,0,w,h);ctx.fillStyle='#18201a';ctx.fillRect(0,0,w,h);
  if(sheet.complete&&sheet.naturalWidth){ctx.drawImage(sheet,px(originX),pz(originZ),side*unit,side*unit)}
  if(layers.grid){
   const step=100,loX=Math.floor((cx-w/2/unit)/step)*step,loZ=Math.floor((cz-h/2/unit)/step)*step;
   ctx.lineWidth=.8;ctx.strokeStyle='rgba(186,207,175,.15)';ctx.fillStyle='rgba(201,215,192,.7)';ctx.font='8px "IBM Plex Mono",monospace';
   for(let x=loX;x<cx+w/2/unit;x+=step){let u=Math.round(px(x))+.5;ctx.beginPath();ctx.moveTo(u,0);ctx.lineTo(u,h);ctx.stroke();if(u>12&&u<w-65)ctx.fillText(String.fromCharCode(65+((x/100+12)%26+26)%26),u+5,12);}
   for(let z=loZ;z<cz+h/2/unit;z+=step){let v=Math.round(pz(z))+.5;ctx.beginPath();ctx.moveTo(0,v);ctx.lineTo(w,v);ctx.stroke();if(v>22&&v<h-35)ctx.fillText(String(20+z/100).padStart(2,'0'),5,v-4);}
  }
  const grad=ctx.createRadialGradient(w*.49,h*.46,Math.min(w,h)*.21,w*.5,h*.48,Math.max(w,h)*.68);grad.addColorStop(0,'rgba(10,15,12,0)');grad.addColorStop(1,'rgba(8,15,10,.40)');ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);
  if(layers.containers){
   const size=zoom>1.35?3:2;
   ctx.fillStyle='#64e6cb';ctx.strokeStyle='#173633';ctx.lineWidth=1;
   for(const [x,z] of containerMarkers){
    const sx=px(x),sz=pz(z);
    ctx.beginPath();ctx.arc(sx,sz,size,0,2*Math.PI);ctx.fill();ctx.stroke();
   }
  }
  if(layers.zones){
   const small=w<550, visible=zoom>1.35?regions:regions.filter(([t])=>!['总裁室','离心机室',...(small?['蓝室','黑室','中控桥']:[])].includes(t));
   const size=(small?10:12)+(zoom>1.65?1:0);
   ctx.font='650 '+size+'px "PingFang SC","Microsoft YaHei",sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
   for(const [name,x,z] of visible){
    let sx=px(x),sz=pz(z);
    if(name==='中控区')sz+=6;
    if(name==='浮力室') {sx-=15;sz+=12}
    if(name==='黑室') {sx+=14;sz+=8}
    if(name==='中心花园')sz-=4;
    if(name==='发射区')sx+=23;
    if(name==='工业区')sx-=10;
    if(sx<25||sx>w-28||sz<22||sz>h-20)continue;
    const tw=ctx.measureText(name).width;ctx.fillStyle='#101812b0';ctx.fillRect(sx-tw/2-4,sz-size*.68,tw+8,size*1.4);
    ctx.fillStyle='#e3eade';ctx.fillText(name,sx,sz);
   }
   ctx.textAlign='left';ctx.textBaseline='alphabetic';
  }
  for(const {p,button} of markers){
   const x=px(p.x),z=pz(p.z),sel=p.id===selected.id;
   button.hidden=!layers[key(p)]||x<0||z<0||x>w||z>h;
   if(button.hidden)continue;
   button.style.left=x+'px';button.style.top=z+'px';button.classList.toggle('selected',sel);
   const tag=button.lastElementChild;tag.hidden=!sel;
   tag.style.left=x>w-118?'auto':'';tag.style.right=x>w-118?'calc(100% + 9px)':'';
  }
  if(runner){ctx.save();ctx.translate(px(runner.x),pz(runner.z));ctx.rotate(-runner.yaw);ctx.beginPath();ctx.moveTo(0,-9);ctx.lineTo(7,7);ctx.lineTo(0,4);ctx.lineTo(-7,7);ctx.closePath();ctx.fillStyle='#fff';ctx.strokeStyle='#152215';ctx.lineWidth=2;ctx.fill();ctx.stroke();ctx.restore();}
  const metres=unit>1.5?25:unit>.75?50:100;
  document.getElementById('scaleText').textContent=metres+' m';document.getElementById('scaleLine').style.width=Math.round(metres*unit)+'px';
 }
 function invalidate(){if(!queued){queued=true;requestAnimationFrame(draw)}}
 function resize(){const rect=host.getBoundingClientRect();w=Math.round(rect.width);h=Math.round(rect.height);const dpr=Math.min(devicePixelRatio,2);canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);invalidate()}
 function changeZoom(f,x=w/2,z=h/2){
  const next=Math.max(.44,Math.min(4.8,zoom*f));if(next===zoom)return;
  const ratio=zoom/next;cx+=(x-w/2)/unit*(1-ratio);cz+=(z-h/2)/unit*(1-ratio);zoom=next;limit();invalidate();
 }
 function limit(){cx=Math.max(originX,Math.min(originX+side,cx));cz=Math.max(originZ,Math.min(originZ+side,cz))}
 function reset(){cx=-109;cz=52;zoom=1;invalidate()}
 const points=new Map();let pinch=0;
 canvas.addEventListener('pointerdown',e=>{if(e.button!==0)return;canvas.focus({preventScroll:true});points.set(e.pointerId,[e.clientX,e.clientY]);canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY];canvas.classList.add('dragging');if(points.size===2){const [a,b]=[...points.values()];pinch=Math.hypot(a[0]-b[0],a[1]-b[1])}});
 canvas.addEventListener('pointermove',e=>{const rect=canvas.getBoundingClientRect();if(points.has(e.pointerId)){points.set(e.pointerId,[e.clientX,e.clientY]);if(points.size===2){const [a,b]=[...points.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]);if(pinch>5)changeZoom(d/pinch,(a[0]+b[0])/2-rect.left,(a[1]+b[1])/2-rect.top);pinch=d;}else if(drag){cx-=(e.clientX-drag[0])/unit;cz-=(e.clientY-drag[1])/unit;limit();invalidate()}drag=[e.clientX,e.clientY]}
 const x=cx+(e.clientX-rect.left-w/2)/unit,z=cz+(e.clientY-rect.top-h/2)/unit;coords.textContent='X '+Math.round(x*100+680000)+'  /  Y '+Math.round(z*100-455000)});
 const release=e=>{points.delete(e.pointerId);drag=points.size?[...points.values()][0]:null;pinch=0;if(!drag)canvas.classList.remove('dragging')};
 canvas.addEventListener('pointerup',release);canvas.addEventListener('pointercancel',release);
 canvas.addEventListener('wheel',e=>{e.preventDefault();const r=canvas.getBoundingClientRect();changeZoom(Math.exp(-Math.max(-200,Math.min(200,e.deltaY))*.0018),e.clientX-r.left,e.clientY-r.top)},{passive:false});
 canvas.addEventListener('keydown',e=>{const k=e.key;if(k==='+'||k==='=')changeZoom(1.25);else if(k==='-')changeZoom(.8);else if(k.startsWith('Arrow')){e.preventDefault();cx+=((k==='ArrowRight')-(k==='ArrowLeft'))*50/unit;cz+=((k==='ArrowDown')-(k==='ArrowUp'))*50/unit;limit();invalidate()}});
 document.getElementById('zoomIn').onclick=()=>changeZoom(1.28);document.getElementById('zoomOut').onclick=()=>changeZoom(1/1.28);document.getElementById('recenter').onclick=reset;
 document.querySelectorAll('[data-layer]').forEach(el=>el.onchange=()=>{layers[el.dataset.layer]=el.checked;invalidate()});
 sheet.addEventListener('load',invalidate);document.fonts.ready.then(invalidate);new ResizeObserver(resize).observe(host);resize();
 return {select(p){selected=p;invalidate()},player(p){runner=p;invalidate()},focus(p){if(Math.abs(px(p.x)-w/2)>w*.45||Math.abs(pz(p.z)-h/2)>h*.45){cx=p.x;cz=p.z;invalidate()}}};
}
export function drawMini(canvas,p,yaw){
 const ctx=canvas.getContext('2d'),s=canvas.width||128,span=190;
 ctx.fillStyle='#162018';ctx.fillRect(0,0,s,s);
 if(sheet.naturalWidth){const scale=sheet.naturalWidth/side;ctx.drawImage(sheet,(p.x-originX-span/2)*scale,(p.z-originZ-span/2)*scale,span*scale,span*scale,0,0,s,s)}
 ctx.fillStyle='#e1e8d5';ctx.font='bold 12px monospace';ctx.textAlign='center';ctx.fillText('N',s/2,13);
 ctx.save();ctx.translate(s/2,s/2);ctx.rotate(-yaw);ctx.fillStyle='#b9f16e';ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(7,7);ctx.lineTo(0,4);ctx.lineTo(-7,7);ctx.closePath();ctx.fill();ctx.restore();
}
