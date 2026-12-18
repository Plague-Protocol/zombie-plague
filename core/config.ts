// Tuning constants. Pace is meant to be found by playtesting.
// World scale: characters are 2.8 units tall (about 1.75 m); 1 unit is about 0.63 m.
export const PLAYER_SPEED = 5.5; // top speed, units/s (a light push on the stick walks)
export const PLAYER_ACCEL = 16; // units/s^2: no instant starts, stops or turns
export const PLAYER_RADIUS = 0.5;

export const ZOMBIE_RADIUS = 0.5;
export const WALKER_SPEED_BY_TIER = [1.9, 2.15, 2.4] as const; // a fast, lurching walk: half your running speed
export const RUNNER_SPEED = 4.9; // nearly as fast as you run: you can only just stay ahead
export const WALKER_SIGHT_BY_TIER = [10, 13, 17] as const;
export const RUNNER_SIGHT = 24;
/** Zombies added near the player when each tier begins (tier 0 is the city's resting population). */
export const SPAWNS_BY_TIER = [
  { walker: 0, runner: 0 },
  { walker: 7, runner: 2 },
  { walker: 6, runner: 4 },
] as const;
/** Resting population per block, by district. */
export const ZOMBIES_PER_BLOCK = { downtown: 3.6, residential: 1.8, park: 1.6, industrial: 2.3, outskirts: 1.2, water: 0 } as const;
export const ZOMBIE_CAP = 110 + 9; // + room for the ones lying in the walk-in buildings (INTERIORS x INTERIOR_DEAD[1]): the streets keep theirs
export const ZOMBIE_SPAWN_MIN_DIST = 22; // never closer than this to the player
export const WAVE_SPAWN_MAX_DIST = 45; // waves arrive from just out of sight
export const ZOMBIE_ACTIVE_RADIUS = 60; // zombies further away are dormant (not simulated)
export const CORPSE_SECONDS = 2.5; // falling; then the body stays where it fell
export const CORPSES_KEPT = 80; // bodies kept per district (the oldest go first)
/** A body on the ground, for stepping over it: a low capsule from just past its feet to past its head (it falls
 * backward, so the head lies behind where it faced), this thick. Half bodies are too small to matter. */
export const BODY = { feet: 0.25, head: 1.6, radius: 0.38 } as const;
/** Crossing a body you go at this share of your speed, stepping high over it (not solid: a crowd you cut down must
 * never wall you in). */
export const BODY_SLOW = 0.5;
export const RISE_SECONDS = 1.5; // zombies that appear mid-run climb up off the ground first
export const ATTACK_RANGE = 1.35; // starts a lunge
export const ATTACK_REACH = 1.75; // the lunge lands if the player is still this close when it ends
export const ATTACK_WINDUP = { walker: 0.6, runner: 0.4, screamer: 0.7, stalker: 0.45, crawler: 0.5, lasher: 0.85 } as const; // time to dodge
export const ATTACK_COOLDOWN = 1.0;
export const ATTACK_DAMAGE = 34; // three lunges and you are barely standing (a close call), a fourth and you are down
export const PLAYER_HEALTH = 100;
export const HIT_INVULNERABLE = 1.2; // seconds after a hit
export const KNOCKBACK = 7; // units/s shove away from the attacker
export const MEDKIT_HEAL = 50;

