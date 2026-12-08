import * as THREE from './vendor/three.module.js';
import {containerTypes,officialContainers} from './container-catalog.js?v=loot3';

const crates = {
  wqx:[.9,.32,.48,0x4b503b,0x878761], dwqx:[1.32,.62,.67,0x50553e,0xec9e32],
  dyx:[.73,.30,.42,0x686f4e,0x4b553d], gjcwx:[.83,.56,.58,0x333938,0x9a9c9b],
  hkcwx:[.91,.81,.76,0x9a9ea0,0xe36b26], kdx:[.46,.42,.37,0xbb945d,0x9d5b3d],
  dgjx:[.44,.27,.35,0x57594b,0xa09869], stx:[.63,.18,.36,0xaeb0aa,0xe0ab43]
};
const cabinets = {
  bxx:[.65,1.04,.58,0x51514d,0x8a887a], xbxx:[.63,.43,.45,0x5f5137,0x948060],
  fwq:[.57,1.77,.65,0x272e32,0xc29346], gjg:[.73,1.02,.50,0x353b41,0xca932f],
  ctg:[.53,.76,.50,0xd4d4c7,0xb59238], cwg:[.76,1.69,.50,0x6c7166,0x9a9e90],
  dnjx:[.22,.49,.44,0xb6b7ad,0x2a333b], xlx:[.47,.68,.30,0x54595d,0xa98454]
};
const bags = {
  dsb:[.67,.35,.39,0x686762,0x363736], dnb:[.48,.23,.30,0x454f54,0x222628],
  lxd:[.63,.37,.30,0x527895,0x38596e], ylb:[.55,.35,.34,0x983b37,0xf4d2ad],
  yf:[.51,.09,.54,0xcaccbd,0x898f81]
};

