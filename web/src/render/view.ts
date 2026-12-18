import {
  AdditiveBlending, BoxGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, Fog, Group, HemisphereLight, InstancedMesh,
  Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D, PerspectiveCamera, PlaneGeometry, PointLight, RingGeometry, Scene, SpotLight,
  Matrix4, Vector3, WebGLRenderer, type Material,
} from 'three';
import { Actor, loadSkin, type CharacterAssets, type ClipName, type SkinName } from './characters';
import { Crowd, MUT, type CrowdClip } from './crowd';
import { buildCity, type CityMeshes, type LightSource } from './city';
import { MeshBuilder } from './mesh';
import { doseBeacon, ArmyGate, bandageMesh, bandolierMesh, satchelMesh, barricadeMesh, barricadeRubble, bottleMesh, burningFlare, Effects, fireMesh, Evac, gearMesh, glint, SubwayExit, type StoryItem, pickupMesh, pulseGlint, storefrontMesh, storyItem, vehicleMesh, weaponMesh, wreckVehicle, BoatExit, ManholeExit } from './props';
import { currentTask, escortGroup, finalChapter, gunStats, heightOf, infection, isGun, isRevealed, lightOn, onBody, playerSpeed, playerVehicle, requiredDone, type GameState } from '../../../core/state';
import { ATTACK_WINDUP, GUNS, FIRE_LURE, FIRE_RADIUS, GRENADE_RADIUS, ZOMBIE_CLIMB_SECONDS, COUGH_NOISE, LASH_REACH, MELEE, PLAYER_HEALTH, SAFEHOUSE_RADIUS, SCREAM_WINDUP, TASK_RADIUS } from '../../../core/config';
import { plagueDressing, Spores, Tentacles, Waves } from './plague';
import type { GameEvent, Interior, Task, TaskId, Vec2, WeaponKind, Zombie } from '../../../core/types';
import { type ExitKind, chapterInfo, FIRST_CITY, stepDef } from '../../../core/content';

const params = new URLSearchParams(location.search);
const DOOR_LEAF = new BoxGeometry(1, 1.95, 0.06);
const DOOR_MAT = new MeshLambertMaterial({ color: 0x2a1d14 });
const DOOR_OUT = 0.5; // seconds to walk back out of a house you searched
/** How close (units) one of the infected must be to show through a building. */
const XRAY_NEAR = 8;
const VIEW_SPAN = Number(params.get('zoom')) || 24; // world units visible across the narrower screen axis
const FOV = 32;
const ELEVATION = (52 * Math.PI) / 180; // camera pitch: steeper than isometric so streets read
const YAW = Math.PI / 4; // fixed yaw (matches the control mapping)
const POOL_LIGHTS = Math.max(0, Math.min(6, Number(params.get('lights') ?? 3))); // real lights at nearby lamps/fires
/** Steps you stand up to work, the thing at chest height: a counter, a desk, a door, a panel, a wheel, a gate, a phone, a talk. The rest is low down, and you kneel to it. */
const STAND_SCENES = ['coastguard-lamp', 'farm-cellar', 'army-medic', 'sign-panel', 'bird-scarer', 'customs-cage', 'trawler-deck', 'mission-door', 'crane-cab', 'ship-horn', 'subway-board', 'stuck-ambulance', 'mercy-doors', 'el-substation', 'bank-alarm', 'cure-vault', 'pad-tent', 'pad-lights', 'containment-siren', 'drain-grille', 'clubhouse-door', 'club-generator', 'alarm-box', 'marina-pump', 'club-door', 'boat-winch', 'start-cannon', 'signal-levers', 'staging-tent', 'tank-valve', 'loco-horn', 'armoury-cage', 'command-post', 'boom-gate', 'car-alarm', 'cold-room', 'decon-tent', 'floodlight-gen', 'speaker-truck', 'field-radio', 'aid-post', 'gas-wheel', 'siren-pole', 'pump-board', 'bell-rope', 'relief-tent', 'lock-wheel', 'motel-office', 'landing-mark', 'fuel-bowser', 'diner-door', 'strip-radio', 'wellhead-valve', 'trailer-door', 'flare-igniter', 'pump-panel', 'jail-cell', 'windpump-brake', 'rail-signal', 'powder-shed', 'pharmacy', 'butcher', 'radio-shop', 'office-desk', 'map-crate', 'security-door', 'mother', 'shelter-door', 'church',
  'fuse-box', 'gas-valve', 'gate', 'chained-gate', 'barricade', 'phone-booth', 'survivor-talk', 'loading-dock',
  'fallen-tree', 'ranger-door', 'ranger-radio', 'logging-truck', 'signal-fire'];
const FOG = 0x0a0e16; // a dark night blue, not black: the far streets fade into it
// Real darkness: the sky and the moon give you shapes, not detail. What you see clearly is what your light touches.
const SKY = 2.1, MOON = 1.25;
const SICK_FOG = 0x1a2309, SICK_SKY = 0x5c6a30; // the air where the district has fallen, and in your own eyes late on

/** Where in the getting-up clip a crawler lives: flat on the ground, dragging itself, and reaching for your leg. */
const CRAWL = { down: 0.02, drag: [0.02, 0.26], lunge: [0.1, 0.42] } as const;

type Growth = 'neck' | 'back' | 'arm';
/**
 * How one of the plain infected (walkers, runners) looks, fixed by its id: about a third are whole; the rest are
 * missing half the face, or the head (and something feels about from the neck), or an arm; some have things growing out
 * of the back, or a tentacle where an arm was. The same mesh as the rest: the shader pulls in what is lost.
 */
function zombieShape(id: number): { mut: number; grow?: Growth } {
  const v = Math.imul(id, 2654435761) >>> 28; // 0..15, spread so neighbours differ
  switch (v) {
    case 0: case 1: return { mut: MUT.head, grow: 'neck' };
    case 2: case 3: case 4: return { mut: MUT.face };
    case 5: return { mut: MUT.face + MUT.leftArm };
    case 6: case 7: return { mut: 0, grow: 'back' };
    case 8: return { mut: MUT.face, grow: 'back' };
    case 9: return { mut: MUT.rightArm, grow: 'arm' };
    case 10: return { mut: MUT.leftArm };
    case 11: return { mut: MUT.rightArm };
    default: return { mut: 0 };
  }
}

/** Soft dark blob for contact shadows (generated). */
function blobTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(0,0,0,0.75)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 32, 32);
  return new CanvasTexture(c);
}