export const USE_RADIUS = 3.0; // reach for vehicles and crates
export const VEHICLES = {
  sedan: { length: 6.4, width: 2.9, maxSpeed: 17, accel: 11, reverse: 6, steer: 2.4, health: 100 },
  pickup: { length: 6.8, width: 3.0, maxSpeed: 15, accel: 10, reverse: 5.5, steer: 2.1, health: 140 },
  van: { length: 7.4, width: 3.1, maxSpeed: 13, accel: 8, reverse: 5, steer: 1.8, health: 180 },
  // quick and nimble, but nothing between you and them: they reach the rider, not the bike
  bike: { length: 3.2, width: 1.1, maxSpeed: 18, accel: 13, reverse: 3, steer: 3.0, health: 60 },
} as const;
export const VEHICLE_COUNT = 12; // a few, not a car park: about half of them bikes
export const VEHICLES_ROOM = 10; // a room: this many, and one more for every player (one parked a short walk from each start)
/** Share of each kind among the parked vehicles (in order; the rest are vans). */
export const VEHICLE_MIX = { bike: 0.45, sedan: 0.25, pickup: 0.18 } as const;
// An engine is loud: everything within earshot comes, again and again while it runs.
export const ENGINE_NOISE = { car: 28, bike: 20 } as const; // radius, units
export const ENGINE_NOISE_EVERY = 1.5; // seconds
// They grab hold of a car that is slow enough to reach and claw at it.
export const LATCH_MAX = 4; // on one vehicle at once
// Start an engine and they come pouring out of the side streets, fast, to cut you off.
export const SWARM = [6, 8, 10, 11, 12, 13] as const; // runners, by chapter depth (0 to MAX_DEPTH), when you set off
export const SWARM_EVERY = 12; // seconds: more keep coming while you drive
export const SWARM_SPEED = 9.5; // a runner hunting a vehicle: about as fast as a car in the streets
export const SEATS = { bike: 2, sedan: 3, pickup: 4, van: 6 } as const; // passengers
export const LATCH_DAMAGE = 4; // to the vehicle, per clawing
export const LATCH_EVERY = 1.1; // seconds between clawings, each
export const LATCH_SHAKE_SPEED = 10; // drive faster than this...
export const LATCH_GRIP = 1.3; // ...for this long and it loses its grip
export const LATCH_DRAG = 0.08; // top speed lost per one hanging on
export const BREACH_AT = 0.4; // below this share of its health, the ones on it reach the driver
export const BREACH_DAMAGE = 6;
// Some objectives are guarded: a pack standing over the thing you need (more often deeper in).
export const GUARD_CHANCE = [0.35, 0.5, 0.6, 0.66, 0.72, 0.78] as const; // per step, by chapter depth
export const GUARDS = [2, 3, 4, 4, 5, 5] as const; // how many, by chapter depth
// The map found, the way out shown: they have your scent and come hunting.
export const CHASE = [{ runner: 1, walker: 4 }, { runner: 3, walker: 5 }, { runner: 4, walker: 6 }] as const;
export const BITE_SECONDS = 1; // a hold on someone you are protecting turns into a bite after this
export const CHASE_ALERT = 45; // seconds they hunt you wherever you are
export const RUN_OVER_SPEED = 4; // above this a car knocks zombies down
export const CRATE_COUNT = 16; // supply boxes along the streets: never empty, and the ammo, bottles, fuel, armour and most weapons are in them
export const CRATE_SECONDS = 0.8; // to get the lid off
export const AMMO_PICKUPS = 10;

export const TIER_THRESHOLDS = [0.66, 0.33] as const; // remaining/limit below which tier rises
export const TASK_RADIUS = 2.2;
export const TASK_HOLD_SECONDS = 1.2;
export const SAFEHOUSE_RADIUS = 3;
export const TIME_SLACK = 1.65; // measured on foot; a car buys time back
export const TIME_PAD = 15;
export const SPEED_BOOST = 1.12;
export const CALM_FACTOR = 0.85;

