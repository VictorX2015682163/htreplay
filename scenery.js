import * as THREE from './vendor/three.module.js';
import {loadTextureWithRetry} from './texture-download.js';
import {WATER_SURFACE} from './surface-material.js?v=surfaces';

const directory = new URL('./assets/world/scenery/', import.meta.url);

export async function loadScenery(group, manifest, bytes, indexCollider, render = true, surfaceMaterial = null, deferTextures = false, registerContainer) {
  const geometries = [], meshes = [], materials = new Map(), textures = new Map();
  const textureLoader = new THREE.TextureLoader();
  const previews = new Map();
  const deferred = new Map();
  let disposed = false, textureRevision = 0;
  const textureQueue = [];
  let activeTextures = 0;
  function configureTexture(map) {
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;
    return map;
  }
  function pumpTextures() {
    while (!disposed && activeTextures < 6 && textureQueue.length) {
      activeTextures++;
      textureQueue.shift()().finally(() => { activeTextures--; pumpTextures(); });
    }
  }
  function requestTexture(file) {
    if (!textures.has(file)) {
      const task = new Promise((resolve, reject) => {
        const load = async () => {
          try {
            const map = await loadTextureWithRetry(textureLoader, new URL(file,directory).href);
            resolve(configureTexture(map));
          } catch (error) {
            reject(error);
          }
        };
        textureQueue.push(load);
        pumpTextures();
      });
      textures.set(file, task);
      task.catch(() => {});
    }
    return textures.get(file);
  }
  function readyMaterials(items) {
    if (!Array.isArray(items)) return true;
    let visible = false;
    for (const material of items) {
      visible ||= material.visible;
      const pending = deferred.get(material);
      if (!pending) continue;
      if (pending.started) continue;
      pending.started = true;
      requestTexture(pending.file).then(map => {
        if (disposed) return;
        if (!material.map) {
          material.needsUpdate = true;
          material.visible = true;
          textureRevision++;
        }
        material.map = map;
        deferred.delete(material);
      }).catch(error => console.warn(error.message));
    }
    return visible;
  }
  const floats = ([offset,length]) => new Float32Array(bytes,offset,length);
  function indices(model, range=model.f) {
    return new (model.p[1]/3 > 65535 ? Uint32Array : Uint16Array)(bytes,...range);
  }
  async function getMaterial(section) {
    const key = JSON.stringify([section.map, section.color, Boolean(section.mask)]);
    if (!materials.has(key)) materials.set(key, (async () => {
      let map = null;
      if (section.map) {
        if (!deferTextures) {
          map = await requestTexture(section.map);
        } else if (manifest.previews?.[section.map]) {
          // Show the source material and its cutout while its full texture streams.
          if (!previews.has(section.map)) {
            const url = 'data:image/webp;base64,' + manifest.previews[section.map];
            previews.set(section.map, textureLoader.loadAsync(url).then(configureTexture).catch(() => null));
          }
          map = await previews.get(section.map);
        }
      }
      const material = new THREE.MeshLambertMaterial({
        map, color: section.color ?? 0xffffff, side: THREE.DoubleSide,
        alphaTest: section.mask ? 0.42 : 0, flatShading: true
      });
      if (deferTextures && section.map) {
        deferred.set(material, {file: section.map, started: false});
        material.visible = Boolean(map);
      }
      return material;
    })());
    return materials.get(key);
  }
  const models = render ? manifest.models : [];
  const isWater = model => model.name.startsWith('SpaceCenter_WaterMesh_');
  const allMaterials = await Promise.all(models.map(model =>
    model.tile || isWater(model) || (surfaceMaterial && model.name.startsWith('SM_terrain_coarse'))
      ? surfaceMaterial : Promise.all(model.sections.map(getMaterial))
  ));
  function geometry(model, faces=model.f, water=false) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.BufferAttribute(floats(model.p),3));
    if (model.tile) {
      geo.setAttribute('surfaceUV',new THREE.Float16BufferAttribute(new Uint16Array(bytes,...model.uv),2));
      geo.setAttribute('surfaceId',new THREE.BufferAttribute(new Uint16Array(bytes,...model.tile),1));
      geo.setAttribute('color',new THREE.BufferAttribute(new Uint8Array(bytes,...model.color),3,true));
    } else {
      geo.setAttribute('uv',new THREE.BufferAttribute(floats(model.uv),2));
      if (water) {
        geo.setAttribute('surfaceUV',geo.getAttribute('uv'));
        geo.setAttribute('surfaceId',new THREE.BufferAttribute(new Uint16Array(geo.attributes.position.count).fill(WATER_SURFACE),1));
      }
    }
    geo.setIndex(new THREE.BufferAttribute(indices(model,faces),1));
    let first = 0;
    model.sections?.forEach(({count},i) => {
      geo.addGroup(first,count,i);
      first += count;
    });
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    geometries.push(geo);
    return geo;
  }
  for (const [index,model] of models.entries()) {
    const water = isWater(model);
    const levels = [model,...(model.lods || [])].map(level => geometry(level,level.f,water));
    if (model.far) levels.push(geometry(model,model.far,water));
    // The coarse terrain shares the same world-space layer control as the inner tiles.
    if (surfaceMaterial && model.name.startsWith('SM_terrain_coarse')) {
      const worldMatrix = new THREE.Matrix4().fromArray(floats(model.instances[0]));
      const geo = levels[0];
      geo.applyMatrix4(worldMatrix);
      geo.setAttribute('surfaceUV',geo.getAttribute('uv'));
      geo.setAttribute('surfaceId',new THREE.BufferAttribute(new Uint16Array(geo.attributes.position.count).fill(65535),1));
      const mesh = new THREE.Mesh(geo,surfaceMaterial);
      mesh.name = model.name;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
      continue;
    }
    for (const [batch,range] of model.instances.entries()) {
      const matrices = floats(range);
      const mesh = new THREE.InstancedMesh(levels[0],allMaterials[index],matrices.length/16);
      mesh.name = model.name;
      mesh.instanceMatrix.array.set(matrices);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      group.add(mesh);
      registerContainer?.(mesh,batch);
      meshes.push({mesh,levels,distance:model.distance ?? Infinity,foliage:model.name.startsWith('SM_TR_')});
    }
  }

  // Original physics groups have their own transforms and mesh, including
  // trunk-only collision for foliage. Transform vertices on first local use.
  const point = new THREE.Vector3(), matrix = new THREE.Matrix4();
  for (const model of manifest.bodies) {
    const positions = floats(model.p);
    const localBox = new THREE.Box3().setFromBufferAttribute(new THREE.BufferAttribute(positions,3));
    const faces = indices(model);
    for (const range of model.instances) {
      const matrices = floats(range);
      for (let i=0;i<matrices.length;i+=16) {
        const transform = matrices.subarray(i,i+16);
        const box = localBox.clone().applyMatrix4(matrix.fromArray(transform));
        let transformed = null;
        const vertices = () => {
          if (transformed) return transformed;
          transformed = new Float32Array(positions.length);
          matrix.fromArray(transform);
          for (let j=0;j<positions.length;j+=3) {
            point.fromArray(positions,j).applyMatrix4(matrix).toArray(transformed,j);
          }
          return transformed;
        };
        if (model.tiles) {
          for (const tile of model.tiles) {
            const tileBox = new THREE.Box3(new THREE.Vector3().fromArray(tile.box),new THREE.Vector3().fromArray(tile.box,3));
            indexCollider({box:tileBox,indices:indices(model,tile.f),get pos(){return vertices()}});
          }
        } else {
          indexCollider({box,indices:faces,get pos(){return vertices()}});
        }
      }
    }
  }
  return {
    textureRevision() { return textureRevision; },
    updateVisibility(position,distance,scale) {
      for (const {mesh,levels,distance:limit,foliage} of meshes) {
        const separation = mesh.boundingBox.distanceToPoint(position);
        const range = foliage ? Math.min(limit,480) : limit;
        mesh.visible = separation < Math.min(distance,range*scale) && readyMaterials(mesh.material);
        if(mesh.visible && levels.length>1){
          const lod = separation < 50*scale ? 0 : separation < 150*scale ? 1 : 2;
          mesh.geometry = levels[Math.min(lod,levels.length-1)];
        }
      }
    },
    dispose() {
      disposed = true;
      for (const {mesh} of meshes) mesh.dispose();
      for (const geometry of geometries) geometry.dispose();
      for (const material of new Set(allMaterials.flat())) if (material !== surfaceMaterial) material.dispose();
      for (const texture of [...textures.values(), ...previews.values()]) {
        texture.then(map => map?.dispose()).catch(() => {});
      }
    }
  };
}
