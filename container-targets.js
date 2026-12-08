import * as THREE from './vendor/three.module.js';
import {containerPoints} from './container-points.js?v=loot1';

const cellSize = 4;
const reach = 2.65;
const cellKey = (x,z) => Math.floor(x/cellSize) + ',' + Math.floor(z/cellSize);

export function createContainerTargets() {
  const models = new Map();
  for (const [name,batch,instance,id,type] of containerPoints) {
    const key = name + ':' + batch;
    if (!models.has(key)) models.set(key, []);
    models.get(key).push({instance,id,type});
  }
  const cells = new Map();
  const registered = new Set();
  const localRay = new THREE.Ray();
  const ray = new THREE.Ray();
  const point = new THREE.Vector3();

  function register(mesh,batch) {
    const entries = models.get(mesh.name + ':' + batch);
    if (!entries) return;
    const transform = new THREE.Matrix4();
    for (const entry of entries) {
      mesh.getMatrixAt(entry.instance,transform);
      add(mesh,transform,entry.id,entry.type);
    }
  }

  function add(mesh,transform,id,type) {
    registered.add(id);
    const bounds = mesh.geometry.boundingBox.clone().expandByScalar(.025);
    const box = bounds.clone().applyMatrix4(transform).expandByScalar(reach);
    const target = {id,type,mesh,bounds,inverse:transform.clone().invert(),transform:transform.clone()};
    for (let x = Math.floor(box.min.x/cellSize); x <= Math.floor(box.max.x/cellSize); x++) {
      for (let z = Math.floor(box.min.z/cellSize); z <= Math.floor(box.max.z/cellSize); z++) {
        const key = x + ',' + z;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(target);
      }
    }
  }

  function aim(camera,blocked) {
    const targets = cells.get(cellKey(camera.position.x,camera.position.z));
    if (!targets) return null;
    ray.origin.copy(camera.position);
    ray.direction.set(0,0,-1).applyQuaternion(camera.quaternion);
    let closest = reach;
    let hit = null;
    for (const target of targets) {
      if (!target.mesh.visible) continue;
      localRay.copy(ray).applyMatrix4(target.inverse);
      if (!localRay.intersectBox(target.bounds,point)) continue;
      // Convert the ray's local distance back to metres, including instance scale.
      const distance = point.applyMatrix4(target.transform).distanceTo(ray.origin);
      if (distance < closest) {
        closest = distance;
        hit = target;
      }
    }
    return hit && !blocked(ray,closest-.065) ? hit : null;
  }

  return {register,add,aim,has:id=>registered.has(id)};
}