// ---- weapons. Aim assist picks a target in front of you; gunfire draws zombies, melee is quiet.
export const GUNS = {
  pistol: { name: 'Pistol', damage: 34, pellets: 1, spread: 0.04, range: 20, interval: 0.3, mag: 12, reload: 1.3, noise: 28, ammoPack: 24 },
  shotgun: { name: 'Shotgun', damage: 22, pellets: 6, spread: 0.3, range: 11, interval: 0.85, mag: 6, reload: 2.2, noise: 40, ammoPack: 12 },
  rifle: { name: 'Assault rifle', damage: 26, pellets: 1, spread: 0.07, range: 28, interval: 0.11, mag: 30, reload: 2.0, noise: 45, ammoPack: 60 },
  smg: { name: 'SMG', damage: 15, pellets: 1, spread: 0.13, range: 16, interval: 0.075, mag: 32, reload: 1.5, noise: 30, ammoPack: 64 },
  hunting: { name: 'Hunting rifle', damage: 115, pellets: 1, spread: 0.01, range: 36, interval: 1.0, mag: 5, reload: 2.4, noise: 50, ammoPack: 15 },
  crossbow: { name: 'Crossbow', damage: 100, pellets: 1, spread: 0.02, range: 24, interval: 0.6, mag: 1, reload: 1.0, noise: 2, ammoPack: 10 },
  revolver: { name: 'Revolver', damage: 75, pellets: 1, spread: 0.03, range: 24, interval: 0.5, mag: 6, reload: 2.1, noise: 44, ammoPack: 18 },
  // a jet of fire, not a bullet: each of its tongues goes through everything in reach (FLAME_PIERCE) and sets it alight
  flamer: { name: 'Flamethrower', damage: 6, pellets: 3, spread: 0.5, range: 8, interval: 0.1, mag: 60, reload: 2.6, noise: 22, ammoPack: 120 },
} as const;
/** Guns whose shots go on through the first one they meet (the flamethrower's fire). */
export const FLAME_PIERCE: readonly string[] = ['flamer'];
/** A zombie the flamethrower touches burns this long, losing this much a second (it keeps coming meanwhile). */
export const FLAME_BURN = 3;
export const FLAME_BURN_DPS = 16;
/** Melee: `range` is reach, `arc` the swing's width (radians), `cleave` how many it can hit at once, `knock` how far
 * a hit shoves them back. */
// A hit staggers for less than the gap to the next swing, so a crowd still gets its bites in: melee holds a door, it
// does not mow a street (it used to stun for longer than the gap, and a bat cleared six in two swings).
export const MELEE = {
  baton: { name: 'Police baton', damage: 30, range: 2.3, arc: 1.5, cleave: 1, interval: 0.42, noise: 4, stagger: 0.24, knock: 0.6 },
  bat: { name: 'Baseball bat', damage: 40, range: 2.6, arc: 1.8, cleave: 3, interval: 0.62, noise: 5, stagger: 0.36, knock: 0.7 },
  machete: { name: 'Machete', damage: 64, range: 2.4, arc: 1.4, cleave: 2, interval: 0.42, noise: 3, stagger: 0.24, knock: 0.5 }, // the quick blade: it out-cuts the axe, the axe out-shoves it
  axe: { name: 'Fire axe', damage: 70, range: 2.5, arc: 1.5, cleave: 2, interval: 0.62, noise: 4, stagger: 0.36, knock: 0.9 },
  sledge: { name: 'Sledgehammer', damage: 95, range: 2.7, arc: 1.9, cleave: 3, interval: 1.0, noise: 7, stagger: 0.6, knock: 1.8 },
  chainsaw: { name: 'Chainsaw', damage: 24, range: 2.3, arc: 1.3, cleave: 2, interval: 0.14, noise: 26, stagger: 0.1, knock: 0.2 },
  katana: { name: 'Katana', damage: 72, range: 2.7, arc: 1.5, cleave: 2, interval: 0.38, noise: 3, stagger: 0.24, knock: 0.4 }, // the best blade: the machete's speed with more reach and bite
} as const;
/** Behind the first one a swing meets, the rest take less: the swing has spent itself. */
export const MELEE_FALLOFF = [1, 0.5, 0.25] as const;
/** Swinging tires you: each swing adds 1, and it wears off at `recover` a second. Past `free`, each point more slows the
 *  next swing by `slow` (up to `most` slower): a handful of quick swings, then heavier arms. Not the chainsaw. */
