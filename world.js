import * as THREE from './vendor/three.module.js';
import {createContainerTargets} from './container-targets.js?v=loot3';
import {placeOfficialContainers} from './container-models.js?v=loot3';

import {createWorldDownloader} from './world-download.js?v=loot4';
import {loadScenery} from './scenery.js?v=mapqa1';
import {loadSurfaceMaterial, readSurfaceAttributes} from './surface-material.js?v=stream3';

const CELL = 80;
const SAMPLE = 4;
const triangle = new THREE.Triangle();

const bounds = { minX: -3020, maxX: 1012, minZ: -1498, maxZ: 2534 };


async function fetchAsset(name) {
  const url = new URL('./assets/world/' + name, import.meta.url);
  for (let attempt=0; attempt<3; attempt++) {
    try {
      const response=await fetch(url,{signal:AbortSignal.timeout(45000)});
      if (!response.ok) throw new Error('HTTP '+response.status);
      return await response.json();
    } catch(error) {
      if (attempt===2) throw new Error('地图索引加载失败（'+url.pathname.split('/').at(-1)+'）',{cause:error});
      await new Promise(resolve=>setTimeout(resolve,400*(attempt+1)));
    }
  }
}

async function geometryStream(name, downloader) {
  const compressed = await downloader.read(name);
  const signature = new Uint8Array(await compressed.slice(0,2).arrayBuffer());
  const bytes = signature[0] === 31 && signature[1] === 139
    ? await new Response(compressed.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : await compressed.arrayBuffer();
  return { bytes, source: new DataView(bytes), offset: 0 };
}

// Each chunk contains original UE scene meshes placed in metre coordinates.
export async function loadWorld(scene, onProgress = () => {}) {
  const [manifest,distantManifest,flights,joins,sceneryManifest,detailsManifest,previews,layout,layers,propManifest] = await Promise.all([
    fetchAsset('chunks.json'),fetchAsset('distant.json'),
    fetchAsset('stair-flights.json'),fetchAsset('ground-joins.json'),
    fetchAsset('scenery/scene.json'),scene ? fetchAsset('scenery/details.json') : [],
    scene ? fetchAsset('scenery/texture-previews.json?v=mapqa1').catch(() => null) : null,
    scene ? fetchAsset('surfaces/surfaces.json') : null,
    scene ? fetchAsset('surfaces/ground-layers.json') : null,
    fetchAsset('props.json?v=mapqa1')
  ]);
  const downloader = await createWorldDownloader(onProgress);
  const loadGeometry = name => geometryStream(name, downloader);
  const [full,distant,sceneryStream,detailsStream,surfaces,distantSurfaces,nearMaterial,propStream] = await Promise.all([
    loadGeometry('facility.bin.gz'),
    loadGeometry('distant.bin.gz'),
    loadGeometry('scenery/scene.bin.gz'),
    scene ? loadGeometry('scenery/details.bin.gz') : {},
    scene ? loadGeometry('surfaces/surface-uv.bin.gz') : null,
    scene ? loadGeometry('surfaces/distant-uv.bin.gz') : null,
    scene ? loadSurfaceMaterial(layout,layers,downloader) : null,
    loadGeometry('props.bin.gz')
  ]);
  onProgress({stage: 'decode'});
  const group = new THREE.Group();
  group.name = '航天基地';
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true });
  const byCell = new Map();
  const collisionCache = new Map();
  const chunks = [];
  const cellId = (x, z) => x + ',' + z;
  const toLinear = Array.from({ length: 256 }, (_, c) => {
    const srgb = c / 255;
    return Math.round((srgb <= .04045 ? srgb / 12.92 : ((srgb + .055) / 1.055) ** 2.4) * 255);
  });
  function readGeometry(stream, nv, ni, units) {
    const { bytes, source } = stream;
    let offset = stream.offset;
    const [, , x, y, z, sx, sy, sz] = units;
    const pos = new Float32Array(3 * nv);
    for (let j = 0; j < pos.length; j += 3) {
      pos[j] = x + source.getUint16(offset, true) * sx;
      pos[j+1] = y + source.getUint16(offset+2, true) * sy;
      pos[j+2] = z + source.getUint16(offset+4, true) * sz;
      offset += 6;
    }
    const color = new Uint8Array(bytes, offset, nv * 3).slice();
    for (let j = 0; j < color.length; j++) color[j] = toLinear[color[j]];
    offset += nv * 3;
    const Index = nv <= 65535 ? Uint16Array : Uint32Array;
    const step = Index.BYTES_PER_ELEMENT;
    const indices = offset % step === 0 ? new Index(bytes, offset, ni) : new Index(bytes.slice(offset, offset + ni * step));
    offset += ni * step;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3, true));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    stream.offset = offset;
    return geometry;
  }
  function indexCollider(chunk) {
    const {box} = chunk;
    for (let cz = Math.floor(box.min.z / CELL); cz <= Math.floor(box.max.z / CELL); cz++) {
      for (let cx = Math.floor(box.min.x / CELL); cx <= Math.floor(box.max.x / CELL); cx++) {
        const key = cellId(cx, cz);
        if (!byCell.has(key)) byCell.set(key, []);
        byCell.get(key).push(chunk);
      }
    }
  }
  for (let i = 0; i < manifest.length; i++) {
    const units = manifest[i];
    const [nv, ni] = units;
    const [smallCount, smallIndices] = distantManifest[i];
    const geometry = readGeometry(full, nv, ni, units);
    if (surfaces) readSurfaceAttributes(surfaces, geometry);
    const lowGeometry = smallCount ? readGeometry(distant, smallCount, smallIndices, units) : null;
    if (distantSurfaces && lowGeometry) readSurfaceAttributes(distantSurfaces, lowGeometry);
    const mesh = new THREE.Mesh(geometry, nearMaterial || material);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    const box = geometry.boundingBox;
    const chunk = { mesh, geometry, lowGeometry, pos: geometry.attributes.position.array, indices: geometry.index.array, box };
    chunks.push(chunk);
    if (units[10] === 0) continue; // Paint and loose decorative fixtures have no solid body.
    indexCollider(chunk);
  }
  if (full.offset !== full.bytes.byteLength || distant.offset !== distant.bytes.byteLength) throw new Error('地图长度不匹配');
  for (const stream of [surfaces, distantSurfaces]) {
    if (stream && stream.offset !== stream.bytes.byteLength) throw new Error('地图贴图坐标长度不匹配');
  }
  // Keep the rendered joints and their collision on the same triangles.
  for (const {name, corners, surface, color, uv} of joins) {
    const geometry = new THREE.BufferGeometry();
    const pos = new Float32Array(corners.flat());
    const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('color', new THREE.Uint8BufferAttribute(corners.flatMap(() => color.map(c => toLinear[c])), 3, true));
    geometry.setAttribute('surfaceUV', new THREE.Float32BufferAttribute(uv.flat(), 2));
    geometry.setAttribute('surfaceId', new THREE.Uint16BufferAttribute(corners.map(() => surface), 1));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, nearMaterial || material);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    const chunk = {mesh, geometry, lowGeometry: geometry, pos, indices, box: geometry.boundingBox};
    chunks.push(chunk);
    indexCollider(chunk);
  }
  onProgress({stage: 'scenery'});
  const containers = scene ? createContainerTargets() : null;
  const [scenery, details, props] = await Promise.all([
    loadScenery(group, sceneryManifest, sceneryStream.bytes, indexCollider, Boolean(scene), nearMaterial, false, containers?.register),
    loadScenery(group, {models:detailsManifest,bodies:[],previews}, detailsStream.bytes, indexCollider, Boolean(scene), nearMaterial, true, containers?.register),
    loadScenery(group, propManifest, propStream.bytes, indexCollider, Boolean(scene), nearMaterial, false, containers?.register)
  ]);
  const officialLoot = containers && placeOfficialContainers(group,containers);
  scene?.add(group);
  collisionCache.clear();

  // Index only the player's immediate area. This keeps the initial load and memory
  // independent of the total number of triangles used by the facility.
  function nearby(x, z) {
    const gx = Math.floor(x/SAMPLE), gz = Math.floor(z/SAMPLE);
    const key = cellId(gx, gz);
    if (collisionCache.has(key)) return collisionCache.get(key);
    const minX = gx*SAMPLE-1, maxX = (gx+1)*SAMPLE+1;
    const minZ = gz*SAMPLE-1, maxZ = (gz+1)*SAMPLE+1;
    const candidates = new Set();
    for (let cz = Math.floor(minZ/CELL); cz <= Math.floor(maxZ/CELL); cz++) {
      for (let cx = Math.floor(minX/CELL); cx <= Math.floor(maxX/CELL); cx++) {
        for (const c of byCell.get(cellId(cx,cz)) || []) candidates.add(c);
      }
    }
    const result = [];
    for (const candidate of candidates) {
      const {box} = candidate;
      if (box.max.x<minX || box.min.x>maxX || box.max.z<minZ || box.min.z>maxZ) continue;
      const {pos, indices} = candidate;
      for(let i=0;i<indices.length;i+=3) {
        const a=indices[i]*3, b=indices[i+1]*3, c=indices[i+2]*3;
        const ax=pos[a], bx=pos[b], cx=pos[c], az=pos[a+2], bz=pos[b+2], cz=pos[c+2];
        if ((ax<minX && bx<minX && cx<minX) || (ax>maxX && bx>maxX && cx>maxX) ||
            (az<minZ && bz<minZ && cz<minZ) || (az>maxZ && bz>maxZ && cz>maxZ)) continue;
        const ay=pos[a+1], by=pos[b+1], cy=pos[c+1];
        const dx=bx-ax, dy=by-ay, dz=bz-az, ex=cx-ax, ey=cy-ay, ez=cz-az;
        const nx=dy*ez-dz*ey, ny=dz*ex-dx*ez, nz=dx*ey-dy*ex;
        const length=Math.hypot(nx,ny,nz);
        if(length<.00004) continue;
        result.push(ax,ay,az,bx,by,bz,cx,cy,cz,Math.abs(ny)/length);
      }
    }
    const data = Float32Array.from(result);
    if(collisionCache.size>=120) collisionCache.delete(collisionCache.keys().next().value);
    collisionCache.set(key,data);
    return data;
  }

  // The capsule stands on a small disk. A tread, narrow seam or outside corner
  // can support the foot even when the centre ray is just over empty space.
  const sole = [[0,0],[.17,0],[-.17,0],[0,.17],[0,-.17],[.12,.12],[-.12,.12],[.12,-.12],[-.12,-.12]];
  // Invisible continuous support only inside the original tread footprint.
  // Each quad is fitted to the top faces of a single flight in world space.
  const flightCells=new Map();
  for(const [a,b,c,d] of flights){
    const dx=d[0]-a[0],dz=d[2]-a[2],wx=b[0]-a[0],wz=b[2]-a[2];
    const inv=1/(dx*wz-dz*wx);
    const flight={a,dx,dz,wx,wz,inv,dy:d[1]-a[1],wy:b[1]-a[1]};
    const corners=[a,b,c,d];
    const gx=corners.map(p=>Math.floor(p[0]/SAMPLE)),gz=corners.map(p=>Math.floor(p[2]/SAMPLE));
    for(let i=Math.min(...gx);i<=Math.max(...gx);i++)for(let j=Math.min(...gz);j<=Math.max(...gz);j++){
      const key=cellId(i,j);if(!flightCells.has(key))flightCells.set(key,[]);
      flightCells.get(key).push(flight);
    }
  }
  function stairFloor(x,z,ceiling){
    let best=-Infinity;
    const flights=flightCells.get(cellId(Math.floor(x/SAMPLE),Math.floor(z/SAMPLE)));
    if(!flights)return best;
    for(const {a,dx,dz,wx,wz,inv,dy,wy} of flights){
      const rx=x-a[0],rz=z-a[2],u=(rx*wz-rz*wx)*inv,v=(dx*rz-dz*rx)*inv;
      if(u<0||u>1||v<0||v>1)continue;
      const y=a[1]+dy*u+wy*v;
      if(y<=ceiling+.003&&y>best)best=y;
    }
    return best;
  }
  function floorAt(x,z,ceiling=Infinity,footprint=false) {
    let best=stairFloor(x,z,ceiling);
    const triangles=nearby(x,z);
    const r=footprint ? .17 : 0;
    for(let i=0;i<triangles.length;i+=10){
      if(triangles[i+9]<.57)continue;
      const ax=triangles[i],ay=triangles[i+1],az=triangles[i+2];
      const bx=triangles[i+3],by=triangles[i+4],bz=triangles[i+5];
      const cx=triangles[i+6],cy=triangles[i+7],cz=triangles[i+8];
      if(Math.min(ay,by,cy)>ceiling+.003 || Math.max(ay,by,cy)<=best ||
         x+r<Math.min(ax,bx,cx) || x-r>Math.max(ax,bx,cx) ||
         z+r<Math.min(az,bz,cz) || z-r>Math.max(az,bz,cz))continue;
      const ux=bx-ax,uz=bz-az,vx=cx-ax,vz=cz-az,inv=1/(ux*vz-uz*vx);
      for(let j=0;j<(footprint?sole.length:1);j++){
        const dx=x+sole[j][0]-ax,dz=z+sole[j][1]-az;
        const u=(dx*vz-dz*vx)*inv,v=(ux*dz-uz*dx)*inv;
        if(u<-.00001||v<-.00001||u+v>1.00001)continue;
        const h=ay+u*(by-ay)+v*(cy-ay);
        if(h<=ceiling+.003 && h>best)best=h;
      }
    }
    return best;
  }

  const centre=new THREE.Vector3(),onFace=new THREE.Vector3(),onAxis=new THREE.Vector3();
  const chosenFace=new THREE.Vector3(),chosenAxis=new THREE.Vector3();
  // Closest points between a vertical capsule axis and one triangle edge.
  function edgeDistance(a,b,x,z,lo,hi){
    const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,horizontal=dx*dx+dz*dz;
    const length=horizontal+dy*dy;
    let t=horizontal>1e-12 ? THREE.MathUtils.clamp(((x-a.x)*dx+(z-a.z)*dz)/horizontal,0,1) : 0;
    const axisY=THREE.MathUtils.clamp(a.y+t*dy,lo,hi);
    if(length>1e-12)t=THREE.MathUtils.clamp(((x-a.x)*dx+(axisY-a.y)*dy+(z-a.z)*dz)/length,0,1);
    onFace.set(a.x+t*dx,a.y+t*dy,a.z+t*dz);
    onAxis.set(x,THREE.MathUtils.clamp(onFace.y,lo,hi),z);
    return onFace.distanceToSquared(onAxis);
  }
  const hit={depth:0,nx:0,ny:0,nz:0};
  function contact(x,y,z,height,radius=.31){
    const p=nearby(x,z),lo=y+radius,hi=y+height-radius,top=y+height;
    hit.depth=0;hit.nx=hit.ny=hit.nz=0;
    for(let i=0;i<p.length;i+=10){
      if(Math.max(p[i+1],p[i+4],p[i+7])<=y+.018 || Math.min(p[i+1],p[i+4],p[i+7])>=top ||
         x+radius<Math.min(p[i],p[i+3],p[i+6]) || x-radius>Math.max(p[i],p[i+3],p[i+6]) ||
         z+radius<Math.min(p[i+2],p[i+5],p[i+8]) || z-radius>Math.max(p[i+2],p[i+5],p[i+8]))continue;
      const {a,b,c}=triangle;
      a.fromArray(p,i);b.fromArray(p,i+3);c.fromArray(p,i+6);
      let shortest=Infinity;
      for(const yEnd of [lo,hi]){
        centre.set(x,yEnd,z);triangle.closestPointToPoint(centre,onFace);
        const d=centre.distanceToSquared(onFace);
        if(d<shortest){shortest=d;chosenFace.copy(onFace);chosenAxis.copy(centre)}
      }
      for(let k=0;k<3;k++){
        const d=edgeDistance(k===0?a:k===1?b:c,k===0?b:k===1?c:a,x,z,lo,hi);
        if(d<shortest){shortest=d;chosenFace.copy(onFace);chosenAxis.copy(onAxis)}
      }
      // A triangle can cross the middle of the axis without its edges or
      // either end being near it (for example a thin mezzanine).
      const den=(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
      if(Math.abs(den)>1e-9){
        const u=((x-a.x)*(c.z-a.z)-(z-a.z)*(c.x-a.x))/den;
        const v=((b.x-a.x)*(z-a.z)-(b.z-a.z)*(x-a.x))/den;
        const h=a.y+u*(b.y-a.y)+v*(c.y-a.y);
        if(u>=0&&v>=0&&u+v<=1&&h>=lo&&h<=hi){shortest=0;chosenFace.set(x,h,z);chosenAxis.copy(chosenFace)}
      }
      if(shortest>=(radius-.012)**2)continue;
      const dist=Math.sqrt(shortest),depth=radius-dist;
      if(depth<=hit.depth)continue;
      // Let the support solver handle walkable slopes below the ankle.
      if(chosenFace.y<y+.25 && chosenAxis.y>chosenFace.y &&
         (p[i+9]>=.57 || (dist>.00001 && chosenAxis.y-chosenFace.y>dist*.45)))continue;
      if(dist>.00001)centre.copy(chosenAxis).sub(chosenFace).multiplyScalar(1/dist);
      else {triangle.getNormal(centre);if(centre.dot(onAxis.set(x,y+height/2,z).sub(a))<0)centre.negate()}
      hit.depth=depth;hit.nx=centre.x;hit.ny=centre.y;hit.nz=centre.z;
    }
    return hit;
  }
  function blocked(x,y,z,height,radius=.31){return contact(x,y,z,height,radius).depth>0;}

  const viewEnd = new THREE.Vector3(), viewHit = new THREE.Vector3();
  const viewA = new THREE.Vector3(), viewB = new THREE.Vector3(), viewC = new THREE.Vector3();
  function blocksContainerView(ray,distance) {
    if (distance <= 0) return false;
    ray.at(distance,viewEnd);
    const minX = Math.floor(Math.min(ray.origin.x,viewEnd.x)/SAMPLE);
    const maxX = Math.floor(Math.max(ray.origin.x,viewEnd.x)/SAMPLE);
    const minZ = Math.floor(Math.min(ray.origin.z,viewEnd.z)/SAMPLE);
    const maxZ = Math.floor(Math.max(ray.origin.z,viewEnd.z)/SAMPLE);
    for (let x=minX; x<=maxX; x++) {
      for (let z=minZ; z<=maxZ; z++) {
        const data = nearby(x*SAMPLE,z*SAMPLE);
        for (let i=0; i<data.length; i+=10) {
          viewA.fromArray(data,i);
          viewB.fromArray(data,i+3);
          viewC.fromArray(data,i+6);
          if (ray.intersectTriangle(viewA,viewB,viewC,false,viewHit) && viewHit.distanceToSquared(ray.origin) < distance*distance) return true;
        }
      }
    }
    return false;
  }

  function updateVisibility(position, distance = 620, {detailDistance=92, sceneryScale=1} = {}) {
    officialLoot?.updateVisibility(position,distance);
    scenery.updateVisibility(position, distance, sceneryScale);
    details.updateVisibility(position, distance, sceneryScale);
    props.updateVisibility(position, distance, sceneryScale);
    for (const c of chunks) {
      const separation = c.box.distanceToPoint(position);
      const selected = separation < detailDistance ? c.geometry : c.lowGeometry ?? c.geometry;
      c.mesh.visible = separation < distance;
      if (c.mesh.visible && c.mesh.geometry !== selected) {
        c.mesh.geometry = selected;
      }
    }
  }
  function dispose(){
    group.removeFromParent();
    officialLoot?.dispose();
    scenery.dispose();
    details.dispose();
    props.dispose();
    for (const c of chunks) {
      c.geometry.dispose();
      if (c.lowGeometry !== c.geometry) c.lowGeometry?.dispose();
    }
    nearMaterial?.dispose();
    material.dispose();collisionCache.clear();
  }
  return {group, floorAt, blocked, contact, bounds, minY:-120, updateVisibility, dispose,
    aimedContainer: camera => containers?.aim(camera,blocksContainerView) ?? null,
    textureRevision: () => details.textureRevision()};
}
export const createWorld = loadWorld;