export class GameView {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 1, 4, 600) /* near 4: the ground marks 0.012 over it must not fight in a phone's shallow depth buffer */;
  private city: CityMeshes | null = null;
  private lightSources: LightSource[] = [];
  private player: Actor;
  private gun: Mesh | null = null;
  private gunKind: WeaponKind | null = null;
  /** Every zombie and body in view, in two draw calls. */
  private crowd: Crowd;
  /** How many are drawn (set by the quality level): the nearest zombies, the nearest bodies. */
  limits = { zombies: 70, bodies: 40 };
  /** People at the steps: `alive` ones move (the fallen do not); `leaves` ones are gone once it is done. */
  /** The guided first night's mark: where its lesson wants you (a white ring and light), or the one to fight (red). */
  coachMark: { pos: Vec2; foe: boolean } | null = null;
  /** For each step, the thing you work on (you turn to face it) and whether you kneel to it. */
  private jobs = new Map<TaskId, { x: number; y: number; kneel: boolean }>();
  private extras: Array<{ actor: Actor; task: TaskId; alive: boolean; leaves: boolean; door?: Vector3 }> = [];
  /** People walking in through a door (handed over), then gone. */
  private walkers: Array<{ actor: Actor; to: Vector3 }> = [];
  /** Objective props that change with the task: items you take vanish, the gate swings open. */
  /** Things at each step. `scenery` stays whether or not the step is up yet; `part` is a fuse to find; `burning`
   * is the lit flare (only while it burns). */
  private taskItems: Array<{ group: Group; task: TaskId; whenDone: boolean; scenery?: boolean; always?: boolean; part?: number; burning?: boolean }> = [];
  /** The people following you to safety (one, or a group). */
  private escorts: Actor[] = [];
  private noraKey = '';
  /** Searchable house doors (a glint until searched). */
  private houseGlints = new Map<number, Object3D>();
  /** Rooms: the arsenals left where players turned. */
  private dropMeshes = new Map<number, Object3D>();
  /** The searchable houses' front doors: a leaf on its hinge that swings open, and the dark doorway behind it. */
  private houseDoors = new Map<number, { hinge: Object3D; hole: Mesh<BoxGeometry, MeshBasicMaterial> }>();
  /** Going into a house to search it, or coming back out (`out` counts down the walk out; -1 while inside). */
  private entry: { id: number; out: number } | null = null;
  /** Survivors: their character, the glint over them, and the bag they want back. */
  private survivors = new Map<number, { actor: Actor; glint: Object3D; bag: Group }>();
  /** A car alarm: hazard lights blinking on the parked car. */
  private alarmLights = new Map<number, Mesh>();
  private bottle: Mesh = (() => { // the bottle in flight: oversized and catching the light, so you can follow it
    const m = bottleMesh();
    m.scale.setScalar(2.2);
    (m.material as MeshLambertMaterial).emissive.setHex(0x3a6a48);
    return m;
  })();
  /** Molotov fires burning, one group each (kept and reused). */
  private fireGroups: Group[] = [];
  private fireLights: LightSource[] = [];
  private level = new Group(); // everything rebuilt per night
  /** Walk-in buildings: walls (built a unit tall, scaled to height) and roof, cut away to knee height while you are inside. */
  private walkIns: Array<{ it: Interior; walls: Mesh; roof: Mesh; h: number }> = [];
  private vehicles = new Map<number, { group: Group; wrecked: boolean }>();
  private pickups = new Map<number, Group>();
  /** supply boxes: the open-topped box, its lid (strapped on, propped open or off and leaning on the side), what is still
   * in a half-emptied one, and the lamp: amber on a closed one, a white glint over what was left in a half-open one */
  private crates: { body: InstancedMesh; lid: InstancedMesh; goods: InstancedMesh; lamp: InstancedMesh } | null = null;
  private crateM = { a: new Matrix4(), b: new Matrix4() };
  private evac = new Evac();
  private exitDoor = new SubwayExit();
  private gate = new ArmyGate();
  private manhole = new ManholeExit();
  private boat = new BoatExit();
  private hemi = new HemisphereLight(0x5a6c94, 0x262018, SKY);
  private moon = new DirectionalLight(0xa8bcff, MOON);
  private haze = 1;
  private baseFog = new Color(FOG);
  private baseSky = new Color(0x5a6c94);
  private sickFog = new Color(SICK_FOG);
  private sickSky = new Color(SICK_SKY);
  /** How sick the air looks, 0..1 (a fallen block, or the infection in your own eyes), eased. */
  private sick = 0;
  /** How open your eyes are to the dark, 0..1 (rises with the light off), eased. */
  private night = 0;
  private spores = new Spores();
  private waves = new Waves();
  private tentacles = new Tentacles(160); // the lashers' knots, and what grows out of the rest
  private playerMat: MeshLambertMaterial | null;
  private coughT = 0;
  private filter = '';
  private quality = 0;
  /** People left behind, where you left them. */
  private left = new Map<string, Actor>();
  /** Your last self, if it is in this district. */
  private husk: Actor | null = null;
  /** The ghost being raced: a pale, see-through figure on someone's route (made the first time one runs). */
  private ghost: { actor: Actor; mat: MeshLambertMaterial | null; last: Vec2 | null; speed: number; heading: number } | null = null;
  /** Soldiers waiting by the helicopter: two keep watch, one checks you over before you board. */
  private soldiers: Actor[] = [];
  /** The end of a chapter, played out: walking down into the subway, or boarding the helicopter. */
  private outro: { kind: 'stairs' | 'heli'; t: number; from: Vector3 } | null = null;
  /** How this chapter is left: down into the subway, through the army gate, or the helicopter. */
  private exitKind: ExitKind = 'subway';
  private wornGear = { vest: false, helmet: false };
  /** What the night's loadout brought that shows on the body all night (the ammo belt). Set when a night starts. */
  private kit: readonly string[] = [];
  /** How far up the camera has followed you (a roof, a ladder). */
  private lift = 0;
  private carryKey = '';
  /** A short move the body makes for something done in passing: down to scoop up a pickup, an arm out to hand something over. */
  private gesture: { clip: ClipName; at: number; rate: number; until: number; fresh: boolean } | null = null;
  /** When each zombie's last bite landed (for its snap). */
  private bites = new Map<number, number>();
  /** The ones that come to feed when you are caught (nearest first), and which way you faced as you fell. */
  private feeders: number[] = [];
  private deathFacing = 0;
  private effects: Effects;
  private rings: InstancedMesh;
  private beams: InstancedMesh;
  private shadows: InstancedMesh;
  private flashlight: SpotLight;
  private pool: PointLight[] = [];
  private fill = new PointLight(0x9fb6ff, 9, 9, 1.5);
  private focus = new Vector3();
  private target = new Vector3();
  private tmp = new Object3D();
  private colorTmp = new Color();
  private seed = -1;
  private distance = 40;
  private zoom = 1;
  private shakeAmt = 0;
  private time = 0;
  private wasCaught = false;
  /** Who you are drawn as, and whether (a room, turned) you are drawn as one of them instead. */
  private heroSkin: SkinName = 'humanMaleA';
  private zombified = false;
  private lungeAt = -9;
  private lungeFresh = false;
  /** The last moments of a lost night: you go down, the colour leaves you, and you get up as one of them. */
  private turn: { t: number } | null = null;
  /** You fall, the body fits on the ground while they feed, and it lies still: the turning itself is shown after, on film. */
  private static readonly TURN = { fall: 1.1, fit: 1.6, still: 0.6 };
  private lastShot = -10;
  private lastSwing = -10;
  /** A blow landing freezes the fight for a few frames (hit-stop), and you step into a swing (lunge): only drawn. */
  private hitStop = 0;
  private swingStep = { t: -10, amt: 0, dur: 0.2 };
  /** 0 = wide establishing shot, 1 = gameplay camera. Driven by the intro. */
  cinematic = 1;

  constructor(private container: HTMLElement, readonly assets: CharacterAssets) {
    this.renderer = new WebGLRenderer({ antialias: false, stencil: true, powerPreference: 'high-performance' });
    this.setQuality(0);
    this.renderer.setClearColor(FOG);
    container.appendChild(this.renderer.domElement);
    this.scene.fog = new Fog(FOG, 30, 80);

    // night: a cold sky fill and a moon bright enough to make out the street, the flashlight does the rest
    this.scene.add(this.hemi);
    const moon = this.moon;
    moon.position.set(-30, 60, 20);
    this.scene.add(moon);
    this.flashlight = new SpotLight(0xfff1d8, 70, 34, 0.56, 0.5, 1.25);
    this.scene.add(this.flashlight, this.flashlight.target, this.fill);
    for (let i = 0; i < POOL_LIGHTS; i++) {
      const l = new PointLight(0xffcf8a, 0, 18, 1.6);
      this.pool.push(l);
      this.scene.add(l);
    }

    this.player = new Actor(assets, 'humanMaleA', true);
    this.player.root.rotation.order = 'YXZ'; // so he can lean and roll about his own axes (a cough, a limp)
    // Sam shows it: his own skin (it loses its colour as the infection climbs) and the bandage over the bite
    this.playerMat = this.player.ownMaterial();
    this.player.bind('LeftForeArm', 'LeftHand', bandageMesh(0.084, 0.24), 0.78); // between the cuff and the wrist (the paddle below it is the hand)
    this.scene.add(this.spores.points, this.waves.mesh, this.tentacles.mesh);
    this.crowd = new Crowd(assets);
    this.scene.add(this.crowd.group);
    const fatigues = (assets.materials.humanMaleA as MeshLambertMaterial).clone();
    fatigues.color.setHex(0x8f9a6c); // the same body in olive drab
    for (let i = 0; i < 3; i++) {
      const a = new Actor(assets, 'humanMaleA');
      a.root.traverse((o) => { if ((o as Mesh).isMesh && (o as Mesh).material !== assets.xray) (o as Mesh).material = fatigues; });
      a.holdInRightHand(weaponMesh('rifle'));
      a.root.visible = false;
      this.soldiers.push(a);
      this.scene.add(a.root);
    }
    this.scene.add(this.player.root, this.level, this.evac.group, this.exitDoor.group, this.gate.group, this.manhole.group, this.boat.group);
    this.effects = new Effects(this.scene);

    // objective markers: a glowing ring on the ground and a faint shaft of light
    const ringMat = new MeshBasicMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0.85 });
    this.rings = new InstancedMesh(new RingGeometry(0.82, 1, 32).rotateX(-Math.PI / 2), ringMat, 24);
    const beamMat = new MeshBasicMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0.18 });
    this.beams = new InstancedMesh(new CylinderGeometry(0.5, 0.9, 14, 12, 1, true).translate(0, 7, 0), beamMat, 24);
    this.shadows = new InstancedMesh(
      new PlaneGeometry(1.6, 1.6).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }),
      180, // every zombie drawn, and the people
    );
    for (const m of [this.rings, this.beams, this.shadows]) { m.frustumCulled = false; m.count = 0; this.scene.add(m); }
    this.shadows.renderOrder = 1;

    // Phones report a rotation's new size late (iOS Safari fires `resize` before layout settles), so
    // watch the container itself, and re-measure once more after an orientation change.
    const again = () => { this.resize(); setTimeout(() => this.resize(), 350); };
    window.addEventListener('resize', again);
    window.addEventListener('orientationchange', again);
    window.visualViewport?.addEventListener('resize', again);
    if ('ResizeObserver' in window) new ResizeObserver(() => this.resize()).observe(this.container);
    this.resize();
  }

  /**
   * How much it draws, 0 (full) to 2 (lightest): pixel density (phones, 3x screens, start at 1.5x:
   * half the fill work of 2x for a small difference at arm's length), and how many of the infected
   * and the dead are drawn (the nearest; the rest are off at the edges anyway). `?dpr=` overrides.
   */
  /** Who you are playing: the survivor's skin (fetched the first time it is worn), with its own copy to drain of colour. */
  async setHeroSkin(skin: SkinName): Promise<void> {
    this.heroSkin = skin;
    this.zombified = false;
    await loadSkin(this.assets, skin);
    this.player.setSkin(skin);
    this.playerMat = this.player.ownMaterial();
  }

  setQuality(level: number): void {
    const phone = window.matchMedia?.('(pointer: coarse)').matches;
    const cap = Number(params.get('dpr')) || [phone ? 1.5 : 2, 1.25, 1][level]!;
    this.limits = [{ zombies: 70, bodies: 40 }, { zombies: 45, bodies: 24 }, { zombies: 28, bodies: 12 }][level]!;
    this.quality = level;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, cap));
    if (this.size.w) { this.size = { w: 0, h: 0 }; this.resize(); }
  }

  private resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (w === this.size.w && h === this.size.h) return;
    this.size = { w, h };
    // the canvas keeps its CSS size (100% of the container); only the drawing buffer follows
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    // distance so the narrower axis shows VIEW_SPAN units at the focus point; a short phone screen
    // in landscape comes in closer so the people are not specks
    const span = Math.min(w, h) < 500 && !params.get('zoom') ? VIEW_SPAN * 0.8 : VIEW_SPAN;
    const tanV = Math.tan(((FOV / 2) * Math.PI) / 180);
    this.distance = aspect < 1 ? span / (2 * tanV * aspect) : span / (2 * tanV);
  }
  private size = { w: 0, h: 0 };

  /** Kick the camera (attacks, crashes, gunfire). */
  shake(amount: number): void {
    this.shakeAmt = Math.max(this.shakeAmt, amount);
  }

  private rebuild(s: GameState): void {
    if (this.city) {
      this.scene.remove(this.city.group, this.city.pools);
      this.city.group.traverse((o) => { if ((o as Mesh).isMesh) (o as Mesh).geometry.dispose(); });
    }
    // each chapter's own night: the docks under orange sodium lamps, the edge of town in cold fog
    const ch = chapterInfo(s.chapter), L = ch.light, hex = (c: string | undefined, d: number) => (c ? parseInt(c.slice(1), 16) : d);
    const fog = hex(L?.fog, FOG);
    this.baseFog.setHex(fog);
    this.baseSky.setHex(hex(L?.sky, 0x5a6c94));
    (this.scene.fog as Fog).color.setHex(fog);
    this.renderer.setClearColor(fog);
    this.hemi.color.setHex(hex(L?.sky, 0x5a6c94));
    this.hemi.groundColor.setHex(hex(L?.ground, 0x262018));
    this.moon.color.setHex(hex(L?.moon, 0xa8bcff));
    this.haze = L?.haze ?? 1;
    this.exitKind = finalChapter(s) ? 'heli' : ch.exit ?? 'subway';
    this.city = buildCity(s.map, s.seed, hex(L?.lamp, 0xffcf8a));
    this.scene.add(this.city.group, this.city.pools);
    this.lightSources = this.city.lights.slice();
    for (const st of s.stores) { // the neon sign over each weapon store
      this.lightSources.push({ pos: new Vector3(st.pos.x, 4.2, st.pos.y), color: 0xff5040, kind: 'lamp', broken: false });
    }

    this.crowd.reset();
    this.zMoved.clear();
    for (const a of this.left.values()) { this.scene.remove(a.root); a.dispose(); }
    this.left.clear();
    if (this.husk) { this.scene.remove(this.husk.root); this.husk.dispose(); this.husk = null; }
    for (const e of this.extras) { this.scene.remove(e.actor.root); e.actor.dispose(); }
    this.extras = [];
    for (const w of this.walkers) { this.scene.remove(w.actor.root); w.actor.dispose(); }
    this.walkers = [];
    this.taskItems = [];
    for (const v of this.survivors.values()) { this.scene.remove(v.actor.root); v.actor.dispose(); }
    this.survivors.clear();
    this.houseGlints.clear();
    this.dropMeshes.clear();
    this.houseDoors.clear();
    this.entry = null;
    for (const m of this.alarmLights.values()) this.scene.remove(m);
    this.alarmLights.clear();
    this.scene.remove(this.level);
    this.level = new Group();
    this.scene.add(this.level);
    this.vehicles.clear();
    this.pickups.clear();

    for (const v of s.vehicles) {
      const g = vehicleMesh(v);
      this.level.add(g);
      this.vehicles.set(v.id, { group: g, wrecked: false });
    }
    for (const p of s.pickups) {
      const g = pickupMesh(p.kind, p.id * 2.4);
      if (p.kind === 'antiviral') g.add(doseBeacon(learning(s)));
      g.position.set(p.pos.x, this.groundAt(s, p.pos), p.pos.y);
      this.level.add(g);
      this.pickups.set(p.id, g);
    }
    const solid = (this.city.group.children[0] as Mesh).material as Material;
    for (const st of s.stores) this.level.add(storefrontMesh(st, solid));
    // what the plague left in the streets: marked doors, body bags, burn sites, placards
    const dress = plagueDressing(s, solid);
    this.level.add(dress.group);
    this.lightSources.push(...dress.lights);
    // supply boxes: closed ones strapped shut with a lamp lit on the lid; emptied ones lid off and hollow
    {
      const n = s.crates.length || 1, olive = 0x4a5233, oliveTop = 0x56603c, t = 0.07;
      const body = new MeshBuilder()
        .box(0, 0.06, 0, 1.1, 0.12, 0.8, 0x1c1f15) // the floor of it, dark inside
        .box(-0.55 + t / 2, 0.45, 0, t, 0.9, 0.8, olive, oliveTop).box(0.55 - t / 2, 0.45, 0, t, 0.9, 0.8, olive, oliveTop)
        .box(0, 0.45, -0.4 + t / 2, 1.1, 0.9, t, olive, oliveTop).box(0, 0.45, 0.4 - t / 2, 1.1, 0.9, t, olive, oliveTop)
        .box(0, 0.62, 0.41, 0.5, 0.16, 0.01, 0xd8d3c8) // a white stencil band on the front
        .box(-0.57, 0.5, 0, 0.04, 0.1, 0.3, 0x2a2d22).box(0.57, 0.5, 0, 0.04, 0.1, 0.3, 0x2a2d22); // handles
      // the lid: hinged at the back edge (z = -0.4), lying flat it covers the box; two yellow straps over it
      const lid = new MeshBuilder()
        .box(0, 0.04, 0.4, 1.16, 0.08, 0.86, olive, oliveTop)
        .box(-0.3, 0.085, 0.4, 0.09, 0.012, 0.88, 0xc9a227).box(0.3, 0.085, 0.4, 0.09, 0.012, 0.88, 0xc9a227)
        .box(0, 0.085, 0.4, 0.5, 0.012, 0.12, 0xd8d3c8).box(0, 0.085, 0.4, 0.12, 0.012, 0.5, 0xd8d3c8); // the white cross
      // what was left in it: a medkit, a vest folded on top
      const goods = new MeshBuilder().box(-0.2, 0.62, 0, 0.42, 0.5, 0.32, 0xe8e4dc).box(-0.2, 0.88, 0, 0.14, 0.02, 0.06, 0xb3261e).box(-0.2, 0.88, 0, 0.06, 0.02, 0.14, 0xb3261e)
        .box(0.22, 0.5, 0, 0.36, 0.5, 0.42, 0x3b4a5a); // poking up over the rim, to be seen from the street
      const solid = this.city.group.children[0] ? ((this.city.group.children[0] as Mesh).material as Material) : new MeshBasicMaterial();
      const mk = (b: MeshBuilder, m: Material) => { const x = new InstancedMesh(b.build(), m, n); x.frustumCulled = false; this.level.add(x); return x; };
      this.crates = {
        body: mk(body, solid), lid: mk(lid, solid), goods: mk(goods, solid),
        lamp: mk(new MeshBuilder().box(0, 0, 0, 0.24, 0.12, 0.24, 0xffffff), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false })),
      };
    }
    this.level.add(this.buildTaskProps(s));
    if (s.map.ladders.length) this.level.add(this.ladderMesh(s));
    this.walkIns = s.map.interiors.map((it) => this.walkInMesh(s, it));
    for (const w of this.walkIns) this.level.add(w.walls, w.roof);
    for (const h of s.houses) {
      const g = glint(1.1, 0xdde8ff);
      g.position.set(h.pos.x, this.groundAt(s, h.pos) + 1.1, h.pos.y - 0.6);
      this.level.add(g);
      this.houseGlints.set(h.id, g);
      // its door, drawn over the house's own: it opens when you go in (the doorway behind it is dark, or torchlit while you are inside)
      const z = h.pos.y - 1.2, y0 = this.groundAt(s, h.pos);
      const hole = new Mesh(new BoxGeometry(1, 1.95, 0.01), new MeshBasicMaterial({ color: 0x050403 }));
      hole.position.set(h.pos.x, y0 + 1.125, z + 0.035);
      hole.visible = false;
      const hinge = new Object3D();
      hinge.position.set(h.pos.x - 0.5, y0, z + 0.07);
      const leaf = new Mesh(DOOR_LEAF, DOOR_MAT);
      leaf.position.set(0.5, 1.125, 0);
      hinge.add(leaf);
      hinge.visible = false;
      this.level.add(hole, hinge);
      this.houseDoors.set(h.id, { hinge, hole });
    }
    for (const v of s.survivors) {
      const actor = new Actor(this.assets, v.skin ? 'humanFemaleA' : 'humanMaleA');
      actor.play('Idle', { fade: 0 });
      actor.update(v.pos.x, v.pos.y, Math.atan2(s.player.pos.y - v.pos.y, s.player.pos.x - v.pos.x), 0.016, true);
      this.scene.add(actor.root);
      const gl = glint(3.4, 0x9effa8);
      gl.position.set(v.pos.x, 3.4, v.pos.y);
      const bag = storyItem('medkit');
      bag.position.set(v.fetchPos.x, this.groundAt(s, v.fetchPos), v.fetchPos.y);
      this.level.add(gl, bag);
      if (v.door) { // the doorway they are holed up in: a frame in the wall, the door pulled to behind them, dark inside
        const nx = v.pos.x - v.door.x, nz = v.pos.y - v.door.y, l = Math.hypot(nx, nz) || 1;
        const d = new MeshBuilder();
        for (const u of [-0.75, 0.75]) d.box(u, 1.25, 0.08, 0.2, 2.5, 0.18, 0x4a3a2c);
        d.box(0, 2.55, 0.08, 1.7, 0.2, 0.18, 0x4a3a2c).box(0, 0.04, 0.35, 1.5, 0.08, 0.5, 0x5a5c60); // lintel, step
        d.box(-0.45, 1.15, 0.12, 0.08, 2.2, 0.55, 0x3a2a20); // the door, open a crack
        const frame = new Group().add(new Mesh(d.build(), new MeshLambertMaterial({ vertexColors: true })));
        frame.add(new Mesh(new MeshBuilder().box(0, 1.2, 0.02, 1.3, 2.4, 0.03, 0x050404).build(), new MeshBasicMaterial({ vertexColors: true })));
        frame.position.set(v.door.x, this.groundAt(s, v.pos), v.door.y);
        frame.rotation.y = Math.atan2(nx / l, nz / l);
        this.level.add(frame);
      }
      this.survivors.set(v.id, { actor, glint: gl, bag });
    }
    this.bottle.visible = false;
    this.scene.add(this.bottle);
    this.evac.group.position.set(s.safehouse.x, 0.1, s.safehouse.y);
    this.evac.reset();
    this.outro = null;
    for (const g of [this.exitDoor.group, this.gate.group, this.manhole.group]) {
      g.position.set(s.safehouse.x, 0, s.safehouse.y);
      g.rotation.y = s.map.exits ? 0 : (s.seed % 4) * (Math.PI / 2); // a gate in a line across the map faces back down it
    }
    // the boat lies alongside the end of the jetty, bow out over the water
    this.boat.group.position.set(s.safehouse.x + 6.2, 0, s.safehouse.y);
    this.boat.reset();
    this.wasCaught = false;
    if (this.zombified) { this.zombified = false; this.player.setSkin(this.heroSkin); this.playerMat = this.player.ownMaterial(); }
    this.bites.clear();
    this.endTurn();
    this.player.play('Idle', { fade: 0 });
    this.player.setUpper(null);
  }

  /**
   * Story props at each step, from the scene preset its content names. Things you take lie where you
   * can see them once the step is up and vanish once taken; scenery is there all along; people kneel,
   * talk, or lie where they fell.
   */
  private buildTaskProps(s: GameState): Group {
    this.jobs.clear();
    const out = new Group();
    const b = new MeshBuilder(); // static scenery, merged into one mesh
    const person = (task: TaskId, skin: 'humanMaleA' | 'humanFemaleA', clip: ClipName, at: Vec2, yaw: number,
      opts: { once?: boolean; leaves?: boolean; scale?: number } = {}) => {
      const a = new Actor(this.assets, skin);
      a.play(clip, { once: opts.once, fade: 0, startAt: opts.once ? 0.999 : 0 });
      a.update(at.x, at.y, Math.PI / 2 - yaw, 0.016, true);
      if (opts.scale) a.root.scale.multiplyScalar(opts.scale);
      this.extras.push({ actor: a, task, alive: !opts.once, leaves: !!opts.leaves });
      this.scene.add(a.root);
      return a;
    };
    const add = (task: TaskId, obj: Object3D, x: number, z: number, yaw: number, whenDone = false,
      extra: { scenery?: boolean; always?: boolean; part?: number; burning?: boolean; y?: number } = {}) => {
      const g = obj instanceof Group ? obj : new Group().add(obj);
      g.position.set(x, extra.y ?? this.groundAt(s, { x, y: z }), z);
      g.rotation.y = yaw;
      out.add(g);
      this.taskItems.push({ group: g, task, whenDone, scenery: extra.scenery, always: extra.always, part: extra.part, burning: extra.burning });
    };
    const basic = (mb: MeshBuilder) => new Mesh(mb.build(), new MeshBasicMaterial({ vertexColors: true }));
    const lamp = (hex: number) => basic(new MeshBuilder().box(0, 0, 0, 0.14, 0.14, 0.14, hex));
    /** A status lamp: red until the step is done, then green. */
    const lamps = (id: TaskId, x: number, z: number, y: number) => {
      add(id, lamp(0x7a1010), x, z, 0, false, { scenery: true, y });
      add(id, lamp(0x40ff80), x, z, 0, true, { scenery: true, y });
    };
    const bars = (open: boolean) => {
      const mb = new MeshBuilder();
      for (let k = 0; k <= 6; k++) mb.box(open ? 0.05 : k * 0.2, 1.2, open ? k * 0.2 : 0, 0.05, 2.2, 0.05, 0x55595f);
      mb.box(open ? 0.05 : 0.6, 2.2, open ? 0.6 : 0, open ? 0.05 : 1.25, 0.08, open ? 1.25 : 0.05, 0x55595f);
      return new Mesh(mb.build(), new MeshLambertMaterial({ vertexColors: true }));
    };
    const gate = (id: TaskId, x: number, z: number, gy: number) => {
      for (const o of [-1.4, 1.4]) b.box(x + o, gy + 1.3, z, 0.25, 2.6, 0.25, 0x40444a);
      add(id, bars(false), x - 1.25, z, 0, false, { scenery: true });
      add(id, bars(false), x + 1.25, z, Math.PI, false, { scenery: true });
      add(id, bars(true), x - 1.25, z, 0, true, { scenery: true });
      add(id, bars(true), x + 1.25, z, Math.PI, true, { scenery: true });
    };

    /**
     * A gate set in the wall of a building, closing off the passage behind it (dark beyond the bars), between brick
     * piers: never a gate alone in an open street that anyone could walk round. Closed until the step is done, then
     * its two leaves swing out against the piers.
     */
    const wallGate = (t: Task, chained: boolean) => {
      const D = t.door!;
      const nx = (t.pos.x - D.x) / 1.8, nz = (t.pos.y - D.y) / 1.8;
      const yaw = Math.atan2(nx, nz), gy = this.groundAt(s, t.pos);
      const W = (u: number, v: number) => ({ x: D.x + u * nz + v * nx, z: D.y - u * nx + v * nz });
      const d = new MeshBuilder();
      for (const u of [-1.75, 1.75]) d.box(u, 1.6, 0.2, 0.55, 3.2, 0.55, 0x5a3a30, 0x6a4636); // brick piers
      d.box(0, 3.35, 0.2, 4.05, 0.3, 0.55, 0x4a3028, 0x5a3a30); // the beam over the top
      d.box(0, 0.04, 0.6, 3.0, 0.08, 1.0, 0x3a3c40); // a worn sill
      const g = new Group().add(new Mesh(d.build(), new MeshLambertMaterial({ vertexColors: true })));
      g.add(basic(new MeshBuilder().box(0, 1.6, 0.02, 2.95, 3.2, 0.04, 0x030304))); // the passage beyond, dark
      add(t.id, g, D.x, D.y, yaw, false, { scenery: true, always: true, y: gy });
      const L = W(-1.25, 0.3), R = W(1.25, 0.3);
      add(t.id, bars(false), L.x, L.z, yaw, false, { scenery: true, y: gy });
      add(t.id, bars(false), R.x, R.z, yaw + Math.PI, false, { scenery: true, y: gy });
      add(t.id, bars(true), L.x, L.z, yaw, true, { scenery: true, y: gy }); // swung out, flat to the piers
      add(t.id, bars(true), R.x, R.z, yaw, true, { scenery: true, y: gy });
      if (chained) {
        const c = W(0, 0.36);
        add(t.id, new Mesh(new MeshBuilder().box(0, 0, 0, 0.5, 0.1, 0.1, 0x8a8d92).box(0, -0.12, 0.02, 0.16, 0.18, 0.08, 0x6a5a20).build(),
          new MeshLambertMaterial({ vertexColors: true })), c.x, c.z, yaw, false, { scenery: true, y: gy + 1.1 });
      }
    };

    /**
     * A doorway in the wall of the building the step stands against: a lit door, its frame, and the
     * person who lives there in it (they go back inside, with whoever you brought, once it is done).
     */
    const doorway = (t: Task, lit: number, frame: number, who: 'humanMaleA' | 'humanFemaleA' | null, extra?: (d: MeshBuilder) => void) => {
      const D = t.door ?? { x: t.pos.x, y: t.pos.y - 1.8 };
      const nx = (t.pos.x - D.x) / 1.8, nz = (t.pos.y - D.y) / 1.8;
      const gy = this.groundAt(s, t.pos);
      const d = new MeshBuilder();
      for (const u of [-1.05, 1.05]) d.box(u, 1.5, 0.12, 0.3, 3, 0.25, frame);
      d.box(0, 3.0, 0.12, 2.4, 0.3, 0.25, frame).box(0, 0.05, 0.5, 2.2, 0.1, 0.8, 0x5a5c60);
      extra?.(d);
      const g = new Group().add(new Mesh(d.build(), new MeshLambertMaterial({ vertexColors: true })));
      g.add(basic(new MeshBuilder().box(0, 1.4, 0.04, 1.8, 2.7, 0.04, lit)));
      add(t.id, g, D.x, D.y, Math.atan2(nx, nz), false, { scenery: true, always: true, y: gy });
      if (who) {
        const a = person(t.id, who, 'Talk', { x: D.x + nx * 0.8, y: D.y + nz * 0.8 }, Math.PI / 2 - Math.atan2(nz, nx));
        this.extras[this.extras.length - 1]!.door = new Vector3(D.x, 0, D.y);
        void a;
      }
    };

    for (const t of s.tasks) {
      const def = stepDef(t.id);
      const id = t.id;
      const x = t.pos.x + 1.4, z = t.pos.y + 1.4;
      const gy = this.groundAt(s, { x, y: z });
      let itemAt: { x: number; z: number; y?: number; yaw?: number } | null = { x, z, yaw: 0.4 }; // where the thing you take lies
      switch (def.scene) {
        case 'map-crate': b.box(x, gy + 0.4, z, 0.9, 0.8, 0.9, 0x5a4630, 0x6a5238); break; // the map lies on a crate
        case 'fallen-woman': // her keys dropped by her hand
          person(id, 'humanFemaleA', 'Death', { x, y: z }, 0.7, { once: true });
          itemAt = { x: t.pos.x + 0.5, z: t.pos.y + 0.4, yaw: 1.1 };
          break;
        case 'fallen-soldier':
          person(id, 'humanMaleA', 'Death', { x, y: z }, 2.3, { once: true });
          itemAt = { x: t.pos.x + 0.5, z: t.pos.y + 0.3, yaw: -0.5 };
          break;
        case 'fallen-guard':
          person(id, 'humanMaleA', 'Death', { x, y: z }, 1.2, { once: true });
          itemAt = { x: t.pos.x + 0.6, z: t.pos.y + 0.2, yaw: 0.2 };
          break;
        case 'generator': // its lamp goes from dead red to running green
          b.box(x, gy + 0.55, z, 1.4, 1.1, 0.9, 0x6b6f3a, 0x585c30).box(x + 0.5, gy + 1.2, z, 0.15, 0.4, 0.15, 0x222222);
          b.box(x - 0.3, gy + 0.6, z + 0.46, 0.5, 0.35, 0.02, 0x2a2b2e);
          lamps(id, x - 0.45, z + 0.47, gy + 0.95);
          break;
        case 'gate': if (t.door) wallGate(t, false); else gate(id, x, z, gy); break; // (content before v2: in the street)
        case 'chained-gate': // a chain and padlock on the gate until you cut it
          if (t.door) { wallGate(t, true); break; }
          gate(id, x, z, gy);
          add(id, new Mesh(new MeshBuilder().box(0, 0, 0, 0.5, 0.1, 0.1, 0x8a8d92).box(0, -0.12, 0.02, 0.16, 0.18, 0.08, 0x6a5a20).build(),
            new MeshLambertMaterial({ vertexColors: true })), x, z + 0.06, 0, false, { scenery: true, y: gy + 1.1 });
          break;
        case 'radio-shop':
          b.box(x, gy + 0.5, z, 1.4, 1, 0.7, 0x3d2c22, 0x4a3628).box(x, gy + 1.12, z, 0.5, 0.25, 0.25, 0x1b1d20);
          b.box(x + 0.15, gy + 1.5, z, 0.03, 0.6, 0.03, 0x9a9da3);
          break;
        case 'pharmacy': // a fridge with a glass front; what you take is on the counter beside it
          b.box(x, gy + 1.0, z, 1.0, 2.0, 0.8, 0xd8dcd8, 0xe4e8e4).box(x, gy + 1.1, z + 0.41, 0.8, 1.5, 0.02, 0x5f7f98);
          b.box(x + 1.05, gy + 0.45, z, 1.0, 0.9, 0.7, 0x6a5a48, 0x7a6a58);
          itemAt = { x: x + 1.05, z, y: gy + 0.9, yaw: 0.3 };
          break;
        case 'butcher': // a cold room: white walls, a steel door, a block on the counter
          b.box(x, gy + 1.1, z, 2.2, 2.2, 1.2, 0xe6e6e0, 0xd8d8d2).box(x, gy + 1.0, z + 0.61, 0.9, 1.9, 0.02, 0x9aa0a6);
          b.box(x + 1.6, gy + 0.45, z, 1.0, 0.9, 0.7, 0x8a7a68, 0x9a8a78);
          itemAt = { x: x + 1.6, z, y: gy + 0.9, yaw: 0.2 };
          break;
        case 'crossroads': // the bait lies where you dropped it, once you have
          add(id, storyItem('bait'), x, z, 0.6, true, { scenery: true });
          add(id, burningFlare(), x, z, 0.6, true, { burning: true });
          itemAt = null;
          break;
        case 'laundromat': // machines in a row; a father kneels by his daughter
          for (let k = 0; k < 4; k++) {
            b.box(x - 1.6 + k * 1.0, gy + 0.45, z - 1.1, 0.9, 0.9, 0.8, 0xe8e8e2, 0xf0f0ea).box(x - 1.6 + k * 1.0, gy + 0.5, z - 0.69, 0.5, 0.5, 0.02, 0x30343a);
          }
          person(id, 'humanMaleA', 'Kneel', { x, y: z }, 0.5);
          person(id, 'humanFemaleA', 'Idle', { x: x + 0.9, y: z + 0.2 }, -0.4, { scale: 0.7 });
          itemAt = null;
          break;
        case 'fuse-box': // red lamp until the pieces are in, then green
          b.box(x, gy + 0.8, z, 0.9, 1.6, 0.45, 0x5a6066, 0x666c72).box(x, gy + 0.95, z + 0.235, 0.7, 1.0, 0.02, 0x40454a);
          lamps(id, x, z + 0.26, gy + 1.5);
          break;
        case 'junction-box': // a street cabinet, door hanging open, cut wires
          b.box(x, gy + 0.7, z, 1.2, 1.4, 0.5, 0x4f5a50, 0x5a665b).box(x + 0.75, gy + 0.75, z + 0.4, 0.05, 1.2, 0.7, 0x4f5a50);
          for (const [k, c] of [[0, 0xe8443a], [1, 0x3f8fe8], [2, 0xf2c230], [3, 0x4cc46a]] as const) b.box(x - 0.36 + k * 0.24, gy + 0.6, z + 0.27, 0.05, 0.5, 0.05, c);
          lamps(id, x, z + 0.27, gy + 1.25);
          break;
        case 'radio-mast': // a lattice tower with a lamp on top
          for (const [ox, oz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]] as const) b.box(x + ox, gy + 3, z + oz, 0.1, 6, 0.1, 0x7a7e84);
          for (let k = 1; k < 6; k++) b.box(x, gy + k, z - 0.5, 1.0, 0.06, 0.06, 0x7a7e84).box(x, gy + k, z + 0.5, 1.0, 0.06, 0.06, 0x7a7e84);
          b.box(x, gy + 0.4, z + 0.9, 0.8, 0.8, 0.5, 0x3a3e44, 0x44484e); // the battery cabinet
          lamps(id, x, z, gy + 6.15);
          break;
        case 'office-desk': // the station office desk under a lamp
          b.box(x, gy + 0.75, z, 1.8, 0.08, 0.9, 0x6a4e32).box(x - 0.8, gy + 0.37, z, 0.08, 0.74, 0.8, 0x5a4028).box(x + 0.8, gy + 0.37, z, 0.08, 0.74, 0.8, 0x5a4028);
          b.box(x + 0.1, gy + 0.45, z - 0.8, 0.5, 0.9, 0.5, 0x2a2b2e);
          add(id, basic(new MeshBuilder().box(0.6, 0.18, 0, 0.18, 0.12, 0.18, 0xffe2a8)), x, z, 0, false, { scenery: true, y: gy + 0.8 });
          itemAt = null;
          break;
        case 'security-door': // a steel door in the building's wall, a keypad beside it
          doorway(t, 0x3a4048, 0x5a5c60, null, (d) => { d.box(1.1, 1.3, 0.06, 0.25, 0.35, 0.05, 0x222428); });
          lamps(id, t.door ? t.door.x + (t.pos.y - t.door.y) / 1.8 * 1.1 : x, t.door ? t.door.y - (t.pos.x - t.door.x) / 1.8 * 1.1 : z, gy + 1.55);
          itemAt = null;
          break;
        case 'ambulance': // abandoned, back doors open; what you take sits on the step
          b.box(x, gy + 1.2, z, 2.4, 2.4, 5.5, 0xe8e8e2, 0xf0f0ea).box(x + 1.21, gy + 1.0, z, 0.02, 0.4, 5.3, 0xc8282a);
          b.box(x, gy + 2.45, z + 1.6, 0.8, 0.15, 0.3, 0x3a6ad8);
          itemAt = { x: x, z: z + 3.0, yaw: 0.2 };
          break;
        case 'field-medic': // a medic kneels over a soldier lying on a stretcher
          b.box(x, gy + 0.2, z, 0.9, 0.06, 2.3, 0x4a5a3a);
          person(id, 'humanMaleA', 'Death', { x, y: z }, 0, { once: true });
          person(id, 'humanFemaleA', 'Kneel', { x: x + 1.0, y: z + 0.2 }, -1.6);
          itemAt = null;
          break;
        case 'phone-booth': // a phone booth; someone may be hiding in it
          for (const [ox, oz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]] as const) b.box(x + ox, gy + 1.25, z + oz, 0.08, 2.5, 0.08, 0xb02a20);
          b.box(x, gy + 2.55, z, 1.3, 0.12, 1.3, 0xb02a20, 0xc0342a).box(x, gy + 1.4, z - 0.58, 0.4, 0.5, 0.12, 0x222428);
          add(id, new Mesh(new BoxGeometry(1.2, 2.3, 1.2), new MeshBasicMaterial({ color: 0x9fc0d8, transparent: true, opacity: 0.12, depthWrite: false })),
            x, z, 0, false, { scenery: true, y: gy + 1.2 });
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x, y: z }, 2.5, { leaves: true, scale: t.escort.scale });
          itemAt = null;
          break;
        case 'mother': // the bakery's doorway, lit; his mother at it
          doorway(t, 0xffd090, 0x8a6a48, 'humanFemaleA', (d) => { d.box(0, 3.1, 0.45, 2.8, 0.12, 0.9, 0xa0342a); }); // an awning
          itemAt = null;
          break;
        case 'shelter-door': // the shelter's door, lit, someone at it
          doorway(t, 0xffc070, 0x8a8478, 'humanFemaleA');
          itemAt = null;
          break;
        case 'loading-dock': // pallets, crates and a container
          b.box(x - 1.5, gy + 1.3, z - 1.5, 2.4, 2.6, 6, 0x5a3a2a, 0x6a4a34);
          for (const [ox, oz, h] of [[1.2, -0.5, 0.9], [1.9, 0.6, 0.6], [1.0, 1.4, 1.2]] as const) b.box(x + ox, gy + h / 2, z + oz, 1.0, h, 1.0, 0x7a6040, 0x8a7050);
          itemAt = null;
          break;
        case 'hardware-van': // a van, back open, tools spilling out
          b.box(x, gy + 1.15, z, 2.3, 2.3, 5.0, 0x6a7a8a, 0x7a8a9a).box(x + 1.16, gy + 1.4, z, 0.02, 0.5, 3.0, 0xd8b030);
          itemAt = { x, z: z + 2.8, yaw: 0.5 };
          break;
        case 'gas-valve': // a pipe out of the pavement with a red wheel
          b.box(x, gy + 0.5, z, 0.3, 1.0, 0.3, 0xc8a83a).box(x, gy + 0.9, z, 1.4, 0.25, 0.25, 0xc8a83a);
          b.box(x, gy + 1.2, z, 0.7, 0.7, 0.08, 0xb02020);
          itemAt = null;
          break;
        case 'flare':
          add(id, burningFlare(), x, z, 0.5, true, { burning: true });
          break;
        case 'barricade': // across the street; once pulled apart, the junk lies pushed aside
          add(id, barricadeMesh(), x, z, Math.PI / 4, false, { scenery: true });
          add(id, barricadeRubble(), x, z, Math.PI / 4, true, { scenery: true });
          itemAt = null;
          break;
        case 'crashed-bus': // a minibus on its side; someone crouched in its shadow
          b.box(x + 1.2, gy + 1.1, z + 0.6, 2.2, 2.2, 5.4, 0xc8a83a, 0xb8982f).box(x + 2.31, gy + 1.3, z + 0.6, 0.02, 0.7, 4.6, 0x15181c);
          b.box(x + 1.2, gy + 0.2, z + 3.4, 1.6, 0.4, 0.3, 0x2a2b2e);
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x: t.pos.x + 0.4, y: t.pos.y + 0.4 }, 2.4, { leaves: true, scale: t.escort.scale });
          itemAt = null;
          break;
        case 'church': // a stone doorway, warm light, a white cross above; the priest waiting
          doorway(t, 0xffc070, 0x8a8478, 'humanMaleA', (d) => { d.box(0, 4.0, 0.1, 0.18, 1.1, 0.12, 0xf4f0e6).box(0, 4.2, 0.1, 0.7, 0.18, 0.12, 0xf4f0e6); });
          itemAt = null;
          break;
        case 'survivor-talk': person(id, 'humanFemaleA', 'Talk', { x, y: z }, -2.2, { leaves: true }); itemAt = null; break;
        // ---- the woods
        case 'woodpile': // split logs stacked against two posts, a chopping block; the axe lies by it until taken
          for (let k = 0; k < 4; k++) b.box(x - 1.2, gy + 0.22 + k * 0.42, z - 0.9, 2.2, 0.4, 0.55, k % 2 ? 0x5a4230 : 0x4a3524, 0xa08060);
          for (const o of [-2.4, 0]) b.box(x + o, gy + 0.9, z - 0.9, 0.16, 1.8, 0.16, 0x3a2a1c);
          b.prism(x + 0.8, gy + 0.3, z + 0.2, 0.42, 0.6, 8, 0x4a3524, 0x9a7a52);
          itemAt = { x: x + 0.9, z: z + 0.9, yaw: 0.6 };
          break;
        case 'fallen-tree': { // a pine come down across the trail; once you are through, the cut length lies rolled aside
          const trunk = (len: number) => new Mesh(new MeshBuilder().box(0, 0.5, 0, len, 0.9, 0.9, 0x3a2c1e, 0x46362a).box(len / 2, 0.5, 0, 0.04, 0.82, 0.82, 0xb89a6a).build(), new MeshLambertMaterial({ vertexColors: true }));
          const crown = new MeshBuilder();
          for (let k = 0; k < 3; k++) crown.cone(-6.5 - k * 0.6, 0.2, (k - 1) * 0.9, 1.6 - k * 0.3, 1.4, 6, 0x1a301e, 0x203a24);
          crown.box(-7.5, 1.2, 0, 1.4, 2.4, 0.4, 0x2a2016, 0x3a3020); // its root plate
          add(id, new Mesh(crown.build(), new MeshLambertMaterial({ vertexColors: true })), x + 1, z, 0.5, false, { scenery: true, always: true });
          add(id, trunk(8), x - 2, z - 1.1, 0.5, false, { scenery: true });
          add(id, trunk(3.5), x - 1, z + 1.6, 1.2, true, { scenery: true });
          b.box(x + 0.4, gy + 0.06, z + 0.5, 0.8, 0.1, 0.6, 0xc8a878); // chips of fresh wood
          itemAt = null;
          break;
        }
        case 'signal-fire': { // a ring of big stones round a pit, wood stacked for a beacon; lit when it is done
          for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; b.box(x + Math.cos(a) * 1.4, gy + 0.2, z + Math.sin(a) * 1.4, 0.55, 0.4, 0.5, 0x4a4844, 0x5a5854); }
          const stack = new MeshBuilder();
          for (let k = 0; k < 6; k++) { const m = stack.mark(); stack.box(0.6, 0.6, 0, 1.4, 0.14, 0.14, 0x5a4230); stack.tiltZ(m, 1.0, 0, 0.1); for (let q = 0; q < k % 4; q++) stack.turnY(m, 0, 0); }
          add(id, new Mesh(stack.build(), new MeshLambertMaterial({ vertexColors: true })), x, z, 0.3, false, { scenery: true, always: true });
          add(id, burningFlare(), x, z, 0.4, true, { burning: true });
          const flames = new MeshBuilder().cone(0, 0.3, 0, 0.9, 2.2, 6, 0xff6a1a, 0xffb347).cone(0.2, 0.4, -0.1, 0.5, 2.8, 5, 0xffc04d, 0xffe08a);
          add(id, basic(flames), x, z, 0, true, { scenery: true });
          itemAt = null;
          break;
        }
        case 'hunting-blind': // a camouflaged hide on stilts' worth of poles, netting over it; the hiker crouched inside
          for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box(x + ox, gy + 0.9, z + oz, 0.12, 1.8, 0.12, 0x3a2a1c);
          b.box(x, gy + 1.85, z, 2.4, 0.1, 2.4, 0x3a4a2a, 0x46562e).box(x, gy + 0.9, z - 1.05, 2.2, 1.5, 0.06, 0x4a5a32);
          b.box(x - 1.05, gy + 0.9, z, 0.06, 1.5, 2.2, 0x3e4e2c).box(x + 1.05, gy + 0.9, z, 0.06, 1.5, 2.2, 0x46562e);
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x, y: z }, 2.5, { leaves: true, scale: t.escort.scale });
          itemAt = null;
          break;
        case 'ranger-door': // the ranger's cabin door, a lantern lit beside it, the ranger waiting with his rifle
          doorway(t, 0xffc070, 0x5a4632, 'humanMaleA', (d) => { d.box(1.5, 1.9, 0.3, 0.25, 0.35, 0.25, 0xffc070); d.box(0, 3.2, 0.45, 3.0, 0.12, 1.0, 0x3a2a1c); });
          itemAt = null;
          break;
        case 'ranger-radio': // a radio set on a trestle table, its whip aerial up, a lamp on it
          b.box(x, gy + 0.75, z, 1.6, 0.08, 0.8, 0x6a4e32).box(x - 0.7, gy + 0.37, z, 0.08, 0.74, 0.7, 0x5a4028).box(x + 0.7, gy + 0.37, z, 0.08, 0.74, 0.7, 0x5a4028);
          b.box(x - 0.2, gy + 0.95, z, 0.7, 0.32, 0.4, 0x3a4030, 0x444a38).box(x - 0.45, gy + 1.7, z - 0.1, 0.03, 1.5, 0.03, 0x9a9da3);
          lamps(id, x + 0.1, z + 0.21, gy + 1.0);
          itemAt = null;
          break;
        case 'hunters-camp': // a rack with a deer hung on it, tents slashed open, a cold fire
          for (const o of [-1.2, 1.2]) b.box(x + o, gy + 1.2, z - 1.5, 0.14, 2.4, 0.14, 0x3a2a1c);
          b.box(x, gy + 2.35, z - 1.5, 2.6, 0.14, 0.14, 0x3a2a1c).box(x, gy + 1.5, z - 1.5, 0.5, 1.4, 0.5, 0x5a3a2a, 0x6a4a34);
          b.gable(x + 2.6, z + 1.2, 2.6, 2.2, gy, 1.6, true, 0x4a5a3a, 0x3a4a2e);
          b.disc(x - 1.5, z + 1.4, 0.8, gy + 0.03, 0x0d0a08, 8, 0.3, 7);
          itemAt = null;
          break;
        case 'logging-truck': // a log truck, its load chained down; the fuel cans by the step of the cab
          b.box(x, gy + 1.4, z, 2.6, 2.2, 2.6, 0x8a2a1e, 0x9a3428).box(x, gy + 0.7, z - 4.2, 2.6, 0.5, 6.0, 0x2a2b2e);
          for (let k = 0; k < 5; k++) b.box(x - 0.9 + (k % 3) * 0.9, gy + 1.3 + Math.floor(k / 3) * 0.8, z - 4.2, 0.8, 0.8, 6.4, 0x4a3524, 0x5a4230);
          for (const sx of [-1.3, 1.3]) for (const sz of [0, -3, -6]) b.box(x + sx, gy + 0.45, z + sz, 0.4, 0.9, 0.9, 0x0b0b0c);
          itemAt = { x: x + 1.9, z: z + 0.6, yaw: 0.2 };
          break;
        // ---- the dust town
        case 'fallen-sheriff': // the sheriff face down outside his office, his hat rolled off, his star in the dust
          person(id, 'humanMaleA', 'Death', { x, y: z }, 1.9, { once: true });
          b.box(x + 0.9, gy + 0.05, z - 0.6, 0.75, 0.1, 0.75, 0x4a3420).box(x + 0.9, gy + 0.2, z - 0.6, 0.42, 0.22, 0.42, 0x4a3420);
          b.box(x - 0.6, gy + 0.02, z + 0.5, 0.14, 0.02, 0.14, 0xd8b030);
          itemAt = { x: t.pos.x + 0.6, z: t.pos.y + 0.5, yaw: 0.8 };
          break;
        case 'jail-cell': // a barred door in the jailhouse wall, the deputy crouched behind it
          if (!t.door) { gate(id, x, z, gy); itemAt = null; break; }
          wallGate(t, false);
          if (t.escort) {
            const D = t.door, nx = (t.pos.x - D.x) / 1.8, nz = (t.pos.y - D.y) / 1.8;
            person(id, t.escort.skin, 'Kneel', { x: D.x + nx * 0.9, y: D.y + nz * 0.9 }, Math.PI / 2 - Math.atan2(nz, nx), { leaves: true, scale: t.escort.scale });
          }
          itemAt = null;
          break;
        case 'windpump-brake': { // a wind pump over a stock tank, its brake lever red at the foot; water in the tank once it turns
          for (const [ox, oz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]] as const) b.box(x - 1.6 + ox, gy + 3, z - 1.6 + oz, 0.1, 6, 0.1, 0x5a5c60);
          for (let y = 1; y < 6; y += 1.6) b.box(x - 1.6, gy + y, z - 1, 1.2, 0.07, 0.07, 0x5a5c60);
          const fan = new MeshBuilder();
          for (let k = 0; k < 10; k++) { const m = fan.mark(); fan.box(0.85, 0, 0, 1.3, 0.22, 0.04, 0x9a9ca0); fan.tiltZ(m, (k / 10) * Math.PI * 2, 0, 0); }
          fan.box(0, 0, -0.3, 0.3, 0.3, 0.6, 0x3a3c40).box(0, 0, -1.3, 0.06, 0.8, 1.4, 0x8a8c90);
          add(id, new Mesh(fan.build(), new MeshLambertMaterial({ vertexColors: true })), x - 1.6, z - 0.9, 0, false, { scenery: true, always: true, y: gy + 6.2 });
          b.prism(x + 1.3, gy + 0.4, z + 0.7, 1.2, 0.8, 10, 0x6a6c70, 0x2a2c30);
          add(id, basic(new MeshBuilder().disc(0, 0, 1.1, 0.72, 0x3a6a8a, 10)), x + 1.3, z + 0.7, 0, true, { scenery: true, y: gy });
          b.box(x - 0.6, gy + 0.6, z - 0.4, 0.12, 1.2, 0.12, 0xa02020);
          itemAt = null;
          break;
        }
        case 'powder-shed': // a squat plank shed, a red danger board on its door, boxes of explosive stacked by it
          b.box(x - 1.7, gy + 1.1, z - 1.7, 2.6, 2.2, 2.2, 0x5a4630, 0x4a3a28).box(x - 1.7, gy + 1.6, z - 0.58, 1.2, 0.6, 0.04, 0xb02020);
          for (const [ox, oz, h] of [[0.5, -0.7, 0.5], [1.2, -0.5, 0.5], [0.8, -0.6, 1.0]] as const) b.box(x + ox, gy + h - 0.25, z + oz, 0.6, 0.5, 0.45, 0x8a6a40, 0x9a7a4a);
          itemAt = { x: x + 0.3, z: z + 0.6, yaw: 0.3 };
          break;
        case 'rockslide': { // boulders come down across the road; once blown, stones scattered round a black scorch
          const pile = new MeshBuilder();
          for (const [ox, oz, r, h] of [[-2.2, 0, 1.2, 1.6], [-0.7, 0.4, 1.4, 2.3], [0.9, -0.2, 1.1, 1.6], [2.2, 0.5, 0.9, 1.1], [0, -1, 0.8, 0.9], [-1.4, 1.2, 0.7, 0.8]] as const) pile.prism(ox, h / 2, oz, r, h, 6, 0x6a4a34, 0x7a5a40);
          add(id, new Mesh(pile.build(), new MeshLambertMaterial({ vertexColors: true })), x - 1, z, 0.3, false, { scenery: true });
          const bits = new MeshBuilder().disc(0, 0, 2.8, 0.02, 0x141210, 10, 0.4, 5);
          for (const [ox, oz] of [[-3.5, 0.5], [-1.5, -2.2], [1.8, 1.9], [3.6, -0.6], [0.4, 2.8], [-2.6, 2.4]] as const) bits.prism(ox, 0.25, oz, 0.45, 0.5, 5, 0x6a4a34, 0x7a5a40);
          add(id, new Mesh(bits.build(), new MeshLambertMaterial({ vertexColors: true })), x - 1, z, 0.3, true, { scenery: true });
          itemAt = null;
          break;
        }
        case 'corral': // a split-rail fence round a pen, open on one side, a trough and a hay bale inside
          for (const [x0, z0, x1, z1] of [[-3.5, -3.5, 3.5, -3.5], [-3.5, -3.5, -3.5, 3.5], [3.5, -3.5, 3.5, 3.5], [-3.5, 3.5, 0, 3.5]] as const) {
            const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 1.75);
            for (let k = 0; k <= n; k++) b.box(x + x0 + ((x1 - x0) * k) / n, gy + 0.7, z + z0 + ((z1 - z0) * k) / n, 0.16, 1.4, 0.16, 0x4a3a28);
            for (const y of [0.6, 1.15]) b.box(x + (x0 + x1) / 2, gy + y, z + (z0 + z1) / 2, Math.max(0.1, Math.abs(x1 - x0)), 0.12, Math.max(0.1, Math.abs(z1 - z0)), 0x6a5238);
          }
          b.box(x + 1.5, gy + 0.3, z - 2.6, 2.2, 0.6, 0.7, 0x5a5c60).box(x - 2, gy + 0.45, z + 1, 1.2, 0.9, 0.9, 0xb89a50, 0xc8aa5a);
          itemAt = null;
          break;
        case 'rail-signal': // a signal post by the line, its lamp red; once the flares are set they burn along the rails
          b.box(x, gy + 2, z, 0.2, 4, 0.2, 0x2a2c30).box(x, gy + 4.1, z + 0.12, 0.5, 0.9, 0.25, 0x1a1a1a);
          lamps(id, x, z + 0.28, gy + 4.3);
          for (const o of [-2.5, 0, 2.5]) add(id, burningFlare(), x + o, z + 1.6, 0.3 * o, true, { burning: true });
          itemAt = null;
          break;
        // ---- the oil field
        case 'wellhead-valve': { // a wellhead's Christmas tree of valves, gas hissing from it in a pale plume until it is shut
          b.box(x, gy + 0.5, z, 0.7, 1.0, 0.7, 0x8a2a20).box(x, gy + 1.3, z, 0.4, 0.8, 0.4, 0x8a2a20).box(x, gy + 1.1, z, 1.6, 0.3, 0.3, 0x8a2a20);
          b.prism(x + 0.6, gy + 1.5, z + 0.3, 0.35, 0.08, 10, 0xc8a020); // the master valve's wheel
          const plume = new MeshBuilder().cone(0, 0, 0, 0.6, 3.2, 6, 0xb8bcc0, 0xe8ecf0);
          add(id, new Mesh(plume.build(), new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.35, depthWrite: false })), x, z, 0, false, { scenery: true, y: gy + 1.7 });
          itemAt = null;
          break;
        }
        case 'rig-floor': // steps up to a rig floor, a driller crouched at the top of them
          for (let k = 0; k < 5; k++) b.box(x - 1.6, gy + 0.2 + k * 0.4, z - 0.4 - k * 0.45, 1.2, 0.12, 0.5, 0x5a5c60);
          b.box(x - 1.6, gy + 2.1, z - 3, 3.2, 0.2, 1.8, 0x3a3c40).box(x - 1.0, gy + 2.7, z - 2.2, 0.06, 1.2, 0.06, 0xc8a020);
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x: x - 0.2, y: z + 0.4 }, 2.6, { leaves: true, scale: t.escort.scale });
          itemAt = null;
          break;
        case 'trailer-door': // a trailer's door up two steps, a lamp over it, the foreman waiting
          doorway(t, 0xfff0c0, 0x8a8c90, 'humanMaleA', (d) => { d.box(0, 0.15, 0.9, 1.6, 0.3, 0.8, 0x5a5c60).box(0, 3.1, 0.25, 0.3, 0.2, 0.3, 0xfff0c0); });
          itemAt = null;
          break;
        case 'flare-igniter': // the igniter's box on a post by the flare stack's foot, its battery tray open
          b.box(x, gy + 0.6, z, 0.16, 1.2, 0.16, 0x5a5c60).box(x, gy + 1.3, z, 0.8, 0.6, 0.4, 0x3a5a3a, 0x4a6a4a).box(x + 0.45, gy + 1.15, z + 0.1, 0.05, 0.3, 0.4, 0x3a5a3a);
          lamps(id, x - 0.25, z + 0.21, gy + 1.45);
          itemAt = null;
          break;
        case 'tank-battery': // a ladder up a tank's side, a valve manifold, a dead pumper slumped by it
          b.box(x - 1.5, gy + 0.5, z - 1, 2.6, 0.3, 0.3, 0x7a7c80).box(x - 1.5, gy + 0.5, z - 0.4, 2.6, 0.3, 0.3, 0x7a7c80);
          for (const o of [-2.5, -1.5, -0.5]) b.prism(x + o, gy + 0.9, z - 0.7, 0.2, 0.06, 8, 0xc82020);
          person(id, 'humanMaleA', 'Death', { x: x + 1.2, y: z + 0.6 }, 0.4, { once: true });
          itemAt = null;
          break;
        case 'pump-panel': // a control panel on a stand, its door torn off, wires hanging out
          b.box(x, gy + 0.9, z, 1.4, 1.8, 0.5, 0x4a5a6a, 0x5a6a7a).box(x - 0.9, gy + 0.05, z + 0.6, 0.9, 0.05, 1.2, 0x4a5a6a);
          for (const [k, c] of [[0, 0xe8443a], [1, 0x3f8fe8], [2, 0xf2c230], [3, 0x4cc46a]] as const) b.box(x - 0.36 + k * 0.24, gy + 0.8, z + 0.27, 0.05, 0.6, 0.05, c);
          lamps(id, x + 0.5, z + 0.27, gy + 1.6);
          itemAt = null;
          break;
        // ---- Port Halden downtown
        case 'subway-board': // the subway's power board on the wall by the stairs: its steel door open, three empty fuse holders, the shutter's motor
          b.box(x, gy + 1.5, z - 2.3, 3.6, 3, 0.6, 0x3a3c40, 0x4a4c50).box(x - 0.4, gy + 1.3, z - 1.98, 1.4, 1.6, 0.06, 0x5a6a5a);
          b.box(x + 0.5, gy + 1.3, z - 1.4, 0.06, 1.6, 1.1, 0x5a6a5a); // the door, swung open
          for (let k = 0; k < 3; k++) b.box(x - 0.8 + k * 0.4, gy + 1.5, z - 1.94, 0.22, 0.5, 0.06, 0x1a1a1a);
          b.box(x - 1.2, gy + 2.6, z - 1.96, 1, 0.3, 0.05, 0xc8a030);
          lamps(id, x - 0.4, z - 1.9, gy + 2);
          itemAt = null;
          break;
        case 'stuck-ambulance': // an ambulance boxed in by the gridlock, its back doors cracked open, the paramedic inside
          b.box(x, gy + 1.4, z - 3.1, 3, 2.6, 4.4, 0xd8d8d2, 0xc8c8c0).box(x, gy + 1.5, z - 0.86, 2.6, 2.2, 0.05, 0x101114);
          b.box(x - 1.6, gy + 1.5, z - 0.6, 0.06, 2.2, 1.1, 0xd8d8d2).box(x + 1.6, gy + 1.5, z - 0.6, 0.06, 2.2, 1.1, 0xd8d8d2);
          b.box(x, gy + 2.2, z - 0.88, 1.4, 0.3, 0.04, 0xc82020).box(x - 2.4, gy + 0.6, z - 2, 1.4, 1.2, 3, 0x2a3a5a);
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x: x - 0.3, y: z - 2.2 }, 0.3, { leaves: true, scale: t.escort.scale });
          itemAt = null;
          break;
        case 'mercy-doors': // Mercy Hospital's doors: the glass slid half open, a trolley across them, a nurse waving you in
          b.box(x, gy + 1.6, z - 2.6, 5, 3.2, 0.8, 0xd8d8d0, 0xb8b8b0).box(x, gy + 1.2, z - 2.18, 2.6, 2.4, 0.04, 0x8ab0b8);
          b.box(x, gy + 3.4, z - 2.1, 2.2, 0.5, 0.1, 0xc82020).box(x + 1.8, gy + 0.45, z - 1.2, 1.8, 0.9, 0.7, 0xc8ccd0);
          person(id, 'humanFemaleA', 'Talk', { x: x - 1.4, y: z - 1.2 }, 0.4);
          lamps(id, x, z - 2.1, gy + 2.6);
          itemAt = null;
          break;
        case 'el-substation': // the El's power box at the foot of a column: its doors open, the wires hanging, the column's rivets
          b.box(x + 1.6, gy + 2.5, z - 2.2, 0.7, 5, 0.7, 0x4a3a2e).box(x, gy + 0.9, z - 2, 1.6, 1.8, 0.7, 0x3a4a3a, 0x4a5a4a);
          for (const [k, c] of [[0, 0xe8443a], [1, 0x3f8fe8], [2, 0xf2c230], [3, 0x4cc46a]] as const) b.box(x - 0.45 + k * 0.3, gy + 0.6, z - 1.62, 0.05, 0.7, 0.05, c);
          b.box(x - 1, gy + 1.0, z - 1.4, 0.06, 1.6, 0.7, 0x3a4a3a);
          lamps(id, x, z - 1.6, gy + 1.5);
          itemAt = null;
          break;
        case 'terminal-gates': // the ferry terminal's turnstiles, a timetable board, bags and coats dropped in the queue
          for (let k = 0; k < 4; k++) b.box(x - 1.8 + k * 1.2, gy + 0.5, z - 2, 0.3, 1, 0.8, 0x8a8c90).box(x - 1.8 + k * 1.2, gy + 0.85, z - 2, 0.7, 0.06, 0.06, 0x6a6c70);
          b.box(x + 2.8, gy + 2, z - 2.4, 0.15, 4, 0.15, 0x2a2c30).box(x + 2.8, gy + 3.6, z - 2.2, 2.2, 1, 0.1, 0x1a2a44);
          b.box(x - 1, gy + 0.2, z - 0.6, 0.8, 0.4, 0.5, 0x5a3a24).box(x + 0.8, gy + 0.03, z, 1.2, 0.05, 0.8, 0x3a3a50);
          itemAt = null;
          break;
        case 'bank-alarm': // the bank's alarm bell high on its wall, the red break-glass box at hand height, the steel shutters
          b.box(x, gy + 2.2, z - 2.4, 4.4, 4.4, 0.6, 0x6a6660, 0x5a5650).box(x - 0.8, gy + 1.4, z - 2.06, 2, 2.6, 0.04, 0x5a5c60);
          b.prism(x + 1.4, gy + 3.6, z - 2.0, 0.4, 0.3, 10, 0xc82020, 0xd84030);
          b.box(x + 1.4, gy + 1.3, z - 2.0, 0.5, 0.6, 0.15, 0xc82020).box(x + 1.4, gy + 1.3, z - 1.92, 0.34, 0.34, 0.02, 0xe8e8e0);
          lamps(id, x + 1.4, z - 1.88, gy + 1.3);
          itemAt = null;
          break;
        // ---- Port Halden's edge
        case 'coastguard-lamp': // the coastguard's searchlight on its post: the lamp's drum, its battery box open, the rail
          b.box(x, gy + 1.2, z - 2.2, 0.25, 2.4, 0.25, 0x3a3c40).prism(x, gy + 2.7, z - 2.2, 0.6, 0.9, 12, 0x5a5c60, 0x3a3c40);
          b.box(x, gy + 2.7, z - 1.6, 0.9, 0.9, 0.05, 0x1a1a1a);
          b.box(x + 1.1, gy + 0.5, z - 2, 1, 1, 0.7, 0x5a6a5a).box(x + 1.1, gy + 1.05, z - 1.62, 1, 0.08, 0.06, 0x3a4a3a);
          b.box(x - 1.4, gy + 0.9, z - 2.6, 3.4, 0.08, 0.08, 0xd8d4c8);
          lamps(id, x + 1.1, z - 1.6, gy + 1.2);
          itemAt = null;
          break;
        case 'farm-cellar': // the cellar's trapdoor in the farmyard thrown back, the steps down, the vet coming up them
          b.box(x, gy + 0.02, z - 2, 2, 0.04, 1.6, 0x050505).box(x, gy + 0.8, z - 2.85, 2, 1.6, 0.1, 0x5a4028);
          for (let k = 0; k < 3; k++) b.box(x, gy - 0.05 + 0.01 * k, z - 2.6 + k * 0.4, 1.6, 0.06, 0.3, 0x3a2a1a);
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x: x + 0.2, y: z - 1.6 }, 0.3, { leaves: true, scale: t.escort.scale });
          lamps(id, x - 1.2, z - 2.4, gy + 0.6);
          itemAt = null;
          break;
        case 'army-medic': // the army's medical tent by the landing field: its red cross, a stretcher, the medic waving you in
          b.box(x, gy + 1.2, z - 2.8, 4, 2.4, 2, 0x4a5a3a, 0x3a4a2e).box(x, gy + 1.6, z - 1.78, 0.9, 0.25, 0.04, 0xc82020).box(x, gy + 1.6, z - 1.78, 0.25, 0.9, 0.04, 0xc82020);
          b.box(x + 1.8, gy + 0.4, z - 1, 2, 0.2, 0.7, 0x5a6a4a);
          person(id, 'humanMaleA', 'Talk', { x: x - 1.4, y: z - 1.2 }, 0.4);
          lamps(id, x, z - 1.7, gy + 2.2);
          itemAt = null;
          break;
        case 'sign-panel': // the bypass sign's control panel on its post at the verge: the door open, the wires, the sign's leg
          b.box(x + 1.8, gy + 2.5, z - 2.4, 0.4, 5, 0.4, 0x6a6c70).box(x, gy + 0.9, z - 2, 1.4, 1.8, 0.6, 0x5a6a5a, 0x6a7a6a);
          for (const [k, c] of [[0, 0xe8443a], [1, 0x3f8fe8], [2, 0xf2c230], [3, 0x4cc46a]] as const) b.box(x - 0.45 + k * 0.3, gy + 0.6, z - 1.66, 0.05, 0.7, 0.05, c);
          b.box(x - 0.9, gy + 1, z - 1.4, 0.06, 1.6, 0.6, 0x5a6a5a);
          lamps(id, x, z - 1.65, gy + 1.5);
          itemAt = null;
          break;
        case 'caravan-steps': // a caravan's steps, its door hanging open, a camping chair kicked over, a barbecue gone cold
          b.box(x - 1.4, gy + 0.3, z - 2.2, 1, 0.6, 0.9, 0x6a6c70).box(x - 1.4, gy + 1.5, z - 2.9, 1, 2, 0.06, 0xd8d4c4);
          b.box(x + 1, gy + 0.3, z - 1, 0.7, 0.05, 0.7, 0x2a5a8a).prism(x + 1.8, gy + 0.5, z - 2, 0.35, 1, 8, 0x2a2a2a);
          itemAt = null;
          break;
        case 'bird-scarer': // the gas gun in the stubble: its barrel cocked up at the sky, the gas bottle beside it, the timer
          b.box(x, gy + 0.3, z - 2, 1.4, 0.6, 0.6, 0x3a5a3a).box(x + 0.4, gy + 0.9, z - 2, 1.6, 0.3, 0.3, 0x2a2c2e);
          b.prism(x - 1.2, gy + 0.5, z - 1.8, 0.3, 1, 10, 0xc8a030).box(x - 0.3, gy + 0.65, z - 1.68, 0.3, 0.3, 0.06, 0xc82020);
          lamps(id, x - 0.3, z - 1.64, gy + 0.65);
          itemAt = null;
          break;
        // ---- Port Halden docks
        case 'customs-cage': // the seized-goods cage in the customs house: its mesh door, three padlocks on the hasp, the signal lamp inside
          b.box(x, gy + 1.4, z - 2.4, 4, 2.8, 0.1, 0x6a6f74).box(x - 2, gy + 1.4, z - 1.6, 0.1, 2.8, 1.6, 0x6a6f74).box(x + 2, gy + 1.4, z - 1.6, 0.1, 2.8, 1.6, 0x6a6f74);
          for (let k = 0; k < 3; k++) b.box(x - 0.4 + k * 0.4, gy + 1.2, z - 2.3, 0.22, 0.3, 0.12, 0xc8a030);
          b.box(x + 1.1, gy + 0.9, z - 1.9, 0.7, 0.8, 0.6, 0x2a2c30).prism(x + 1.1, gy + 1.5, z - 1.9, 0.25, 0.4, 10, 0x8a8c90);
          b.box(x - 1.2, gy + 0.3, z - 1.8, 1.2, 0.6, 0.8, 0x5a4a36);
          lamps(id, x, z - 2.2, gy + 1.8);
          itemAt = null;
          break;
        case 'trawler-deck': // a trawler's deck by the quay: her gunwale, the net piled on it, fish boxes, the man hiding in the wheelhouse
          b.box(x, gy + 0.4, z - 2.6, 4.4, 0.8, 0.3, 0x2a4a8a).box(x - 1.6, gy + 1.2, z - 3.6, 1.8, 2, 1.6, 0xd8d4c8);
          b.box(x + 0.8, gy + 0.25, z - 1.6, 1.8, 0.5, 1.2, 0x3a5a4a).box(x - 0.6, gy + 0.2, z - 1.2, 0.9, 0.4, 0.6, 0x2a5a8a);
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x: x - 0.6, y: z - 2.0 }, 0.3, { leaves: true, scale: t.escort.scale });
          lamps(id, x - 1.6, z - 2.78, gy + 1.6);
          itemAt = null;
          break;
        case 'mission-door': // the seamen's mission's door: an anchor over it, the hostel's light on, a seaman with a lamp letting you in
          b.box(x, gy + 1.6, z - 2.6, 5, 3.2, 0.8, 0x5a4a3e, 0x4a3a30).box(x, gy + 1.2, z - 2.18, 1.6, 2.4, 0.04, 0x2a1c14);
          b.box(x, gy + 3, z - 2.15, 0.12, 0.9, 0.06, 0xc8a030).box(x, gy + 2.6, z - 2.15, 0.7, 0.12, 0.06, 0xc8a030);
          person(id, 'humanMaleA', 'Talk', { x: x + 1.3, y: z - 1.3 }, 0.4);
          lamps(id, x, z - 2.1, gy + 2.6);
          itemAt = null;
          break;
        case 'crane-cab': // the foot of a portal crane's leg: the ladder up to the cab, the control box at its foot, the load hanging over you
          b.box(x - 1.6, gy + 2.5, z - 2.2, 0.8, 5, 0.8, 0x7a3226, 0x8a3c2e);
          for (let k = 0; k < 8; k++) b.box(x - 1.05, gy + 0.3 + k * 0.6, z - 2.2, 0.06, 0.06, 0.6, 0x3a3c40);
          b.box(x + 0.2, gy + 0.9, z - 2.1, 1.2, 1.8, 0.6, 0xc8a030, 0xd8b040).box(x + 0.2, gy + 1.4, z - 1.78, 0.3, 0.3, 0.06, 0xc82020);
          b.box(x + 0.6, gy + 4.6, z - 0.6, 2.6, 1.2, 1.4, 0x2a4a6a).box(x + 0.6, gy + 6.3, z - 0.6, 0.06, 2.2, 0.06, 0x2a2a2a);
          lamps(id, x + 0.2, z - 1.75, gy + 1.8);
          itemAt = null;
          break;
        case 'fish-stalls': // the fish market's stalls: the slabs knocked over, ice melted on the floor, boxes of fish everywhere
          for (let k = 0; k < 3; k++) b.box(x - 1.6 + k * 1.6, gy + 0.45, z - 2 + (k % 2) * 0.4, 1.3, 0.9, 0.7, 0x6a6c68, 0x8a8c88);
          b.box(x + 1.5, gy + 0.2, z - 0.5, 0.9, 0.4, 0.6, 0x2a5a8a).box(x - 1.2, gy + 0.2, z - 0.2, 0.9, 0.4, 0.6, 0xd8d8d0);
          b.box(x, gy + 0.02, z - 1, 3.2, 0.03, 1.6, 0x5a6a70);
          itemAt = null;
          break;
        case 'ship-horn': // the ship's horn pull at the foot of her gangway: the gangway up her side, the lanyard down to the quay, a bollard
          b.box(x - 0.6, gy + 1.6, z - 2.6, 1.2, 0.12, 3.6, 0x6a6c70).box(x - 0.6, gy + 3.2, z - 4.2, 1.4, 0.12, 0.4, 0x6a6c70);
          b.box(x + 1.1, gy + 2.4, z - 2.4, 0.04, 4.8, 0.04, 0xd8d4c8).box(x + 1.1, gy + 0.9, z - 2.4, 0.2, 0.3, 0.2, 0xc82020);
          b.prism(x - 1.8, gy + 0.4, z - 1.4, 0.4, 0.8, 8, 0x1a1a1a);
          lamps(id, x + 1.1, z - 2.2, gy + 1.2);
          itemAt = null;
          break;
        // ---- Redwater Research
        case 'cure-vault': // the cold store's steel door, frost round its seal, the keycard reader, the racks of vials inside
          b.box(x, gy + 1.5, z - 2.4, 4.4, 3, 0.8, 0xc8ccd0, 0xa8acb0).box(x - 0.3, gy + 1.2, z - 1.98, 1.8, 2.4, 0.06, 0x8a9098);
          b.box(x - 0.3, gy + 1.2, z - 1.94, 1.9, 0.08, 0.04, 0xe8f4ff).box(x + 1.1, gy + 1.3, z - 1.95, 0.3, 0.45, 0.06, 0x1a1a1a);
          b.box(x + 1.1, gy + 1.42, z - 1.9, 0.12, 0.08, 0.04, 0x4cc46a);
          for (let k = 0; k < 5; k++) b.prism(x - 1.6 + k * 0.18, gy + 0.85, z - 1.2, 0.04, 0.16, 6, 0x6ad0ff);
          b.box(x - 1.24, gy + 0.75, z - 1.2, 1, 0.06, 0.3, 0xd8d8d0);
          lamps(id, x + 1.1, z - 1.88, gy + 1.4);
          itemAt = null;
          break;
        case 'lab-bench': // a lab with its door barricaded by a filing cabinet, the benches, a fume cupboard, the scientist behind them
          b.box(x - 0.6, gy + 0.45, z - 2, 4, 0.9, 1, 0xd8d8d0, 0x2a2c30).box(x + 2, gy + 1.2, z - 2.4, 1.2, 2.4, 0.9, 0xc8ccd0);
          b.box(x + 2, gy + 1.4, z - 1.94, 1, 0.9, 0.04, 0x8ad0c0);
          b.box(x - 2.4, gy + 0.65, z - 0.6, 0.6, 1.3, 0.8, 0x5a5c60);
          for (const ox of [-1.4, -0.6, 0.4]) b.prism(x + ox, gy + 1.0, z - 2, 0.06, 0.2, 6, 0x6ad0ff);
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x: x - 0.4, y: z - 2.9 }, 0.4, { leaves: true, scale: t.escort.scale });
          itemAt = null;
          break;
        case 'pad-tent': // the army's tent at the landing ground: its flap tied back, crates, a soldier with the radio
          b.box(x, gy + 1.2, z - 2.3, 4, 2.4, 2.6, 0x4a5230, 0x3f4628).box(x, gy + 1.1, z - 0.98, 1.6, 2.1, 0.04, 0x141410);
          for (const [ox, oz] of [[-2.4, -0.4], [-2.4, 0.4]] as const) b.box(x + ox, gy + 0.3, z + oz, 0.8, 0.6, 0.7, 0x3f4628, 0x4a5230);
          person(id, 'humanMaleA', 'Talk', { x: x + 1.6, y: z - 0.6 }, -0.6);
          lamps(id, x, z - 0.94, gy + 2.2);
          itemAt = null;
          break;
        case 'pad-lights': // the landing lights' generator at the pad's edge, its panel open, a light on its stand, cables across
          b.box(x - 0.6, gy + 0.7, z - 1.6, 2.4, 1.4, 1.2, 0x4a5230, 0x3f4628).box(x + 0.4, gy + 0.95, z - 0.98, 0.6, 0.6, 0.04, 0x1a1a1a);
          b.box(x + 2, gy + 1.5, z - 1.6, 0.1, 3, 0.1, 0x3a3c40).box(x + 2, gy + 3.1, z - 1.4, 0.9, 0.5, 0.4, 0x2a2c30).box(x + 2, gy + 3.1, z - 1.18, 0.8, 0.4, 0.04, 0xe8f0ff);
          b.box(x + 1.2, gy + 0.03, z - 1, 1.8, 0.05, 0.08, 0x111111);
          lamps(id, x + 0.4, z - 0.94, gy + 1);
          itemAt = null;
          break;
        case 'ward-door': // the isolation ward's airlock doors forced open, the plastic sheeting torn, a trolley overturned
          b.box(x, gy + 1.5, z - 2.6, 5, 3, 0.8, 0xc8ccd0, 0xa8acb0).box(x, gy + 1.2, z - 2.18, 2.2, 2.4, 0.04, 0x0a0a0b);
          b.box(x - 0.6, gy + 1.2, z - 2.1, 0.8, 2.3, 0.02, 0xd8e8e8).box(x + 0.9, gy + 0.9, z - 2.1, 0.5, 1.6, 0.02, 0xd8e8e8);
          b.box(x + 1.2, gy + 0.3, z - 0.6, 1.8, 0.6, 0.8, 0xc8ccd0).box(x - 1.4, gy + 0.03, z, 1.2, 0.04, 0.9, 0x5a1010);
          itemAt = null;
          break;
        case 'containment-siren': // the containment siren on its mast by a lab block, the red alarm box at its foot, the glass to break
          b.box(x + 1, gy + 2.5, z - 2, 0.2, 5, 0.2, 0x8a8a86).prism(x + 1, gy + 5.2, z - 2, 0.45, 0.6, 8, 0xc82020, 0xd84030);
          b.box(x, gy + 1.3, z - 1.95, 0.6, 0.7, 0.2, 0xc82020).box(x, gy + 1.3, z - 1.84, 0.4, 0.4, 0.02, 0xe8e8e0);
          lamps(id, x, z - 1.8, gy + 1.3);
          itemAt = null;
          break;
        // ---- Pinecrest Estate
        case 'drain-grille': // a storm drain's grille in the kerb: its steel bars, the padlocked hasp, water running below
          b.box(x, gy + 0.02, z - 1.2, 2.4, 0.04, 1.4, 0x0a0c0e);
          for (let k = 0; k < 7; k++) b.box(x - 1.05 + k * 0.35, gy + 0.06, z - 1.2, 0.08, 0.06, 1.4, 0x4a4c50);
          b.box(x, gy + 0.06, z - 1.95, 2.6, 0.12, 0.12, 0x6a6a66).box(x + 1.1, gy + 0.18, z - 0.5, 0.2, 0.25, 0.1, 0xc8a030);
          lamps(id, x + 1.1, z - 0.4, gy + 0.3);
          itemAt = null;
          break;
        case 'pool-house': // a pool house at the end of the garden: its louvred door ajar, loungers, the housekeeper crouched inside
          b.box(x - 0.6, gy + 1.3, z - 2.6, 4.2, 2.6, 2.4, 0xd8d0c0, 0xe8e0d0).gable(x - 0.6, z - 2.6, 4.6, 2.8, gy + 2.6, 1, true, 0x2a2d33, 0xd8d0c0);
          b.box(x + 0.6, gy + 1.1, z - 1.38, 1, 2.1, 0.04, 0x0a0a0b);
          for (const ox of [-2.2, -1.2]) b.box(x + ox, gy + 0.25, z - 0.4, 0.7, 0.12, 1.8, 0xe8e4da).box(x + ox, gy + 0.45, z - 1.15, 0.7, 0.4, 0.12, 0xe8e4da);
          b.box(x + 1.4, gy + 0.03, z + 1.2, 3, 0.04, 1.6, 0x1d4a5a);
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x: x + 0.6, y: z - 1.9 }, 0.4, { leaves: true, scale: t.escort.scale });
          itemAt = null;
          break;
        case 'clubhouse-door': // the clubhouse's doors barred from inside but for one, chairs stacked against the glass, the secretary
          b.box(x, gy + 1.6, z - 2.4, 5, 3.2, 1, 0xd8d0c0, 0xe8e0d0).box(x, gy + 1.15, z - 1.88, 1.2, 2.3, 0.04, 0x0a0a0b);
          for (const ox of [-1.8, 1.8]) b.prism(x + ox, gy + 1.5, z - 1.5, 0.16, 3, 8, 0xe8e4da);
          b.box(x, gy + 3.1, z - 1.4, 4.2, 0.2, 1.2, 0xe8e4da).box(x, gy + 3.55, z - 1.86, 2.4, 0.5, 0.06, 0x1e3a2a);
          person(id, 'humanMaleA', 'Talk', { x: x - 1.2, y: z - 1 }, -0.6);
          lamps(id, x + 0.9, z - 1.84, gy + 2.3);
          itemAt = null;
          break;
        case 'club-generator': // the standby generator in its green housing behind the clubhouse, the panel open, the pull cord
          b.box(x - 0.6, gy + 0.75, z - 1.6, 2.6, 1.5, 1.3, 0x2a4a34, 0x3a5a44).box(x + 0.5, gy + 1, z - 0.93, 0.6, 0.7, 0.04, 0x1a1a1a);
          b.box(x + 0.5, gy + 1.1, z - 0.9, 0.1, 0.1, 0.06, 0xc82020).box(x - 1.8, gy + 0.4, z - 1, 0.6, 0.8, 0.4, 0xc82020);
          lamps(id, x + 0.5, z - 0.88, gy + 1.2);
          itemAt = null;
          break;
        case 'tennis-net': // the courts' gate off its hinges, lying in the wire, a racket and the balls left on the court
          for (let k = 0; k < 4; k++) b.box(x - 2.4 + k * 1.6, gy + 1.3, z - 2.2, 0.1, 2.6, 0.1, 0x2a2c30);
          b.box(x - 0.8, gy + 1.3, z - 2.2, 4.8, 2.5, 0.03, 0x3a4048);
          { const mk = b.mark(); b.box(x + 1.4, gy + 0.08, z - 0.8, 1.4, 2.4, 0.06, 0x3a4048); b.tiltZ(mk, Math.PI / 2, x + 1.4, gy + 0.08); }
          for (const [ox, oz] of [[-0.6, 0.4], [0.2, 1.1], [-1.4, 1.4]] as const) b.prism(x + ox, gy + 0.06, z + oz, 0.06, 0.12, 6, 0xd8e830);
          itemAt = null;
          break;
        case 'alarm-box': // a villa's wall, the alarm's blue box high on it, a ladder up the wall to it
          b.box(x, gy + 2, z - 2.2, 5, 4, 0.6, 0xd8d0c0, 0xe8e0d0).box(x + 0.6, gy + 3.2, z - 1.86, 0.6, 0.6, 0.12, 0x2a4ac8);
          for (const ox of [0.15, 1.05]) b.box(x + ox, gy + 1.5, z - 1.75, 0.08, 3, 0.08, 0x8a8c90); // a ladder up to it
          for (let k = 0; k < 7; k++) b.box(x + 0.6, gy + 0.3 + k * 0.42, z - 1.75, 0.9, 0.06, 0.06, 0x8a8c90);
          lamps(id, x + 0.6, z - 1.78, gy + 3.2);
          itemAt = null;
          break;
        // ---- the lakeside
        case 'marina-pump': // the marina's fuel pump at the jetty's foot: its hose coiled, the meter dead, the speedboat's red tank
          b.box(x + 1.2, gy + 0.8, z - 1.6, 0.8, 1.6, 0.6, 0xc8c8c0, 0xd8d8d0).box(x + 1.2, gy + 1.3, z - 1.28, 0.5, 0.4, 0.04, 0x1a1c1e);
          b.box(x + 1.2, gy + 1.7, z - 1.6, 0.9, 0.2, 0.7, 0xc82020);
          b.disc(x + 0.5, z - 1.1, 0.4, gy + 0.05, 0x1a1a1a, 10, 0, 3);
          b.box(x - 0.9, gy + 0.25, z - 0.8, 0.7, 0.5, 0.45, 0xc82020, 0xa81a1a).box(x - 0.9, gy + 0.55, z - 0.8, 0.2, 0.1, 0.1, 0x2a2a2a);
          b.box(x - 1, gy + 0.08, z - 2.6, 5, 0.16, 2, 0x3a2c1e, 0x4a3828); // the jetty's end of the pontoon
          lamps(id, x + 1.2, z - 1.25, gy + 1.35);
          itemAt = null;
          break;
        case 'lifeguard-tower': // the lifeguard's tower on the beach: four legs, the ladder, the hut on top, the lifeguard down at the ladder's foot
          for (const [ox, oz] of [[-1, -3], [1, -3], [-1, -1.2], [1, -1.2]] as const) b.box(x + ox, gy + 1.3, z + oz, 0.14, 2.6, 0.14, 0xd8d8d0);
          b.box(x, gy + 2.7, z - 2.1, 2.4, 0.15, 2.2, 0xc8c0a8).box(x, gy + 3.5, z - 2.6, 2.4, 1.5, 1.2, 0xc82020, 0xd8d8d0);
          for (let k = 0; k < 6; k++) b.box(x + 0.3, gy + 0.3 + k * 0.42, z - 0.9 + k * 0.05, 0.6, 0.06, 0.12, 0xd8d8d0);
          b.box(x + 1.5, gy + 0.3, z - 0.3, 0.7, 0.6, 0.06, 0xd86a1a); // a rescue float against a leg
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x: x + 0.3, y: z - 0.3 }, 0.4, { leaves: true, scale: t.escort.scale });
          itemAt = null;
          break;
        case 'club-door': // the sailing club's porch: its door ajar, a burgee on the pole, the steward waiting with a lamp
          b.box(x, gy + 1.6, z - 2.4, 4.4, 3.2, 1, 0x4a3422, 0x3a2a1c).box(x, gy + 1.1, z - 1.88, 1, 2.1, 0.04, 0x0a0806);
          b.box(x, gy + 0.15, z - 1.3, 4.4, 0.3, 1.2, 0x3a2c1e, 0x4a3828);
          b.box(x + 2.6, gy + 2.2, z - 1, 0.08, 4.4, 0.08, 0xd8d8d0).box(x + 2.95, gy + 4.1, z - 1, 0.7, 0.4, 0.03, 0x1e3a8a);
          person(id, 'humanMaleA', 'Talk', { x: x - 1.4, y: z - 1 }, -0.6);
          lamps(id, x - 0.9, z - 1.84, gy + 2.3);
          itemAt = null;
          break;
        case 'boat-winch': // the slipway: the speedboat on its trailer, the winch post at the top, its strap tight to the bow
          b.box(x - 0.4, gy + 0.9, z - 3.2, 1.9, 0.9, 4.6, 0xd8d8d0, 0xe8e8e0).box(x - 0.4, gy + 1.45, z - 3.6, 1.7, 0.2, 2, 0x1a3a6a);
          b.box(x - 0.4, gy + 0.35, z - 3.2, 1.6, 0.2, 5, 0x5a5c60);
          for (const ox of [-1.1, 0.3]) b.disc(x + ox, z - 2.4, 0.35, gy + 0.35, 0x1a1a1a, 8, 0, 4);
          b.box(x - 0.4, gy + 0.6, z - 0.4, 0.2, 1.2, 0.2, 0x5a5c60).box(x - 0.4, gy + 1, z - 0.3, 0.4, 0.25, 0.25, 0x3a3c40);
          b.box(x - 0.4, gy + 0.95, z - 0.88, 0.06, 0.06, 0.9, 0xd8b020);
          lamps(id, x - 0.4, z - 0.15, gy + 1.05);
          itemAt = null;
          break;
        case 'campsite-tents': // the campsite: tents pitched round a dead fire, one flattened, a cool box spilled
          for (const [ox, oz, c] of [[-2, -1.6, 0x3a6a3a], [1.8, -1.8, 0xc86a1a], [0.2, 1.6, 0x2a4a8a]] as const) b.gable(x + ox, z + oz, 1.8, 2.4, gy, 1.2, false, c, c);
          b.disc(x, z, 0.5, gy + 0.03, 0x1a1410, 8, 0.3, 5).box(x + 0.6, gy + 0.2, z + 0.4, 0.6, 0.4, 0.4, 0x2a6ac8);
          itemAt = null;
          break;
        case 'start-cannon': // the sailing club's starting cannon on the end of the club's jetty, the flags for the start
          b.box(x - 0.2, gy + 0.08, z - 1.4, 4, 0.16, 3, 0x3a2c1e, 0x4a3828);
          b.box(x, gy + 0.35, z - 1.4, 0.8, 0.4, 0.7, 0x3a2a1c);
          { const mk = b.mark(); b.prism(x, gy + 0.75, z - 1.4, 0.16, 1.2, 8, 0x8a6a2a, 0xb8902a); b.tiltZ(mk, Math.PI / 2.4, x, gy + 0.75); }
          b.box(x + 1.6, gy + 1.5, z - 2.4, 0.06, 3, 0.06, 0xd8d8d0).box(x + 1.9, gy + 2.7, z - 2.4, 0.6, 0.4, 0.03, 0xd8b020);
          lamps(id, x, z - 1.05, gy + 0.6);
          itemAt = null;
          break;
        // ---- the freight yards
        case 'signal-levers': // the signal box's frame: a row of levers in red and blue and yellow, the dead fuse board on the wall
          b.box(x, gy + 0.5, z - 1.4, 3.6, 1, 0.8, 0x4a3a2a, 0x5a4a38);
          for (let k = 0; k < 8; k++) b.box(x - 1.5 + k * 0.42, gy + 1.4, z - 1.3, 0.08, 1, 0.08, [0xc82020, 0xc82020, 0x2a4ac8, 0xd8b020][k % 4]!);
          b.box(x + 2.2, gy + 1.6, z - 1.9, 1.2, 1.4, 0.2, 0x3a3c40, 0x4a4c50).box(x + 2.2, gy + 1.6, z - 1.78, 1, 1.2, 0.04, 0x1a1a1a);
          lamps(id, x + 2.2, z - 1.74, gy + 1.9);
          itemAt = null;
          break;
        case 'loco-cab': // a locomotive's cab on the track: its door open, the steps up, the co-pilot crouched inside
          b.box(x - 0.5, gy + 1.9, z - 2.4, 5, 2.4, 2.6, 0xb8902a, 0x8a6a1a).box(x - 0.5, gy + 0.4, z - 2.4, 5.4, 0.8, 2.4, 0x1a1a1a);
          b.box(x - 0.5, gy + 2.6, z - 1.08, 3.6, 0.9, 0.04, 0x141a20).box(x + 1.2, gy + 1.7, z - 1.08, 0.9, 1.8, 0.04, 0x0a0a0b);
          for (const y of [0.25, 0.6, 0.95]) b.box(x + 1.2, gy + y, z - 0.95, 0.8, 0.06, 0.3, 0x5a5c60);
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x: x + 1.2, y: z - 1.3 }, 0.4, { leaves: true, scale: t.escort.scale });
          itemAt = null;
          break;
        case 'staging-tent': // the army's tent by the helicopter: its flap tied back, a field table, a soldier with a radio
          b.box(x, gy + 1.2, z - 2.3, 4, 2.4, 2.6, 0x4a5230, 0x3f4628).box(x, gy + 1.1, z - 0.98, 1.6, 2.1, 0.04, 0x141410);
          b.box(x - 1.6, gy + 0.4, z - 0.2, 1.4, 0.08, 0.8, 0x5a4a34).box(x - 1.6, gy + 0.2, z - 0.2, 1.2, 0.4, 0.06, 0x3a2a1c);
          person(id, 'humanMaleA', 'Talk', { x: x + 1.6, y: z - 0.6 }, -0.6);
          lamps(id, x, z - 0.94, gy + 2.2);
          itemAt = null;
          break;
        case 'tank-valve': // the end of a tank wagon, the valve wheel under it, fuel pooled black across the ballast
          { const mk = b.mark(); b.prism(x - 1, gy + 2.1, z - 2, 1.25, 5, 10, 0x4a4a4c, 0x3a3a3c); b.tiltZ(mk, Math.PI / 2, x - 1, gy + 2.1); }
          b.box(x - 1, gy + 0.55, z - 2, 5.4, 0.5, 2.2, 0x1a1a1a).box(x + 0.6, gy + 0.9, z - 0.9, 0.14, 0.8, 0.14, 0x5a5c60);
          b.prism(x + 0.6, gy + 1.35, z - 0.8, 0.35, 0.06, 8, 0xc82020);
          b.disc(x + 0.8, z + 0.4, 1.6, gy + 0.03, 0x0a0a0a, 9, 0.4, 7);
          lamps(id, x + 0.6, z - 0.76, gy + 1.4);
          itemAt = null;
          break;
        case 'goods-shed': // the goods shed's sliding door dragged half open, pallets across it, sacks split on the platform
          b.box(x, gy + 0.5, z - 2.2, 5, 1, 1.6, 0x5a5a58, 0x6a6a66).box(x - 0.8, gy + 2.4, z - 2.9, 3, 2.8, 0.1, 0x4a5a6a);
          for (const [ox, oz] of [[-1.6, -0.4], [1.4, 0.5]] as const) b.box(x + ox, gy + 0.3, z + oz, 1.2, 0.6, 1.2, 0x6a5236, 0x7a6246);
          b.box(x + 0.3, gy + 0.15, z - 0.6, 0.8, 0.3, 0.5, 0xc8b890).box(x - 0.2, gy + 0.12, z + 1.1, 0.6, 0.24, 0.4, 0xc8b890);
          itemAt = null;
          break;
        case 'loco-horn': // a shunting engine, small and yellow, its cab door open, the horns on its roof
          b.box(x - 1.6, gy + 1.5, z - 1.8, 2.6, 2.2, 5.4, 0xd8b020, 0xb8902a).box(x - 1.6, gy + 2.9, z, 2.6, 1.2, 1.6, 0xd8b020, 0x8a6a1a);
          b.box(x - 1.6, gy + 0.3, z - 1.2, 2.8, 0.6, 6.4, 0x1a1a1a);
          for (const oz of [-0.3, 0.3]) b.prism(x - 1.6, gy + 3.7, z + oz, 0.12, 0.4, 6, 0x8a8c90);
          b.box(x - 0.28, gy + 2.4, z + 0.3, 0.04, 1.6, 0.8, 0x0a0a0b);
          lamps(id, x - 0.26, z + 0.3, gy + 2.2);
          itemAt = null;
          break;
        // ---- the red zone
        case 'armoury-cage': // the army's armoury: a steel mesh cage against a wall, ammunition boxes stacked in it, the padlock
          b.box(x, gy + 1.3, z - 1.6, 3.4, 2.6, 0.08, 0x5a5c60).box(x - 1.7, gy + 1.3, z - 0.9, 0.08, 2.6, 1.4, 0x5a5c60).box(x + 1.7, gy + 1.3, z - 0.9, 0.08, 2.6, 1.4, 0x5a5c60);
          for (let k = 0; k < 6; k++) b.box(x - 1.5 + k * 0.6, gy + 1.3, z - 0.2, 0.05, 2.6, 0.05, 0x7a7c80);
          b.box(x, gy + 2.6, z - 0.2, 3.4, 0.08, 0.08, 0x7a7c80).box(x, gy + 0.05, z - 0.2, 3.4, 0.08, 0.08, 0x7a7c80);
          for (const [ox, oy] of [[-0.9, 0.2], [-0.2, 0.2], [0.6, 0.2], [-0.5, 0.6]] as const) b.box(x + ox, gy + oy, z - 1, 0.65, 0.38, 0.4, 0x3f4628, 0x4a5230);
          b.box(x + 0.4, gy + 1.1, z - 0.12, 0.2, 0.25, 0.08, 0xc8a030);
          lamps(id, x + 0.4, z - 0.05, gy + 1.15);
          itemAt = null;
          break;
        case 'stand-tunnel': // the players' tunnel under a stand: its concrete mouth, the dark inside, the nurse crouched in it
          b.box(x - 2.2, gy + 1.5, z - 2, 1, 3, 2.4, 0x6a6a66).box(x + 1.2, gy + 1.5, z - 2, 1, 3, 2.4, 0x6a6a66).box(x - 0.5, gy + 3.2, z - 2, 4.4, 0.4, 2.4, 0x6a6a66, 0x7a2222);
          b.box(x - 0.5, gy + 1.5, z - 3.1, 2.4, 3, 0.1, 0x0a0a0b);
          b.box(x + 0.4, gy + 0.3, z - 0.6, 0.9, 0.6, 2, 0xd8d8d0).box(x + 0.4, gy + 0.65, z - 1.5, 0.9, 0.1, 0.3, 0xc82020); // a stretcher
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x: x - 0.8, y: z - 2.2 }, 0.4, { leaves: true, scale: t.escort.scale });
          itemAt = null;
          break;
        case 'command-post': // the command post: a ring of sandbags, a table with the radio and the maps, a soldier still at it
          for (const [ox, oz, w, d] of [[0, -2.4, 4.4, 0.7], [-2.2, -1.2, 0.7, 2.4], [2.2, -1.2, 0.7, 2.4]] as const) b.box(x + ox, gy + 0.55, z + oz, w, 1.1, d, 0x6e6046, 0x7d6e52);
          b.box(x - 0.6, gy + 0.75, z - 1.4, 1.8, 0.08, 0.9, 0x5a4a34).box(x - 0.6, gy + 0.37, z - 1.4, 1.6, 0.74, 0.08, 0x3a2a1c);
          b.box(x - 1, gy + 0.95, z - 1.4, 0.5, 0.35, 0.3, 0x3a4a2a).box(x - 0.2, gy + 0.8, z - 1.4, 0.7, 0.02, 0.5, 0xd8d0b0);
          person(id, 'humanMaleA', 'Talk', { x: x + 1.2, y: z - 0.6 }, -0.6);
          lamps(id, x - 1, z - 1.2, gy + 1.15);
          itemAt = null;
          break;
        case 'boom-gate': // the checkpoint's barrier: its post and counterweight, the striped arm down, the hand winch, the booth
          b.box(x - 1.4, gy + 0.6, z - 0.8, 0.5, 1.2, 0.5, 0xd8d8d0).box(x - 1.9, gy + 1.0, z - 0.8, 0.6, 0.5, 0.5, 0x3a3a3c);
          for (let k = 0; k < 6; k++) b.box(x - 0.9 + k * 0.6, gy + 1.0, z - 0.8, 0.6, 0.14, 0.14, k % 2 ? 0xd8d8d0 : 0xc82020);
          b.box(x - 1.4, gy + 0.8, z - 0.45, 0.3, 0.3, 0.2, 0x5a5c60).box(x - 1.25, gy + 0.8, z - 0.3, 0.05, 0.05, 0.4, 0x8a8c90);
          b.box(x + 2.6, gy + 1.2, z - 2, 1.6, 2.4, 1.6, 0x4a5230, 0x3f4628).box(x + 2.6, gy + 1.6, z - 1.19, 1, 0.6, 0.04, 0x14171c);
          lamps(id, x - 1.4, z - 0.32, gy + 0.85);
          itemAt = null;
          break;
        case 'mall-doors': // the shopping centre's doors: glass smashed out of their frames, trolleys on their sides, bags dropped
          b.box(x, gy + 1.4, z - 2, 4.2, 0.12, 0.12, 0x9a9ca0).box(x, gy + 2.8, z - 2, 4.4, 0.2, 0.3, 0x9a9ca0);
          for (const ox of [-2.1, -0.7, 0.7, 2.1]) b.box(x + ox, gy + 1.4, z - 2, 0.12, 2.8, 0.12, 0x9a9ca0);
          for (const [ox, oz] of [[-1.4, -0.4], [1.2, 0.6]] as const) b.box(x + ox, gy + 0.3, z + oz, 0.9, 0.6, 1.3, 0x8a8c90).box(x + ox, gy + 0.02, z + oz + 0.8, 0.6, 0.04, 0.04, 0x2a2a2a);
          b.box(x + 0.2, gy + 0.2, z - 0.8, 0.5, 0.4, 0.3, 0xd8c8a0).box(x - 0.4, gy + 0.15, z + 1.2, 0.4, 0.3, 0.3, 0xc82a20);
          itemAt = null;
          break;
        case 'car-alarm': // a car on the deck, its bonnet up, a box wired into it, its hazard lights going
          b.box(x - 1.6, gy + 0.6, z - 1.2, 1.9, 0.9, 4.2, 0x2a4a6a, 0x3a5a7a).box(x - 1.6, gy + 1.3, z - 1.4, 1.7, 0.6, 2.2, 0x1a2a3a);
          b.box(x - 1.6, gy + 1.5, z + 0.6, 1.7, 0.08, 1.2, 0x2a4a6a);
          b.box(x - 0.4, gy + 0.9, z + 0.6, 0.4, 0.3, 0.3, 0x2a2a2a).box(x - 0.6, gy + 0.85, z + 0.4, 0.05, 0.05, 0.5, 0xc82020);
          lamps(id, x - 0.75, z + 0.95, gy + 0.8);
          itemAt = null;
          break;
        // ---- ground zero
        case 'cold-room': { // the cold room's steel door in a slab of the Institute, frost on it, its card reader blinking
          b.box(x, gy + 1.6, z - 1.3, 3.6, 3.2, 0.6, 0x8a8c90, 0x9a9ca0).box(x, gy + 1.2, z - 0.98, 1.6, 2.3, 0.06, 0xb8c8d0);
          b.box(x + 1.1, gy + 1.3, z - 0.96, 0.3, 0.45, 0.06, 0x1a1a1a).box(x - 0.6, gy + 2.4, z - 0.97, 0.7, 0.7, 0.04, 0xe8c020);
          lamps(id, x + 1.1, z - 0.92, gy + 1.4);
          itemAt = null;
          break;
        }
        case 'ward-tent': // a quarantine tent's plastic walls, slit open, an overturned cot, the doctor crouched behind it
          b.box(x - 1.4, gy + 1.3, z - 2.4, 4.2, 2.6, 0.05, 0xc8d0d0).box(x - 3.5, gy + 1.3, z - 1.4, 0.05, 2.6, 2, 0xc8d0d0);
          b.box(x - 1.8, gy + 0.4, z - 1.3, 2, 0.5, 0.9, 0x6a7a70).box(x - 0.5, gy + 0.9, z - 1.9, 0.05, 1.8, 0.05, 0x9a9da3);
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x: x - 1.8, y: z - 2.0 }, 0.4, { leaves: true, scale: t.escort.scale });
          itemAt = null;
          break;
        case 'decon-tent': // the decontamination tent: white, a shower frame at its mouth, a soldier in a mask waiting
          b.box(x, gy + 1.3, z - 2.3, 3.8, 2.6, 2.4, 0xd8dcd8, 0xe8ece8).box(x, gy + 1.3, z - 1.08, 1.6, 2.2, 0.04, 0x1a2a2a);
          for (const ox of [-0.9, 0.9]) b.box(x + ox, gy + 1.2, z - 0.4, 0.08, 2.4, 0.08, 0x8a8c90);
          b.box(x, gy + 2.4, z - 0.4, 1.9, 0.08, 0.08, 0x8a8c90).box(x, gy + 0.03, z - 0.4, 2, 0.04, 1.2, 0xe8c020);
          person(id, 'humanMaleA', 'Talk', { x: x + 1.6, y: z - 0.6 }, -0.6);
          lamps(id, x, z - 1.04, gy + 2.3);
          itemAt = null;
          break;
        case 'floodlight-gen': // a generator on its trailer, cables out to a floodlight mast, dark
          b.box(x - 1.2, gy + 0.8, z - 0.9, 2.4, 1.2, 1.3, 0x4a5a3a, 0x5a6a4a).box(x - 1.2, gy + 0.2, z - 0.9, 2.6, 0.2, 1.4, 0x2a2a2a);
          b.box(x + 1.3, gy + 3, z - 1.2, 0.2, 6, 0.2, 0x5a5c60).box(x + 1.3, gy + 6.1, z - 1.2, 1.6, 0.6, 0.4, 0x3a3c40);
          b.ribbon([{ x: x - 0.1, y: z - 0.9 }, { x: x + 0.6, y: z - 0.2 }, { x: x + 1.3, y: z - 1.1 }], 0.1, gy + 0.04, 0x1a1a1a);
          lamps(id, x - 0.4, z - 0.24, gy + 1.1);
          itemAt = null;
          break;
        case 'ward-cots': // the ward's cots overturned in the dust, a drip stand down, biohazard bags split open
          b.box(x - 1.4, gy + 0.35, z - 1, 2, 0.5, 0.9, 0x6a7a70).box(x + 1.2, gy + 0.2, z + 0.6, 0.9, 0.4, 2, 0x6a7a70);
          b.box(x + 0.2, gy + 0.05, z - 1.6, 0.05, 0.05, 1.6, 0x9a9da3);
          for (const [ox, oz] of [[-2, 0.8], [0.4, 1.4]] as const) b.box(x + ox, gy + 0.25, z + oz, 0.7, 0.5, 0.6, 0xe8c020, 0xd8b010);
          itemAt = null;
          break;
        case 'speaker-truck': // an army truck, its doors open, loudspeaker horns on a frame on its roof
          b.box(x - 1.8, gy + 1.4, z - 1.6, 2.6, 2.4, 6, 0x3f4628, 0x4a5230).box(x - 1.8, gy + 2.8, z - 1.6, 1.4, 0.15, 1.4, 0x2a2a2a);
          for (const oz of [-0.5, 0.5]) b.box(x - 1.8, gy + 3.1, z - 1.6 + oz, 0.5, 0.5, 0.7, 0x8a8c90);
          b.box(x - 0.4, gy + 1.0, z + 0.6, 0.08, 1.2, 0.9, 0x3f4628);
          lamps(id, x - 0.45, z + 0.6, gy + 1.3);
          itemAt = null;
          break;
        // ---- the burnt mile
        case 'field-radio': // the signaller where he fell against the sandbags, his radio set beside him, its handset off the hook
          b.box(x - 0.2, gy + 0.3, z - 1.2, 3, 0.6, 0.7, 0x6e6046, 0x7d6e52).box(x + 0.6, gy + 0.35, z - 0.5, 0.6, 0.7, 0.4, 0x3a4a2a, 0x4a5a3a);
          b.box(x + 0.6, gy + 1.1, z - 0.55, 0.03, 0.9, 0.03, 0x9a9da3).box(x + 0.2, gy + 0.05, z - 0.2, 0.25, 0.08, 0.12, 0x1a1a1a);
          person(id, 'humanMaleA', 'Death', { x: x - 0.9, y: z - 0.3 }, 0.4, { once: true });
          lamps(id, x + 0.75, z - 0.29, gy + 0.6);
          itemAt = null;
          break;
        case 'fire-engine': // a fire engine burnt where it stood, its hose run out across the street, the firefighter under it
          b.box(x - 1.6, gy + 1.5, z - 1.8, 2.6, 3, 7, 0x6a1a16, 0x4a1210).box(x - 1.6, gy + 3.1, z - 1.8, 0.9, 0.2, 5.6, 0x8a8a84);
          b.ribbon([{ x: x - 0.2, y: z + 1.4 }, { x: x + 0.8, y: z + 0.6 }, { x: x + 1.2, y: z + 2.2 }], 0.18, gy + 0.05, 0xc8b07a);
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x: x - 0.1, y: z - 0.8 }, -1.2, { leaves: true, scale: t.escort.scale });
          itemAt = null;
          break;
        case 'aid-post': { // the army's first-aid post: a tent, its front tied back, a red cross on it, a stretcher, the medic
          b.box(x, gy + 1.1, z - 2.2, 3.6, 2.2, 2.6, 0x4a5a38, 0x5a6a48).box(x, gy + 1.3, z - 0.88, 1.4, 1.8, 0.04, 0x0e0e0c);
          b.box(x, gy + 2.5, z - 2.2, 0.9, 0.25, 0.05, 0xc82a20).box(x, gy + 2.5, z - 2.2, 0.25, 0.9, 0.05, 0xc82a20);
          b.box(x + 2.2, gy + 0.35, z - 1.2, 0.7, 0.12, 2, 0x5a6a48);
          person(id, 'humanFemaleA', 'Talk', { x: x - 1.2, y: z - 0.4 }, 0.3);
          lamps(id, x + 1.4, z - 0.88, gy + 2);
          itemAt = null;
          break;
        }
        case 'gas-wheel': // a gas main come up out of the ground, a big valve wheel on it, the warning plate
          b.box(x - 1.4, gy + 0.6, z - 0.6, 3, 0.7, 0.7, 0xb8902a, 0xc8a03a).box(x, gy + 1.2, z - 0.6, 0.3, 1.2, 0.3, 0x3a3a3a);
          b.box(x, gy + 1.9, z - 0.6, 1.3, 0.12, 1.3, 0x8a2a22).box(x, gy + 1.9, z - 0.6, 0.12, 0.2, 0.12, 0x1a1a1a);
          b.box(x - 1.2, gy + 1.2, z - 0.24, 0.6, 0.4, 0.03, 0xe8c020);
          itemAt = null;
          break;
        case 'tram-door': // the tram's front door torn off, its glass across the setts, a ticket machine on its side
          b.box(x - 1.2, gy + 0.08, z + 0.4, 1.0, 0.1, 2.4, 0x2a2420).box(x + 0.9, gy + 0.3, z - 0.3, 0.6, 0.6, 0.4, 0x5a5c60);
          for (const [ox, oz] of [[-1.6, 0.2], [-0.4, 1.1], [0.5, -0.9], [1.4, 0.6], [-0.9, -1.2], [0.2, 0.3]] as const) b.box(x + ox, gy + 0.03, z + oz, 0.3, 0.03, 0.2, 0x8a9aa0);
          itemAt = null;
          break;
        case 'siren-pole': // the fire station's siren up on its pole, the switch box at the foot of it, a red lamp
          b.box(x - 0.4, gy + 3, z - 0.8, 0.2, 6, 0.2, 0x5a5c60).box(x - 0.4, gy + 6.2, z - 0.8, 0.8, 0.5, 0.8, 0x8a8c90);
          b.box(x - 0.4, gy + 1.3, z - 0.62, 0.6, 0.8, 0.25, 0x8a2a22, 0x9a3a32);
          lamps(id, x - 0.4, z - 0.48, gy + 1.5);
          itemAt = null;
          break;
        // ---- the drowned quarter
        case 'pump-board': // the pumping station's switchboard on the wall of its engine house: brass, a big lever, the fuse holders empty
          b.box(x, gy + 1.8, z - 0.9, 2.6, 3.6, 0.4, 0x5a3024).box(x, gy + 1.5, z - 0.6, 1.8, 1.6, 0.2, 0x2a2a2a, 0x3a3a3a);
          for (let k = 0; k < 3; k++) b.box(x - 0.5 + k * 0.5, gy + 1.7, z - 0.48, 0.24, 0.4, 0.06, 0xb8902a);
          b.box(x + 0.7, gy + 1.2, z - 0.45, 0.08, 0.8, 0.08, 0xc8c8c0).box(x + 0.7, gy + 1.62, z - 0.4, 0.3, 0.12, 0.12, 0x1a1a1a);
          lamps(id, x - 0.6, z - 0.47, gy + 2.2);
          itemAt = null;
          break;
        case 'bell-rope': // the church's west door open, the bell rope hanging just inside it, a lamp in the porch
          doorway(t, 0xffd890, 0x6a6660, null, (d) => { d.box(0.3, 2.2, -0.6, 0.06, 3.4, 0.06, 0xc8b07a).box(0.3, 0.6, -0.6, 0.14, 0.6, 0.14, 0x8a2a22).box(0, 3.6, 0.15, 3.2, 0.3, 0.3, 0x5a5650); });
          itemAt = null;
          break;
        case 'boat-shed': // a boat shed's open front, a boat on trestles in it, the ferryman crouched behind the hull
          b.box(x - 1.4, gy + 2.2, z - 1.6, 4.6, 0.2, 2.4, 0x3a3c40).box(x - 3.6, gy + 1.1, z - 1.6, 0.2, 2.2, 2.4, 0x4a3a2a).box(x + 0.8, gy + 1.1, z - 1.6, 0.2, 2.2, 2.4, 0x4a3a2a);
          b.box(x - 1.4, gy + 0.9, z - 1.1, 3.4, 0.6, 1.1, 0x2a5a7a, 0x3a2a1c);
          for (const ox of [-2.6, -0.2]) b.box(x + ox, gy + 0.3, z - 1.1, 0.15, 0.6, 1.0, 0x5a4a3a);
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x: x - 1.4, y: z - 2.2 }, 2.6, { leaves: true, scale: t.escort.scale });
          itemAt = null;
          break;
        case 'relief-tent': // the relief centre's door, a red cross over it, the medic waiting in the doorway
          doorway(t, 0xfff0d0, 0x5a6a48, 'humanFemaleA', (d) => { d.box(0, 2.9, 0.2, 0.9, 0.25, 0.05, 0xc82a20).box(0, 2.9, 0.21, 0.25, 0.9, 0.05, 0xc82a20); });
          itemAt = null;
          break;
        case 'market-stalls': // market stalls overturned, a striped awning down in the water, crates of rotten fruit
          b.box(x - 1.5, gy + 0.5, z - 1.2, 2.4, 1, 1.1, 0x5a4a3a).box(x - 1.5, gy + 1.9, z - 1.2, 2.6, 0.08, 1.4, 0x2a6a4a);
          b.box(x + 1.4, gy + 0.2, z - 0.8, 2.2, 0.4, 1, 0x5a4a3a).box(x + 1.4, gy + 0.05, z + 0.4, 2.6, 0.06, 1.4, 0xc8c0a8);
          for (const [ox, oz] of [[0.2, 0.9], [-2.2, 0.6]] as const) b.box(x + ox, gy + 0.25, z + oz, 0.6, 0.5, 0.45, 0x7a5a32, 0x6a7a2a);
          itemAt = null;
          break;
        case 'lock-wheel': // the lock's winding gear on its iron post, its wheel, the chain down to the paddles
          b.prism(x, gy + 0.6, z - 0.6, 0.3, 1.2, 8, 0x2a2c2e).box(x, gy + 1.35, z - 0.6, 0.9, 0.3, 0.5, 0x2a2c2e);
          b.box(x + 0.55, gy + 1.35, z - 0.6, 0.08, 1.1, 1.1, 0x8a2a22).box(x + 0.55, gy + 1.35, z - 0.6, 0.1, 0.12, 0.12, 0xb8902a);
          b.box(x - 0.2, gy + 0.6, z - 1.1, 0.06, 1.2, 0.06, 0x5a5c60);
          itemAt = null;
          break;
        // ---- the salt flats
        case 'motel-office': // the motel office's door, OFFICE lit over it, the flare gun dropped on the step
          doorway(t, 0xffe0a0, 0x8a8478, null, (d) => { d.box(0, 3.5, 0.2, 2.2, 0.5, 0.1, 0x1a2a3a); });
          if (t.door) add(id, basic(new MeshBuilder().box(0, 0, 0, 1.6, 0.3, 0.05, 0xff4a8a)), t.door.x, t.door.y + (t.pos.y > t.door.y ? 0.25 : -0.25), 0, false, { scenery: true, always: true, y: gy + 3.5 });
          itemAt = { x: t.pos.x + 0.4, z: t.pos.y + 0.3, yaw: 0.6 };
          break;
        case 'landing-mark': { // a big H painted in a circle on the salt, cones round it; once fired, a flare burning on it
          const mark = new MeshBuilder().disc(0, 0, 2.3, 0.02, 0xe8e4d8, 20).disc(0, 0, 2.0, 0.025, 0x8a877e, 20);
          mark.floor(-1.0, -1.2, -0.6, 1.2, 0.03, 0xe8e4d8).floor(0.6, -1.2, 1.0, 1.2, 0.03, 0xe8e4d8).floor(-0.6, -0.2, 0.6, 0.2, 0.03, 0xe8e4d8);
          for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; mark.cone(Math.cos(a) * 2.7, 0, Math.sin(a) * 2.7, 0.25, 0.6, 6, 0xff6a1a, 0xffffff); }
          add(id, new Mesh(mark.build(), new MeshLambertMaterial({ vertexColors: true })), x, z, 0, false, { scenery: true, always: true });
          add(id, burningFlare(), x, z, 0, true, { burning: true });
          itemAt = null;
          break;
        }
        case 'fuel-bowser': // a fuel bowser on its wheels, a hose coiled on it, its gauge lamp
          b.box(x - 1.4, gy + 1.25, z - 1, 1.5, 1.2, 3.2, 0xd8c020, 0xe8d030).box(x - 1.4, gy + 0.5, z - 1, 1.6, 0.3, 3.4, 0x2a2b2e);
          for (const [ox, oz] of [[-0.8, -2], [0.8, -2], [-0.8, 0], [0.8, 0]] as const) b.box(x - 1.4 + ox, gy + 0.35, z - 1 + oz + 1, 0.3, 0.7, 0.7, 0x0b0b0c);
          b.prism(x - 0.3, gy + 0.9, z + 0.5, 0.35, 0.3, 8, 0x1a1a1a);
          lamps(id, x - 1.4, z + 0.75, gy + 1.6);
          itemAt = null;
          break;
        case 'timing-tower': // the legs and ladder of a small tower, and the mechanic crouched under it
          for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box(x - 1.2 + ox, gy + 2, z - 1.2 + oz, 0.16, 4, 0.16, 0x8a8c90);
          b.box(x - 1.2, gy + 4.1, z - 1.2, 2.6, 0.2, 2.6, 0x5a5c60).box(x - 0.1, gy + 2, z - 0.15, 0.5, 4, 0.06, 0x3a3c40);
          if (t.escort) person(id, t.escort.skin, 'Kneel', { x: x - 1.2, y: z - 1.2 }, 2.4, { leaves: true, scale: t.escort.scale });
          itemAt = null;
          break;
        case 'diner-door': // the diner's door, its windows warm, the cook waiting with a shotgun
          doorway(t, 0xffd080, 0xc8c0b0, 'humanMaleA', (d) => { d.box(0, 3.4, 0.3, 3.4, 0.4, 0.6, 0xc82a20); });
          itemAt = null;
          break;
        case 'salt-works': // a hopper on legs, salt spilled under it, a barrow on its side
          for (const [ox, oz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]] as const) b.box(x - 1.5 + ox, gy + 1.2, z - 1.5 + oz, 0.14, 2.4, 0.14, 0x5a5c60);
          b.box(x - 1.5, gy + 2.8, z - 1.5, 2.2, 1.2, 2.2, 0x6a6c70).cone(x - 1.5, gy, z - 1.5, 1.4, 0.6, 8, 0xd8d4ca, 0xf0eee8);
          b.box(x + 1.2, gy + 0.3, z + 0.6, 1.4, 0.5, 0.7, 0x4a6a8a);
          itemAt = null;
          break;
        case 'strip-radio': // a radio set on a table outside the strip's hut, its long aerial up, the windsock behind
          b.box(x, gy + 0.75, z, 1.6, 0.08, 0.8, 0x8a8c90).box(x - 0.7, gy + 0.37, z, 0.08, 0.74, 0.7, 0x5a5c60).box(x + 0.7, gy + 0.37, z, 0.08, 0.74, 0.7, 0x5a5c60);
          b.box(x - 0.2, gy + 0.95, z, 0.7, 0.32, 0.4, 0x2a3a4a, 0x3a4a5a).box(x - 0.45, gy + 2.2, z - 0.1, 0.03, 2.5, 0.03, 0x9a9da3);
          b.box(x - 2.4, gy + 2, z - 1.5, 0.1, 4, 0.1, 0xd0d0d0).box(x - 1.8, gy + 3.6, z - 1.5, 1.2, 0.35, 0.35, 0xff7a1a);
          lamps(id, x + 0.1, z + 0.21, gy + 1.0);
          itemAt = null;
          break;
        default: break; // jerrycans, medkit: just the thing itself
      }
      if (def.item && itemAt) add(id, storyItem(def.item as StoryItem), itemAt.x, itemAt.z, itemAt.yaw ?? 0.4, false, itemAt.y !== undefined ? { y: itemAt.y } : {});
      const on = t.door ?? (def.item && itemAt ? { x: itemAt.x, y: itemAt.z } : { x, y: z });
      this.jobs.set(id, { x: on.x, y: on.y, kneel: !STAND_SCENES.includes(def.scene) });
      const piece = def.parts?.item as StoryItem | undefined;
      if (piece) t.parts?.forEach((q, i) => add(id, storyItem(piece), q.x + 1.2, q.y + 1.2, i * 1.3, false, { part: i }));
    }
    if (b.triangles) out.add(new Mesh(b.build(), (this.city!.group.children[0] as Mesh).material as Material));
    return out;
  }

  /** What you are working on, if you are at a job: the step's thing, the house, the survivor, the car you are filling. */
  private jobAt(s: GameState): Vec2 | null {
    if (s.hold.taskId !== null) return this.jobs.get(s.hold.taskId) ?? null;
    const w = s.work;
    if (!w) return null;
    if (w.kind === 'search') return s.houses.find((h) => h.id === w.id)?.pos ?? null;
    if (w.kind === 'open') return s.crates.find((c) => c.id === w.id)?.pos ?? null;
    if (w.kind === 'talk') return s.survivors.find((v) => v.id === w.id)?.pos ?? null;
    if (w.kind === 'refuel') return s.vehicles.find((v) => v.id === w.id)?.pos ?? null;
    return null;
  }

  /** Put the ghost being raced at `p` (null: none now), `alpha` 0..1 as it fades at the end of its route. */
  ghostAt(p: Vec2 | null, alpha: number, dt: number): void {
    if (!p || alpha <= 0) { if (this.ghost) { this.ghost.actor.root.visible = false; this.ghost.last = null; } return; }
    if (!this.ghost) {
      const actor = new Actor(this.assets, 'humanMaleA');
      const mat = actor.ownMaterial();
      if (mat) { mat.transparent = true; mat.depthWrite = false; mat.color.setHex(0xbcd8ff); mat.emissive?.setHex(0x22344a); }
      this.scene.add(actor.root);
      this.ghost = { actor, mat, last: null, speed: 0, heading: 0 };
    }
    const g = this.ghost, last = g.last ?? p, moved = Math.hypot(p.x - last.x, p.y - last.y);
    g.speed += ((dt > 0 ? Math.min(moved / dt, 8) : 0) - g.speed) * Math.min(1, dt * 6);
    if (moved > 0.01) g.heading = Math.atan2(p.y - last.y, p.x - last.x);
    g.last = { x: p.x, y: p.y };
    g.actor.root.visible = true;
    if (g.mat) g.mat.opacity = 0.42 * alpha;
    g.actor.locomote(g.speed);
    g.actor.update(p.x, p.y, g.heading, dt, true);
  }

  /** Where a point on the ground is on screen, in CSS pixels (null if it is behind the camera). */
  projectPx(p: Vec2, height = 0): { x: number; y: number } | null {
    const v = new Vector3(p.x, height, p.y).project(this.camera);
    return v.z < 1 ? { x: (v.x * 0.5 + 0.5) * this.size.w, y: (-v.y * 0.5 + 0.5) * this.size.h } : null;
  }

  private screenPoint(p: Vec2): Vector3 {
    return new Vector3(p.x, 0, p.y).project(this.camera);
  }

  /** Angle in screen space (radians, 0 = right, clockwise positive like CSS) from one world point to another. */
  screenAngle(from: Vec2, to: Vec2): number {
    const a = this.screenPoint(from), b = this.screenPoint(to);
    return Math.atan2(-(b.y - a.y), b.x - a.x);
  }

  /** Horizontal screen position of a world point, -1 (left) to 1 (right). Used for stereo panning. */
  screenX(p: Vec2): number {
    return Math.max(-1, Math.min(1, this.screenPoint(p).x));
  }

  /** True if a world point is inside the current view (with margin in NDC units). */
  onScreen(p: Vec2, margin = 0.8): boolean {
    const v = this.screenPoint(p);
    return v.z < 1 && Math.abs(v.x) < margin && Math.abs(v.y) < margin;
  }

  /** Visual reactions to this frame's events (tracers, blood, crashes). */
  react(s: GameState, events: readonly GameEvent[]): void {
    const swung = events.find((e): e is Extract<GameEvent, { type: 'swing' }> => e.type === 'swing');
    for (const e of events) {
      switch (e.type) {
        case 'shot': {
          const fire = e.weapon === 'flamer', dx = e.to.x - e.from.x, dy = e.to.y - e.from.y, d = Math.hypot(dx, dy) || 1;
          if (e.shooter !== undefined && e.shooter !== s.cur.id) { // rooms: someone else's gun, not yours
            if (fire) this.effects.flame(new Vector3(e.from.x, 1.3, e.from.y), dx / d, dy / d, GUNS.flamer.range);
            else this.effects.shot(new Vector3(e.from.x, 1.3, e.from.y), new Vector3(e.to.x, 1.3, e.to.y));
            break;
          }
          this.lastShot = this.time;
          if (fire) this.effects.flame(this.muzzle(s), dx / d, dy / d, GUNS.flamer.range); // a jet of fire, not a tracer
          else this.effects.shot(this.muzzle(s), new Vector3(e.to.x, 1.3, e.to.y));
          this.shake(e.weapon === 'shotgun' || e.weapon === 'hunting' ? 0.25 : e.weapon === 'revolver' ? 0.2 : e.weapon === 'crossbow' ? 0.04 : fire ? 0.03 : 0.08);
          this.player.setUpper('ShootUpper', { restart: true, timeScale: 1.6 });
          break;
        }
        case 'zombie-hurt': case 'zombie-killed': {
          const z = s.zombies.find((q) => q.id === e.id);
          if (!z) break;
          const at = new Vector3(z.pos.x, 1.4, z.pos.y);
          if (swung && swung.weapon !== 'chainsaw') { // a blow: blood thrown the way it drove, and a dull puff where it landed
            const dx = z.pos.x - s.player.pos.x, dy = z.pos.y - s.player.pos.y, d = Math.hypot(dx, dy) || 1;
            this.effects.spray(at, dx / d, dy / d, 0x6e0808, e.type === 'zombie-killed' ? 14 : 8, swung.weapon === 'sledge' || swung.weapon === 'bat' || swung.weapon === 'axe' ? 6 : 4.5);
            this.effects.burst(at, 0xb9a890, 3, 1.5);
          } else this.effects.burst(at, 0x7a0a0a, e.type === 'zombie-killed' ? 12 : 6, 4);
          break;
        }
        case 'vehicle-crash': {
          const v = s.vehicles.find((q) => q.id === e.id);
          if (v && e.force > 4) { this.effects.burst(new Vector3(v.pos.x, 1, v.pos.y), 0xffb040, 10, 6); this.shake(Math.min(1, e.force / 12)); }
          break;
        }
        case 'lunge': if (e.seat === s.cur.id) { this.lungeAt = this.time; this.lungeFresh = true; } break;
        case 'reload': this.player.setUpper('ReloadUpper', { timeScale: 1.667 / gunStats(s.arsenal, e.weapon).reload }); break;
        case 'throw': this.lastSwing = this.time; this.player.setUpper('Swing2Upper', { restart: true, timeScale: 1.4 }); break;
        case 'bottle-smash': this.effects.burst(new Vector3(e.pos.x, 0.4, e.pos.y), 0x9fd8b0, 12, 3); this.waves.ring(e.pos.x, e.pos.y, 9, 0x6f9a80); break;
        case 'blast': {
          this.effects.blast(new Vector3(e.pos.x, 0.5, e.pos.y));
          this.waves.ring(e.pos.x, e.pos.y, GRENADE_RADIUS, 0xffa040, 0.5);
          this.waves.ring(e.pos.x, e.pos.y, 20, 0xff6a3a, 1.0);
          const d = Math.hypot(e.pos.x - s.player.pos.x, e.pos.y - s.player.pos.y);
          this.shake(Math.max(0.15, 0.7 - d / 30));
          break;
        }
        case 'fire': this.effects.burst(new Vector3(e.pos.x, 0.4, e.pos.y), 0xff9a30, 14, 4); this.waves.ring(e.pos.x, e.pos.y, FIRE_LURE, 0xff8a40, 0.9); break;
        case 'scream': this.waves.ring(e.pos.x, e.pos.y, 16, 0xff5a4a, 1.1); this.waves.ring(e.pos.x, e.pos.y, 9, 0xffb0a0, 0.7); break;
        case 'cough':
          if (e.who === null) { this.coughT = 0.55; this.waves.ring(e.pos.x, e.pos.y, COUGH_NOISE, 0x566a48, 0.6); }
          else this.waves.ring(e.pos.x, e.pos.y, 2.2, 0x4a5a40, 0.5);
          break;
        case 'dormant-wake': {
          const z = s.zombies.find((q) => q.id === e.id);
          if (z) this.effects.burst(new Vector3(z.pos.x, 0.5, z.pos.y), 0x3a3a34, 10, 3);
          break;
        }
        case 'burst': this.effects.burst(new Vector3(e.pos.x, 0.3, e.pos.y), 0x2a2620, 16, 4); break;
        case 'antiviral': if (e.seconds > 0) this.waves.ring(s.player.pos.x, s.player.pos.y, 3, 0x4ad27a, 0.6); break;
        // picking something up off the ground: down and up again, quicker on the run
        case 'pickup': case 'part-taken': case 'crate-opened':
          if (!playerVehicle(s)) this.gestureFor('Kneel', 0.02, 2.6, playerSpeed(s) > 2.5 ? 0.36 : 0.55);
          break;
        // a bite lands: you flinch, blood at the shoulder, and its head snaps in
        case 'player-hit':
          if (e.by >= 0 && (e.seat === undefined || e.seat === s.cur?.id)) {
            this.bites.set(e.by, this.time);
            this.effects.burst(new Vector3(s.player.pos.x, 2.0, s.player.pos.y), 0x8a0a0a, 10, 3.5);
            if (!playerVehicle(s) && s.phase === 'playing') this.gestureFor('Hit', 0, 1.3, 0.28);
          }
          break;
        // handing over what they asked for: an arm held out
        case 'survivor-done': this.gestureFor('Interact', 0.55, 1.1, 0.9); break;
        case 'alarm-start': {
          const b = s.map.buildings[e.car];
          if (!b) break;
          const lights = new MeshBuilder();
          for (const [x, z] of [[b.x - 0.05, b.y + 0.3], [b.x + b.w + 0.05, b.y + 0.3], [b.x - 0.05, b.y + b.h - 0.3], [b.x + b.w + 0.05, b.y + b.h - 0.3]]) {
            lights.box(x!, 0.95, z!, 0.25, 0.18, 0.25, 0xffa020);
          }
          const m = new Mesh(lights.build(), new MeshBasicMaterial({ vertexColors: true }));
          this.scene.add(m);
          this.alarmLights.set(e.car, m);
          this.lightSources.push({ pos: new Vector3(b.x + b.w / 2, 1.6, b.y + b.h / 2), color: 0xffa020, kind: 'lamp', broken: true });
          break;
        }
        case 'alarm-stop': {
          const m = this.alarmLights.get(e.car);
          if (m) { this.scene.remove(m); this.alarmLights.delete(e.car); }
          const b = s.map.buildings[e.car];
          if (b) this.lightSources = this.lightSources.filter((l) => !(l.color === 0xffa020 && Math.abs(l.pos.x - (b.x + b.w / 2)) < 0.01 && Math.abs(l.pos.z - (b.y + b.h / 2)) < 0.01));
          break;
        }
        case 'swing': {
          // alternate forehand and backhand; speed the clip up to fit the weapon's swing time
          this.lastSwing = this.time;
          const back = s.arsenal.swing % 2 === 0;
          const clip = back ? 'Swing2Upper' : 'SwingUpper';
          const spec = MELEE[e.weapon], heavy = e.weapon === 'sledge' || e.weapon === 'bat' || e.weapon === 'axe';
          this.player.setUpper(clip, { restart: true, timeScale: Math.max(1, (clip === 'SwingUpper' ? 0.433 : 0.533) / spec.interval) });
          if (e.weapon !== 'chainsaw') {
            // the weapon's path through the air, round the way the arm goes; you put your weight into it
            const p = s.player.pos;
            this.effects.slash(new Vector3(p.x, 0, p.y), s.player.heading, spec.arc, spec.range, back ? -1 : 1, Math.min(0.16, spec.interval * 0.32), e.weapon === 'machete' || e.weapon === 'axe' || e.weapon === 'katana' ? 0xffe9d0 : 0xf0ead8, heavy);
            this.swingStep = { t: this.time, amt: e.weapon === 'sledge' ? 0.34 : heavy ? 0.26 : 0.18, dur: Math.min(0.3, spec.interval * 0.45) };
          }
          if (e.hits > 0) {
            this.shake(e.weapon === 'sledge' ? 0.3 : e.weapon === 'bat' || e.weapon === 'axe' ? 0.18 : e.weapon === 'chainsaw' ? 0.06 : 0.12);
            if (e.weapon !== 'chainsaw') this.hitStop = e.weapon === 'sledge' ? 0.12 : heavy ? 0.085 : 0.06; // the blow lands: a beat of stillness
          }
          break;
        }
        default: break;
      }
    }
  }

  render(s: GameState, dt: number): void {
    this.time += dt;
    // hit-stop: the fighters' animation all but stops for a beat when a blow lands (the world and the camera go on)
    const adt = this.hitStop > 0 ? dt * 0.08 : dt;
    this.hitStop = Math.max(0, this.hitStop - dt);
    if (s.seed !== this.seed) {
      this.seed = s.seed;
      this.rebuild(s);
      this.focus.set(s.player.pos.x, 0, s.player.pos.y);
    }
    const p = s.player.pos;
    const car = playerVehicle(s);

    // --- camera: follow with a lead in the direction of travel; pull back when driving
    const lead = car ? 0.9 : 0.35;
    if (!this.outro && (s.phase === 'cleared' || s.phase === 'won')) this.outro = { kind: s.phase === 'won' ? 'heli' : 'stairs', t: 0, from: new Vector3(p.x, 0, p.y) };
    if (this.outro && s.phase === 'playing') this.outro = null; // a retry
    const turning = GameView.turns(s);
    if (turning && !this.turn) {
      this.turn = { t: 0 };
      this.deathFacing = s.player.heading;
      this.feeders = s.lossReason !== 'caught' ? [] : s.zombies
        .filter((z) => z.action !== 'dead' && z.action !== 'dormant' && z.kind !== 'crawler' && Math.hypot(z.pos.x - p.x, z.pos.y - p.y) < 7)
        .sort((a, b) => Math.hypot(a.pos.x - p.x, a.pos.y - p.y) - Math.hypot(b.pos.x - p.x, b.pos.y - p.y)).slice(0, 4).map((z) => z.id);
    }
    else if (!turning && this.turn) this.endTurn();
    if (this.outro || this.turn) this.target.set(this.player.root.position.x, 0, this.player.root.position.z);
    else this.target.set(p.x + s.player.vel.x * lead, 0, p.y + s.player.vel.y * lead);
    this.focus.lerp(this.target, 1 - Math.exp(-5 * dt));
    // at work on something (a step, a search, a refuel, a word): the camera leans in on your hands, then back out
    const working = !car && s.phase === 'playing' && (s.hold.taskId !== null || (s.work !== null && s.work.kind !== 'climb' && s.work.kind !== 'check'));
    this.zoom += ((this.turn ? 0.48 : this.outro ? (this.outro.kind === 'heli' ? 1.3 : 1.15) : car ? 1.55 + Math.min(0.5, Math.abs(car.speed) / 30) : working ? 0.62 : 1) - this.zoom) * (1 - Math.exp(-(working ? 3 : 2) * dt));
    const c = this.cinematic;
    const dist = this.distance * this.zoom * (1 + (1 - c) * 1.6);
    const elev = ELEVATION + (1 - c) * 0.35;
    const yaw = YAW + (1 - c) * 0.5;
    const fog = this.scene.fog as Fog;
    fog.near = dist * 0.95;
    fog.far = dist * 2.1 * this.haze;
    this.lift += (this.liftOf(s) - this.lift) * (1 - Math.exp(-4 * dt)); // up a ladder and onto a roof, the camera comes too
    this.camera.position.set(
      this.focus.x + Math.cos(elev) * Math.cos(yaw) * dist,
      Math.sin(elev) * dist + this.lift,
      this.focus.z + Math.cos(elev) * Math.sin(yaw) * dist,
    );
    if (this.shakeAmt > 0.001) {
      const k = this.shakeAmt;
      this.camera.position.x += (Math.random() - 0.5) * k;
      this.camera.position.y += (Math.random() - 0.5) * k;
      this.shakeAmt *= Math.exp(-6 * dt);
    }
    this.camera.lookAt(this.focus.x, 1 + this.lift, this.focus.z);
    if (this.city?.canopy) { this.city.canopy.player.set(s.player.pos.x, 1.2 + this.lift, s.player.pos.y); this.city.canopy.camera.copy(this.camera.position); }

    // --- player (hidden inside a car; astride a bike)
    // rooms: down, and then up as one of them, in their skin, on their legs
    const fallen = s.mode === 'room' && (s.player.status === 'down' || s.player.status === 'turned' || s.player.status === 'dead');
    const zombie = s.mode === 'room' && s.player.status === 'turned';
    const undead = zombie || (s.mode === 'room' && s.player.status === 'dead'); // put down, it keeps their face
    if (undead !== this.zombified) {
      this.zombified = undead;
      this.player.setSkin(undead ? (s.player.id % 2 ? 'zombieFemaleA' : 'zombieMaleA') : this.heroSkin);
      this.playerMat = this.player.ownMaterial();
      this.player.setUpper(null);
      if (zombie) { this.player.play('ZRise', { once: true, fade: 0.1 }); this.wasCaught = false; } // up off the ground; put down later, it falls again
    }
    const caught = (s.phase === 'lost' && s.lossReason === 'caught') || (fallen && !zombie);
    const bike = car?.kind === 'bike' ? car : null;
    this.player.root.visible = !car || !!bike || !!this.outro;
    if (this.outro || this.turn) this.player.crouch(false);
    const door = car || caught || this.outro || this.turn ? null : this.doorway(s, dt);
    if (this.outro) this.playOutro(s, dt);
    else if (this.turn) this.playTurn(s, dt);
    else {
    if (bike && !caught) { this.player.setUpper(null); this.player.play('Idle', { fade: 0.2 }); }
    if (zombie) { // a lunge, or the shamble and the run
      if (this.time - this.lungeAt < 0.5) { this.player.play('ZAttack', { once: true, timeScale: 1.6, fade: 0.08, restart: this.lungeFresh }); this.lungeFresh = false; }
      else if (!this.player.playing('ZRise')) this.player.shamble(playerSpeed(s));
    } else if (caught && !this.wasCaught) { this.wasCaught = true; this.player.setUpper(null); this.player.play('Death', { once: true, fade: 0.15 }); }
    else if (!caught && !car) {
      const hold = s.hold.taskId;
      const work = s.work;
      const g = this.gesture && this.time < this.gesture.until ? this.gesture : null;
      if (!g) this.gesture = null;
      if (door?.walking) this.player.play('Walk', { fade: 0.12 }); // through the doorway
      else if (work?.kind === 'climb') this.player.play('Walk', { timeScale: 0.75, fade: 0.15 }); // hand over hand up the rungs
      else if (s.player.hide !== null || (s.player.crouched && playerSpeed(s) < 0.3)) this.player.play('Kneel', { startAt: 0.12, timeScale: 0.0001, fade: 0.25 }); // down low
      else if (hold && playerSpeed(s) < 0.6) this.player.play(this.jobs.get(hold)?.kneel ? 'Kneel' : 'Interact', { fade: 0.25 });
      else if (work && playerSpeed(s) < 0.6) this.player.play(work.kind === 'refuel' ? 'Kneel' : work.kind === 'talk' ? 'Talk' : 'Interact', { fade: 0.25 });
      else if (g) { this.player.play(g.clip, { once: true, startAt: g.at, timeScale: g.rate, fade: 0.1, restart: g.fresh }); g.fresh = false; }
      else if (s.phase === 'won') this.player.play('Idle', { fade: 0.3 });
      else this.player.locomote(playerSpeed(s));
      // gun up while shooting or reloading, lowered otherwise
      const a = s.arsenal;
      if (hold || work || g) this.player.setUpper(null);
      else if (a.weapon && !isGun(a.weapon)) { if (this.time - this.lastSwing > 0.6) this.player.setUpper(null); }
      else if (a.reloadT > 0 && a.weapon) this.player.setUpper('ReloadUpper', { timeScale: 1.667 / gunStats(a, a.weapon).reload });
      else if (this.time - this.lastShot < 1.2) { if (this.time - this.lastShot > 0.35) this.player.setUpper('AimUpper'); }
      else this.player.setUpper(null);
    }
    // on a ladder: against the wall, facing it, as far up as the climb has got
    const cl = s.work?.kind === 'climb' ? s.map.ladders[s.work.id] : undefined;
    if (cl) this.player.update(cl.foot.x - cl.out.x * 0.55, cl.foot.y - cl.out.y * 0.55, Math.atan2(-cl.out.y, -cl.out.x), dt, true);
    else if (door) {
      this.player.crouch(false);
      this.player.update(door.x, door.y, door.heading, dt, true);
      if (door.inside) this.player.root.visible = false; // in there, out of sight
    } else {
      this.player.crouch(!car && !caught && s.player.crouched && s.player.hide === null && playerSpeed(s) >= 0.3); // a low creep, knees bent
      const on = this.jobAt(s); // at work: turned to the thing being worked on
      // into a swing: a short step forward along your facing, and back
      const sw = (this.time - this.swingStep.t) / this.swingStep.dur, lean = sw >= 0 && sw < 1 && !car ? this.swingStep.amt * Math.sin(sw * Math.PI) : 0;
      this.player.update(p.x + Math.cos(s.player.heading) * lean, p.y + Math.sin(s.player.heading) * lean, on && (on.x - p.x) ** 2 + (on.y - p.y) ** 2 > 0.04 ? Math.atan2(on.y - p.y, on.x - p.x) : s.player.heading, adt, true);
    }
    this.player.root.position.y = this.liftOf(s);
    // stepping over a body: high steps, lifted over it
    if (!car && !cl && s.player.roof === null && playerSpeed(s) > 0.3 && onBody(s, p)) this.player.root.position.y = 0.16 * Math.abs(Math.sin(this.time * 9));
    // hurt or far gone, he limps; a cough doubles him over
    const inf = infection(s);
    const limp = caught || car || zombie ? 0 : Math.max(s.player.health < PLAYER_HEALTH * 0.45 ? 1 : 0, inf > 0.7 ? (inf - 0.7) / 0.3 : 0) * Math.min(1, playerSpeed(s) / 2);
    this.coughT = Math.max(0, this.coughT - dt);
    this.player.root.rotation.z = Math.sin(this.time * 7.5) * 0.085 * limp;
    this.player.root.rotation.x = caught ? 0 : Math.sin((this.coughT / 0.55) * Math.PI * 2) ** 2 * 0.3 * (this.coughT > 0 ? 1 : 0) + limp * 0.06;
    if (zombie) this.player.root.rotation.x = 0.22; // bent at the waist, head out in front
    else this.playerMat?.color.setRGB(1 - inf * 0.36, 1 - inf * 0.22, 1 - inf * 0.4);
    if (s.player.hide !== null) this.playerMat?.color.multiplyScalar(0.35); // in the shadow of it
    if (bike) { // on the seat, behind the tank
      this.player.root.position.x -= Math.cos(bike.heading) * 0.45;
      this.player.root.position.z -= Math.sin(bike.heading) * 0.45;
    }
    this.updateGun(s, !car && !caught && !zombie && !s.hold.taskId && !s.work);
    }

    // flashlight from the chest (or headlights from the car), pointing where you face
    const yawP = car ? Math.PI / 2 - car.heading : this.player.yawAngle;
    const fx = Math.sin(yawP), fz = Math.cos(yawP);
    if (car) {
      this.flashlight.position.set(p.x + fx * 3.2, 1.1, p.y + fz * 3.2);
      this.flashlight.target.position.set(p.x + fx * 16, 0, p.y + fz * 16);
      this.flashlight.angle = 0.6;
    } else {
      const up = this.liftOf(s);
      this.flashlight.position.set(p.x + fx * 0.4, 1.9 + up, p.y + fz * 0.4);
      this.flashlight.target.position.set(p.x + fx * 11, up * 0.25, p.y + fz * 11);
      this.flashlight.angle = 0.56;
    }
    // off, it is off: your eyes open to the dark a little. As the quiet breaks, it gutters.
    const lit = lightOn(s);
    const dread = s.director.phase === 'dread' && s.phase === 'playing';
    const gutter = dread && Math.sin(this.time * 41) + Math.sin(this.time * 17.3) > 0.9 ? 0.15 : 1;
    this.flashlight.intensity = caught || !lit ? 0 : (car ? 130 : 160) * (0.96 + Math.sin(this.time * 31) * 0.02) * gutter;
    this.fill.position.set(p.x - fx * 0.8, 3, p.y - fz * 0.8);
    this.fill.intensity = lit ? 9 : 0; // off, nothing of you shines: the glow on a wall beside you was this
    const ease = 1 - Math.exp(-1.6 * dt);
    this.night += ((lit ? 0 : 1) - this.night) * ease;
    const wide = (1 - this.cinematic) * 2.2; // the establishing shot is not played in: show the city
    this.hemi.intensity = SKY * (1 + this.night * 0.35) + wide; // off, the sky does what the fill light did
    this.moon.intensity = MOON * (1 + this.night * 0.12) + wide * 0.6;
    // the air goes sick where the district has fallen, and in your own eyes as you turn
    const inf2 = infection(s);
    this.sick += (Math.max(s.inFallen ? 0.6 : 0, inf2 > 0.5 ? (inf2 - 0.5) * 1.3 : 0) * this.cinematic - this.sick) * (1 - Math.exp(-0.9 * dt));
    (this.scene.fog as Fog).color.copy(this.baseFog).lerp(this.sickFog, this.sick);
    this.renderer.setClearColor((this.scene.fog as Fog).color);
    this.hemi.color.copy(this.baseSky).lerp(this.sickSky, this.sick * 0.7);
    this.spores.update(this.focus, this.time, s.inFallen && s.phase === 'playing', dt);
    // the colour drains out of the world as the infection climbs (skipped on the lightest quality level)
    const drain = this.quality < 2 && this.cinematic > 0.9 ? Math.round(inf2 * inf2 * 14) / 20 : 0;
    const filter = drain > 0 ? `saturate(${(1 - drain).toFixed(2)}) contrast(${(1 + drain * 0.25).toFixed(2)})` : '';
    if (filter !== this.filter) { this.filter = filter; this.renderer.domElement.style.filter = filter; }

    // --- vehicles, pickups, crates
    for (const v of s.vehicles) {
      const r = this.vehicles.get(v.id);
      if (!r) continue;
      r.group.position.set(v.pos.x, 0, v.pos.y);
      r.group.rotation.y = -v.heading;
      if (v.wrecked && !r.wrecked) { r.wrecked = true; wreckVehicle(r.group); }
      (r.group.getObjectByName('lights') as Mesh).visible = !v.wrecked && v.id === s.player.vehicleId;
    }
    for (const pk of s.pickups) {
      const g = this.pickups.get(pk.id);
      if (!g) continue;
      g.visible = !pk.taken;
      if (!g.visible) continue;
      pulseGlint(g.getObjectByName('glint')!, this.time, pk.id * 0.37);
      const beam = g.getObjectByName('beacon') as Mesh | undefined;
      if (beam) {
        (beam.material as MeshBasicMaterial).opacity = beam.userData.peak * (0.7 + 0.3 * Math.sin(this.time * 3 + pk.id));
        // the first chapters: a ring goes out along the ground from a dose in sight, every couple of seconds
        if (learning(s) && Math.floor(this.time / 1.8 + pk.id * 0.31) !== Math.floor((this.time - dt) / 1.8 + pk.id * 0.31)
          && Math.hypot(pk.pos.x - s.player.pos.x, pk.pos.y - s.player.pos.y) < 35) this.waves.ring(pk.pos.x, pk.pos.y, 2.2, 0x4dff8a, 1.1);
      }
    }
    // arsenals left by players who turned: there until someone takes one (USE)
    for (const [id, m] of this.dropMeshes) if (!s.drops.some((d) => d.id === id && !d.taken)) { this.level.remove(m); this.dropMeshes.delete(id); }
    for (const d of s.drops) {
      if (d.taken) continue;
      let m = this.dropMeshes.get(d.id);
      if (!m) {
        m = new Group();
        const bag = satchelMesh();
        bag.scale.setScalar(2.4);
        bag.rotation.set(0, d.id * 1.7, Math.PI / 2); // lying on its side
        bag.position.y = 0.2;
        const g = glint(0.9, 0xffb347); // the arsenal's orange, as on the map
        g.name = 'glint';
        g.position.y = 0.9;
        m.add(bag, g);
        m.position.set(d.pos.x, this.groundAt(s, d.pos), d.pos.y);
        this.level.add(m);
        this.dropMeshes.set(d.id, m);
      }
      pulseGlint(m.getObjectByName('glint')!, this.time, d.id * 0.41);
    }
    for (const h of s.houses) {
      const g = this.houseGlints.get(h.id);
      if (!g) continue;
      g.visible = !h.searched;
      if (g.visible) pulseGlint(g, this.time, h.id * 0.29);
    }
    for (const v of s.survivors) {
      const r = this.survivors.get(v.id);
      if (!r) continue;
      const near = Math.hypot(s.player.pos.x - v.pos.x, s.player.pos.y - v.pos.y);
      // they turn to you when you come close, and talk while you are with them
      const talking = s.work?.kind === 'talk' && s.work.id === v.id;
      // down low in their doorway, out of sight, until you are close (or it is done and they have nothing to fear from you)
      const hiding = !talking && v.status !== 'done' && near > 9;
      if (hiding) r.actor.play('Kneel', { startAt: 0.12, timeScale: 0.0001, fade: 0.4 });
      else r.actor.play(talking ? 'Talk' : 'Idle', { fade: 0.3 });
      const face = near < 10 ? Math.atan2(s.player.pos.y - v.pos.y, s.player.pos.x - v.pos.x) : Math.PI / 2 - r.actor.yawAngle;
      r.actor.update(v.pos.x, v.pos.y, face, dt, near < 40);
      const something = v.status === 'waiting' || v.status === 'ready' || (v.status === 'asked' && v.carrying);
      r.glint.visible = something;
      if (something) pulseGlint(r.glint, this.time, v.id);
      r.bag.visible = v.request === 'fetch' && v.status === 'asked' && !v.carrying;
      const bg = r.bag.getObjectByName('glint');
      if (bg && r.bag.visible) pulseGlint(bg, this.time, v.id + 0.5);
    }
    for (const m of this.alarmLights.values()) m.visible = Math.sin(this.time * 9) > 0;
    const tb = s.thrown[0];
    this.bottle.visible = !!tb;
    if (tb) {
      const k = Math.min(1, tb.t / tb.dur);
      (this.bottle.material as MeshLambertMaterial).emissive.setHex(tb.kind === 'grenade' ? 0x4a5a18 : tb.kind === 'molotov' ? 0xff7a20 : 0x3a6a48);
      this.bottle.scale.setScalar(tb.kind === 'grenade' ? 1.5 : 2.2);
      this.bottle.position.set(tb.from.x + (tb.to.x - tb.from.x) * k, 1.5 + Math.sin(k * Math.PI) * 2.6 - k * 1.2, tb.from.y + (tb.to.y - tb.from.y) * k);
      this.bottle.rotation.set(this.time * 14, 0, this.time * 9);
    }
    // the ones the flamethrower set alight: flames licking up off them while they burn
    for (const z of s.zombies) if (z.burnT && z.action !== 'dead' && Math.random() < dt * 22) this.effects.burn(new Vector3(z.pos.x + (Math.random() - 0.5) * 0.5, 0.5 + Math.random() * 1.1, z.pos.y + (Math.random() - 0.5) * 0.5));
    // molotov fires: one group per fire, flickering, shrinking as it burns down, each a real light while it burns
    while (this.fireGroups.length < s.fires.length) { const g = fireMesh(FIRE_RADIUS); this.scene.add(g); this.fireGroups.push(g); }
    if (this.fireLights.length || s.fires.length) {
      this.lightSources = this.lightSources.filter((l) => !this.fireLights.includes(l));
      this.fireLights = s.fires.map((f) => ({ pos: new Vector3(f.pos.x, 1.4, f.pos.y), color: 0xff7a24, kind: 'fire' as const, broken: false }));
      this.lightSources.push(...this.fireLights);
    }
    this.fireGroups.forEach((g, i) => {
      const f = s.fires[i];
      g.visible = !!f;
      if (!f) return;
      g.position.set(f.pos.x, 0, f.pos.y);
      const life = Math.min(1, f.t / 1.5), k = (0.8 + Math.sin(this.time * 19 + i) * 0.1 + Math.sin(this.time * 6.1 + i * 2) * 0.1) * life;
      g.children.forEach((c, j) => {
        if (c.name === 'pool') c.scale.setScalar(Math.max(0.05, k));
        else { const h = (1.1 + Math.sin(this.time * 13 + j * 1.7) * 0.35 + Math.sin(this.time * 31 + j) * 0.15) * life; c.scale.set(Math.max(0.05, life), Math.max(0.05, h), Math.max(0.05, life)); }
      });
    });
    for (const it of this.taskItems) {
      const t = s.tasks.find((x) => x.id === it.task);
      const done = !!t?.done;
      // things to take only turn up once they are the objective; scenery is always there
      if (it.part !== undefined) it.group.visible = !!t && !done && isRevealed(s, t) && !t.got?.[it.part];
      else if (it.burning) {
        it.group.visible = done && !!s.flare;
        if (it.group.visible) {
          const k = 0.75 + Math.sin(this.time * 23) * 0.12 + Math.sin(this.time * 7.3) * 0.13;
          it.group.getObjectByName('pool')!.scale.setScalar(k);
          it.group.getObjectByName('flame')!.scale.setScalar(1.3 + k * 0.5);
        }
      } else if (it.always) it.group.visible = true;
      else if (it.scenery) it.group.visible = it.whenDone ? done : !done;
      else it.group.visible = it.whenDone ? done : !done && !!t && isRevealed(s, t);
      const gl = it.group.getObjectByName('glint');
      if (gl && it.group.visible) pulseGlint(gl, this.time, it.group.position.x * 0.13);
    }
    if (this.crates) {
      const { body, lid, goods, lamp } = this.crates, { a: base, b: local } = this.crateM, zero = local.clone().makeScale(0, 0, 0);
      const amber = new Color(0xffb02e), white = new Color(0xf4f8ff), bright = new Color(1, 1, 1), dull = new Color(0.62, 0.6, 0.56);
      s.crates.forEach((cr, i) => {
        const state = cr.opened ? 'empty' : cr.peeked ? 'half' : 'closed';
        base.makeRotationY(cr.id * 1.7).setPosition(cr.pos.x, 0.15, cr.pos.y);
        body.setMatrixAt(i, base);
        body.setColorAt(i, state === 'empty' ? dull : bright); // a spent box is a weathered grey
        // the lid: on and strapped; propped up on its hinge; or off, leaning against the box's side
        if (state === 'closed') local.makeTranslation(0, 0.9, -0.4);
        else if (state === 'half') local.makeTranslation(0, 0.9, -0.4).multiply(this.tmp.matrix.makeRotationX(-1.9));
        else local.makeTranslation(0.78, 0, 0).multiply(this.tmp.matrix.makeRotationZ(1.82)).multiply(new Matrix4().makeRotationY(Math.PI / 2));
        lid.setMatrixAt(i, local.premultiply(base));
        lid.setColorAt(i, state === 'empty' ? dull : bright);
        goods.setMatrixAt(i, state === 'half' ? base : zero);
        // the lamp: a slow amber pulse on a closed one's lid; a white glint over what is left in a half-open one; none on an empty one
        const ph = (this.time * (state === 'half' ? 0.8 : 0.5) + cr.id * 0.37) % 1, pulse = 0.75 + 0.35 * Math.sin(ph * Math.PI * 2);
        if (state === 'closed') local.makeTranslation(0, 1.05, 0).multiply(this.tmp.matrix.makeScale(pulse, pulse, pulse));
        else if (state === 'half') { const f = ph < 0.15 ? Math.sin((ph / 0.15) * Math.PI) : 0; local.makeTranslation(0, 1.15, 0).multiply(this.tmp.matrix.makeScale(0.6 + f * 1.4, 0.6 + f * 1.4, 0.6 + f * 1.4)); }
        else local.makeScale(0, 0, 0);
        lamp.setMatrixAt(i, local.premultiply(base));
        lamp.setColorAt(i, state === 'closed' ? amber : white);
      });
      for (const m of [body, lid, goods, lamp]) {
        m.count = s.crates.length;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
    const final = finalChapter(s);
    this.evac.group.visible = s.safehouseKnown && final;
    this.exitDoor.group.visible = s.safehouseKnown && this.exitKind === 'subway';
    this.gate.group.visible = s.safehouseKnown && this.exitKind === 'gate';
    this.manhole.group.visible = s.safehouseKnown && this.exitKind === 'manhole';
    this.boat.group.visible = s.safehouseKnown && this.exitKind === 'boat';
    if (final) { this.evac.update(dt, this.time, this.liftT()); this.updateSoldiers(s, dt); }
    else {
      for (const a of this.soldiers) a.root.visible = false;
      const open = requiredDone(s);
      if (this.exitKind === 'gate') this.gate.update(this.time, open);
      else if (this.exitKind === 'manhole') this.manhole.update(this.time, open);
      else if (this.exitKind === 'boat') this.boat.update(this.time, open);
      else this.exitDoor.update(this.time, open);
    }
    this.updateGear(s);
    this.updateCarry(s);

    // --- zombies: the nearest ones get a character; corpses fall and stay a while
    let shadowN = 0;
    const shadowAt = (x: number, z: number, sc = 1) => {
      if (shadowN >= this.shadows.instanceMatrix.count) return;
      this.tmp.position.set(x, 0.2, z);
      this.tmp.rotation.set(0, 0, 0);
      this.tmp.scale.set(sc, 1, sc);
      this.tmp.updateMatrix();
      this.shadows.setMatrixAt(shadowN++, this.tmp.matrix);
    };
    if (this.outro) { const r = this.player.root; if (r.visible && r.position.y > -0.2) shadowAt(r.position.x, r.position.z); }
    else if (!caught && !car) shadowAt(p.x, p.y);
    const reach = this.distance * this.zoom * 0.9;
    this.crowd.begin(dt);
    const near = <T extends { pos: Vec2 }>(list: T[], n: number) => list
      .map((q) => ({ q, d: Math.abs(q.pos.x - this.focus.x) + Math.abs(q.pos.y - this.focus.z) }))
      .filter((v) => v.d < reach)
      .sort((x, y) => x.d - y.d)
      .slice(0, n)
      .map((v) => v.q);
    let huskSeen = false;
    this.tentacles.begin(this.time);
    const k = 1 - Math.exp(-dt * 8);
    for (const z of near(s.zombies, this.limits.zombies)) {
      const was = this.zMoved.get(z.id);
      const inst = was && dt > 0 ? Math.hypot(z.pos.x - was.x, z.pos.y - was.y) / dt : z.speed;
      const moved = was ? was.v + (Math.min(inst, 20) - was.v) * k : z.speed;
      this.zMoved.set(z.id, { x: z.pos.x, y: z.pos.y, v: moved });
      const [clip, o] = this.zombieClip(z, moved);
      if (z.husk && z.action !== 'dead') { // your last self: your own face, the colour gone out of it
        huskSeen = true;
        if (!this.husk) {
          this.husk = new Actor(this.assets, 'humanMaleA');
          this.husk.ownMaterial()?.color.setHex(0x7d9478);
          this.scene.add(this.husk.root);
        }
        this.husk.play(clip, { once: o.once, timeScale: o.rate ?? 1, fade: 0.15 });
        this.husk.update(z.pos.x, z.pos.y, z.heading, dt, true);
      } else {
        // a screamer is gaunt and pallid; a stalker is tall and nearly black until your light is on it
        // a crawler is the top half of one; a lasher has no head, and what grew there instead; plenty of the rest are missing an arm
        const shape = z.kind === 'walker' || z.kind === 'runner' ? zombieShape(z.id) : null;
        const look = z.kind === 'screamer' ? { tint: 0xffe6dc, bright: 1.9, wide: 0.84, tall: 1.1, mut: z.id % 2 ? MUT.face : 0 }
          : z.kind === 'stalker' ? { tint: 0x2c2832, wide: 0.9, tall: 1.12 }
            : z.kind === 'crawler' ? { mut: MUT.legs + (z.id % 3 === 0 ? MUT.leftArm : 0) + (z.id % 2 ? MUT.face : 0) }
              : z.kind === 'lasher' ? { mut: MUT.head, tint: 0xc08890, wide: 1.12, tall: 1.04 }
                : shape ? { mut: shape.mut } : null;
        // close to you and behind a building: its silhouette shows through, as yours does (not the street beyond)
        const close = z.action !== 'dead' && Math.hypot(z.pos.x - s.player.pos.x, z.pos.y - s.player.pos.y) < XRAY_NEAR;
        let hunch = z.kind === 'crawler' || z.action === 'dead' || z.action === 'dormant' || z.action === 'rise' ? 0 : z.kind === 'runner' ? 0.32 : 0.22;
        // where it is drawn can differ from where it is: the lunge of an attack, a bite's snap, the ones that come to feed when you go down
        const pose = this.posed(s, z, clip, o, hunch);
        hunch = pose.hunch;
        let zz = pose.moved ? { ...z, pos: pose.pos, heading: pose.heading } : z;
        // up on a roof, or on its way up a ladder after you
        let zy = z.roof != null ? s.map.ladders[z.roof]?.height ?? 0 : 0;
        if (zy === 0 && s.map.interiors.some((it) => zz.pos.x > it.x && zz.pos.x < it.x + it.w && zz.pos.y > it.y && zz.pos.y < it.y + it.h)) zy = 0.17; // on a walk-in's floor, not under it
        const goingUp = z.roof == null && (z.climbT ?? 0) > 0 && s.player.roof !== null ? s.map.ladders[s.player.roof] : undefined;
        if (goingUp) {
          zy = Math.min(1, (z.climbT ?? 0) / ZOMBIE_CLIMB_SECONDS) * goingUp.height;
          zz = { ...z, pos: { x: goingUp.foot.x - goingUp.out.x * 0.55, y: goingUp.foot.y - goingUp.out.y * 0.55 }, heading: Math.atan2(-goingUp.out.y, -goingUp.out.x) };
          pose.clip = 'ZWalk'; pose.o = { rate: 0.8 };
        }
        const drawn = this.crowd.draw(z.id, zz.pos.x, zz.pos.y, zz.heading, pose.clip, adt, { ...pose.o, hunch, ...look, near: close, y: zy });
        // what grows out of it is rooted on the body as drawn (turned and leaning as the body is), not where the game has it
        if (drawn && z.kind === 'lasher' && z.action !== 'dead') this.lash(z);
        else if (drawn && shape?.grow && z.action !== 'dead' && z.action !== 'dormant' && z.action !== 'rise') this.growths(z, shape.grow);
      }
      if (z.action !== 'dead' && z.action !== 'dormant') shadowAt(z.pos.x, z.pos.y);
    }
    this.tentacles.end();
    if (this.husk) this.husk.root.visible = huskSeen;
    this.updateLeft(s, dt);
    // the dead stay where they fell, at the end of their fall
    for (const c of near(s.corpses, this.limits.bodies)) {
      if (c.half) this.crowd.draw(c.id, c.pos.x, c.pos.y, c.heading, 'ZRise', dt, { hold: CRAWL.down, mut: MUT.legs });
      else this.crowd.draw(c.id, c.pos.x, c.pos.y, c.heading, 'Death', dt, { once: true, end: true, mut: zombieShape(c.id).mut }); // as it was when it fell
    }
    this.crowd.end();
    for (const e of this.extras) {
      const t = s.tasks.find((x) => x.id === e.task);
      // someone at their door goes back inside; someone found comes out of hiding and follows you
      if (e.door && t?.done) { if (e.actor.root.visible) this.walkIn(e.actor, e.door, dt); continue; }
      e.actor.root.visible = !(e.leaves && t?.done);
      e.actor.update(e.actor.root.position.x, e.actor.root.position.z, Math.PI / 2 - e.actor.root.rotation.y, dt, e.alive);
    }
    this.updateNora(s, dt);
    this.walkers = this.walkers.filter((w) => {
      this.walkIn(w.actor, w.to, dt);
      if (w.actor.root.visible) return true;
      this.scene.remove(w.actor.root);
      w.actor.dispose();
      return false;
    });
    this.shadows.count = shadowN;
    this.shadows.instanceMatrix.needsUpdate = true;

    this.effects.update(dt);
    this.waves.update(dt);
    this.updateLights(dread);
    this.updateMarkers(s);
    this.cutAway(s, dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** The people you are bringing in, following you (out of sight while they ride in your car). */
  private updateNora(s: GameState, dt: number): void {
    const group = escortGroup(s);
    if (!group.length && this.escorts.length) {
      // handed over: they go in through the door they were brought to
      const home = s.tasks.filter((t) => t.effect === 'escort-end' && t.done && t.door)
        .sort((a, b) => Math.hypot(a.door!.x - this.escorts[0]!.root.position.x, a.door!.y - this.escorts[0]!.root.position.z) - Math.hypot(b.door!.x - this.escorts[0]!.root.position.x, b.door!.y - this.escorts[0]!.root.position.z))[0];
      for (const a of this.escorts) {
        if (home && a.root.visible) this.walkers.push({ actor: a, to: new Vector3(home.door!.x, 0, home.door!.y) });
        else { this.scene.remove(a.root); a.dispose(); }
      }
      this.escorts = [];
      this.noraKey = '';
      return;
    }
    const key = group.map((e) => `${e.name}:${e.skin}:${e.scale}`).join();
    if (this.noraKey !== key) { // whoever is following you this time
      for (const a of this.escorts) { this.scene.remove(a.root); a.dispose(); }
      this.escorts = group.map((e) => {
        const a = new Actor(this.assets, e.skin);
        a.root.scale.multiplyScalar(e.scale);
        a.play('Idle', { fade: 0 });
        this.scene.add(a.root);
        return a;
      });
      this.noraKey = key;
    }
    const ride = playerVehicle(s);
    group.forEach((e, i) => {
      const a = this.escorts[i]!;
      if (e.riding && ride?.kind === 'bike') { // pillion: behind you on the seat
        a.root.visible = true;
        a.play('Idle', { fade: 0.2 });
        const back = 1.05 + i * 0.5;
        a.update(ride.pos.x - Math.cos(ride.heading) * back, ride.pos.y - Math.sin(ride.heading) * back, ride.heading, dt, true);
        return;
      }
      a.root.visible = !e.riding;
      if (e.riding) return;
      if (e.speed > 3.2) a.play('Jog', { timeScale: a.rateFor('Jog', e.speed), fade: 0.2 });
      else if (e.speed > 0.2) a.play('Walk', { timeScale: a.rateFor('Walk', e.speed), fade: 0.2 });
      else a.play('Idle', { fade: 0.3 });
      a.update(e.pos.x, e.pos.y, e.heading, dt, true);
    });
  }

  /**
   * What grew out of one of the plain ones: from the stump of its neck, out of its back, or where an arm was.
   * Rooted on the body just drawn, as it is posed this frame; they writhe on their own.
   */
  private growths(z: Zombie, where: Growth): void {
    const h = this.crowd.lastHeading, p = this.rootAt, ph = z.id * 1.3;
    if (where === 'neck') { // three short ones feeling about where the head was
      this.crowd.on('Head', p);
      for (let k = 0; k < 3; k++) this.tentacles.add(p.x, p.y, p.z, h + (k - 1) * 2.1, 0.45 + k * 0.12, 0.75 + (k % 2) * 0.25, ph + k * 2.1);
    } else if (where === 'back') { // a fan of them out between the shoulder blades
      this.crowd.on('UpperChest', p);
      for (let k = 0; k < 3; k++) this.tentacles.add(p.x, p.y, p.z, h + Math.PI + (k - 1) * 0.7, 0.9 + (k % 2) * 0.25, 1.3 + k * 0.2, ph + k * 1.9);
    } else { // one, thick and long, where its right arm should be, trailing down to the ground
      this.crowd.on('RightArm', p);
      this.tentacles.add(p.x, p.y, p.z, h + Math.PI / 2 - 0.3, 1.9, 1.7, ph);
      this.tentacles.add(p.x, p.y - 0.15, p.z, h + Math.PI / 2 + 0.4, 2.2, 1.1, ph + 2.7);
    }
  }
  private rootAt = new Vector3();

  /** A lasher's tentacles: a knot of them writhing out of the neck and the back; when it strikes they all go for you. */
  private lash(z: Zombie): void {
    const strike = z.action === 'attack' ? 1 - Math.max(0, z.actionT) / ATTACK_WINDUP.lasher : 0;
    const spread = [0, 2.2, -2.2, 3.1, 1.1, -1.0], lean = [0.3, 0.95, 0.95, 0.8, 1.25, 1.2], long = [1.5, 1.9, 1.8, 1.6, 1.3, 1.4];
    const h = this.crowd.lastHeading, neck = this.crowd.on('Head', new Vector3()), back = this.crowd.on('UpperChest', this.rootAt);
    for (let k = 0; k < 6; k++) {
      const b = k >= 4, s = strike * (b ? 0.6 : 1), p = b ? back : neck;
      this.tentacles.add(p.x, p.y, p.z, h + spread[k]! * (1 - s) + (k - 2.5) * 0.09 * s,
        lean[k]! + (1.35 - lean[k]!) * s, long[k]! + (LASH_REACH + 0.3 - long[k]!) * s * s, z.id * 1.7 + k * 2.3);
    }
  }

  /** The ones you found bitten and left: they stay down where you left them, until they turn. */
  private updateLeft(s: GameState, dt: number): void {
    for (const [name, a] of this.left) {
      if (s.abandoned.some((x) => x.name === name)) continue;
      this.scene.remove(a.root);
      a.dispose();
      this.left.delete(name);
    }
    for (const x of s.abandoned) {
      let a = this.left.get(x.name);
      if (!a) {
        a = new Actor(this.assets, x.skin);
        a.root.scale.multiplyScalar(x.scale);
        a.play('Kneel', { fade: 0 });
        this.scene.add(a.root);
        this.left.set(x.name, a);
      }
      a.update(x.pos.x, x.pos.y, Math.atan2(s.player.pos.y - x.pos.y, s.player.pos.x - x.pos.x), dt, true);
    }
  }

  /** Walk someone to a door and in (hidden once there). */
  private walkIn(a: Actor, to: Vector3, dt: number): void {
    const p = a.root.position, dx = to.x - p.x, dz = to.z - p.z, d = Math.hypot(dx, dz);
    if (d < 0.35) { a.root.visible = false; return; }
    const step = Math.min(d, 2.6 * dt);
    a.locomote(2.6);
    a.update(p.x + (dx / d) * step, p.z + (dz / d) * step, Math.atan2(dz, dx), dt, true);
  }

  /** How high the player is drawn: a roof's height, or part way up a ladder while climbing. */
  private liftOf(s: GameState): number {
    const w = s.work;
    if (w?.kind === 'climb') {
      const l = s.map.ladders[w.id];
      if (l) return (s.player.roof === null ? w.progress : 1 - w.progress) * l.height;
    }
    return heightOf(s);
  }

  /** The ladders: two rails and the rungs between them, up the wall from the street to the roof's edge. */
  /** A walk-in building's walls (a unit tall: scaled to its height, or down to knee height while you are inside) and its roof. */
  private walkInMesh(s: GameState, it: Interior): { it: Interior; walls: Mesh; roof: Mesh; h: number } {
    const base = s.map.theme === 'dusttown' || s.map.theme === 'wellfield' ? new Color().setHSL(0.07 + it.tone * 0.03, 0.3, 0.24 + it.tone * 0.1) // weathered planks on Main Street
      : s.map.theme === 'drowned' ? new Color().setHSL(0.025 + it.tone * 0.03, 0.4, 0.3 + it.tone * 0.1) // the quarter's brick
      : new Color().setHSL(0.06 + it.tone * 0.5, 0.06, 0.2 + it.tone * 0.12);
    const side = base.getHex(), top = base.clone().offsetHSL(0, 0, 0.08).getHex();
    const wb = new MeshBuilder();
    for (const b of s.map.buildings) {
      if (b.kind !== 'wall' || b.x < it.x - 0.01 || b.y < it.y - 0.01 || b.x + b.w > it.x + it.w + 0.01 || b.y + b.h > it.y + it.h + 0.01) continue;
      wb.box(b.x + b.w / 2, 0.5, b.y + b.h / 2, b.w, 1, b.h, side, top);
    }
    const walls = new Mesh(wb.build(), new MeshLambertMaterial({ vertexColors: true }));
    walls.scale.y = it.height;
    // the roof, and the wall over the doorway (a lintel at door height), go together
    const alongX = it.out.y !== 0, dh = 2.7;
    const rb = new MeshBuilder()
      .box(it.x + it.w / 2, it.height - 0.1, it.y + it.h / 2, it.w, 0.2, it.h, base.clone().offsetHSL(0, 0, -0.06).getHex(), top)
      .box(it.door.x - it.out.x * 0.15, (dh + it.height) / 2, it.door.y - it.out.y * 0.15, alongX ? 2.7 : 0.3, it.height - dh, alongX ? 0.3 : 2.7, side, top);
    // dark windows round the walls (they go with the roof: cut away, they would sit at your knees)
    const win = 0x0c0e12;
    for (let x = it.x + 1.4; x < it.x + it.w - 1; x += 2.3) {
      if (!(it.out.y < 0 && Math.abs(x - it.door.x) < 2)) rb.box(x, 1.9, it.y - 0.03, 1.1, 1.1, 0.06, win);
      if (!(it.out.y > 0 && Math.abs(x - it.door.x) < 2)) rb.box(x, 1.9, it.y + it.h + 0.03, 1.1, 1.1, 0.06, win);
    }
    for (let y = it.y + 1.4; y < it.y + it.h - 1; y += 2.3) {
      if (!(it.out.x < 0 && Math.abs(y - it.door.y) < 2)) rb.box(it.x - 0.03, 1.9, y, 0.06, 1.1, 1.1, win);
      if (!(it.out.x > 0 && Math.abs(y - it.door.y) < 2)) rb.box(it.x + it.w + 0.03, 1.9, y, 0.06, 1.1, 1.1, win);
    }
    const roof = new Mesh(rb.build(), new MeshLambertMaterial({ vertexColors: true }));
    // over the doorway, a sign still lit on a generator, and the same on the roof's edge to be seen from any side: a way in
    const gb = new MeshBuilder()
      .box(it.door.x + it.out.x * 0.12, dh + 0.45, it.door.y + it.out.y * 0.12, alongX ? 2.2 : 0.08, 0.5, alongX ? 0.08 : 2.2, 0xffb060)
      .box(it.door.x - it.out.x * 0.4, it.height + 0.35, it.door.y - it.out.y * 0.4, alongX ? 2.4 : 0.12, 0.5, alongX ? 0.12 : 2.4, 0xffb060);
    roof.add(new Mesh(gb.build(), new MeshBasicMaterial({ vertexColors: true })));
    return { it, walls, roof, h: it.height };
  }

  /** Inside a walk-in building, its roof goes and its walls come down to knee height so you can see in; outside, they are back. */
  private cutAway(s: GameState, dt: number): void {
    const p = s.player.pos;
    for (const w of this.walkIns) {
      const inside = p.x > w.it.x - 0.2 && p.x < w.it.x + w.it.w + 0.2 && p.y > w.it.y - 0.2 && p.y < w.it.y + w.it.h + 0.2;
      const want = inside ? 0.9 : w.h;
      w.walls.scale.y += (want - w.walls.scale.y) * (1 - Math.exp(-10 * dt));
      w.roof.visible = !inside && w.walls.scale.y > w.h - 0.3;
    }
  }

  private ladderMesh(s: GameState): Mesh {
    const b = new MeshBuilder();
    for (const l of s.map.ladders) {
      const wx = l.foot.x - l.out.x * 0.86, wz = l.foot.y - l.out.y * 0.86; // just off the wall
      const along = l.out.x !== 0; // the wall runs along z when its normal is along x
      const top = l.height + 0.7; // the rails stand a little above the roof, to climb over
      for (const side of [-0.32, 0.32]) {
        const x = wx + (along ? 0 : side), z = wz + (along ? side : 0);
        b.box(x, top / 2, z, 0.07, top, 0.07, 0x8a8f96, 0xa6abb2);
      }
      for (let y = 0.35; y < l.height + 0.4; y += 0.45) b.box(wx, y, wz, along ? 0.05 : 0.64, 0.05, along ? 0.64 : 0.05, 0x9aa0a8);
      // a reflective white band at the bottom, so it is found in the dark (yellow is kept for the mission)
      b.box(wx, 0.5, wz, along ? 0.08 : 0.72, 0.12, along ? 0.72 : 0.08, 0xd9e2ea);
    }
    return new Mesh(b.build(), new MeshLambertMaterial({ vertexColors: true, emissive: 0x15161a }));
  }

  /** What the night's loadout brought (the site's item ids): an ammo belt is worn as a bandolier. */
  setKit(kit: readonly string[]): void { this.kit = [...kit]; this.carryKey = ''; }

  /**
   * What you carry shows on you: the guns and the bat you are not holding slung across your back, a machete and the
   * baton at the hip, the ammo belt across the chest, and the bottle bag on the left hip while there are bottles in it.
   */
  private updateCarry(s: GameState): void {
    const a = s.arsenal, belt = this.kit.includes('ammo');
    const spare = a.owned.filter((w) => w !== a.weapon && w !== 'pistol');
    const key = `${spare.join()}|${a.bottles > 0}|${belt}`;
    if (key === this.carryKey) return;
    this.carryKey = key;
    const p = this.player;
    // the back: up to two long things, crossed; their grips low on the back, barrels up past a shoulder
    const LONG = ['rifle', 'hunting', 'flamer', 'shotgun', 'smg', 'crossbow', 'katana', 'sledge', 'axe', 'bat', 'chainsaw'] as const;
    const back = LONG.filter((w) => spare.includes(w));
    for (let k = 0; k < 2; k++) {
      const w = back[k];
      if (!w) { p.wear('chest', null, undefined, `back${k}`); continue; }
      const m = weaponMesh(w);
      // slung, barrels up past each shoulder (a gun runs along x, a bat along y)
      if (!isGun(w)) m.rotation.set(0, 0, k ? 0.4 : -0.4); else m.rotation.set(0, 0, k ? 1.95 : 1.2);
      m.scale.setScalar(0.85);
      p.wear('chest', m, new Vector3(k ? 0.08 : -0.08, -0.12, -0.28), `back${k}`);
    }
    // the hip: a machete hangs on the right, the baton behind it
    for (const [w, z] of [['machete', 0.02], ['baton', -0.14]] as const) {
      if (!spare.includes(w)) { p.wear('hips', null, undefined, w); continue; }
      const m = weaponMesh(w);
      m.rotation.set(0, 0, Math.PI - 0.15); // hanging, blade down (a blade runs along y from its grip)
      p.wear('hips', m, new Vector3(-0.36, 0.05, z), w);
    }
    p.wear('chest', belt ? bandolierMesh() : null, undefined, 'bandolier');
    p.wear('hips', a.bottles > 0 ? satchelMesh() : null, new Vector3(0.38, -0.02, 0.02), 'satchel');
  }

  /**
   * How one of them is drawn this frame, if not just where it stands:
   * - an attack draws back as it winds up, then lunges the last stretch at you, bent over its reach;
   * - the one whose bite just landed snaps its head in;
   * - when they catch you, the few nearest crowd in over the body and feed; as you get up one of them, they step back.
   */
  private posed(s: GameState, z: Zombie, clip: CrowdClip, o: ReturnType<GameView['zombieClip']>[1], hunch: number) {
    const out = { pos: z.pos, heading: z.heading, clip, o, hunch, moved: false };
    const p = s.player.pos;
    if (this.turn && s.lossReason === 'caught' && z.action !== 'dead' && z.action !== 'dormant' && z.kind !== 'crawler') {
      const k = this.feeders.indexOf(z.id);
      if (k < 0) return out;
      const t = this.turn.t;
      // in over the body (it lies back from where you faced), and they stay at it
      const e = Math.min(1, t / 0.7);
      const f = this.deathFacing;
      const cx = p.x - Math.cos(f) * 0.8, cy = p.y - Math.sin(f) * 0.8;
      const a = Math.atan2(z.pos.y - cy, z.pos.x - cx);
      const tx = cx + Math.cos(a) * 1.05, ty = cy + Math.sin(a) * 1.05;
      out.pos = { x: z.pos.x + (tx - z.pos.x) * e, y: z.pos.y + (ty - z.pos.y) * e };
      out.heading = Math.atan2(cy - out.pos.y, cx - out.pos.x);
      out.moved = true;
      if (e > 0.6) { out.clip = 'ZAttack'; out.o = { rate: 0.9 + (k % 2) * 0.25 }; out.hunch = 0.85; } // bent over, tearing
      else { out.clip = e > 0.05 ? 'ZWalk' : 'ZIdle'; out.o = { rate: 0.6 }; }
      return out;
    }
    if (z.action === 'attack' && z.kind !== 'crawler' && z.kind !== 'lasher') {
      const w = ATTACK_WINDUP[z.kind], k = 1 - Math.max(0, z.actionT) / w; // 0 at the start of the wind-up, 1 as it lands
      const lunge = k < 0.65 ? -0.18 * (k / 0.65) : -0.18 + 1.18 * ((k - 0.65) / 0.35);
      const d = Math.hypot(p.x - z.pos.x, p.y - z.pos.y), reach = Math.max(0, Math.min(0.6, d - 0.9)) * Math.max(0, lunge);
      out.pos = { x: z.pos.x + Math.cos(z.heading) * (reach + Math.min(0, lunge) * 0.4), y: z.pos.y + Math.sin(z.heading) * (reach + Math.min(0, lunge) * 0.4) };
      out.hunch = hunch + Math.max(0, lunge) * 0.45 - Math.min(0, lunge) * 0.6; // rears back, then throws itself forward
      out.moved = true;
    }
    const bit = this.bites.get(z.id);
    if (bit !== undefined && this.time - bit < 0.3) out.hunch += 0.4 * Math.sin(((this.time - bit) / 0.3) * Math.PI); // the snap of the bite
    return out;
  }

  /** Start a gesture: `clip` from `at` (0..1 of it) at `rate`, for `dur` seconds, then back to what the legs are doing. */
  private gestureFor(clip: ClipName, at: number, rate: number, dur: number): void {
    this.gesture = { clip, at, rate, until: this.time + dur, fresh: true };
  }

  /** Protective gear shows on the player while it lasts. */
  private updateGear(s: GameState): void {
    for (const g of ['vest', 'helmet'] as const) {
      const on = s.arsenal.gear[g] > 0;
      if (on === this.wornGear[g]) continue;
      this.wornGear[g] = on;
      // the helmet's rim sits around the middle of the head (its bone is at the neck)
      this.player.wear(g === 'vest' ? 'chest' : 'head', on ? gearMesh(g) : null, new Vector3(0, g === 'vest' ? 0 : 0.36, 0));
    }
  }

  /** When the helicopter lifts off in the boarding scene (seconds after you are in). */
  private static readonly BOARD = { walk: 1.6, check: 1.8, board: 1.6 };
  private liftT(): number | null {
    const o = this.outro;
    if (o?.kind !== 'heli') return null;
    const B = GameView.BOARD;
    const t = o.t - (B.walk + B.check + B.board);
    return t > 0 ? t : null;
  }

  /** Where each soldier stands by the helicopter (world), and which way they face. */
  private soldierPost(i: number): { pos: Vector3; heading: number } {
    const g = this.evac.group.position;
    const spots = [[-1.0, 4.2, 0.3], [2.6, 3.4, 0.9], [-4.2, 3.0, -0.6]] as const; // in the helicopter's frame, door side
    const [x, z, turn] = spots[i]!;
    const at = this.evac.local(x, z).add(g);
    const out = this.evac.local(x, z + 1);
    const heading = Math.atan2(out.z - this.evac.local(x, z).z, out.x - this.evac.local(x, z).x) + turn;
    return { pos: new Vector3(at.x, 0, at.z), heading };
  }

  /** The door they climb in by (world). */
  private doorPoint(): Vector3 {
    return this.evac.local(-1.0, 1.6).add(this.evac.group.position).setY(0);
  }

  private updateSoldiers(s: GameState, dt: number): void {
    const show = s.safehouseKnown;
    const o = this.outro?.kind === 'heli' ? this.outro : null;
    const B = GameView.BOARD;
    this.soldiers.forEach((a, i) => {
      const post = this.soldierPost(i);
      if (!show || (o && o.t > B.walk + B.check + B.board)) { a.root.visible = false; return; }
      a.root.visible = true;
      let pos = post.pos, heading = post.heading;
      if (!o || o.t < B.walk) { // waiting: two keep watch, rifles up; the third waves you in
        if (i === 0) { a.setUpper(null); a.play('Idle', { fade: 0.3 }); }
        else { a.play('Idle', { fade: 0.3 }); a.setUpper('AimUpper'); }
      } else if (o.t < B.walk + B.check) { // checking you over
        const me = this.player.root.position;
        if (i === 0) { heading = Math.atan2(me.z - pos.z, me.x - pos.x); a.setUpper(null); a.play('Interact', { fade: 0.2 }); }
      } else { // everyone in
        const k = Math.min(1, (o.t - B.walk - B.check) / (B.board * 0.8));
        const door = this.doorPoint();
        pos = pos.clone().lerp(door, k);
        heading = Math.atan2(door.z - post.pos.z, door.x - post.pos.x);
        a.setUpper(null);
        a.locomote(k < 1 ? 3 : 0);
        if (k >= 1) { a.root.visible = false; return; }
      }
      a.update(pos.x, pos.z, heading, dt, true);
    });
  }

  /** Whether a lost night ends on the turning (you on foot, bitten down or out of time: not in a car, not a room). */
  /**
   * Searching a house, you go in: the door swings open, you walk through it and are gone while a torch moves about
   * inside, then you come back out to where you stood and it swings shut. Only drawn: by the rules you never left
   * the step (so the search, and walking off to cancel it, are unchanged).
   */
  private doorway(s: GameState, dt: number): { x: number; y: number; heading: number; walking: boolean; inside: boolean } | null {
    const w = s.work, p = s.player.pos;
    const into = -Math.PI / 2; // the doors face +y: in is -y
    const h = w?.kind === 'search' ? s.houses.find((x) => x.id === w.id) : undefined;
    const doorOf = (id: number) => { const hh = s.houses.find((x) => x.id === id)!; return { x: hh.pos.x, y: hh.pos.y - 1.05 }; };
    const swing = (id: number, open: number, lit: boolean) => {
      const d = this.houseDoors.get(id);
      if (!d) return;
      d.hinge.visible = d.hole.visible = open > 0.001;
      d.hinge.rotation.y = -open * 1.9; // out toward the street
      const f = lit ? 0.45 + 0.35 * Math.sin(this.time * 13) * Math.sin(this.time * 4.1 + 1) : 0; // a torch moving about in there
      d.hole.material.color.setRGB(0.02 + f * 0.75, 0.016 + f * 0.62, 0.012 + f * 0.38);
    };
    if (w && h) {
      if (!this.entry || this.entry.id !== h.id) this.entry = { id: h.id, out: -1 };
      const D = doorOf(h.id), k = Math.min(1, w.progress / 0.22);
      swing(h.id, Math.min(1, w.progress / 0.12), k >= 1);
      const dx = D.x - p.x, dy = D.y - p.y;
      return { x: p.x + dx * k, y: p.y + dy * k, heading: Math.hypot(dx, dy) > 0.3 ? Math.atan2(dy, dx) : into, walking: k < 1, inside: k >= 1 };
    }
    const e = this.entry;
    if (!e) return null;
    if (e.out < 0) {
      if (!s.houses.find((x) => x.id === e.id)?.searched) { swing(e.id, 0, false); this.entry = null; return null; } // walked off before it was done
      e.out = DOOR_OUT;
    }
    e.out -= dt;
    if (e.out <= 0) { swing(e.id, 0, false); this.entry = null; return null; }
    const D = doorOf(e.id), k = 1 - e.out / DOOR_OUT;
    swing(e.id, Math.min(1, e.out / (DOOR_OUT * 0.5)), false);
    const dx = p.x - D.x, dy = p.y - D.y;
    return { x: D.x + dx * k, y: D.y + dy * k, heading: Math.hypot(dx, dy) > 0.3 ? Math.atan2(dy, dx) : -into, walking: true, inside: false };
  }

  static turns(s: GameState): boolean {
    return s.phase === 'lost' && s.mode !== 'room' && s.lossReason !== 'carrier' && s.lossReason !== null && !playerVehicle(s);
  }

  /** How long the turning runs, start to end. */
  static turnLength(): number {
    const T = GameView.TURN;
    return T.fall + T.fit + T.still;
  }

  private endTurn(): void {
    if (!this.turn) return;
    this.turn = null;
    if (this.playerMat) this.player.setMaterial(this.playerMat);
    this.player.root.rotation.x = this.player.root.rotation.z = 0;
  }

  /**
   * The going down, close up: you fall, and on the ground the body fits while the colour drains out of it and the
   * nearest of them feed. It stays down: what gets up is shown after, on film, before the ending.
   */
  private playTurn(s: GameState, dt: number): void {
    const T = GameView.TURN, o = this.turn!, a = this.player, r = a.root;
    o.t += dt;
    const t = o.t;
    a.setUpper(null);
    this.updateGun(s, false);
    const down = T.fall + T.fit;
    a.play('Death', { once: true, fade: 0.15 });
    // the colour goes out of the skin, from the bite outward
    const k = Math.min(1, Math.max(0, (t - T.fall * 0.4) / (down - T.fall * 0.4)));
    this.playerMat?.color.setRGB(0.64 - k * 0.3, 0.78 - k * 0.36, 0.6 - k * 0.32);
    const p = s.player.pos;
    a.update(p.x, p.y, s.player.heading, dt, true);
    // on the ground, the body jerks, less and less, then lies still
    const fit = t > T.fall && t < down ? (Math.sin(t * 43) * Math.sin(t * 13.7) > 0.35 ? 1 : 0.25) * (1 - (t - T.fall) / T.fit * 0.7) : 0;
    r.rotation.z = fit * Math.sin(t * 61) * 0.07;
    r.rotation.x = 0;
    r.position.y = fit * 0.05 * Math.abs(Math.sin(t * 29));
  }

  /** The player walks themself out of the chapter: down the subway stairs, or up into the helicopter. */
  /** The end-of-chapter scene has played to its end (the game can move on). */
  outroDone(): boolean {
    if (this.turn) return this.turn.t >= GameView.turnLength();
    return !!this.outro && this.outro.t >= this.outroLen;
  }
  private outroLen = 99;

  private playOutro(s: GameState, dt: number): void {
    const o = this.outro!;
    o.t += dt;
    this.player.root.rotation.x = this.player.root.rotation.z = 0;
    this.player.setUpper(null);
    this.updateGun(s, false);
    let pos: Vector3, heading: number, speed = 2.4, y = 0;
    const toward = (a: Vector3, b: Vector3) => Math.atan2(b.z - a.z, b.x - a.x);
    if (o.kind === 'stairs' && this.exitKind === 'manhole') { // to the hole, then down out of sight
      const top = this.manhole.group.position.clone();
      const tA = Math.min(1.4, Math.max(0.4, o.from.distanceTo(top) / 4));
      this.outroLen = tA + 1.6;
      if (o.t < tA) { pos = o.from.clone().lerp(top, o.t / tA); heading = toward(o.from, top); speed = Math.min(3.5, o.from.distanceTo(top) / tA); }
      else { pos = top; heading = toward(o.from, top); speed = 0; y = -Math.min(3.4, (o.t - tA) * 3); }
    } else if (o.kind === 'stairs' && this.exitKind === 'boat') { // along the jetty, a step down into the boat, and away
      const g = this.boat.group.position;
      const edge = new Vector3(g.x - 2.6, 0, g.z), seat = new Vector3(g.x, 0, g.z - 0.4);
      const tA = Math.min(1.4, Math.max(0.4, o.from.distanceTo(edge) / 4)), tB = tA + 0.6;
      this.outroLen = tB + 3.2;
      if (o.t < tA) { pos = o.from.clone().lerp(edge, o.t / tA); heading = toward(o.from, edge); speed = Math.min(3.5, o.from.distanceTo(edge) / tA); }
      else if (o.t < tB) { pos = edge.clone().lerp(seat, (o.t - tA) / 0.6); heading = toward(edge, seat); speed = 2; y = 0.3; }
      else {
        const k = Math.min(1, (o.t - tB) / 3.2);
        this.boat.away(k);
        pos = seat.clone().add(this.boat.boat.position); heading = Math.PI / 2; speed = 0; y = 0.3 + this.boat.boat.position.y;
      }
    } else if (o.kind === 'stairs') {
      const g = this.exitDoor.group, r = g.rotation.y;
      const W = (x: number, z: number) => new Vector3(g.position.x + x * Math.cos(r) + z * Math.sin(r), 0, g.position.z - x * Math.sin(r) + z * Math.cos(r));
      const gate = this.exitKind === 'gate';
      const top = W(0, gate ? 4 : 3.3), bottom = W(0, gate ? -7 : -2.3);
      const tA = Math.min(1.4, Math.max(0.4, o.from.distanceTo(top) / 4));
      this.outroLen = tA + 2.2;
      if (o.t < tA) { pos = o.from.clone().lerp(top, o.t / tA); heading = toward(o.from, top); speed = Math.min(3.5, o.from.distanceTo(top) / tA); }
      else { // down the steps, sinking into the dark
        const k = Math.min(1, (o.t - tA) / 2.2);
        pos = top.clone().lerp(bottom, k);
        heading = toward(top, bottom);
        if (!gate) y = -Math.max(0, k - 0.12) * 3.4;
        else speed = 4.5; // through the gate and away up the road
        if (k >= 1) speed = 0;
      }
    } else {
      const B = GameView.BOARD;
      this.outroLen = B.walk + B.check + B.board + 2.8; // and it is well up and away
      const checker = this.soldierPost(0).pos;
      const meet = checker.clone().add(o.from.clone().sub(checker).setY(0).normalize().multiplyScalar(1.5));
      const door = this.doorPoint();
      if (o.t < B.walk) { pos = o.from.clone().lerp(meet, o.t / B.walk); heading = toward(o.from, meet); speed = Math.min(3.5, o.from.distanceTo(meet) / B.walk); }
      else if (o.t < B.walk + B.check) { pos = meet; heading = toward(meet, checker); speed = 0; }
      else {
        const k = Math.min(1, (o.t - B.walk - B.check) / (B.board * 0.7));
        pos = meet.clone().lerp(door, k);
        heading = toward(meet, door);
        if (k >= 1) { this.player.root.visible = false; speed = 0; }
      }
    }
    this.player.locomote(speed);
    this.player.update(pos.x, pos.z, heading, dt, true);
    this.player.root.position.y = y;
  }

  /** The current gun sits in the right hand (parented to the hand bone, so it follows the arm). */
  private updateGun(s: GameState, show: boolean): void {
    const w = s.arsenal.weapon;
    if (w !== this.gunKind) {
      this.gun = w ? weaponMesh(w) : null;
      this.gunKind = w;
      this.player.holdInRightHand(this.gun);
    }
    if (this.gun) this.gun.visible = show;
  }

  /** World position of the current gun's muzzle (falls back to in front of the hand). */
  private muzzle(s: GameState): Vector3 {
    if (this.gun?.visible) {
      this.gun.updateWorldMatrix(true, false);
      return this.gun.localToWorld((this.gun.userData.muzzle as Vector3).clone());
    }
    const hand = this.player.handPosition(new Vector3());
    return hand.add(new Vector3(Math.cos(s.player.heading) * 0.5, 0.05, Math.sin(s.player.heading) * 0.5));
  }

  /** Height of the ground at a point: raised pavement inside blocks, road between them. */
  private groundAt(s: GameState, p: Vec2): number {
    for (const it of s.map.interiors) if (p.x > it.x && p.x < it.x + it.w && p.y > it.y && p.y < it.y + it.h) return 0.17; // on a walk-in's floor
    for (const b of s.map.blocks) {
      if (b.district !== 'water' && p.x >= b.x && p.x <= b.x + b.size && p.y >= b.y && p.y <= b.y + b.size) return 0.15;
    }
    return 0;
  }

  /** Which clip a zombie is on, and how it plays. */
  /** Each drawn zombie's last place and how fast it has really been moving (smoothed). */
  private zMoved = new Map<number, { x: number; y: number; v: number }>();

  /** `moved`: how fast it is really going (held back at a safe spot it wants to run but cannot). */
  private zombieClip(z: Zombie, moved = z.speed): [CrowdClip, { rate?: number; once?: boolean; end?: boolean; hold?: number; pong?: readonly [number, number] }] {
    const g = (c: ClipName) => this.assets.groundSpeed.get(c) || 1;
    if (z.kind === 'crawler') { // half a body: it never stands. Its crawl is the start of getting up, over and over
      if (z.action === 'dead' || z.staggerT > 0) return ['ZRise', { hold: CRAWL.down }];
      if (z.action === 'attack' || z.action === 'feed') return ['ZRise', { pong: CRAWL.lunge, rate: 2.2 }];
      return ['ZRise', { pong: CRAWL.drag, rate: Math.min(z.speed, moved) > 0.2 ? 1.1 : 0.35 }];
    }
    if (z.action === 'dormant') return ['Death', { once: true, end: true }]; // lying exactly like the dead
    if (z.staggerT > 0 && z.action !== 'dead') return ['Hit', { once: true }];
    if (z.frozen) return ['ZIdle', { rate: 0.03 }]; // caught in the light: not a muscle
    switch (z.action) {
      case 'scream': return ['ZAttack', { once: true, rate: 0.75 / SCREAM_WINDUP }]; // arms coming up as it fills its lungs
      case 'rise': return ['ZRise', { once: true }];
      case 'idle': return ['ZIdle', {}];
      case 'dead': return ['Death', { once: true, rate: 1.4 }];
      case 'attack': return ['ZAttack', { once: true, rate: 0.75 / ATTACK_WINDUP[z.kind] }]; // the swing lands as the wind-up ends
      case 'feed': return ['ZAttack', { rate: 0.8 }];
      case 'cling': return ['ZAttack', { rate: 1.1 }]; // clawing at the car
      default:
        { const sp = Math.min(z.speed, moved);
          if (z.kind === 'runner' && sp > 2) return ['Sprint', { rate: sp / g('Sprint') }];
          if (sp > 0.25) return ['ZWalk', { rate: sp / g('ZWalk') }];
          return ['ZIdle', {}]; }
    }
  }

  /** Move the few real lights to the light sources nearest the camera focus; flicker the broken ones. */
  private updateLights(dread = false): void {
    const f = this.focus;
    const near = this.lightSources
      .map((l) => ({ l, d: (l.pos.x - f.x) ** 2 + (l.pos.z - f.z) ** 2 }))
      .sort((a, b) => a.d - b.d)
      .slice(0, this.pool.length);
    this.pool.forEach((light, i) => {
      const n = near[i];
      if (!n) { light.intensity = 0; return; }
      light.position.copy(n.l.pos);
      light.color.setHex(n.l.color);
      const t = this.time;
      let k = 1;
      if (n.l.kind === 'fire') k = 0.75 + Math.sin(t * 13 + i) * 0.12 + Math.sin(t * 29 + i * 3) * 0.1;
      else if (n.l.broken) k = Math.sin(t * 2.3 + i * 5) > 0.75 && Math.sin(t * 37) > 0 ? 0.1 : 1;
      if (dread && n.l.kind !== 'fire') k *= Math.sin(t * 23 + i * 2.1) > 0.2 ? 0.25 : 0.8; // the lamps falter as the quiet breaks
      light.intensity = (n.l.kind === 'fire' ? 30 : n.l.kind === 'flood' ? 70 : 45) * k;
    });
  }

  private updateMarkers(s: GameState): void {
    const cur = currentTask(s);
    const parts = cur?.parts ?? [];
    // only what you can see: your current step (yellow), optional ones (blue), the exit, the pieces still to find
    let shown = s.tasks.filter((t) => !t.done && isRevealed(s, t) && (!t.got || t.got.every(Boolean)));
    // a room's pool can hold more steps than there are rings: the nearest ones (the rest are on the map)
    if (shown.length > 12) shown = shown.sort((a, b) => (a.pos.x - s.player.pos.x) ** 2 + (a.pos.y - s.player.pos.y) ** 2 - (b.pos.x - s.player.pos.x) ** 2 - (b.pos.y - s.player.pos.y) ** 2).slice(0, 12);
    const cap = this.rings.instanceMatrix.count;
    let i = 0;
    const me = s.player.pos;
    const set = (pos: Vec2, radius: number, color: number, beam: boolean, inside = false) => {
      if (i >= cap) return;
      // standing in it: it beats harder and burns brighter (tap USE now)
      const pulse = inside ? 1.08 + Math.sin(this.time * 8) * 0.14 : 1 + Math.sin(this.time * 3 + i) * 0.06;
      if (inside) color = 0xfff0b8;
      const r = radius * pulse;
      this.tmp.position.set(pos.x, 0.22, pos.y);
      this.tmp.rotation.set(0, 0, 0);
      this.tmp.scale.set(r, 1, r);
      this.tmp.updateMatrix();
      this.rings.setMatrixAt(i, this.tmp.matrix);
      this.rings.setColorAt(i, this.colorTmp.setHex(color));
      const bs = beam ? radius * 0.6 : 0;
      this.tmp.scale.set(bs, 1, bs);
      this.tmp.updateMatrix();
      this.beams.setMatrixAt(i, this.tmp.matrix);
      this.beams.setColorAt(i, this.colorTmp);
      i++;
    };
    for (const t of shown) set(t.pos, TASK_RADIUS, t.required ? 0xf2b630 : 0x3f9be6, cur === t,
      s.hold.taskId === null && (me.x - t.pos.x) ** 2 + (me.y - t.pos.y) ** 2 < TASK_RADIUS * TASK_RADIUS);
    if (s.safehouseKnown) set(s.safehouse, SAFEHOUSE_RADIUS, requiredDone(s) ? 0x3ddc84 : 0xd9534f, true);
    parts.forEach((q, k) => { if (!cur!.got![k]) set({ x: q.x + 1.2, y: q.y + 1.2 }, 1.3, 0xf2b630, true); }); // each fuse still to find
    // a clear step: the ones that count, each under a red ring and shaft, so they are never taken for the rest
    if (cur?.targets) for (const z of s.zombies) if (z.action !== 'dead' && cur.targets.includes(z.id)) set(z.pos, 0.95, 0xe0483a, true);
    if (this.coachMark) set(this.coachMark.pos, this.coachMark.foe ? 0.95 : 1.6, this.coachMark.foe ? 0xe0483a : 0xf4f1e8, true);
    this.rings.count = i;
    this.beams.count = i;
    this.tmp.scale.set(1, 1, 1);
    for (const mesh of [this.rings, this.beams]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  get stats(): { cityTriangles: number; lights: number; zombieActors: number } {
    return { cityTriangles: this.city?.triangles ?? 0, lights: this.lightSources.length, zombieActors: this.crowd.drawn };
  }
}

/** The first two chapters of the campaign, while a player is learning the game: what is there to pick up is shown loudly. */
export function learning(s: GameState): boolean {
  return s.mode !== 'room' && (s.city ?? FIRST_CITY) === FIRST_CITY && s.chapter < 2;
}