export const MELEE_TIRE = { free: 3, slow: 0.2, most: 0.8, recover: 1.1, cap: 3 + 0.8 / 0.2 } as const; // cap: no more than it takes to be slowest, so a breather always works
export const WEAPON_NAMES: Record<keyof typeof GUNS | keyof typeof MELEE, string> = {
  pistol: GUNS.pistol.name, shotgun: GUNS.shotgun.name, rifle: GUNS.rifle.name, smg: GUNS.smg.name, hunting: GUNS.hunting.name, crossbow: GUNS.crossbow.name,
  revolver: GUNS.revolver.name, flamer: GUNS.flamer.name, katana: MELEE.katana.name,
  baton: MELEE.baton.name, bat: MELEE.bat.name, machete: MELEE.machete.name, axe: MELEE.axe.name, sledge: MELEE.sledge.name, chainsaw: MELEE.chainsaw.name,
};
export const START_AMMO = { pistol: 24, shotgun: 0, rifle: 0, smg: 0, hunting: 0, crossbow: 0, revolver: 0, flamer: 0 } as const;
export const ZOMBIE_HEALTH = { walker: 60, runner: 45, screamer: 40, stalker: 80, crawler: 35, lasher: 110 } as const;
export const STAGGER_SECONDS = 0.3;
export const MELEE_KNOCKBACK = 0.7; // a solid hit shoves the zombie back this far
export const ALERT_SECONDS = 7;
export const KILL_REWARD = 5;
/** Past this share of its range a shot has lost some bite (it does FAR_DAMAGE)... */
export const FAR_SHARE = 0.6;
export const FAR_DAMAGE = 0.7;
/** ...except from these: built to kill at a distance, they hit as hard far off, and never only take the legs. */
export const PRECISE_GUNS: readonly string[] = ['hunting'];
export const AIM_CONE = 1.3; // radians either side of facing that aim assist will snap to
export const PICKUP_RADIUS = 1.6;

// ---- weapon stores
export const STORE_COUNT = 3;
export const STORE_NAMES = ['Halden Arms', 'Liberty Outfitters', 'Harbour Gun & Tackle'] as const;
export const STORE_DOOR_RADIUS = 1.5; // walk into the doorway to go in
export const WEAPON_PRICES = { pistol: 60, shotgun: 120, rifle: 220, smg: 160, hunting: 200, crossbow: 140, baton: 20, bat: 35, machete: 60, axe: 50, sledge: 75, chainsaw: 180, revolver: 110, flamer: 240, katana: 90 } as const;
export const AMMO_PRICES = { pistol: 15, shotgun: 25, rifle: 35, smg: 25, hunting: 30, crossbow: 20, revolver: 20, flamer: 35 } as const;
export const MEDKIT_PRICE = 40;
/** Damage, magazine and reload have three levels each. Damage: +30% per level on a gun (+20% on a blade or club, which
 * already hit hard); magazine: +40%; reload time: -20%.
 * A suppressor (quiet) and a scope are one level: a suppressed gun is heard much nearer, a scope reaches further and
 * shoots straighter. A blade or a club takes a grip (three levels, each swing 10% quicker). */
export const UPGRADE_LEVELS = 3;
export const UPGRADE_MAX = { damage: 3, mag: 3, reload: 3, quiet: 1, scope: 1, grip: 3 } as const;
export const UPGRADE_EFFECT = { damage: 0.3, mag: 0.4, reload: 0.2, quiet: 0.6, scope: 0.3, grip: 0.1 } as const;
/** A blade's or club's damage upgrade, a level. */
export const MELEE_DAMAGE_UP = 0.2;
/** Each damage level on a gun also wins back a third of what a long shot loses, and a third of the chance a walker is only
 * cut in half: at the top level a shot hits as hard far off as close, and a walker it kills stays down. So a fully
 * upgraded pistol (34 x 1.9 = 65) drops a walker (60) with one round, anywhere in its reach. */
