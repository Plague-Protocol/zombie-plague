import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Float32BufferAttribute, CylinderGeometry, type Material, CanvasTexture, Color, ConeGeometry, DoubleSide, Group, InstancedMesh, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, Object3D, PlaneGeometry, PointLight, Scene, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace,
  Vector3,
} from 'three';
import { MeshBuilder } from './mesh';
import { weather } from './weather';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { modelGeometry, modelLights, modelMuzzle } from './models';
import type { GearKind, PickupKind, Store, Vehicle, WeaponKind } from '../../../core/types';

const PAINT = [0xd9d4c7, 0x9aa1a8, 0x7a1f1f, 0x1f3a5c, 0x1b1d20, 0x2f4a33, 0xc9a227, 0x5a2a5a];

const vehicleMat = weather(new MeshLambertMaterial({ vertexColors: true }));
const wreckMat = weather(new MeshLambertMaterial({ vertexColors: true, color: 0x3a3230 }));
const lightMat = new MeshBasicMaterial({ vertexColors: true });

/** A drivable vehicle, built along +x (nose) and centred on its footprint, in its own paint. */
export function vehicleMesh(v: Vehicle): Group {
  const group = new Group();
  const body = new Mesh(modelGeometry(v.kind, PAINT[Math.floor(v.tone * PAINT.length)]!), vehicleMat);
  body.name = 'body';
  const lights = new Mesh(modelLights(v.kind), lightMat);
  lights.name = 'lights';
  group.add(body, lights);
  return group;
}

export function wreckVehicle(group: Group): void {
  (group.getObjectByName('body') as Mesh).material = wreckMat;
  group.getObjectByName('lights')!.visible = false;
}

const weaponMat = new MeshLambertMaterial({ vertexColors: true, emissive: 0x0b0b0c });

/**
 * A weapon ready to put in a hand, about 1.3x real size so it reads from the street camera. Guns have
 * the barrel along +x and the middle of the grip at the origin, `userData.muzzle` the muzzle point;
 * melee weapons point along +y (out of the thumb side of the fist).
 */
/**
 * A field dressing wound round a forearm: turns of gauze that overlap and lean a little each (as a hand wraps them,
 * not as a tube), a slightly tighter last turn, a stain seeping through where the bite is, and a loose end hanging.
 * Built round the Y axis, `r` the arm's radius, `len` how far along it the wrapping goes.
 */
export function bandageMesh(r = 0.13, len = 0.36): Group {
  const g = new Group();
  const turns: CylinderGeometry[] = [];
  const n = 6, h = len / n * 1.45; // each turn wider than its share: they overlap
  for (let i = 0; i < n; i++) {
    const rr = r * (1 + 0.035 * (i % 2) + (i === n - 1 ? -0.02 : 0.02));
    const t = new CylinderGeometry(rr, rr * 1.04, h, 18, 1, true);
    t.rotateZ((i % 2 ? 1 : -1) * 0.16); // the spiral: each turn crosses the last
    t.rotateY(i * 1.1);
    t.translate(0, -len / 2 + (i + 0.5) * (len / n), 0);
    turns.push(t);
  }
  const cloth = new MeshLambertMaterial({ color: 0xece6d4, side: DoubleSide });
  g.add(new Mesh(mergeGeometries(turns)!, cloth));
  // the bite bleeding through: a patch on the outside of two turns, a hair proud of the cloth
  const stain = new CylinderGeometry(r * 1.07, r * 1.08, len * 0.32, 10, 1, true, 0.2, 1.1);
  stain.translate(0, len * 0.05, 0);
  g.add(new Mesh(stain, new MeshLambertMaterial({ color: 0x6a1a12, side: DoubleSide })));
  const halo = new CylinderGeometry(r * 1.065, r * 1.075, len * 0.46, 12, 1, true, 0.05, 1.45);
  halo.translate(0, len * 0.04, 0);
  g.add(new Mesh(halo, new MeshLambertMaterial({ color: 0xa0784f, side: DoubleSide, transparent: true, opacity: 0.55 })));
  // the tail of the last turn, tucked in badly
  const tail = new PlaneGeometry(r * 0.55, len * 0.42);
  tail.translate(0, -len * 0.21, 0);
  tail.rotateZ(0.25);
  const end = new Mesh(tail, cloth);
  end.position.set(r * 1.02, len / 2 - 0.02, 0);
  end.rotation.y = Math.PI / 2;
  g.add(end);
  return g;
}

export function weaponMesh(kind: WeaponKind, finish?: number): Mesh {
  const mesh = new Mesh(modelGeometry(kind, finish), weaponMat);
  mesh.userData.muzzle = modelMuzzle(kind);
  return mesh;
}

/** A green ammo can with a carry handle and a brass stencil. */
function ammoMesh(): Mesh {
  const b = new MeshBuilder()
    .box(0, 0.18, 0, 0.62, 0.36, 0.3, 0x4c5933, 0x5a693c)
    .box(0, 0.37, 0, 0.64, 0.03, 0.32, 0x3f4a2a)
    .box(0, 0.42, 0, 0.26, 0.03, 0.05, 0x2a2b2e)
    .box(0, 0.2, 0.152, 0.3, 0.08, 0.005, 0xc9b35a);
  return new Mesh(b.build(), new MeshLambertMaterial({ vertexColors: true }));
}

/** One glass bottle, standing, base at y = 0 (also what you throw). */
export function bottleMesh(): Mesh {
  const b = new MeshBuilder().prism(0, 0.15, 0, 0.08, 0.3, 6, 0x2f6a3a, 0x3a7a46).prism(0, 0.36, 0, 0.035, 0.14, 5, 0x2f6a3a);
  return new Mesh(b.build(), new MeshLambertMaterial({ vertexColors: true, emissive: 0x0a140c }));
}

/** Three bottles, to throw. */
function bottlesMesh(): Mesh {
  const b = new MeshBuilder();
  for (const [x, z, col] of [[0, 0, 0x2f6a3a], [0.2, 0.1, 0x6a4a22], [0.05, 0.22, 0x2f6a3a]] as const) {
    b.prism(x, 0.15, z, 0.08, 0.3, 6, col, new Color(col).offsetHSL(0, 0, 0.08).getHex()).prism(x, 0.36, z, 0.035, 0.14, 5, col);
  }
  return new Mesh(b.build(), new MeshLambertMaterial({ vertexColors: true, emissive: 0x0a140c }));
}

/** A red jerrycan. */
function jerrycanMesh(): Mesh {
  const b = new MeshBuilder()
    .box(0, 0.32, 0, 0.46, 0.62, 0.22, 0xa52a1e, 0xb8352a)
    .box(-0.05, 0.67, 0, 0.26, 0.08, 0.06, 0x7d1f16)
    .box(0.17, 0.68, 0, 0.06, 0.1, 0.06, 0x2a2b2e);
  return new Mesh(b.build(), new MeshLambertMaterial({ vertexColors: true, emissive: 0x0a0a0a }));
}

/**
 * A tactical vest, built around the chest: origin at the middle of the torso, +z out of the front,
 * +y up. Plates front and back, pouches, shoulder straps.
 */
export function vestMesh(): Mesh {
  // olive, like the armoury's picture of it, so it reads at night against dark clothes
  const body = 0x46552c, plate = 0x55663a, strap = 0x2c3619, pouch = 0x617444;
  const b = new MeshBuilder()
    .box(0, 0, 0, 0.66, 0.62, 0.44, body, plate) // the shell
    .box(0, 0.02, 0.235, 0.5, 0.5, 0.04, plate) // front plate
    .box(0, 0.02, -0.235, 0.5, 0.5, 0.04, plate) // back plate
    .box(-0.2, 0.33, 0, 0.12, 0.06, 0.46, strap) // shoulder straps
    .box(0.2, 0.33, 0, 0.12, 0.06, 0.46, strap);
  for (const x of [-0.17, 0, 0.17]) b.box(x, -0.16, 0.27, 0.13, 0.16, 0.06, pouch); // magazine pouches
  for (const y of [0.06, 0.12, 0.18]) b.box(-0.05, y, 0.258, 0.34, 0.018, 0.012, 0x2a3318); // webbing rows
  for (const x of [-0.31, 0.31]) b.box(x, -0.08, 0, 0.06, 0.24, 0.4, 0x37441f); // side panels
  b.box(0.15, 0.16, 0.265, 0.14, 0.1, 0.03, 0x1c201a); // radio pouch
  b.box(0, -0.06, 0.258, 0.22, 0.05, 0.005, 0xc8c8b8); // a name tape
  return new Mesh(b.build(), new MeshLambertMaterial({ vertexColors: true }));
}

