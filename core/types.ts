export interface Vec2 {
  x: number;
  y: number;
}

export type ObstacleKind =
  | 'building' | 'tower' | 'house' | 'warehouse' | 'shop' | 'container'
  | 'car' | 'wreck' | 'dumpster' | 'barrel' | 'barricade' | 'lamp' | 'tree' | 'deadtree' | 'fence' | 'pump' | 'bench'
  | 'water' | 'store'
  | 'bus' | 'truck' | 'sandbag' | 'ambulance' | 'hospital'
  /** Dustwater and Ashmoor: a cactus, a boulder, an oil pump jack, a round storage tank, a burnt-out shell of a building. */
  | 'cactus' | 'rock' | 'jack' | 'tank' | 'ruin'
  /** The newer cities: a stack of felled logs, an army or camping tent, a research lab building. */
  | 'logs' | 'tent' | 'lab'
  /** The woods: a fallen trunk lying across the forest floor, a fire lookout tower on its four legs. */
  | 'trunk' | 'lookout'
  /** The dust town: a wooden false-front on Main Street, the water tower, a wind pump, a mesa of layered rock, a power
   * pole by the highway, a white-boarded chapel. */
  | 'front' | 'watertower' | 'windpump' | 'mesa' | 'pole' | 'chapel'
  /** The oil field: a drilling rig's derrick, the gas plant's flare stack, a pipeline on its supports, a brine pit. */
  | 'derrick' | 'flarestack' | 'pipe' | 'pit'
  /** The salt flats: a heap of salt, an evaporation pond, bleachers, a light plane, a conveyor, a windsock, the motel's sign. */
  | 'saltheap' | 'pond' | 'bleachers' | 'plane' | 'conveyor' | 'windsock' | 'sign'
  /** The drowned quarter: the church and its spire, a pumping station's chimney, a rowing boat left in the street, the park's bandstand. */
  | 'church' | 'chimney' | 'rowboat' | 'bandstand'
  /** The burnt mile: the gasworks' gasholder frame, a burnt-out tram, a bulldozer on the firebreak, a fire engine. */
  | 'gasholder' | 'tram' | 'dozer' | 'engine'
  /** Ground zero: a mound of the towers' rubble, a steel girder lying in it. */
  | 'heap' | 'girder'
  /** The red zone: a run of the army's concrete T-walls, the town hall and its clock tower, a multistorey car park, the
   * square's statue, a stadium's stand (rising away from the pitch: to the north, or the west if it is deeper than
   * wide; to the south or east if `north` is set). */
  | 'twall' | 'townhall' | 'carpark' | 'statue' | 'stand'
  /** The freight yards: wagons standing on the sidings (a boxcar, a tank wagon, a hopper, a flat wagon, with a container
   * on it if it is taller than 2), a locomotive, the yard's control tower, the depot's engine shed (its doors face south,
   * or north if `north` is set). */
  | 'boxcar' | 'tankcar' | 'hopper' | 'flatcar' | 'loco' | 'signalbox' | 'engineshed'
  /** The lake: a boathouse at the water's edge, its doors to the lake (south). */
  | 'boathouse'
  /** Pinecrest Estate: a clipped hedge between gardens, the gatehouse at the estate's gate (a small one: a gate pillar). */
  | 'hedge' | 'gatehouse'
  /** Port Halden's downtown: the ferry tied up at its pier, a steel column under the El, the stairs up to an El station,
   * a shuttered subway entrance, a tower crane, a tower's bare concrete frame going up, a fountain on a plaza. */
  | 'ferry' | 'pillar' | 'elstair' | 'kiosk' | 'crane' | 'frame' | 'fountain'
  /** Port Halden's docks: a ship tied up alongside (bow to the south; a fishing boat or a tug if it is small), a leg of a
   * portal crane, a transit shed down a pier, the dry dock (a ship on its blocks in it), the lighthouse, the fish market. */
  | 'ship' | 'leg' | 'shed' | 'drydock' | 'lighthouse' | 'fishmarket'
  /** Port Halden's edge: a static caravan on the clifftop, a farm's barn. */
  | 'caravan' | 'barn'
  /** A walk-in building's walls, and the counters and shelving inside it. */
  | 'wall' | 'counter';

/** A ladder up a building's side: you stand at `foot` in the street to climb, and arrive at `top` on the roof, which
 * runs over `roof` (the building's top, a little in from its edges) at `height`. `out` is the wall's outward normal. */
export interface Ladder { id: number; building: number; foot: Vec2; top: Vec2; out: Vec2; roof: { x0: number; y0: number; x1: number; y1: number }; height: number }
/** Somewhere to hide, beside something solid: `pos` is where you crouch. */
export interface HideSpot { id: number; pos: Vec2; kind: 'dumpster' | 'wreck'; building: number }