export const DAMAGE_LEVEL_SURE = 1 / 3;
/** Price of an upgrade level = base for the weapon x factor for the kind x level (1, 2 or 3). */
export const UPGRADE_BASE = { pistol: 35, shotgun: 50, rifle: 65, smg: 50, hunting: 60, crossbow: 45, baton: 25, bat: 30, machete: 40, axe: 35, sledge: 40, chainsaw: 55, revolver: 45, flamer: 70, katana: 45 } as const;
export const UPGRADE_FACTOR = { damage: 1.2, mag: 1, reload: 0.8, quiet: 1.6, scope: 1.4, grip: 1 } as const;
/** What can be fitted to a weapon: melee takes damage and a grip (not the chainsaw: its chain sets the pace); a crossbow
 * is already silent, a shotgun has no use for a scope, a flamethrower for either. */
export function upgradesFor(w: keyof typeof GUNS | keyof typeof MELEE): Array<keyof typeof UPGRADE_MAX> {
  if (!(w in GUNS)) return w === 'chainsaw' ? ['damage'] : ['damage', 'grip'];
  return (['damage', 'mag', 'reload', 'quiet', 'scope'] as const).filter((u) => !(u === 'quiet' && (w === 'crossbow' || w === 'flamer')) && !(u === 'scope' && (w === 'shotgun' || w === 'flamer')));
}

// ---- things to throw: a bottle draws them; a grenade blows the nearest apart; a molotov leaves a patch of fire they
// walk into. All land where a bottle would.
export const GRENADE_RADIUS = 5;
export const GRENADE_DAMAGE = 150; // at the middle; half that at the edge
export const GRENADE_NOISE = 40;
export const FIRE_RADIUS = 3.2;
export const FIRE_SECONDS = 7;
export const FIRE_DPS = 45;
export const FIRE_LURE = 14; // the flames draw the ones nearby in
export const GRENADE_PRICE = 45; // one
export const MOLOTOV_PRICE = 50; // two

// ---- boots and gloves: bought once, kept all night
export const BOOTS = { name: 'Trail boots', speed: 0.08, price: 70 } as const; // faster on foot
export const GLOVES = { name: 'Work gloves', swing: 0.15, reload: 0.1, price: 50 } as const; // quicker swings and reloads
export const START_FUNDS = 50;

// ---- safe while busy: zombies hold back while you work an objective or talk to someone
export const SAFE_AFTER = 1.0; // seconds of grace after finishing, to step away

// ---- the abandoned city
export const PILEUPS = 3; // street segments choked by crashed cars (cars cannot pass; on foot, maybe)

// ---- distractions
export const START_BOTTLES = 2;
export const BOTTLE_PICKUPS = 4;
export const BOTTLE_RANGE = 11; // how far you throw
export const BOTTLE_FLIGHT = 0.6; // seconds in the air
export const LURE_RADIUS = 18; // a smashed bottle draws everything within this
export const LURE_SECONDS = 6;
export const ALARM_SECONDS = 10;
export const ALARM_RADIUS = 30; // a car alarm carries much further
export const ALARM_SHOT_RADIUS = 4; // gunfire this close to a parked car sets it off

// ---- searchable houses
export const HOUSE_COUNT = 12;
export const SEARCH_SECONDS = 2.0;
export const AMBUSH_CHANCE = 0.3;

// ---- survivors with requests
export const SURVIVOR_COUNT = 2;
export const SURVIVOR_NAMES = ['Dana', 'Marcus', 'Ines', 'Theo', 'Ruth', 'Kofi'] as const;
export const TALK_SECONDS = 1.0;
export const CLEAR_COUNT = 4; // zombies that come for a survivor who asks to be cleared
export const SURVIVOR_FUNDS = 70;

// ---- fuel
export const FUEL_SECONDS = 80; // seconds of driving at full speed on a full tank
export const JERRYCAN_FUEL = 0.6;
export const JERRYCAN_PICKUPS = 4;
export const REFUEL_SECONDS = 1.5;
export const PUMP_RATE = 0.3; // tank per second, stopped at a pump
export const BOTTLES_PRICE = 10; // three bottles
export const JERRYCAN_PRICE = 20;