/**
 * A riot helmet sized for the characters' big heads (about 0.8 wide): origin at the rim, a dome over
 * the top of the head, and a visor hanging down over the eyes in front (+z).
 */
export function helmetMesh(): Group {
  const g = new Group();
  const unit = new Group(); // built on a unit sphere, then squashed to the head's shape
  const shell = new Mesh(new SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new MeshLambertMaterial({ color: 0x232b36 }));
  const rim = new Mesh(new MeshBuilder().prism(0, 0, 0, 1.04, 0.08, 16, 0x161b22).build(), new MeshLambertMaterial({ vertexColors: true }));
  const visor = new Mesh(new SphereGeometry(1.06, 14, 3, Math.PI / 2 - 1.05, 2.1, Math.PI / 2, 0.42),
    new MeshLambertMaterial({ color: 0x9cc0dc, transparent: true, opacity: 0.4, emissive: 0x10222e, depthWrite: false }));
  const stripe = new Mesh(new SphereGeometry(1.01, 4, 8, Math.PI / 2 - 0.12, 0.24, 0.05, Math.PI / 2 - 0.1), new MeshLambertMaterial({ color: 0xd8d2c4 }));
  unit.add(shell, rim, visor, stripe);
  unit.scale.set(0.47, 0.5, 0.42);
  g.add(unit);
  return g;
}

/**
 * The ammo belt, worn: a leather bandolier from the right shoulder to the left hip, front and back, with brass
 * rounds in its loops. Built around the chest like the vest (+z forward, +x to the character's left).
 */
export function bandolierMesh(): Group {
  const g = new Group();
  for (const side of [1, -1]) {
    const b = new MeshBuilder().box(0, 0, 0, 0.1, 0.92, 0.03, 0x5a3c20, 0x6b4a2a);
    if (side > 0) for (let k = 0; k < 7; k++) {
      const y = -0.33 + k * 0.11;
      b.box(0, y, 0.022, 0.12, 0.04, 0.03, 0xd9a23c, 0xf2c35a).box(0.075, y, 0.022, 0.03, 0.03, 0.026, 0xb8652c); // a round and its tip
    }
    const m = new Mesh(b.build(), new MeshLambertMaterial({ vertexColors: true, emissive: 0x140c04 }));
    m.position.set(0.02, -0.08, 0.3 * side);
    m.rotation.z = 0.52 * side; // across the body, shoulder to opposite hip
    g.add(m);
  }
  return g;
}

/** The bottle bag, worn: a canvas satchel on the left hip with bottle necks showing. Built around the hips. */
export function satchelMesh(): Mesh {
  const b = new MeshBuilder()
    .box(0, 0, 0, 0.12, 0.28, 0.34, 0x9c8256, 0xb59a6a) // the bag
    .box(0.01, 0.1, 0, 0.13, 0.09, 0.35, 0x7d6842); // its flap
  for (const [z, col] of [[-0.09, 0x2f8a3a], [0.02, 0x8a5a22], [0.11, 0x2f8a3a]] as const) b.prism(0, 0.2, z, 0.035, 0.16, 5, col, new Color(col).offsetHSL(0, 0, 0.1).getHex());
  return new Mesh(b.build(), new MeshLambertMaterial({ vertexColors: true, emissive: 0x0c0a06 }));
}

export function gearMesh(kind: GearKind): Object3D {
  return kind === 'vest' ? vestMesh() : helmetMesh();
}

/** A pickup lying where someone dropped it: a gun on its side, an ammo can, bottles, a jerrycan;
 * with a glint. */
export function pickupMesh(kind: PickupKind, yaw: number): Group {
  const g = new Group();
  const item: Object3D = kind === 'ammo' ? ammoMesh() : kind === 'bottles' ? bottlesMesh() : kind === 'jerrycan' ? jerrycanMesh()
    : kind === 'antiviral' ? antiviralMesh() : kind === 'sponsor' ? sponsorMesh()
    : kind === 'vest' || kind === 'helmet' ? gearMesh(kind) : weaponMesh(kind);
  if (kind === 'baton' || kind === 'bat' || kind === 'machete' || kind === 'axe' || kind === 'sledge' || kind === 'chainsaw' || kind === 'katana') {
    item.rotation.set(0, 0, Math.PI / 2); // lying along the ground
    item.position.y = 0.07;
  } else if (kind === 'pistol' || kind === 'shotgun' || kind === 'rifle' || kind === 'smg' || kind === 'hunting' || kind === 'crossbow' || kind === 'revolver' || kind === 'flamer') {
    item.rotation.set(Math.PI / 2, 0, 0); // on its side, flat on the ground
    item.position.y = 0.05;
  } else if (kind === 'vest') {
    item.rotation.set(-Math.PI / 2, 0, 0.3); // dropped flat on its back
    item.position.y = 0.24;
  } else if (kind === 'helmet') {
    item.rotation.set(0.25, 0, 0.15); // tipped on its rim
    item.position.y = 0.02;
  }
  const holder = new Group();
  holder.rotation.y = yaw;
  holder.add(item);
  g.add(holder, glint(kind === 'sponsor' ? 1.0 : kind === 'ammo' || kind === 'jerrycan' || kind === 'vest' ? 0.75 : kind === 'bottles' || kind === 'helmet' ? 0.6 : 0.3,
    kind === 'antiviral' ? 0x8dffb0 : kind === 'sponsor' ? 0xffd25a : undefined));
  return g;
}

/** A sponsor's prize box: a gold crate tied with a green ribbon, a bow on top. */
function sponsorMesh(): Mesh {
  const b = new MeshBuilder()
    .box(0, 0.26, 0, 0.56, 0.52, 0.56, 0xf2b630, 0x8a5a08)
    .box(0, 0.26, 0, 0.6, 0.53, 0.12, 0x84cc16, 0x3f6a0a).box(0, 0.26, 0, 0.12, 0.53, 0.6, 0x84cc16, 0x3f6a0a)
    .box(0, 0.54, 0, 0.62, 0.06, 0.62, 0xffd25a, 0xa8700e)
    .box(-0.09, 0.62, 0, 0.16, 0.1, 0.1, 0x9ad14a, 0x4f7a12).box(0.09, 0.62, 0, 0.16, 0.1, 0.1, 0x9ad14a, 0x4f7a12);
  return new Mesh(b.build(), new MeshLambertMaterial({ vertexColors: true, emissive: 0x3a2604 }));
}

let beamTex: CanvasTexture | null = null;
/**
 * The green light over an antiviral dose, so one can be seen from across the street: a column of light fading as it
 * rises. `tall` for the first chapters, while a player is learning there are doses at all. Named so the view can throb it.
 */
export function doseBeacon(tall: boolean): Mesh {
  if (!beamTex) {
    const c = document.createElement('canvas');
    c.width = 4; c.height = 64;
    const x = c.getContext('2d')!;
    const g = x.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,1)');
    x.fillStyle = g;
    x.fillRect(0, 0, 4, 64);
    beamTex = new CanvasTexture(c);
  }
  const h = tall ? 7 : 3;
  const m = new Mesh(new CylinderGeometry(tall ? 0.42 : 0.3, tall ? 0.42 : 0.3, h, 14, 1, true),
    new MeshBasicMaterial({ map: beamTex, color: 0x4dff8a, transparent: true, opacity: tall ? 0.6 : 0.3, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }));
  m.position.y = h / 2;
  m.name = 'beacon';
  m.userData.peak = tall ? 0.6 : 0.3;
  return m;
}

/** An antiviral dose: a clinic's hard case, open, an injector pen in the foam. */
function antiviralMesh(): Mesh {
  const b = new MeshBuilder()
    .box(0, 0.08, 0, 0.62, 0.16, 0.42, 0xe8ece6, 0x20262a).box(0, 0.17, 0, 0.5, 0.03, 0.09, 0x4ad27a)
    .box(0.21, 0.17, 0, 0.08, 0.035, 0.1, 0xf2f2ee).box(0, 0.3, -0.22, 0.62, 0.3, 0.04, 0xe8ece6)
    .box(0, 0.32, -0.195, 0.2, 0.05, 0.01, 0x2f9a55).box(0, 0.32, -0.195, 0.05, 0.2, 0.01, 0x2f9a55);
  return new Mesh(b.build(), new MeshLambertMaterial({ vertexColors: true }));
}

let glintTex: CanvasTexture | null = null;
/** A four-point star with a soft core: the glint that says "this can be picked up". */
function glintTexture(): CanvasTexture {
  if (glintTex) return glintTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const core = x.createRadialGradient(32, 32, 0, 32, 32, 14);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = core;
  x.fillRect(0, 0, 64, 64);
  x.fillStyle = 'rgba(255,255,255,0.9)';
  for (const [w, h] of [[30, 2.2], [2.2, 30]] as const) {
    x.beginPath();
    x.ellipse(32, 32, w, h, 0, 0, Math.PI * 2);
    x.fill();
  }
  return (glintTex = new CanvasTexture(c));
}