export type District = 'downtown' | 'residential' | 'park' | 'industrial' | 'outskirts' | 'water';
/** What part of the city a chapter is in: the centre, the docks and rail yard, or the edge of town (Port Halden);
 * woods and a logging yard, a lakeside, a gated estate, a research campus (Redwater); an army-held city, freight
 * yards (Kessington); a desert town, an oil field, the salt flats (Dustwater); a flooded quarter, burnt wasteland,
 * the ruins at ground zero (Ashmoor). */
export type Theme = 'downtown' | 'docks' | 'edge' | 'woods' | 'dusttown' | 'wellfield' | 'saltpan' | 'lake' | 'estate' | 'lab' | 'blockade' | 'rail'
  | 'desert' | 'oilfield' | 'saltflat' | 'marsh' | 'wasteland' | 'ruins'
  /** Ashmoor's drowned quarter rebuilt (content v10 on): terraces, the canal, the river. */
  | 'drowned'
  /** Ashmoor's burnt mile rebuilt (content v11 on): the Mile up from the river to the army line, burnt streets either side. */
  | 'burnt'
  /** Ashmoor's ground zero rebuilt (content v12 on): the rubble field where the towers fell, the Institute, the last camp. */
  | 'zero'
  /** Kessington's red zone rebuilt (content v13 on): the city centre the army walled off and lost, its square, its sectors. */
  | 'redzone'
  /** Kessington's freight yards rebuilt (content v14 on): the fan of sidings and their trains, the depot, the terminal. */
  | 'yards'
  /** Redwater's lake rebuilt (content v15 on): the lake and its shore, the road round it, the pines above. */
  | 'lakeside'
  /** Redwater's estate rebuilt (content v16 on): Pinecrest, the gated estate, its drive, closes and villas. */
  | 'pinecrest'
  /** Redwater's lab rebuilt (content v17 on): the research campus behind its fence, the quad, the landing ground. */
  | 'research'
  /** Port Halden's downtown rebuilt (content v18 on): the towers, the El, the park, the harbour and its ferry terminal. */
  | 'midtown'
  /** Port Halden's docks rebuilt (content v19 on): the finger piers and basins, the ships, the cranes, the army's wall. */
  | 'harbour'
  /** Port Halden's edge rebuilt (content v20 on): the last suburbs, the bypass, the fields out to the cliffs, the landing fields. */
  | 'headland';

export interface Block {
  i: number;
  j: number;
  x: number; // min corner
  y: number;
  size: number;
  district: District;
  /** Landmark name shown on the map, if any. */
  landmark?: string;
}