// ---- chapters: a night crosses several districts. Each ends at a door into the next (its map shows
// where); the last ends at the helicopter. Every district has its own clock.
export const CHAPTERS = 3;
export const CHAPTER_BONUS = 0.5; // $ per second left on the clock when you leave a district
export const CHAPTER_HEAL = 25; // you catch your breath on the way through
/** Deeper in, it gets worse (the city is already at its population cap): a share of the resting
 * crowd are runners, and the waves are bigger. By chapter. */
export const CHAPTER_RUNNERS = [0.1, 0.16, 0.22, 0.26, 0.3, 0.34] as const;
export const CHAPTER_WAVES = [1, 1.25, 1.5, 1.65, 1.8, 1.95] as const;
/** A city's threat (content: 0 in Port Halden, rising city by city, up to MAX_THREAT), on top of the chapter's depth, for each level: */
export const THREAT_RUNNERS = 0.04; // more of the resting crowd are runners
export const THREAT_WAVES = 0.12; // waves that much bigger
export const THREAT_GUARD = 0.08; // a step guarded that much more often
/** A sponsor's prize boxes: at most this many a chapter (the pool sets how many), and at least this far from the start. */
export const SPONSOR_BOXES_MAX = 3;
export const SPONSOR_FROM_START = 40;
export const GUARD_MOST = 0.9; // however deep and however high the threat, some steps are left unguarded

// ---- protective gear: takes a share of every hit and wears down doing it (from zombies now, and
// from anything else that hurts the player later)
export const GEAR = {
  vest: { name: 'Kevlar vest', absorb: 0.5, durability: 60, price: 70 },
  helmet: { name: 'Riot helmet', absorb: 0.25, durability: 40, price: 40 },
} as const;
export const GEAR_PICKUPS = 1; // lying somewhere in each district

// ---- the different kinds of step
export const ESCORT_SPEED = 5.0; // a frightened nurse keeps up, just
export const ESCORT_NEAR = 5; // close enough to count as "with you"
export const FLARE_SECONDS = 35; // a lit flare draws them this long
export const FLARE_RADIUS = 26;

// ---- the infection. You were bitten before the night began: the clock is the virus in your blood,
// and each district's dose holds it back for that district. Running out means turning.
export const BITE_COST = 8; // seconds the infection jumps ahead for a full bite (gear takes its share)
// Story mode: a gentler night for kids, parents and anyone who wants the story more than the fight (never ranked).
export const STORY_TIME = 1.5; // that much more time on the clock in each chapter
export const STORY_RUNNER_KEPT = 3; // one runner in this many stays a runner; the rest come as walkers
export const STORY_BITE = 0.6; // a bite costs this share of the time it would
export const ANTIVIRAL_SECONDS = 60; // a dose holds it back this long (never past a full clock): a fifth of a night, seven full bites
export const ANTIVIRAL_PICKUPS = 6; // lying in each district
export const ANTIVIRAL_KEEP = 15; // walked over with less than this off your clock, a dose is left lying (it would mostly go to waste)
export const ANTIVIRAL_PER_SEAT = 1; // a room: this many more for every player after the first
export const ANTIVIRAL_PRICE = 120;
/** Late on, they stop seeing you as prey: how much of their sight is lost, fully sick. It starts at half way. */
export const INFECTED_CAMO = 0.35;
// But you cough, and they hear it.
export const COUGH_FROM = 0.6; // share of the clock gone
export const COUGH_EVERY = [12, 22] as const; // seconds
export const COUGH_NOISE = 8; // radius