/** The glint sprite, named so the view can pulse it. */
export function glint(height: number, color = 0xfff1c4): Sprite {
  const s = new Sprite(new SpriteMaterial({ map: glintTexture(), color, transparent: true, blending: AdditiveBlending, depthWrite: false }));
  s.position.y = height;
  s.scale.setScalar(0.9);
  s.name = 'glint';
  return s;
}

/** Pulse a glint: mostly a soft shimmer, with a sharp sparkle every couple of seconds. */
export function pulseGlint(s: Object3D, time: number, phase: number): void {
  const t = (time * 0.6 + phase) % 1;
  const flash = t < 0.12 ? Math.sin((t / 0.12) * Math.PI) : 0;
  s.scale.setScalar(0.55 + flash * 0.9);
  ((s as Sprite).material as SpriteMaterial).opacity = 0.35 + flash * 0.65;
  (s as Sprite).material.rotation = time * 0.4 + phase;
}

/** The story items you take at an objective (keys, keycard, map, supplies). Base at y = 0. */
/** The library of things a step can have you take (named by the task content). */
export type StoryItem =
  | 'key' | 'keycard' | 'map' | 'medkit' | 'fuel' | 'insulin' | 'fuse' | 'flare'
  | 'battery' | 'map-piece' | 'note' | 'antibiotics' | 'cutters' | 'water' | 'bait'
  /** The woods: a felling axe; a bundle of dry sticks tied with twine. */
  | 'axe' | 'kindling'
  /** The dust town: sticks of dynamite taped in a bundle, a fuse coiled on them. */
  | 'dynamite';

export function storyItem(kind: StoryItem): Group {
  const g = new Group();
  const b = new MeshBuilder();
  let glintH = 0.3;
  switch (kind) {
    case 'key': // a key ring: brass and steel keys and a red fob
      b.box(0, 0.02, 0, 0.16, 0.025, 0.16, 0x9a9da3);
      b.box(0.2, 0.02, 0.03, 0.26, 0.02, 0.05, 0xc9a64a).box(0.31, 0.02, 0.06, 0.04, 0.02, 0.05, 0xc9a64a);
      b.box(0.05, 0.02, -0.2, 0.05, 0.02, 0.24, 0xb8bcc2);
      b.box(-0.17, 0.03, -0.05, 0.2, 0.04, 0.12, 0xb02020, 0xc8302a);
      break;
    case 'keycard': // a security card on a lanyard
      b.box(0, 0.015, 0, 0.42, 0.012, 0.27, 0xe8e8e2, 0xeeeeea);
      b.floor(-0.2, -0.12, 0.2, -0.05, 0.022, 0x2f6ea8);
      b.floor(0.06, 0, 0.17, 0.09, 0.022, 0xd8b44a);
      b.box(-0.35, 0.01, 0.05, 0.3, 0.01, 0.035, 0x2f6ea8).box(-0.5, 0.01, 0.2, 0.035, 0.01, 0.32, 0x2f6ea8);
      break;
    case 'map': { // a city map, open on top of a crate (the crate is scenery and stays)
      const paper = new Mesh(new PlaneGeometry(0.8, 0.58).rotateX(-Math.PI / 2), new MeshLambertMaterial({ map: mapTexture() }));
      paper.position.set(0, 0.81, 0);
      paper.rotation.y = 0.25;
      g.add(paper);
      glintH = 1.05;
      break;
    }
    case 'medkit': // a first-aid bag with a carry strap
      b.box(0, 0.2, 0, 0.75, 0.4, 0.45, 0xb3201f, 0xc42a26);
      b.box(0, 0.405, 0, 0.36, 0.012, 0.1, 0xf2f2ee).box(0, 0.405, 0, 0.1, 0.012, 0.32, 0xf2f2ee);
      b.box(0, 0.46, 0, 0.32, 0.06, 0.05, 0x1d1d1f);
      glintH = 0.6;
      break;
    case 'insulin': // a cool box of insulin pens on the counter
      b.box(0, 0.12, 0, 0.42, 0.24, 0.28, 0xeef2f4, 0xf6f8fa).box(0, 0.245, 0, 0.3, 0.01, 0.16, 0x2f6ea8);
      for (const x of [-0.08, 0.08]) b.box(x, 0.27, 0.2, 0.05, 0.04, 0.2, 0xd8e4f0);
      glintH = 0.55;
      break;
    case 'fuse': // a ceramic cartridge fuse in an open tool tray
      b.box(0, 0.05, 0, 0.5, 0.1, 0.3, 0xb02a20, 0xc0342a);
      b.box(0, 0.14, 0, 0.22, 0.08, 0.08, 0xeae4d8).box(-0.13, 0.14, 0, 0.04, 0.09, 0.09, 0xb8bcc2).box(0.13, 0.14, 0, 0.04, 0.09, 0.09, 0xb8bcc2);
      glintH = 0.55;
      break;
    case 'flare': // a road flare lying on the tarmac, cap off
      b.box(0, 0.04, 0, 0.42, 0.07, 0.07, 0xc8281e, 0xd8382a).box(0.23, 0.04, 0, 0.05, 0.075, 0.075, 0x2a2b2e);
      glintH = 0.45;
      break;
    case 'battery': // a car battery, terminals up
      b.box(0, 0.18, 0, 0.5, 0.36, 0.3, 0x1f2124, 0x2a2c30).box(-0.15, 0.39, 0, 0.06, 0.05, 0.06, 0xc8282a).box(0.15, 0.39, 0, 0.06, 0.05, 0.06, 0x2a2b2e);
      b.box(0, 0.25, 0.152, 0.3, 0.1, 0.005, 0xd8b030);
      glintH = 0.7;
      break;
    case 'map-piece': // a torn corner of a transit map, blowing in the gutter
      b.box(0, 0.01, 0, 0.42, 0.012, 0.32, 0xe9e2cf).box(-0.05, 0.018, 0.02, 0.32, 0.006, 0.05, 0x2f9a4a).box(0.08, 0.018, -0.06, 0.05, 0.006, 0.22, 0xd8402e);
      glintH = 0.4;
      break;
    case 'note': // a folded note
      b.box(0, 0.01, 0, 0.22, 0.015, 0.16, 0xf0ead8).box(0, 0.02, 0, 0.14, 0.004, 0.02, 0x404040);
      glintH = 0.35;
      break;
    case 'antibiotics': // a white case with a green cross
      b.box(0, 0.16, 0, 0.6, 0.32, 0.36, 0xf0f0ea, 0xf6f6f0).box(0, 0.325, 0, 0.26, 0.01, 0.07, 0x2f9a4a).box(0, 0.325, 0, 0.07, 0.01, 0.24, 0x2f9a4a);
      glintH = 0.6;
      break;
    case 'cutters': // long-handled bolt cutters
      b.box(0, 0.04, 0, 0.9, 0.05, 0.06, 0xc8282a).box(0.04, 0.04, 0.12, 0.85, 0.05, 0.06, 0xc8282a).box(-0.5, 0.05, 0.06, 0.2, 0.07, 0.12, 0x8a8d92);
      glintH = 0.45;
      break;
    case 'water': // a five-litre water jug
      b.box(0, 0.22, 0, 0.32, 0.44, 0.22, 0x9cc8e8, 0xb0d8f4).box(0, 0.47, 0, 0.1, 0.06, 0.1, 0x2f6ea8);
      glintH = 0.75;
      break;
    case 'axe': // a felling axe lying on the ground: a long hickory handle, a grey head with a bright edge
      b.box(0, 0.05, 0, 1.0, 0.07, 0.07, 0x8a6a42, 0x9a7a4e);
      b.box(0.5, 0.06, 0.06, 0.1, 0.08, 0.3, 0x5a5e64, 0x6a6e74).box(0.5, 0.06, 0.22, 0.11, 0.07, 0.05, 0xc8ccd0);
      glintH = 0.4;
      break;
    case 'kindling': // dry sticks in a bundle, tied twice round
      for (let k = 0; k < 6; k++) b.box((k % 3 - 1) * 0.07, 0.06 + Math.floor(k / 3) * 0.08, 0, 0.06, 0.06, 0.8 - (k % 2) * 0.12, k % 2 ? 0x7a5e3a : 0x8a6a42);
      for (const z of [-0.2, 0.2]) b.box(0, 0.1, z, 0.26, 0.2, 0.03, 0xb8a070);
      glintH = 0.45;
      break;
    case 'dynamite': // red sticks taped three and three, a fuse curling off the end
      for (let k = 0; k < 6; k++) b.box((k % 3 - 1) * 0.1, 0.06 + Math.floor(k / 3) * 0.1, 0, 0.09, 0.09, 0.5, 0xb02a20, 0xc83a2a);
      for (const z of [-0.12, 0.12]) b.box(0, 0.11, z, 0.33, 0.22, 0.04, 0x8a8a80);
      b.box(0.05, 0.2, 0.32, 0.03, 0.03, 0.2, 0xd8c8a0);
      glintH = 0.5;
      break;
    case 'bait': // a cool box, lid ajar, blood on the side
      b.box(0, 0.18, 0, 0.6, 0.36, 0.38, 0xe8e8e2, 0xf0f0ea).box(0.1, 0.38, 0, 0.62, 0.04, 0.4, 0x3a6ad8).box(-0.31, 0.12, 0.05, 0.005, 0.14, 0.12, 0x6a0a0a);
      glintH = 0.6;
      break;
    case 'fuel': // jerrycans
      for (const [x, z] of [[0, 0], [0.62, 0.15]] as const) {
        b.box(x, 0.32, z, 0.46, 0.62, 0.22, 0xa52a1e, 0xb8352a); // body
        b.box(x - 0.05, 0.67, z, 0.26, 0.08, 0.06, 0x7d1f16); // handle
        b.box(x + 0.17, 0.68, z, 0.06, 0.1, 0.06, 0x2a2b2e); // spout cap
      }
      glintH = 0.95;
      break;
  }
  g.add(new Mesh(b.build(), new MeshLambertMaterial({ vertexColors: true, emissive: 0x0a0a0a })));
  g.add(glint(glintH));
  return g;
}

