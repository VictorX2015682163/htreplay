import * as THREE from './vendor/three.module.js';

// Source light transforms stay in world space. A small stable pool bounds the
// per-pixel lighting cost while moving through the interiors in WebGL.
export async function loadLocalLights(scene) {
  const response=await fetch(new URL('./assets/world/lights.json',import.meta.url));
  if(!response.ok)throw new Error('场景灯光读取失败');
  const entries=await response.json(),cells=new Map(),cellSize=20;
  for(const [x,y,z,color,direction] of entries){
    const key=Math.floor(x/cellSize)+','+Math.floor(z/cellSize);
    if(!cells.has(key))cells.set(key,[]);
    cells.get(key).push({position:new THREE.Vector3(x,y,z),color,direction});
  }
  function pool(spot,count){
    return Array.from({length:count},()=>{
      const lamp=spot?new THREE.SpotLight(0xffffff,0,15,Math.PI/4,.32,2):new THREE.PointLight(0xffffff,0,12,2);
      scene.add(lamp);if(spot)scene.add(lamp.target);
      return lamp;
    });
  }
  const pointLights=pool(false,2),spotLights=pool(true,2);
  let previous=new THREE.Vector3(Infinity,Infinity,Infinity);
  return function update(eye){
    if(previous.distanceToSquared(eye)<1)return;
    previous.copy(eye);
    const local=[],cx=Math.floor(eye.x/cellSize),cz=Math.floor(eye.z/cellSize);
    for(let x=cx-1;x<=cx+1;x++)for(let z=cz-1;z<=cz+1;z++){
      for(const lamp of cells.get(x+','+z)||[]){
        const d=lamp.position.distanceToSquared(eye);
        if(d<225)local.push({lamp,d});
      }
    }
    local.sort((a,b)=>a.d-b.d);
    const groups=[local.filter(v=>!v.lamp.direction),local.filter(v=>v.lamp.direction)];
    [pointLights,spotLights].forEach((lights,g)=>lights.forEach((light,i)=>{
      const source=groups[g][i];if(!source){light.intensity=0;return;}
      const {lamp,d}=source;light.position.copy(lamp.position);light.color.setHex(lamp.color);
      light.intensity=(g?9:5)*THREE.MathUtils.smoothstep(15-Math.sqrt(d),0,5);
      if(g)light.target.position.copy(light.position).add(new THREE.Vector3(...lamp.direction));
    }));
  };
}