// ---- the flashlight: on, you see and are seen; off, they have to be much closer to notice you
export const LIGHT_OFF_SIGHT = 0.5;
export const LIGHT_RANGE = { foot: 16, car: 18 } as const; // how far the beam reaches
export const LIGHT_HALF_ANGLE = { foot: 0.6, car: 0.62 } as const; // radians either side of where you face
/** Moths: a wandering one this close that can see you, light on, often drifts toward the light (it has not seen
 * you yet, it just comes closer). */
export const LIGHT_LURE_RADIUS = 24;
export const LIGHT_LURE_CHANCE = 0.55; // each time it picks a new way to shuffle

// ---- pacing: quiet, then one sound, then they come up around you
export const QUIET_SECONDS = [38, 58] as const;
export const QUIET_FIRST = [55, 75] as const; // the first quiet of a district is longer
export const QUIET_SIGHT = 0.8; // while it is quiet they are less watchful
export const DREAD_SECONDS = 5; // from the sound to the burst
export const PANIC_SECONDS = 14;
export const BURST = [{ walker: 2, runner: 0 }, { walker: 2, runner: 1 }, { walker: 3, runner: 1 }, { walker: 3, runner: 2 }, { walker: 4, runner: 2 }, { walker: 4, runner: 3 }] as const; // by chapter depth
export const BURST_ALERT = 14; // seconds they know where you are

// ---- the other infected
export const SCREAMERS = [2, 3, 4, 4, 5, 5] as const; // per district, by chapter depth
export const SCREAMER_SIGHT = 20;
export const SCREAM_WINDUP = 1.4; // seconds from seeing you to the call: hit it first and it chokes
export const SCREAM_RADIUS = 32; // everything this close comes
export const SCREAM_ALERT = 14;
export const SCREAM_EVERY = 9;
export const SCREAM_RUNNERS = [1, 2, 2, 3, 3, 3] as const; // and these come from further off, by chapter depth
export const STALKERS = [1, 2, 3, 3, 4, 4] as const;
export const STALKER_SENSE = 40; // it knows where you are from this far
export const STALKER_SPEED = 3.7;
export const DORMANT = [5, 7, 9, 10, 11, 12] as const; // bodies that are not dead, by chapter depth
export const BODIES = 12; // and ones that are
export const DORMANT_WAKE = 3.2; // walk this close and it gets up
export const DORMANT_HEAR = 0.35; // share of a noise's radius that wakes them
export const HUSK_HEALTH = 120;
// Crawlers: half of one, low and slow and easy to miss in the dark. It does not bite deep; it holds on.
export const CRAWLERS = [5, 5, 4, 5, 5, 6] as const;
export const CRAWLER_SPEED = 1.5;
export const CRAWLER_SIGHT = 9;
export const CRAWL_DAMAGE = 14;
export const GRAB_SECONDS = 2.5; // it has your leg this long
export const GRAB_SLOW = 0.55; // of your speed
export const HALVE_CHANCE = 0.15; // a walker shot down is only cut in half, and the top half keeps coming
// Lashers: tentacles where the head was. A long reach, a slow wind-up, and the hit drags you toward it.
export const LASHERS = [1, 2, 2, 3, 3, 3] as const;
export const LASH_RANGE = 3.3; // it strikes from here
export const LASH_REACH = 4.0; // and lands if you are still this close
export const LASH_DAMAGE = 24;
export const LASH_PULL = 6; // units/s toward it

// ---- hidden bites among the people you bring in
export const BITTEN_CHANCE = [0.3, 0.45, 0.6, 0.65, 0.7, 0.75] as const; // per group, by chapter depth
export const BITTEN_TURNS = [75, 115] as const; // seconds until they turn
export const BITTEN_COUGH = [7, 12] as const; // seconds between their coughs
export const HEALTHY_COUGH = [17, 27] as const; // someone healthy with a cough
export const HEALTHY_COUGH_CHANCE = 0.3;
export const CHECK_SECONDS = 2.5;
export const CHECK_RADIUS = 3;