/** A lit flare: a red-hot tip, a red glow on the ground around it. */
export function burningFlare(): Group {
  const g = new Group();
  const stick = new Mesh(new MeshBuilder().box(0, 0.04, 0, 0.42, 0.07, 0.07, 0x5a1a14).build(), new MeshLambertMaterial({ vertexColors: true }));
  const tip = new Mesh(new BoxGeometry(0.1, 0.12, 0.12), new MeshBasicMaterial({ color: 0xffd0b0 }));
  tip.position.set(-0.23, 0.06, 0);
  const pool = new Mesh(new PlaneGeometry(7, 7).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ map: glowTexture(), color: 0xff3020, transparent: true, blending: AdditiveBlending, depthWrite: false }));
  pool.position.y = 0.07;
  pool.name = 'pool';
  const flame = glint(0.5, 0xff5030);
  flame.scale.setScalar(1.6);
  flame.name = 'flame';
  g.add(stick, tip, pool, flame);
  return g;
}

/** A molotov's fire: a pool of orange light on the ground and a ring of flame tongues (`r` its radius). The view
 * flickers it: children named 'pool' and 'flame'. */
export function fireMesh(r: number): Group {
  const g = new Group();
  const pool = new Mesh(new PlaneGeometry(r * 3, r * 3).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ map: glowTexture(), color: 0xff7a24, transparent: true, opacity: 1, blending: AdditiveBlending, depthWrite: false }));
  pool.position.y = 0.14;
  pool.renderOrder = 2;
  pool.name = 'pool';
  g.add(pool);
  const outer = new MeshBasicMaterial({ color: 0xff5a14, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false });
  const inner = new MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false });
  const cone = new ConeGeometry(0.32, 1, 6).translate(0, 0.5, 0);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + 0.3, d = k === 0 ? 0 : r * (k % 2 ? 0.45 : 0.75);
    const f = new Group();
    const o = new Mesh(cone, outer), i = new Mesh(cone, inner);
    i.scale.set(0.55, 0.7, 0.55);
    f.add(o, i);
    f.position.set(Math.cos(a) * d, 0, Math.sin(a) * d);
    f.name = 'flame';
    g.add(f);
  }
  return g;
}

let glowTex: CanvasTexture | null = null;
function glowTexture(): CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)');
  gr.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  glowTex = new CanvasTexture(c);
  glowTex.colorSpace = SRGBColorSpace;
  return glowTex;
}

/** A street barricade: a car on its side, doors and planks, an oil drum. Built along +x, base at 0. */
export function barricadeMesh(): Mesh {
  const b = new MeshBuilder()
    .box(-1.6, 0.9, 0, 3.0, 1.8, 1.3, 0x4a4f58, 0x3c4048) // a car on its side
    .box(-1.6, 0.9, 0.66, 2.2, 0.8, 0.02, 0x15181c)
    .box(0.9, 0.7, 0.1, 0.12, 1.4, 1.6, 0x6a5238).box(1.3, 0.75, -0.1, 0.12, 1.5, 1.5, 0x5e4a33) // doors stood up
    .box(0.6, 1.3, 0.2, 2.6, 0.14, 0.2, 0x7a6040).box(0.4, 0.5, 0.3, 2.8, 0.14, 0.2, 0x7a6040) // planks
    .box(2.4, 0.55, 0.2, 0.75, 1.1, 0.75, 0x2c4a6a, 0x34587a) // oil drum
    .box(3.3, 0.6, -0.2, 1.2, 1.2, 0.9, 0xd8dcd8, 0xe4e8e4); // a fridge
  return new Mesh(b.build(), weather(new MeshLambertMaterial({ vertexColors: true })));
}

/** What is left once you have pulled it apart: the same junk, flat and pushed aside. */
export function barricadeRubble(): Mesh {
  const b = new MeshBuilder()
    .box(-2.4, 0.65, 1.0, 3.0, 1.3, 1.8, 0x4a4f58, 0x3c4048)
    .box(0.9, 0.08, 1.4, 1.5, 0.16, 1.4, 0x6a5238).box(0.4, 0.07, -1.2, 2.6, 0.14, 0.2, 0x7a6040)
    .box(3.0, 0.38, 1.6, 1.1, 0.75, 0.75, 0x2c4a6a);
  return new Mesh(b.build(), weather(new MeshLambertMaterial({ vertexColors: true })));
}

let mapTex: CanvasTexture | null = null;
/** A paper street map: blocks, a park, the harbour, a red route, fold lines. */
function mapTexture(): CanvasTexture {
  if (mapTex) return mapTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 92;
  const x = c.getContext('2d')!;
  x.fillStyle = '#e9e1c8';
  x.fillRect(0, 0, 128, 92);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
    x.fillStyle = i === 2 && j === 1 ? '#9cc28a' : '#cfc6aa';
    x.fillRect(4 + i * 20, 4 + j * 18, 15, 13);
  }
  x.fillStyle = '#8fb4d0';
  x.fillRect(0, 76, 128, 16);
  x.strokeStyle = '#c0262b';
  x.lineWidth = 2.5;
  x.beginPath();
  x.moveTo(12, 70);
  x.lineTo(12, 37);
  x.lineTo(78, 37);
  x.lineTo(78, 18);
  x.lineTo(118, 18);
  x.stroke();
  x.strokeStyle = 'rgba(0,0,0,0.18)';
  x.lineWidth = 1;
  for (const fx of [43, 86]) { x.beginPath(); x.moveTo(fx, 0); x.lineTo(fx, 92); x.stroke(); }
  x.beginPath(); x.moveTo(0, 46); x.lineTo(128, 46); x.stroke();
  mapTex = new CanvasTexture(c);
  mapTex.colorSpace = SRGBColorSpace;
  return mapTex;
}

function textTexture(text: string, color: string, w = 256, h = 96, font = 'bold 64px system-ui, sans-serif', glow = true): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d')!;
  x.font = font;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  if (glow) { x.shadowColor = color; x.shadowBlur = 18; }
  x.fillStyle = color;
  x.fillText(text, w / 2, h / 2);
  return new CanvasTexture(c);
}

/**
 * A weapon store: a brick shop with barred, lit display windows full of guns, a glass door, an
 * awning and a neon WEAPONS sign. Built facing +z, centred on its footprint, base at y = 0.
 * Walls use `solid` (the city's material) so the player's x-ray silhouette works behind it.
 */
