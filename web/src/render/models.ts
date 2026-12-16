// Vehicle and weapon models (built by tools/build-models.mjs into one GLB). Each is one vertex-coloured
// mesh; parts in the marker colour (magenta: r = b, g = 0) take the owner's finish, a car's paint or a
// gun's furniture. That is the hook for personal assets: same model, own finish.
import { report } from '../net/report';
import { type BufferGeometry, Color, Mesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type ModelName = 'sedan' | 'pickup' | 'van' | 'bike' | 'heli' | 'pistol' | 'shotgun' | 'rifle' | 'baton' | 'bat' | 'machete'
  | 'smg' | 'hunting' | 'crossbow' | 'axe' | 'sledge' | 'chainsaw' | 'revolver' | 'flamer' | 'katana';

interface Def { geo: BufferGeometry; lights?: BufferGeometry; finish: number; muzzle?: Vector3 }
const defs = new Map<string, Def>();
const painted = new Map<string, BufferGeometry>();
const tint = new Color();

export async function loadModels(url = `${import.meta.env.BASE_URL}assets/models/models.glb?v=${__ASSETS__}`): Promise<void> {
  const gltf = await new GLTFLoader().loadAsync(url);
  for (const o of gltf.scene.children) {
    if (!(o instanceof Mesh)) continue;
    const lights = o.children.find((c): c is Mesh => c instanceof Mesh);
    const d = o.userData as { finish?: number; muzzle?: number[] };
    defs.set(o.name, { geo: o.geometry as BufferGeometry, lights: lights?.geometry as BufferGeometry | undefined, finish: d.finish ?? 0x888888, muzzle: d.muzzle && new Vector3(...d.muzzle) });
  }
}

/** What stands in for a model the loaded file does not have (an old copy of it): the nearest one there is. */
const STAND_IN: Partial<Record<ModelName, ModelName>> = { flamer: 'rifle', revolver: 'pistol', katana: 'machete', hunting: 'rifle', smg: 'rifle', crossbow: 'shotgun', chainsaw: 'axe', sledge: 'axe' };
const missing = new Set<string>();
function def(name: ModelName): Def {
  const d = defs.get(name) ?? defs.get(STAND_IN[name] ?? 'pistol') ?? defs.values().next().value;
  if (!d) throw new Error(`model ${name} not loaded`);
  // drawn with a stand-in rather than stopping the game: said once, so it is fixed
  if (!defs.has(name) && !missing.has(name)) { missing.add(name); report(new Error(`model ${name} missing: a stand-in is drawn`), 'models'); }
  return d;
}

/** A model's geometry with a finish painted in (its default finish if none); shared, do not dispose. */
export function modelGeometry(name: ModelName, finish?: number): BufferGeometry {
  const d = def(name);
  const hex = finish ?? d.finish;
  const key = `${name}:${hex}`;
  let g = painted.get(key);
  if (g) return g;
  g = d.geo.clone();
  const c = g.getAttribute('color');
  tint.setHex(hex);
  for (let i = 0; i < c.count; i++) {
    const r = c.getX(i);
    if (r > 0 && c.getY(i) === 0 && c.getZ(i) === r) c.setXYZ(i, tint.r * r, tint.g * r, tint.b * r);
  }
  painted.set(key, g);
  return g;
}

export const modelLights = (name: ModelName): BufferGeometry | undefined => def(name).lights;
export const modelMuzzle = (name: ModelName): Vector3 => def(name).muzzle?.clone() ?? new Vector3(0.5, 0, 0);