// ---- the outbreak spreads: blocks fall as the night goes on (share of the district, start and end, by chapter)
export const FALLEN = [{ from: 0.1, to: 0.45 }, { from: 0.2, to: 0.6 }, { from: 0.3, to: 0.75 }, { from: 0.35, to: 0.8 }, { from: 0.4, to: 0.84 }, { from: 0.45, to: 0.88 }] as const;
export const FALLEN_SIGHT = 1.25; // in a fallen block they are sharper
export const FALLEN_QUIET = 0.6; // and the quiet is shorter

// ---- rooms: several players in one district, all at once
export const ROOM_PLAYERS_MAX = 8;
export const ROOM_SECONDS = 600; // the round ends here whatever has happened
export const ROOM_TASKS = 4; // steps a player must have done (from the room's shared pool) before the exit lets them in
export const ROOM_SPARE = 3; // steps in the pool beyond everyone's share: take extra to shut others out, and lose the time
export const EXIT_SEATS_SHARE = 0.5; // the exit has room for this share of the players who started (at least one)
export const SAFE_RADIUS = 12; // nobody can hurt anybody this close to the exit
export const PVP_KILL_REWARD = 25;
export const TARGET_HOLD = 2; // a zombie keeps to the player it chose for this long
export const TARGET_SWITCH = 2; // ...unless another is this much nearer
export const HORDE_RADIUS = 16; // zombies this close to a turned player follow them
export const HORDE_PREY = 12; // and go for any living player the turned one gets this close to
// ---- close calls: badly hurt, the night eases off a little (unsaid), so a chase ends in a near thing more often than a death
export const MERCY_HEALTH = 0.35; // below this share of your health
export const MERCY_DAMAGE = 0.6; // bites do this share (and cost the clock that much less)
export const MERCY_INVULN = 1.6; // the moment after a bite lasts this much longer
export const MERCY_SPEED = 0.9; // and they come on a touch slower
/** In the woods the trees hide you: they see you from this share of the distance they would in the streets. */
export const WOODS_SIGHT = 0.72;
export const TURNED_HEALTH = 100;
export const TURNED_SIGHT = 30; // a turned player sees the living this far
export const DOWN_SECONDS = 3; // out of health: lying still this long before turning
export const LUNGE_COOLDOWN = 1.0;
export const LUNGE_ARC = 1.0; // radians either side of where a turned player faces
export const SPAWN_APART = 40; // seats start at least this far from each other
export const SPAWN_FROM_EXIT = 80; // and at least this many cells (walking) from the exit

// ---- crouching, hiding and the roofs
/** Crouched you move at this share of your speed, and they see you at this share of their usual distance. */
export const CROUCH_SPEED = 0.5;
export const CROUCH_SIGHT = 0.55;
/** A hiding place within this reach can be got into. */
export const HIDE_REACH = 1.5;
/** Hidden, you are found only by one this close (or a stalker this close); and the ones already on you, within
 * `HIDE_SEEN` when you went in, saw where you went. */
export const HIDE_FOUND = 1.6;
export const STALKER_FINDS = 5;
export const HIDE_SEEN = 5;
/** How far the stick must be pushed to step out of hiding. */
export const HIDE_LEAVE = 0.5;
/** A ladder within this reach can be climbed; climbing takes this long. */
export const LADDER_REACH = 1.4;
export const CLIMB_SECONDS = 1.1;
/** Of them, only runners and stalkers climb, and slowly. */
export const ZOMBIE_CLIMB_SECONDS = 2.6;
/** From a roof your guns carry this much further. */
export const ROOF_RANGE = 1.25;
/** Ladders per district (on flat-roofed buildings, one each). */
export const LADDERS = 22;

// ---- walk-in buildings
/** Buildings per district you can walk into (low blocks and shops, the roomiest first). */
export const INTERIORS = 3;
/** Things to search inside each, by how big it is (small, large), and how many of them lie in there. */
export const INTERIOR_SEARCH = [2, 4] as const;
export const INTERIOR_DEAD = [1, 3] as const;