export function storefrontMesh(store: Store, solid: Material): Group {
  const f = store.front;
  const alongX = f.facing.y !== 0; // frontage runs along world x
  const W = alongX ? f.w : f.h, D = alongX ? f.h : f.w, H = 5;
  const zf = D / 2; // the facade plane
  const g = new Group();
  const walls = new MeshBuilder()
    .box(0, H / 2, 0, W, H, D, 0x4a352c, 0x2a2b2e) // brick
    .box(0, H + 0.15, 0, W + 0.2, 0.3, D + 0.2, 0x26272a) // parapet
    .box(0, 3.55, zf + 0.6, W - 0.3, 0.14, 1.2, 0x7a1c1c, 0x8c2422) // awning
    .box(0, 4.35, zf + 0.12, W - 1.2, 1.1, 0.2, 0x1b1c1f) // sign board
    .box(0, 0.08, zf + 0.7, 2.2, 0.03, 1.2, 0x3a2a22); // door mat
  for (const side of [-1, 1]) { // security bars over the windows
    for (let k = 0; k < 7; k++) walls.box(side * (1.45 + k * 0.42), 1.9, zf + 0.09, 0.05, 2.3, 0.05, 0x2a2b2e);
    walls.box(side * (1.45 + 1.26), 3.05, zf + 0.09, 2.7, 0.06, 0.05, 0x2a2b2e);
  }
  walls.box(-1.05, 1.6, zf + 0.05, 0.12, 3.2, 0.12, 0x2a2b2e).box(1.05, 1.6, zf + 0.05, 0.12, 3.2, 0.12, 0x2a2b2e); // door frame
  const yaw = Math.atan2(f.facing.x, f.facing.y);
  // a rooftop sign turned toward the (fixed-yaw) street camera, so every store reads from afar
  const roofYaw = Math.PI / 4 - yaw;
  for (const o of [-2.2, 2.2]) walls.box(o * Math.cos(roofYaw), H + 0.6, -o * Math.sin(roofYaw), 0.12, 1.2, 0.12, 0x2a2b2e); // its posts
  g.add(new Mesh(walls.build(), solid));
  // everything lit (the windows with the glass door between them, the front sign, the rooftop
  // sign) shares one texture atlas, so it is one draw: signs in the top band, windows below
  const windows = vBand(new PlaneGeometry(W - 1.2, 2.8), 0, ATLAS_SPLIT).translate(0, 1.75, zf + 0.03);
  const front = vBand(new PlaneGeometry(W - 1.4, 1.0), ATLAS_SPLIT, 1).translate(0, 4.35, zf + 0.23);
  const roof = vBand(new PlaneGeometry(6, 1.3), ATLAS_SPLIT, 1).rotateY(roofYaw).translate(0, H + 1.5, 0);
  g.add(new Mesh(mergeGeometries([windows, front, roof])!, new MeshBasicMaterial({ map: storeAtlas(store.name), transparent: true })));
  g.position.set(f.x + f.w / 2, 0.15, f.y + f.h / 2);
  g.rotation.y = yaw;
  return g;
}

const ATLAS_SPLIT = 176 / 272; // v below this is the window display, above it the sign

/** Squeeze a plane's v coordinates into [v0, v1] of the atlas. */
function vBand<T extends PlaneGeometry>(geo: T, v0: number, v1: number): T {
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, v0 + uv.getY(i) * (v1 - v0));
  return geo;
}

/** One texture for a store: the neon sign (top 96 px) over the window display (176 px). */
function storeAtlas(name: string): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 272;
  const x = c.getContext('2d')!;
  x.drawImage(signCanvas(name), 0, 0);
  x.drawImage(displayCanvas(), 0, 96);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** The display windows: a warm-lit pegboard of rifles, shotguns, pistols and price tags, with a
 * dark gap where the door goes. */
function displayCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 176;
  const x = c.getContext('2d')!;
  // the brick wall below the sills, then the lit windows
  x.fillStyle = '#3a2a22';
  x.fillRect(0, 0, 512, 176);
  const grd = x.createLinearGradient(0, 0, 0, 132);
  grd.addColorStop(0, '#ffe2a8');
  grd.addColorStop(1, '#c48a4a');
  x.fillStyle = grd;
  x.fillRect(8, 6, 192, 126);
  x.fillRect(312, 6, 192, 126);
  x.fillStyle = '#ffd9a0';
  x.fillRect(208, 6, 96, 154); // the glass door, lit from inside
  x.fillStyle = '#8a6a44';
  x.fillRect(252, 6, 8, 154); // its two leaves
  x.fillRect(270, 80, 14, 4); // handle
  const gun = (gx: number, gy: number, len: number, kind: number) => {
    x.fillStyle = '#2a211c';
    x.fillRect(gx, gy, len, 7); // barrel and body
    x.fillRect(gx + len * 0.55, gy + 7, 7, 14); // grip / magazine
    if (kind > 0) x.fillRect(gx - len * 0.28, gy + 2, len * 0.3, 11); // stock
    x.fillStyle = '#f4f0e6';
    x.fillRect(gx + len * 0.2, gy + 26, 18, 9); // price tag
  };
  for (const ox of [0, 304]) {
    for (let r = 0; r < 3; r++) for (let k = 0; k < 2; k++) gun(ox + 40 + k * 100, 18 + r * 46, r === 2 ? 34 : 64, r === 2 ? 0 : 1);
  }
  return c;
}

function signCanvas(name: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const x = c.getContext('2d')!;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.shadowColor = '#ff3b3b';
  x.shadowBlur = 16;
  x.fillStyle = '#ff4b3b';
  x.font = 'bold 50px system-ui, sans-serif';
  x.fillText('WEAPONS', 256, 38);
  x.shadowBlur = 0;
  x.fillStyle = '#ffd9a0';
  x.font = '20px system-ui, sans-serif';
  x.fillText(name.toUpperCase(), 256, 78);
  return c;
}

/** The evac point: a helipad ringed with sandbags and floodlights, and the helicopter overhead. */
/**
 * The way into the next district: a subway entrance. Stairs going down into the dark between
 * railings, a lit sign on a post, and a shutter that stays down until you have everything.
 */
export class SubwayExit {
  readonly group = new Group();
  private shutter: Mesh;
  private sign: MeshBasicMaterial;
  private glow: Mesh;

  constructor() {
    const b = new MeshBuilder();
    // the stairwell, drawn on the street: a black pit with steps catching less light the deeper they go
    b.box(0, 0.02, 0, 3.2, 0.04, 5, 0x050607);
    for (let k = 0; k < 7; k++) {
      const shade = new Color(0x4a4c50).multiplyScalar(1 - k * 0.13).getHex();
      b.box(0, 0.045, -2.1 + k * 0.5, 2.9, 0.01, 0.22, shade);
    }
    // railings on three sides (the open end, +z, is the way in... the stairs lead down toward -z)
    const rail = 0x2f5a3c;
    for (const x of [-1.7, 1.7]) {
      b.box(x, 0.55, 0, 0.12, 1.1, 5.2, 0x3a3c40, 0x44474c); // low wall
      b.box(x, 1.25, 0, 0.07, 0.07, 5.2, rail);
      for (const z of [-2.5, -0.8, 0.9, 2.5]) b.box(x, 1.0, z, 0.07, 0.5, 0.07, rail);
    }
    b.box(0, 0.55, -2.6, 3.5, 1.1, 0.12, 0x3a3c40, 0x44474c);
    b.box(0, 1.25, -2.6, 3.5, 0.07, 0.07, rail);
    // the sign post
    b.box(2.3, 1.6, 2.3, 0.14, 3.2, 0.14, 0x2a2c30);
    this.group.add(new Mesh(b.build(), weather(new MeshLambertMaterial({ vertexColors: true }))));
    this.sign = new MeshBasicMaterial({ map: textTexture('SUBWAY', '#e8f6ea', 256, 96, 'bold 52px system-ui, sans-serif', false), color: 0xff6a5a });
    const sign = new Mesh(new BoxGeometry(1.9, 0.6, 0.12), this.sign);
    sign.position.set(2.3, 3.35, 2.3);
    sign.rotation.y = Math.PI / 4; // faces the camera
    // the shutter, rolled down across the top of the stairs
    const sh = new MeshBuilder();
    for (let k = 0; k < 6; k++) sh.box(0, 0.12 + k * 0.17, 0, 3.2, 0.15, 0.06, k % 2 ? 0x6a6c70 : 0x5a5c60);
    this.shutter = new Mesh(sh.build(), weather(new MeshLambertMaterial({ vertexColors: true })));
    this.shutter.position.set(0, 0, 2.45);
    // light coming up out of the stairwell once it is open
    this.glow = new Mesh(
      new PlaneGeometry(2.8, 4.4).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: 0x7dffa8, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }),
    );
    this.glow.position.y = 0.06;
    this.group.add(sign, this.shutter, this.glow);
  }

  update(time: number, open: boolean): void {
    this.shutter.visible = !open;
    this.sign.color.setHex(open ? 0x7dffa8 : 0xff6a5a);
    (this.glow.material as MeshBasicMaterial).opacity = open ? 0.16 + Math.sin(time * 3) * 0.05 : 0;
  }
}