export function buildContainerGeometry(type) {
  const positions=[], normals=[], colors=[];
  const color=new THREE.Color();
  function part(primitive,x,y,z,tint,rx=0,ry=0,rz=0) {
    const geo=primitive.index?primitive.toNonIndexed():primitive;
    geo.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z);
    const {position,normal}=geo.attributes;
    for(const value of position.array)positions.push(value);
    for(const value of normal.array)normals.push(value);
    color.setHex(tint);
    for(let i=0;i<position.count;i++)colors.push(color.r,color.g,color.b);
    if(geo!==primitive)geo.dispose();
    primitive.dispose();
  }
  function box(x,y,z,w,h,d,tint,rx=0,ry=0,rz=0) {
    part(new THREE.BoxGeometry(w,h,d),x,y,z,tint,rx,ry,rz);
  }
  function round(x,y,z,rt,rb,h,tint,n=16) {
    part(new THREE.CylinderGeometry(rt,rb,h,n),x,y,z,tint);
  }
  function crate([w,h,d,body,trim],cardboard=false) {
    box(0,h*.46,0,w,h*.92,d,body);
    box(0,h*.91,0,w*1.04,h*.13,d*1.04,trim);
    if(cardboard){
      box(0,h*.47,d*.502,w*.75,h*.45,.008,trim);
      box(0,h*.98,0,w*.12,.009,d,0xd0ac74);
      box(w*.27,h*.24,d*.51,w*.17,h*.11,.01,0xd3c9a4);
      return;
    }
    for(const side of [-1,1]){
      box(side*w*.37,h*.44,d*.51,w*.09,h*.87,.02,body===0x50553e?0x292f26:0x353a39);
      box(side*w*.28,h*.76,d*.532,w*.095,h*.23,.032,0x252825);
      box(side*w*.44,h*.08,0,w*.13,h*.14,d*1.05,0x343936);
    }
    box(0,h*.56,d*.515,w*.25,h*.12,.04,0x2b2f2c);
    box(0,h*.24,d*.516,w*.31,h*.14,.014,trim);
    if(type==='hkcwx'){
      box(-w*.51,h*.45,0,.018,h*.83,d*.85,trim);
      box(w*.51,h*.45,0,.018,h*.83,d*.85,trim);
    }
  }
  function cabinet([w,h,d,body,trim]){
    box(0,h*.5,0,w,h,d,body);
    box(0,h*.52,d*.508,w*.86,h*.88,.025,body);
    box(0,h*.85,d*.526,w*.39,h*.053,.018,trim);
    const drawers=['ctg','gjg','fwq','cwg','xlx'].includes(type);
    for(const y of drawers?[.22,.42,.62,.79]:[.45]){
      box(0,h*y,d*.525,w*.75,h*.023,.026,0x343938);
      box(w*.13,h*(y+.038),d*.551,w*.20,h*.033,.028,trim);
    }
    if(type==='bxx'||type==='xbxx'||type==='fwq'){
      box(w*.19,h*.71,d*.54,w*.23,h*.085,.023,0x18211e);
      box(w*.19,h*.73,d*.558,w*.16,h*.017,.01,0x7db06b);
      box(w*.19,h*.62,d*.56,w*.06,h*.09,.025,trim);
    }
  }
  function bag([w,h,d,body,trim]){
    const rounded=new THREE.SphereGeometry(1,12,7);
    rounded.scale(w*.54,h*.51,d*.62);
    part(rounded,0,h*.50,0,body);
    for(const side of [-1,1]){
      box(side*w*.22,h*.55,d*.49,w*.064,h*.68,.013,trim,.10*side);
      if(type!=='yf')box(side*w*.13,h*1.06,0,w*.035,h*.20,d*.41,trim);
    }
    box(0,h*.12,0,w*.82,h*.14,d*.91,trim);
    box(0,h*.53,d*.53,w*.32,h*.02,.02,trim);
    if(type==='ylb'){
      box(0,h*.53,d*.639,w*.15,h*.105,.012,0xf7e9d3);
      box(0,h*.53,d*.65,w*.055,h*.21,.012,0xf7e9d3);
    }
  }

  if(crates[type])crate(crates[type],type==='kdx');
  else if(cabinets[type])cabinet(cabinets[type]);
  else if(bags[type])bag(bags[type]);
  else if(type==='cnw'){
    round(0,.036,0,.33,.36,.07,0x4b5055,24);
    round(0,.073,0,.277,.285,.011,0x525956,20);
    for(let i=0;i<10;i++){
      const a=i*Math.PI/5;
      box(.18*Math.sin(a),.081,.18*Math.cos(a),.027,.014,.21,0x62615c,0,a);
    }
  }else if(type==='nw'){
    part(new THREE.TorusGeometry(.21,.075,7,18),0,.09,0,0x918063,-Math.PI/2);
    round(0,.055,0,.22,.18,.10,0x695b46);
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6;
      box(.18*Math.sin(a),.10+(i%3)*.024,.18*Math.cos(a),.026,.02,.19,i%2?0xab9063:0x5b4833,0,a+.9);
    }
  }else if(type==='dn'){
    box(0,.025,.07,.40,.05,.37,0x777d80);
    box(0,.168,-.115,.4,.30,.035,0x292f32,-.15);
    box(0,.164,-.090,.355,.23,.007,0x3d6d78,-.15);
    for(let row=0;row<4;row++)box(0,.054,.015+row*.040,.32,.012,.02,0x333a40);
  }else if(type==='ljx'){
    box(0,.34,0,.92,.66,.63,0x485c46);
    box(0,.69,0,.99,.085,.69,0x333b3d,.11);
    for(let i=1;i<=3;i++)box(0,i*.153,.326,.90,.035,.025,0x61715a);
    for(let rib=-3;rib<=3;rib++)box(rib*.125,.732,0,.027,.032,.63,0x515958,.11);
  }else if(type==='hfkfhc'){
    round(0,.64,0,.57,.72,1.28,0x878d91,10);
    round(0,1.48,0,.27,.57,.40,0x9da7aa,10);
    round(0,.12,0,.74,.74,.15,0x343a3c,10);
    box(0,.78,.65,.49,.81,.10,0x3b444b);
    box(0,1.05,.71,.40,.13,.02,0xdc8142);
  }else if(type==='ywwzx'||type==='ylwzd'){
    box(0,.16,0,1.06,.32,.73,type==='ylwzd'?0x9d8460:0x686f4e);
    box(-.25,.43,-.06,.46,.24,.45,0x616d55);
    box(.28,.37,.14,.38,.17,.32,0xb8b4a1);
    box(-.19,.60,-.15,.26,.11,.25,type==='ylwzd'?0x983b37:0x343d32);
    for(const x of [-.40,.38])box(x,.17,.374,.06,.31,.027,0x625944);
  }else throw new Error('Unknown container model '+type);

  const geometry=new THREE.BufferGeometry();
  for(const [name,values] of Object.entries({position:positions,normal:normals,color:colors})){
    geometry.setAttribute(name,new THREE.Float32BufferAttribute(values,3));
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

export function placeOfficialContainers(group,targets) {
  const geometries=new Map(), meshes=[];
  const material=new THREE.MeshLambertMaterial({vertexColors:true});
  officialContainers.forEach(([key,x,y,z,angle,original],index)=>{
    if(original&&targets.has(original))return;
    if(!geometries.has(key))geometries.set(key,buildContainerGeometry(key));
    const mesh=new THREE.Mesh(geometries.get(key),material);
    mesh.name=containerTypes[key];
    mesh.position.set(x,y,z);
    mesh.rotation.y=angle;
    mesh.matrixAutoUpdate=false;
    mesh.updateMatrix();
    mesh.visible=false;
    group.add(mesh);
    meshes.push(mesh);
    targets.add(mesh,mesh.matrix,'official-'+index,containerTypes[key]);
  });
  return {
    updateVisibility(position,distance){
      const limit=Math.min(distance,75)**2;
      for(const mesh of meshes)mesh.visible=mesh.position.distanceToSquared(position)<limit;
    },
    dispose(){
      for(const geometry of geometries.values())geometry.dispose();
      material.dispose();
      for(const mesh of meshes)mesh.removeFromParent();
    }
  };
}