/** Ground and overhead dressing with no collision (grass, dirt, a gas station canopy, pier planks). */
export interface Decor {
  kind: 'grass' | 'dirt' | 'canopy' | 'pier' | 'plaza' | 'lot'
    | 'rubble' | 'litter' | 'luggage' | 'weeds' | 'fallenlamp' | 'scorch' | 'checkpoint' | 'rails'
    /** A swimming pool (the estate), a hazard stripe painted round a lab's yard. */
    | 'pool' | 'hazard'
    /** Drifted sand, salt crust, ash, standing floodwater (you wade through it), a blast crater. */
    | 'sand' | 'salt' | 'ash' | 'flood' | 'crater'
    /** The woods: a clearing's grass, ferns and brush under the trees, a stump, a ring of stones round a fire, a river's bank. */
    | 'clearing' | 'brush' | 'stump' | 'campfire' | 'bank'
    /** The dust town: the boardwalk before the false fronts, scrub, a tumbleweed, bleached bones, a graveyard. */
    | 'boardwalk' | 'scrub' | 'tumbleweed' | 'bones' | 'graves'
    /** The oil field: a gravel well pad or yard, the earth berm round a tank battery. */
    | 'pad' | 'berm'
    /** A length of pipeline raised high on tall frames, to walk under. */
    | 'pipespan'
    /** The salt flats: crust cracked into plates, tyre tracks across it, a speed course painted on it, an airstrip. */
    | 'crust' | 'tracks' | 'course' | 'strip'
    /** The drowned quarter: the canal's towpath, a stone bridge over it, the lock gates. */
    | 'towpath' | 'bridge' | 'lock'
    /** The burnt mile: the firebreak bulldozed bare in front of the army line. */
    | 'scraped'
    /** Ground zero: the helicopter's pad in the last camp. */
    | 'helipad'
    /** The red zone: the stadium's pitch, its lines. */
    | 'pitch'
    /** The freight yards: the depot's turntable, a gantry crane over the container stacks, the footbridge over the tracks,
     * a signal gantry across them (the last three overhead: you walk under them). */
    | 'turntable' | 'gantry' | 'footbridge' | 'signals'
    /** Pinecrest Estate: a tennis court, a golf green (its flag in it), a close's turning circle. */
    | 'court' | 'green' | 'turning'
    /** Port Halden's downtown: a length of the El's deck over its street (overhead: you walk under it), its station's
     * platform and canopy, a train stopped on it. */
    | 'elevated' | 'elstation' | 'eltrain'
    /** Port Halden's docks: a portal crane over its rails (overhead: you walk under it; its jib out over the water beside
     * it), the crane rails along a pier's quayside. */
    | 'portal' | 'craneway'
    /** Port Halden's edge: a field of crops in their rows, the allotments' beds. */
    | 'field' | 'plots';
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ParkingSpot {
  x: number;
  y: number;
  heading: number; // radians, along the street
}

/** Any solid axis-aligned box: buildings and street props. All of them block movement and pathing. */
export interface Building {
  kind: ObstacleKind;
  x: number; // min corner
  y: number;
  w: number;
  h: number;
  height: number; // visual only
  tone: number; // visual only, 0..1
  /** A false front on Main Street's south side: its front faces north (the rest face south). A drowned quarter terrace:
   * faces north, or if it is deeper than wide (it lines a street running north) west. A Pinecrest villa: its front (the porch, the door) the same way. Visual only. */
  north?: boolean;
}

/**
 * A building you can walk into: its walls (obstacles of kind 'wall', with a gap for the doorway), a floor you can
 * cross, things to search on it, and some of them lying in there. Carved from a low building or a shop.
 */
export interface Interior {
  id: number;
  /** The footprint (the outside of its walls). */
  x: number;
  y: number;
  w: number;
  h: number;
  height: number;
  tone: number;
  /** The middle of the doorway, on the wall line, and the unit vector out of it. */
  door: Vec2;
  out: Vec2;
  /** Open floor inside (walkable nav cells, deepest first): where things are searched and where they lie. */
  spots: Vec2[];
}

/** A weapon store building with its door on the street. */
export interface Storefront {
  x: number; // the building's footprint (also an obstacle in `buildings`)
  y: number;
  w: number;
  h: number;
  door: Vec2; // just outside the entrance, on the street
  facing: Vec2; // unit vector out of the front of the building
}

export interface MapData {
  size: number;
  /** Where the way out may be, if this map says (the gates in the burnt mile's army line); else any far point. */
  exits?: Vec2[];
  /** The part of the city it is (how the renderer dresses the ground and the houses). */
  theme?: Theme;
  cols: number; // nav grid is cols x cols, 1 unit per cell
  buildings: Building[]; // every solid obstacle
  blocked: Uint8Array; // 1 = not walkable for pathing
  /** 1 = walkable and joined to the street network (0 for pockets sealed off by wrecks and walls). */
  reach: Uint8Array;
  points: Vec2[]; // candidate street points (all walkable)
  blocks: Block[];
  decor: Decor[];
  parking: ParkingSpot[]; // kerbside spots where drivable vehicles start
  storefronts: Storefront[];
  /** Named places on the street (the checkpoint), for the map. Block landmarks live on blocks. */
  labels: Array<{ name: string; x: number; y: number }>;
  /** Ladders up onto flat roofs (shops, warehouses, containers, the buses on their sides). */
  ladders: Ladder[];
  /** Places to hide: beside a dumpster, under a wreck. */
  hides: HideSpot[];
  /** Buildings you can walk into. */
  interiors: Interior[];
  /** Spatial hash of obstacle indices, `gridCell` units per cell, `gridN` x `gridN` cells. */
  grid: number[][];
  gridCell: number;
  gridN: number;
  /** The woods: trails instead of streets, each a line of points (`w` wide; a logging track is wider, for trucks). */
  paths?: Array<{ pts: Vec2[]; w: number; track: boolean; /** The dust town: the highway, a dirt street or track, the dry wash. */ kind?: 'road' | 'dirt' | 'wash' | 'street' | 'lane' | 'avenue' | 'boulevard' | 'rail' | 'drive' }>; // the drowned quarter: an old tarmac street with its pavements, a cobbled lane
}

import type { Archetype, Effect, PuzzleKind, Skin } from './content';

/** A step's id, from the task content (web/public/content/tasks.json). */
export type TaskId = string;

export type Reward = 'speed' | 'calm' | 'funds';

export interface Task {
  id: TaskId;
  kind: Archetype;
  required: boolean;
  requires: TaskId[];
  pos: Vec2;
  /** A step at someone's door: the point on the building's wall where the door is (pos is just outside). */
  door?: Vec2;
  timeCost: number; // seconds removed from the clock on completion (optional tasks)
  reward: Reward | null;
  done: boolean;
  /** Pieces to find first, scattered nearby (fuses, batteries, map pieces); then you fit them at `pos`. */
  parts?: Vec2[];
  got?: boolean[];
  /** How long it takes, standing at it (default TASK_HOLD_SECONDS). */
  seconds?: number;
  effect?: Effect;
  /** Whoever you are escorting has to be with you. */
  needsEscort?: boolean;
  /** Who comes with you once this is done (escort-start). */
  escort?: { name: string; skin: Skin; scale: number; party?: Array<{ name: string; skin: Skin; scale: number }> };
  /** A door code or phone number for the step's group ({code} in its text). */
  code: string;
  puzzle?: PuzzleKind;
  /** The puzzle's starting position (tile turns, or the far ends of the wires). */
  scramble?: number[];
  /** Infected to clear (a clear step), and the ones that came once you got close. */
  clear?: number;
  targets?: number[];
  /** Rooms: the seat that finished this step (the pool is open to everyone; whoever gets it done first has it). */
  doneBy?: number;
}

/** Someone you are taking somewhere: they follow you (and ride along in a car). */
export interface Escort {
  pos: Vec2;
  heading: number;
  speed: number;
  riding: boolean;
  name: string;
  skin: Skin;
  scale: number;
  /** The rest of a group you are bringing in, each following the one in front. */
  party?: Escort[];
  /** Bitten and hiding it: they turn when `turnT` runs out, in the street or behind the door you took them to. */
  bitten?: boolean;
  turnT?: number;
  /** Seconds to their next cough (the bitten cough often; now and then someone healthy does too). */
  coughT?: number;
  coughEvery?: number;
  /** What looking them over found, once you have. */
  checked?: 'clean' | 'bitten';
}

/** Someone you found bitten and left where they stood. They turn in the end. */
export interface Abandoned {
  name: string;
  skin: Skin;
  scale: number;
  pos: Vec2;
  turnT: number;
}

/** Who you were the last time this district took you: they are still here, with what you carried. */
export interface Husk {
  pos: Vec2;
  weapon: WeaponKind | null;
}

/** `screamer`: calls everything in earshot when it sees you. `stalker`: comes at you through the dark and
 * stands still in your light. `crawler`: the top half of one, dragging itself; it gets hold of your leg.
 * `lasher`: what the plague grows where the head was; it strikes from well out of arm's reach and pulls you in. */
export type ZombieKind = 'walker' | 'runner' | 'screamer' | 'stalker' | 'crawler' | 'lasher';
/** What a zombie is doing; the renderer picks its animation from this, not from guessing. */
/** `dormant`: lying among the dead until you come close. `scream`: drawing breath to call the rest. */
export type ZombieAction = 'rise' | 'idle' | 'wander' | 'chase' | 'attack' | 'feed' | 'cling' | 'dead' | 'dormant' | 'scream';

export interface Zombie {
  /** At a survivor's door: where it goes back to whenever it is not after anyone (instead of shuffling off). */
  siege?: Vec2;
  id: number;
  kind: ZombieKind;
  pos: Vec2;
  heading: number; // radians
  speed: number; // current ground speed, units/s (drives animation playback rate)
  action: ZombieAction;
  actionT: number; // seconds left in a timed action (rise, attack wind-up)
  cooldown: number; // seconds before it can attack again
  health: number;
  staggerT: number; // flinching from a hit: no moving, no lunging
  alertT: number; // heard gunfire: hunts the player regardless of sight
  wanderT: number;
  wanderDir: Vec2;
  /** Drawn to a noise (a smashed bottle, a car alarm): walks there instead of hunting you. */
  lure?: Vec2 | null;
  lureT?: number;
  /** On fire (a flamethrower's jet): seconds it still burns. */
  burnT?: number;
  /** Hanging on to a vehicle (its id), at a spot on its body (along, across, in its own frame). */
  latch?: number | null;
  latchAt?: Vec2;
  /** How long it has been shaken at speed; it lets go after LATCH_GRIP seconds. */
  latchT?: number;
  /** How long it has had hold of someone you are protecting. */
  biteT?: number;
  /** Rooms: which player it is after, and for how many more seconds it keeps to that one. */
  targetId?: number;
  targetT?: number;
  /** Seconds before a screamer can call again. */
  screamCd?: number;
  /** A stalker caught in your light this step (it does not move). */
  frozen?: boolean;
  /** Your last self in this district. */
  husk?: boolean;
  /** Up on a roof (the ladder it climbed), and how far up a ladder it has got (seconds). */
  roof?: number | null;
  climbT?: number;
}

export type VehicleKind = 'sedan' | 'pickup' | 'van' | 'bike';

export interface Vehicle {
  id: number;
  kind: VehicleKind;
  pos: Vec2;
  heading: number; // radians, direction the nose points
  speed: number; // signed, units/s (negative = reversing)
  health: number;
  wrecked: boolean;
  tone: number; // paint, visual only
  fuel: number; // 0..1; an empty tank coasts to a stop
  /** It has been driven from where it was parked (a room tells a player where it is only while they can see it). */
  moved?: boolean;
}

export type GearKind = 'vest' | 'helmet';

export type Loot = 'medkit' | 'supplies' | 'ammo' | 'bottles' | 'antiviral' | GearKind | 'empty';

/** A house you can search: loot inside, and sometimes one of them. */
export interface House {
  id: number;
  pos: Vec2; // outside the front door
  loot: Loot;
  ambush: boolean;
  searched: boolean;
  /** What the quarantine teams painted on the door: a red X (infected inside), a white ring (cleared),
   * or nothing (they never got this far). */
  mark: 'infected' | 'clear' | null;
}

export type SurvivorRequest = 'clear' | 'fetch';
export type SurvivorReward = 'funds' | 'ammo' | 'weapon' | 'intel';

/** Someone holed up who wants help, and pays for it. */
export interface Survivor {
  id: number;
  name: string;
  pos: Vec2;
  request: SurvivorRequest;
  reward: SurvivorReward;
  status: 'waiting' | 'asked' | 'ready' | 'done';
  fetchPos: Vec2; // where the thing they need is (fetch)
  carrying: boolean; // you have picked it up (fetch)
  targets: number[]; // the zombies to clear (clear)
  skin: number; // visual only
  door?: Vec2; // the doorway they are holed up in (its point in the wall); they stand just in front of it
}

/** A car alarm going off: a noise everything nearby walks to. */
export interface Alarm {
  car: number; // index into map.buildings
  pos: Vec2;
  t: number; // seconds left
}

/** A bottle (or a grenade, or a molotov) in the air. */
export interface Thrown {
  from: Vec2;
  to: Vec2;
  t: number; // seconds in flight so far
  dur: number;
  kind?: ThrowKind; // absent: a bottle
}

/** A patch of burning petrol where a molotov broke. */
export interface Fire {
  pos: Vec2;
  t: number; // seconds left
}

export type GunKind = 'pistol' | 'shotgun' | 'rifle' | 'smg' | 'hunting' | 'crossbow' | 'revolver' | 'flamer';
export type MeleeKind = 'baton' | 'bat' | 'machete' | 'axe' | 'sledge' | 'chainsaw' | 'katana';
export type WeaponKind = GunKind | MeleeKind;
export type UpgradeKind = 'damage' | 'mag' | 'reload' | 'quiet' | 'scope' | 'grip';
/** What the Throw button throws. */
export type ThrowKind = 'bottle' | 'grenade' | 'molotov';

/** `sponsor`: a sponsor's prize box (only on a night with a sponsor's pool live; what it held is the server's to say). */
export type PickupKind = WeaponKind | GearKind | 'ammo' | 'bottles' | 'jerrycan' | 'antiviral' | 'sponsor';

/** Lying in the street: walk over it to take it (a weapon is taken by hand: USE). */
export interface Pickup {
  id: number;
  kind: PickupKind;
  pos: Vec2;
  taken: boolean;
}

/** Something on sale at a weapon store. */
export type StoreItem =
  | { kind: 'weapon'; weapon: WeaponKind }
  | { kind: 'ammo'; weapon: GunKind }
  | { kind: 'upgrade'; weapon: WeaponKind; upgrade: UpgradeKind }
  | { kind: 'gear'; gear: GearKind }
  | { kind: 'medkit' }
  | { kind: 'antiviral' }
  | { kind: 'bottles' }
  | { kind: 'grenade' }
  | { kind: 'molotov' }
  | { kind: 'boots' }
  | { kind: 'gloves' }
  | { kind: 'jerrycan' };

export interface Store {
  id: number;
  name: string;
  pos: Vec2; // the door, on the street: walk in here
  front: Storefront;
}

/** What a supply box can hold: what a house can, a weapon, a jerrycan. */
export type CrateItem = Loot | WeaponKind | 'jerrycan';

/** A supply box. Shut, it always has something in it; opening it takes all you can use, and what you cannot (a medkit
 * at full health, armour you already wear) stays in it for later. */
export interface Crate {
  id: number;
  pos: Vec2;
  items: CrateItem[];
  /** Nothing left in it. */
  opened: boolean;
  /** It has been opened (it may still hold something). */
  peeked?: boolean;
}

/** What the Use button would do right now (for the contextual button label). */
export type Interaction =
  | { kind: 'exit'; vehicleId: number }
  | { kind: 'enter'; vehicleId: number }
  | { kind: 'task'; taskId: TaskId }
  | { kind: 'crate'; crateId: number }
  | { kind: 'store'; storeId: number }
  | { kind: 'house'; houseId: number }
  | { kind: 'talk'; survivorId: number }
  | { kind: 'refuel'; vehicleId: number }
  | { kind: 'alarm'; car: number }
  /** Look someone you are bringing in over for a bite (`who`: their place in the group). */
  | { kind: 'check'; who: number }
  /** Up or down a ladder. */
  | { kind: 'climb'; ladder: number; up: boolean }
  /** Into a hiding place, or out of it. */
  | { kind: 'hide'; spot: number }
  | { kind: 'unhide' }
  /** Leave someone you found bitten. */
  | { kind: 'leave'; who: number }
  /** A weapon lying in the street: taken by hand, into your arsenal (not into your hand). */
  | { kind: 'weapon'; pickupId: number; weapon: WeaponKind }
  /** Rooms: the arsenal a player left where they turned. */
  | { kind: 'arsenal'; dropId: number };

/** `cleared`: through the door at the end of a chapter; the next district is loading. */
export type Phase = 'playing' | 'cleared' | 'won' | 'lost';
/** `time`: the infection ran its course and you turned. `caught`: they got you first. `infected`: someone
 * you were protecting was bitten. `carrier`: you brought someone bitten inside. */
export type LossReason = 'time' | 'caught' | 'infected' | 'carrier';

export type GameEvent =
  | { type: 'task-done'; id: TaskId }
  | { type: 'task-locked'; id: TaskId; needs: TaskId[] }
  | { type: 'safehouse-locked' }
  | { type: 'tier-up'; tier: number }
  | { type: 'time-penalty'; seconds: number }
  | { type: 'zombie-alert'; id: number }
  | { type: 'zombie-killed'; id: number }
  /** `by`: a zombie's id, or -1 - seat for another player. `seat`: whose it was (rooms). */
  | { type: 'player-hit'; damage: number; by: number; seat?: number }
  | { type: 'shot'; weapon: GunKind; from: Vec2; to: Vec2; hit: number | null; /** rooms: whose gun (everyone near hears and sees it) */ shooter?: number }
  | { type: 'zombie-hurt'; id: number }
  | { type: 'swing'; weapon: MeleeKind; hits: number }
  | { type: 'reload'; weapon: GunKind }
  | { type: 'empty'; weapon: GunKind }
  | { type: 'pickup'; kind: PickupKind; amount: number }
  | { type: 'purchase'; item: StoreItem }
  | { type: 'store-open'; id: number }
  | { type: 'equip'; weapon: WeaponKind }
  | { type: 'healed'; amount: number }
  | { type: 'task-started'; id: TaskId }
  | { type: 'crate-opened'; id: number; took: CrateItem[]; left: CrateItem[] }
  | { type: 'vehicle-enter'; id: number }
  | { type: 'vehicle-exit'; id: number }
  | { type: 'vehicle-crash'; id: number; force: number }
  | { type: 'vehicle-wrecked'; id: number }
  /** One grabbed hold of the vehicle you are in (count: how many are on it now). */
  | { type: 'latched'; id: number; count: number }
  /** Shaken off at speed or thrown by a crash. */
  | { type: 'shaken'; id: number }
  /** Not enough seats for everyone you are bringing in. */
  | { type: 'no-room'; need: number; seats: number }
  /** They heard you start it: a swarm comes out of the side streets. */
  | { type: 'swarm'; count: number }
  /** The vehicle is so beaten that the ones on it can reach you inside. */
  | { type: 'vehicle-breached'; id: number }
  | { type: 'zombie-attack'; id: number }
  | { type: 'house-searched'; id: number; loot: Loot; ambush: boolean }
  | { type: 'survivor-asked'; id: number; first: boolean }
  | { type: 'survivor-ready'; id: number }
  | { type: 'survivor-done'; id: number; reward: SurvivorReward }
  | { type: 'fetched'; id: number }
  | { type: 'refueled'; id: number; from: 'can' | 'pump' }
  | { type: 'out-of-fuel'; id: number }
  | { type: 'throw'; to: Vec2; kind?: ThrowKind }
  | { type: 'bottle-smash'; pos: Vec2 }
  /** A grenade went off here; a molotov broke and set the ground alight. */
  | { type: 'blast'; pos: Vec2 }
  | { type: 'fire'; pos: Vec2 }
  | { type: 'alarm-start'; car: number; pos: Vec2 }
  | { type: 'alarm-stop'; car: number }
  | { type: 'work-started'; kind: Work['kind'] }
  | { type: 'gear-hit'; gear: GearKind; absorbed: number }
  | { type: 'gear-broken'; gear: GearKind }
  | { type: 'chapter-cleared'; chapter: number }
  | { type: 'part-taken'; id: TaskId; got: number; of: number }
  | { type: 'escort-behind' }
  | { type: 'puzzle-open'; id: TaskId }
  | { type: 'puzzle-wrong'; id: TaskId }
  | { type: 'clear-start'; id: TaskId; count: number }
  | { type: 'flare-lit'; pos: Vec2 }
  | { type: 'horde'; pos: Vec2 }
  /** A pack is standing over the current objective. */
  | { type: 'guarded'; id: TaskId; count: number }
  /** The way out is shown and they are coming for you. */
  | { type: 'chase'; count: number }
  /** One of the infected is right on someone you are bringing in (once every few seconds). */
  | { type: 'escort-danger'; name: string }
  /** You shot one in half and the top half is still coming. */
  | { type: 'halved'; id: number }
  /** A crawler has your leg: you are slowed for this long. */
  | { type: 'grabbed'; seconds: number }
  /** A bite: the infection jumps ahead by this many seconds. */
  | { type: 'bitten'; seconds: number }
  /** A dose: the infection is held back by this many seconds. */
  | { type: 'antiviral'; seconds: number }
  | { type: 'crouch'; on: boolean }
  /** Rooms: the exit is open, but you did none of the steps, so it has no seat for you. */
  | { type: 'seat-unearned' }
  /** Rooms: you took what someone who turned had on them. */
  | { type: 'loot-taken'; from: number; items: string[]; funds: number }
  | { type: 'hide'; on: boolean; spot: number }
  | { type: 'climbed'; ladder: number; up: boolean }
  | { type: 'zombie-climbed'; id: number; up: boolean }
  /** The flashlight went on or off. */
  | { type: 'light'; on: boolean }
  /** The quiet breaks: one sound, somewhere close. Something is about to happen there. */
  | { type: 'omen'; pos: Vec2 }
  /** And then it does: they come up out of the ground around you. */
  | { type: 'burst'; pos: Vec2; count: number }
  /** A body that was not dead. */
  | { type: 'dormant-wake'; id: number }
  /** A screamer has seen you and called: `count` more are coming. */
  | { type: 'scream'; id: number; pos: Vec2; count: number }
  /** A cough: yours (the infection, and they hear it), or someone you are bringing in. */
  | { type: 'cough'; who: string | null; pos: Vec2 }
  | { type: 'checked'; name: string; bitten: boolean }
  | { type: 'left-behind'; name: string }
  /** Someone bitten turned: beside you in the street, where you left them, or behind the door. */
  | { type: 'escort-turned'; name: string; where: 'street' | 'left' | 'inside' }
  /** Your last self is down, and what it carried is on the ground. */
  | { type: 'husk-down'; id: number }
  /** Another block has fallen to the infection (the map shows it). */
  | { type: 'block-fallen'; block: number }
  /** Rooms: a player lay down, turned, got out, or a turned one was put down. */
  | { type: 'down'; seat: number }
  | { type: 'turned'; seat: number; pos: Vec2 }
  | { type: 'escaped'; seat: number }
  | { type: 'lunge'; seat: number; pos: Vec2; hits: number }
  | { type: 'round-end'; placements: Placement[] }
  | { type: 'won' }
  | { type: 'lost'; reason: LossReason };

/** How a seat finished a room round. */
export interface Placement {
  seat: number;
  status: PlayerStatus;
  escapedAt: number | null;
  kills: number;
}

export interface Arsenal {
  weapon: WeaponKind | null; // in hand
  owned: WeaponKind[];
  mag: Record<GunKind, number>; // rounds in the magazine
  ammo: Record<GunKind, number>; // spare rounds
  /** Upgrade level bought for each weapon (0..UPGRADE_LEVELS). Melee weapons only take damage. */
  upgrades: Record<WeaponKind, Record<UpgradeKind, number>>;
  fireCd: number;
  reloadT: number; // seconds left on a reload (0 = not reloading)
  swing: number; // counts swings, so the renderer can alternate them
  /** How tired your arms are from swinging (absent: fresh). See MELEE_TIRE. */
  tire?: number;
  bottles: number; // to throw as a distraction
  /** Grenades and molotovs carried (absent: none), and what the Throw button throws (absent: bottles). */
  grenades?: number;
  molotovs?: number;
  throwing?: ThrowKind;
  /** Boots (faster on foot) and gloves (quicker swings and reloads), once bought. */
  boots?: boolean;
  gloves?: boolean;
  cans: number; // jerrycans of fuel
  /** Protective gear worn, as durability left (0 = not wearing it). */
  gear: Record<GearKind, number>;
  /** The survivor's perk, if one is being played (from the armoury). */
  perks?: import('./survivors').Perks;
}

/** A short job you stand still for: searching a house, talking to a survivor, refuelling a car, looking someone over. */
export interface Work {
  kind: 'search' | 'talk' | 'refuel' | 'check' | 'climb' | 'open';
  id: number;
  progress: number; // 0..1
  seconds: number;
}

/**
 * `alive`: playing. `down`: out of health, lying still for a few seconds before turning. `turned`: now one
 * of them and still playing (rooms only). `escaped`: through the exit. `dead`: a turned player put down.
 * `missed`: still alive when the round ended without them.
 */
export type PlayerStatus = 'alive' | 'down' | 'turned' | 'escaped' | 'dead' | 'missed';

/** Everyone in a night: you in a solo run, each seat in a room. The rules act on the state's `cur` player. */
export interface Player {
  id: number; // seat, 0-based
  status: PlayerStatus;
  // the body
  pos: Vec2;
  vel: Vec2;
  heading: number;
  health: number;
  invuln: number;
  vehicleId: number | null;
  /** Seconds a crawler still has hold of your leg. */
  slowT: number;
  // what they carry and where they stand in the night
  arsenal: Arsenal;
  funds: number;
  kills: number;
  /** The infection clock: seconds of the dose left. */
  remaining: number;
  /** The flashlight. On, you see and are seen; off, they have to be much closer to notice you. */
  light: boolean;
  /** Crouched: slow and quiet, and much harder to spot. */
  crouched: boolean;
  /** Hidden in a hiding place (its id), or not. */
  hide: number | null;
  /** On a roof (the ladder you came up), or on the ground. */
  roof: number | null;
  /** Seconds to your next cough, once the infection is far enough along. */
  coughT: number;
  hold: { taskId: TaskId | null; progress: number };
  work: Work | null;
  /** Grace after finishing an objective: zombies keep holding back while you step away. */
  safeT: number;
  speedMul: number;
  /** In a block that has fallen. */
  inFallen: boolean;
  /** The store whose doorway you are standing in after leaving it (no re-entry until you step out). */
  storeLatch: number | null;
  lockedNotice: 'safehouse' | 'seat' | null;
  /** Zombie that caught the player, if any (the renderer stages the ending around it). */
  killerId: number | null;
  /** The path field to this player, and the cell it was made for. */
  flow: Int16Array;
  flowCell: number;
  /** Someone following this player to safety, once found. */
  escort: Escort | null;
  escortLost: boolean;
  pumping: boolean;
  /** Seconds until the next "they are on someone" warning. */
  dangerT: number;
  /** Seconds to the engine's next call to every zombie in earshot. */
  engineT: number;
  /** Seconds to the next swarm while driving. */
  swarmT: number;
  // rooms only
  /** Seconds lying still before turning (status `down`). */
  downT: number;
  /** Seconds before a turned player can lunge again. */
  lungeCd: number;
  /** Bitten at least once this round (what another player's CHECK looks for). */
  bitten: boolean;
  /** What this player learned from CHECKing others, by seat: was that one bitten when they looked? (They may be since.) */
  checks: Record<number, boolean>;
  /** On the client's copy of someone else: this player's CHECK of them says bitten. (The server never sets it on the real state.) */
  exposed: boolean;
  /** When (room time) they went through the exit, if they did. */
  escapedAt: number | null;
  /** Rooms: required steps done, and pieces of one picked up, by this player. Without one, the exit has no seat for them. */
  helped: number;
}

/** Rooms: what a player who turned was carrying, an arsenal where they fell. TAKE ARSENAL (USE) takes it all. */
export interface Drop {
  id: number;
  pos: Vec2;
  /** Whose it was. */
  from: number;
  taken: boolean;
  /** What is in it (the server's copy; a client is told only where it is). */
  loot?: { weapons: WeaponKind[]; ammo: Partial<Record<GunKind, number>>; bottles: number; cans: number; gear: Partial<Record<GearKind, number>>; funds: number };
}

export interface Input {
  dx: number; // -1..1, world space
  dy: number;
  /** The Use button was pressed this step (edge, not held). */
  action?: boolean;
  /** Fire is held. */
  fire?: boolean;
  /** Reload / switch weapon were pressed this step (edges). */
  reload?: boolean;
  swap?: boolean;
  /** Throw a bottle was pressed this step (edge). */
  throw?: boolean;
  /** Flashlight on/off was pressed this step (edge). */
  light?: boolean;
  /** Crouch / stand was pressed this step (edge). */
  crouch?: boolean;
}