/**
 * The way out of the docks: a gate in the army's barricade across the road (concrete blocks,
 * sandbags, a chain-link gate that rolls aside once you have the map). You walk through toward -z.
 */
export class ArmyGate {
  readonly group = new Group();
  private leaves: Mesh[] = [];
  private sign: MeshBasicMaterial;
  private glow: Mesh;

  constructor() {
    const b = new MeshBuilder();
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 4; k++) b.box(sx * (2.9 + k * 1.75), 0.55, 0, 1.6, 1.1, 0.9, 0x8a877e, 0x9a978e); // concrete blocks
      for (let k = 0; k < 6; k++) b.box(sx * (2.6 + k * 1.1), 0.25 + (k % 2) * 0.05, -1.1, 1.0, 0.5, 0.6, 0x6e6046, 0x7d6e52); // sandbags behind
      b.box(sx * 2.2, 1.6, 0, 0.18, 3.2, 0.18, 0x2c2e31); // gate posts
      for (let k = 0; k < 3; k++) b.box(sx * (3.5 + k * 1.75), 1.45, 0, 1.7, 0.04, 0.04, 0x9aa0a6); // razor wire on top
    }
    b.box(0, 3.25, 0, 4.6, 0.25, 0.2, 0x2c2e31); // lintel
    b.box(-5.5, 3, 0.6, 0.18, 6, 0.18, 0x2c2e31); // floodlight mast
    b.box(-5.5, 6, 0.6, 1.2, 0.4, 0.4, 0x2c2e31);
    this.group.add(new Mesh(b.build(), weather(new MeshLambertMaterial({ vertexColors: true }))));
    for (const sx of [-1, 1]) { // the two halves of the gate: a frame with chain link
      const l = new MeshBuilder();
      l.box(0, 1.5, 0, 2.1, 0.08, 0.08, 0x3a3d40).box(0, 0.12, 0, 2.1, 0.08, 0.08, 0x3a3d40).box(sx * 1.0, 0.8, 0, 0.08, 1.5, 0.08, 0x3a3d40);
      for (let k = 0; k < 7; k++) l.box(-0.9 + k * 0.3, 0.8, 0, 0.025, 1.4, 0.025, 0x6a6f74);
      for (let k = 0; k < 4; k++) l.box(0, 0.35 + k * 0.33, 0, 2.0, 0.025, 0.025, 0x6a6f74);
      const leaf = new Mesh(l.build(), new MeshLambertMaterial({ vertexColors: true }));
      leaf.position.x = sx * 1.05;
      this.leaves.push(leaf);
      this.group.add(leaf);
    }
    this.sign = new MeshBasicMaterial({ map: textTexture('CHECKPOINT', '#e8f6ea', 256, 96, 'bold 40px system-ui, sans-serif', false), color: 0xff6a5a });
    const sign = new Mesh(new BoxGeometry(2.6, 0.6, 0.1), this.sign);
    sign.position.set(0, 2.85, 0.15);
    const lamp = new Mesh(new BoxGeometry(0.9, 0.3, 0.06), new MeshBasicMaterial({ color: 0xf4f7ff }));
    lamp.position.set(-5.5, 5.95, 0.84);
    // the floodlight's pool on the road in front of the gate
    this.glow = new Mesh(
      new PlaneGeometry(9, 7).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: 0xdfe8ff, transparent: true, opacity: 0.08, blending: AdditiveBlending, depthWrite: false }),
    );
    this.glow.position.set(0, 0.06, 2.5);
    this.group.add(sign, lamp, this.glow);
  }

  update(time: number, open: boolean): void {
    this.leaves.forEach((l, i) => { const to = (i ? 1 : -1) * (open ? 3.1 : 1.05); l.position.x += (to - l.position.x) * 0.06; });
    this.sign.color.setHex(open ? 0x7dffa8 : 0xff6a5a);
    (this.glow.material as MeshBasicMaterial).color.setHex(open ? 0x7dffa8 : 0xdfe8ff);
    (this.glow.material as MeshBasicMaterial).opacity = open ? 0.1 + Math.sin(time * 3) * 0.03 : 0.07;
  }
}

/**
 * A way down into the sewers: a manhole in the road, its lid lying beside it once you can go, roadworks barriers
 * round it and a lamp that goes from red to green. You walk to the middle and drop out of sight.
 */
export class ManholeExit {
  readonly group = new Group();
  private lid: Mesh;
  private lamp: MeshBasicMaterial;
  private glow: Mesh;

  constructor() {
    const b = new MeshBuilder();
    b.disc(0, 0, 1.05, 0.025, 0x2a2b2d, 14); // the iron rim
    b.disc(0, 0, 0.85, 0.03, 0x030304, 14); // the hole
    for (const [x, z, side] of [[-1.7, 0, true], [1.7, 0, true], [0, -1.8, false]] as const) { // red-and-white barriers on three sides
      const m = b.mark();
      for (let k = 0; k < 4; k++) b.box(x - 0.75 + k * 0.5, 0.75, z, 0.5, 0.22, 0.06, k % 2 ? 0xf2f2ee : 0xd8382c);
      b.box(x - 0.8, 0.45, z, 0.07, 0.9, 0.07, 0x2a2b2d).box(x + 0.8, 0.45, z, 0.07, 0.9, 0.07, 0x2a2b2d);
      if (side) b.turnY(m, x, z); // the side ones run front to back
    }
    b.box(1.9, 1.1, 1.4, 0.1, 2.2, 0.1, 0x2a2b2d); // the lamp post
    this.group.add(new Mesh(b.build(), weather(new MeshLambertMaterial({ vertexColors: true }))));
    const lid = new MeshBuilder();
    lid.disc(0, 0, 0.84, 0.06, 0x3c3e41, 14);
    for (let k = -2; k <= 2; k++) lid.box(k * 0.3, 0.075, 0, 0.08, 0.02, 1.2 - Math.abs(k) * 0.2, 0x2c2e31);
    this.lid = new Mesh(lid.build(), weather(new MeshLambertMaterial({ vertexColors: true })));
    this.lamp = new MeshBasicMaterial({ color: 0xff4a3a });
    const bulb = new Mesh(new BoxGeometry(0.3, 0.3, 0.3), this.lamp);
    bulb.position.set(1.9, 2.3, 1.4);
    this.glow = new Mesh(
      new PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: 0x7dffa8, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }),
    );
    this.glow.position.y = 0.07;
    this.group.add(this.lid, bulb, this.glow);
  }

  update(time: number, open: boolean): void {
    // shut, the lid sits in the rim; open, it has been dragged aside
    const to = open ? 1.55 : 0;
    this.lid.position.x += (to - this.lid.position.x) * 0.08;
    this.lid.rotation.z = open ? -0.04 : 0;
    this.lamp.color.setHex(open ? (Math.sin(time * 4) > 0 ? 0x7dffa8 : 0x2a6a40) : 0xff4a3a);
    (this.glow.material as MeshBasicMaterial).opacity = open ? 0.14 + Math.sin(time * 3) * 0.05 : 0;
  }
}

/**
 * A speedboat tied up at the end of a jetty, pointing out across the water (+z). Once you can go its lights come on;
 * at the end of the chapter you step down into it and it roars off.
 */
export class BoatExit {
  readonly group = new Group();
  /** The boat itself (it moves in the outro; the group stays where it was tied up). */
  readonly boat = new Group();
  private lights: MeshBasicMaterial;
  private wake: Mesh;

  constructor() {
    const b = new MeshBuilder();
    // hull: a long box with a pointed bow, white over a dark keel, a red stripe
    b.box(0, 0.35, -0.6, 2.2, 0.7, 4.6, 0xe8e6e0, 0xc9c5bb);
    b.box(0, 0.1, -0.6, 2.0, 0.25, 4.4, 0x1c2a3a);
    for (let k = 0; k < 4; k++) b.box(0, 0.35, 1.9 + k * 0.35, 2.0 - k * 0.5, 0.66 - k * 0.08, 0.36, 0xe8e6e0, 0xc9c5bb);
    b.box(0, 0.58, -0.6, 2.24, 0.08, 4.6, 0xb8302a);
    b.box(0, 0.74, -1.4, 1.8, 0.06, 2.6, 0x6a5a48); // deck boards
    b.box(0, 1.05, 0.5, 1.7, 0.6, 0.08, 0x9fc8e0); // windscreen
    b.box(0, 0.95, -0.1, 0.5, 0.4, 0.4, 0x2a2c30); // the wheel's console
    b.box(0, 0.75, -3.1, 0.55, 1.0, 0.5, 0x1b1d20); // the outboard
    b.box(0, 0.25, -3.25, 0.18, 0.8, 0.2, 0x2a2c30);
    this.boat.add(new Mesh(b.build(), weather(new MeshLambertMaterial({ vertexColors: true }))));
    this.lights = new MeshBasicMaterial({ color: 0x331010 });
    for (const x of [-0.95, 0.95]) {
      const l = new Mesh(new BoxGeometry(0.16, 0.12, 0.16), this.lights);
      l.position.set(x, 0.7, 2.6);
      this.boat.add(l);
    }
    // the rope to the jetty and a bollard
    const r = new MeshBuilder();
    r.box(-1.9, 0.45, 0.5, 0.35, 0.5, 0.35, 0x2a2c30).box(-1.45, 0.6, 0.5, 1.0, 0.04, 0.04, 0xb8a57a);
    this.group.add(new Mesh(r.build(), new MeshLambertMaterial({ vertexColors: true })));
    this.wake = new Mesh(
      new PlaneGeometry(2.4, 7).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: 0xdff2ff, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }),
    );
    this.wake.position.set(0, 0.05, -6);
    this.boat.add(this.wake);
    this.group.add(this.boat);
  }

  /** Back at its mooring (a new chapter). */
  reset(): void { this.boat.position.set(0, 0, 0); this.boat.rotation.set(0, 0, 0); (this.wake.material as MeshBasicMaterial).opacity = 0; }

  update(time: number, open: boolean): void {
    this.boat.position.y = Math.sin(time * 1.6) * 0.06; // riding the swell
    this.boat.rotation.z = Math.sin(time * 1.1) * 0.025;
    this.lights.color.setHex(open ? (Math.sin(time * 5) > 0 ? 0x7dffa8 : 0x3ddc84) : 0x331010);
  }

  /** The outro: `k` 0..1 of the run out across the water. */
  away(k: number): void {
    const e = k * k;
    this.boat.position.z = e * 60;
    this.boat.rotation.x = -Math.min(0.12, k * 0.5); // bow up as it gets going
    (this.wake.material as MeshBasicMaterial).opacity = Math.min(0.5, k * 2);
  }
}

/** Which way the helicopter faces on its pad. */
const EVAC_YAW = 0.6;

export class Evac {
  readonly group = new Group();
  private heli = new Group();
  private rotor: Mesh;
  private tail: Mesh;
  private beam: Mesh;

  constructor() {
    const pad = new MeshBuilder().prism(0, 0.08, 0, 4.2, 0.16, 16, 0x3a3c40, 0x4a4c50);
    for (let k = 0; k < 10; k++) {
      if (k === 2 || k === 7) continue; // ways in
      const a = (k / 10) * Math.PI * 2;
      pad.box(Math.cos(a) * 5.4, 0.4, Math.sin(a) * 5.4, 1.6, 0.8, 0.7, 0x5b5340, 0x6a6150);
    }
    for (const [x, z] of [[-5.8, -5.8], [5.8, 5.8]]) pad.box(x!, 3, z!, 0.25, 6, 0.25, 0x2c2e31);
    this.group.add(new Mesh(pad.build(), new MeshLambertMaterial({ vertexColors: true })));
    const h = new Mesh(new PlaneGeometry(4.4, 4.4).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: textTexture('H', '#e8e2d0', 128, 128, 'bold 110px system-ui, sans-serif', false), transparent: true }));
    h.position.y = 0.18;
    this.group.add(h);
    const lamps = new MeshBuilder();
    for (const [x, z] of [[-5.8, -5.8], [5.8, 5.8]]) lamps.box(x!, 6.1, z!, 0.7, 0.45, 0.7, 0xf4f7ff);
    this.group.add(new Mesh(lamps.build(), new MeshBasicMaterial({ vertexColors: true })));
    const flood = new PointLight(0xdfe8ff, 40, 18, 1.4); // the pad's floodlights, so the scene there reads
    flood.position.set(0, 6, 0);
    this.group.add(flood);

    // the helicopter (nose along +x), sitting on the pad with its rotors turning
    const body = new Mesh(modelGeometry('heli'), new MeshLambertMaterial({ vertexColors: true }));
    const lit = new Mesh(modelLights('heli'), new MeshBasicMaterial({ vertexColors: true }));
    lit.name = 'blink';
    this.heli.add(body, lit);
    this.rotor = new Mesh(new BoxGeometry(11, 0.06, 0.4), new MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.55 }));
    this.rotor.position.set(-1.2, 3.55, 0);
    const rotor2 = this.rotor.clone();
    rotor2.rotation.y = Math.PI / 2;
    rotor2.position.set(0, 0, 0);
    this.rotor.add(rotor2);
    this.tail = new Mesh(new BoxGeometry(0.1, 1.6, 0.2), new MeshBasicMaterial({ color: 0x111111 }));
    this.tail.position.set(-8.0, 3.1, 0.4);
    // searchlight: an additive cone down from the nose, once it is up
    this.beam = new Mesh(
      new ConeGeometry(4.5, 12, 20, 1, true).translate(0, -6, 0),
      new MeshBasicMaterial({ color: 0xdfe8ff, transparent: true, opacity: 0.08, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }),
    );
    this.beam.position.set(2.5, 0.4, 0);
    this.heli.add(this.rotor, this.tail, this.beam);
    this.heli.rotation.y = EVAC_YAW;
    this.group.add(this.heli);
  }

  /** A point given in the helicopter's own frame (nose +x, door side +z), in the pad's frame. */
  local(x: number, z: number): Vector3 {
    const c = Math.cos(EVAC_YAW), s = Math.sin(EVAC_YAW);
    return new Vector3(x * c + z * s, 0, -x * s + z * c);
  }

  /** `lift`: seconds since it took off (null while it waits on the pad). */
  update(dt: number, time: number, lift: number | null): void {
    this.rotor.rotation.y += dt * (lift === null ? 16 : 24);
    this.tail.rotation.z += dt * 30;
    const k = lift ?? 0;
    this.heli.position.y = 0.12 + k * k * 1.8;
    const fwd = k * k * 1.4;
    this.heli.position.x = Math.cos(EVAC_YAW) * fwd;
    this.heli.position.z = -Math.sin(EVAC_YAW) * fwd;
    this.heli.rotation.z = -Math.min(0.22, k * 0.12); // nose down as it pulls away
    (this.heli.getObjectByName('blink') as Mesh).visible = Math.sin(time * 6) > 0.4;
    this.beam.visible = k > 1.2;
  }

  reset(): void {}
}

/** Short-lived combat effects from pools: tracers, muzzle flashes, blood and sparks. */
/** The most fire particles alive at once. */
const FLAMES = 120;

export class Effects {
  private tracers: InstancedMesh;
  private tracerLife: number[] = [];
  private flash: PointLight;
  private flashLife = 0;
  private particles: InstancedMesh;
  private parts: Array<{ p: Vector3; v: Vector3; life: number; color: number }> = [];
  private tmp = new Object3D();
  private nextTracer = 0;
  private col = new Color();
  /** Swing trails: a flat crescent swept over the arc, drawn on as the swing goes round, then fading. */
  private slashes: Array<{ mesh: Mesh; t: number; sweep: number; life: number; segs: number }> = [];
  /** Fire: the flamethrower's jets and the embers off whatever is burning. Its own pool, so a long burst never takes the blood's. */
  private flames: InstancedMesh;
  private fl: Array<{ p: Vector3; v: Vector3; life: number; max: number; size: number }> = [];
  private scene: Scene;

  constructor(scene: Scene) {
    this.scene = scene;
    this.tracers = new InstancedMesh(
      new BoxGeometry(1, 0.05, 0.05).translate(0.5, 0, 0),
      new MeshBasicMaterial({ color: 0xffe6a0, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false }),
      12,
    );
    this.tracers.frustumCulled = false;
    this.tracers.count = 12;
    for (let i = 0; i < 12; i++) { this.tracerLife.push(0); this.hide(this.tracers, i); }
    this.particles = new InstancedMesh(new BoxGeometry(0.14, 0.14, 0.14), new MeshBasicMaterial(), 48);
    this.particles.frustumCulled = false;
    this.particles.count = 0;
    this.flames = new InstancedMesh(new BoxGeometry(0.3, 0.3, 0.3), new MeshBasicMaterial({ transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false }), FLAMES);
    this.flames.frustumCulled = false;
    this.flames.count = 0;
    this.flash = new PointLight(0xffc870, 0, 10, 1.5);
    scene.add(this.tracers, this.particles, this.flames, this.flash);
  }

  private hide(m: InstancedMesh, i: number): void {
    this.tmp.scale.set(0, 0, 0);
    this.tmp.updateMatrix();
    m.setMatrixAt(i, this.tmp.matrix);
  }

  /** A grenade going off: a big flash, fire and smoke thrown out. */
  blast(at: Vector3): void {
    this.flash.position.copy(at).setY(1.5);
    this.flash.distance = 24;
    this.flash.intensity = 260;
    this.flashLife = 0.22;
    this.burst(at.clone().setY(0.6), 0xffb040, 16, 9);
    this.burst(at.clone().setY(0.4), 0x3a3632, 14, 6);
  }

  shot(from: Vector3, to: Vector3): void {
    this.flash.distance = 10;
    const i = this.nextTracer++ % 12;
    const d = to.clone().sub(from);
    this.tmp.position.copy(from);
    this.tmp.scale.set(d.length(), 1, 1);
    this.tmp.rotation.set(0, Math.atan2(-d.z, d.x), Math.atan2(d.y, Math.hypot(d.x, d.z)));
    this.tmp.updateMatrix();
    this.tracers.setMatrixAt(i, this.tmp.matrix);
    this.tracers.instanceMatrix.needsUpdate = true;
    this.tracerLife[i] = 0.06;
    this.flash.position.copy(from);
    this.flash.intensity = 30;
    this.flashLife = 0.05;
  }

  /**
   * A melee swing's trail: a crescent at hand height around `at`, over `arc` either side of `heading`, out to `range`,
   * swept from one side to the other (`dir` 1 or -1: forehand or backhand) over `sweep` seconds, then gone. A heavy
   * weapon leaves a wider, slower one.
   */
  slash(at: Vector3, heading: number, arc: number, range: number, dir: 1 | -1, sweep: number, color = 0xf4ecd8, heavy = false): void {
    const segs = 14, inner = range * (heavy ? 0.42 : 0.55), outer = range * 0.98, y = heavy ? 1.0 : 1.15;
    const pos: number[] = [], alpha: number[] = [], idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const f = i / segs, a = heading + dir * (f - 0.5) * arc; // world: x = cos, z = sin (the game's y is the scene's z)
      const w = Math.sin(f * Math.PI) * (heavy ? 1 : 0.85); // thick in the middle, thin at both ends
      const r0 = outer - (outer - inner) * w;
      pos.push(at.x + Math.cos(a) * r0, y - 0.1 * (1 - f), at.z + Math.sin(a) * r0, at.x + Math.cos(a) * outer, y + 0.05 * f, at.z + Math.sin(a) * outer);
      alpha.push(f, f);
      if (i < segs) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.setDrawRange(0, 0);
    const mesh = new Mesh(g, new MeshBasicMaterial({ color, transparent: true, opacity: heavy ? 0.42 : 0.32, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    this.scene.add(mesh);
    if (this.slashes.length > 4) this.dropSlash(0);
    this.slashes.push({ mesh, t: 0, sweep, life: sweep + 0.16, segs });
  }
  private dropSlash(i: number): void {
    const x = this.slashes[i]!;
    this.scene.remove(x.mesh);
    x.mesh.geometry.dispose();
    (x.mesh.material as Material).dispose();
    this.slashes.splice(i, 1);
  }

  /** A flamethrower's jet from `from` along (dirX, dirZ): tongues of fire that spread, slow and rise as they go. */
  flame(from: Vector3, dirX: number, dirZ: number, range: number): void {
    for (let k = 0; k < 7; k++) {
      if (this.fl.length >= FLAMES) this.fl.shift();
      const sp = (range / 0.34) * (0.6 + Math.random() * 0.5), side = (Math.random() - 0.5) * 0.5, max = 0.26 + Math.random() * 0.14;
      this.fl.push({ p: from.clone(), v: new Vector3((dirX - dirZ * side) * sp, (Math.random() - 0.3) * 1.5, (dirZ + dirX * side) * sp), life: max, max, size: 0.6 + Math.random() * 0.6 });
    }
    this.flash.position.copy(from);
    this.flash.color.setHex(0xff8a30);
    this.flash.distance = 12;
    this.flash.intensity = 40;
    this.flashLife = 0.12;
  }

  /** Embers and a lick of flame off something burning. */
  burn(at: Vector3): void {
    if (this.fl.length >= FLAMES) this.fl.shift();
    const max = 0.3 + Math.random() * 0.25;
    this.fl.push({ p: at.clone(), v: new Vector3((Math.random() - 0.5) * 0.8, 1.5 + Math.random() * 1.5, (Math.random() - 0.5) * 0.8), life: max, max, size: 0.35 + Math.random() * 0.4 });
  }

  /** Blood thrown one way (where a blow drove it), with a few drops falling short. */
  spray(at: Vector3, dirX: number, dirZ: number, color: number, count: number, speed: number): void {
    for (let k = 0; k < count; k++) {
      if (this.parts.length >= 48) this.parts.shift();
      const sp = speed * (0.45 + Math.random() * 0.75), side = (Math.random() - 0.5) * 0.9;
      this.parts.push({
        p: at.clone(),
        v: new Vector3((dirX - dirZ * side) * sp, (0.2 + Math.random() * 0.6) * speed * 0.6, (dirZ + dirX * side) * sp),
        life: 0.3 + Math.random() * 0.35,
        color,
      });
    }
  }

  burst(at: Vector3, color: number, count: number, speed: number): void {
    for (let k = 0; k < count; k++) {
      if (this.parts.length >= 48) this.parts.shift();
      this.parts.push({
        p: at.clone(),
        v: new Vector3((Math.random() - 0.5) * speed, Math.random() * speed * 0.8, (Math.random() - 0.5) * speed),
        life: 0.35 + Math.random() * 0.3,
        color,
      });
    }
  }

  update(dt: number): void {
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const x = this.slashes[i]!;
      x.t += dt;
      if (x.t >= x.life) { this.dropSlash(i); continue; }
      const drawn = Math.min(1, x.t / x.sweep); // drawn on round the arc, then it fades
      x.mesh.geometry.setDrawRange(0, Math.ceil(drawn * x.segs) * 6);
      if (x.t > x.sweep) (x.mesh.material as MeshBasicMaterial).opacity *= Math.max(0, 1 - dt * 9);
    }
    for (let i = 0; i < 12; i++) {
      if (this.tracerLife[i]! <= 0) continue;
      this.tracerLife[i]! -= dt;
      if (this.tracerLife[i]! <= 0) { this.hide(this.tracers, i); this.tracers.instanceMatrix.needsUpdate = true; }
    }
    this.tracers.visible = this.tracerLife.some((l) => l > 0); // nothing flying: no draw
    if (this.flashLife > 0) { this.flashLife -= dt; if (this.flashLife <= 0) { this.flash.intensity = 0; this.flash.color.setHex(0xffc870); } }
    this.fl = this.fl.filter((q) => (q.life -= dt) > 0);
    this.fl.forEach((q, i) => {
      const age = 1 - q.life / q.max; // 0 new, 1 gone
      q.v.multiplyScalar(Math.max(0, 1 - 3 * dt)); // the jet slows in the air
      q.v.y += 5 * dt; // and the fire climbs
      q.p.addScaledVector(q.v, dt);
      this.tmp.position.copy(q.p);
      this.tmp.rotation.set(age * 3, age * 5, 0);
      this.tmp.scale.setScalar(q.size * (0.4 + age * 1.4) * Math.min(1, (1 - age) * 3));
      this.tmp.updateMatrix();
      this.flames.setMatrixAt(i, this.tmp.matrix);
      this.flames.setColorAt(i, this.col.setHex(age < 0.25 ? 0xfff0a0 : age < 0.55 ? 0xff9a30 : age < 0.8 ? 0xd8461a : 0x5a1a0a));
    });
    this.flames.count = this.fl.length;
    this.flames.visible = this.fl.length > 0;
    if (this.fl.length) { this.flames.instanceMatrix.needsUpdate = true; if (this.flames.instanceColor) this.flames.instanceColor.needsUpdate = true; }
    this.parts = this.parts.filter((q) => (q.life -= dt) > 0);
    this.parts.forEach((q, i) => {
      q.v.y -= 14 * dt;
      q.p.addScaledVector(q.v, dt);
      if (q.p.y < 0.05) { q.p.y = 0.05; q.v.set(0, 0, 0); }
      this.tmp.position.copy(q.p);
      this.tmp.rotation.set(0, 0, 0);
      this.tmp.scale.setScalar(Math.min(1, q.life * 3));
      this.tmp.updateMatrix();
      this.particles.setMatrixAt(i, this.tmp.matrix);
      this.particles.setColorAt(i, this.col.setHex(q.color));
    });
    this.particles.count = this.parts.length;
    this.particles.visible = this.parts.length > 0;
    this.particles.instanceMatrix.needsUpdate = true;
    if (this.particles.instanceColor) this.particles.instanceColor.needsUpdate = true;
  }
}
