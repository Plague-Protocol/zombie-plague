// A name for a player who has not chosen one, made from their wallet address so it is the same everywhere and every
// time ("Quiet Heron 27"). A wallet address is never shown to players (MiniPay forbids it, and a hex string reads as an
// error to most people). Shared by the server (boards, rooms, ghosts, the armoury) and the page (the header, the
// profile). Not part of the rules: server/src/rules-id.ts leaves it out, so changing a word changes no night.

const ADJECTIVES = [
  'Quiet', 'Swift', 'Lucky', 'Brave', 'Grim', 'Steady', 'Silent', 'Bold', 'Clever', 'Wary', 'Restless', 'Patient',
  'Fierce', 'Gentle', 'Hidden', 'Hollow', 'Iron', 'Last', 'Lone', 'Midnight', 'Northern', 'Pale', 'Ragged', 'Red',
  'Rusty', 'Salt', 'Scarred', 'Sharp', 'Sleepless', 'Southern', 'Stray', 'Stubborn', 'Tall', 'Tired', 'Wild', 'Young',
  'Old', 'Dusty', 'Muddy', 'Rainy', 'Smoky', 'Stormy', 'Sunny', 'Windy', 'Calm', 'Eager', 'Keen', 'Nimble',
  'Proud', 'Quick', 'Sly', 'Stout', 'True', 'Watchful', 'Wise', 'Fearless', 'Golden', 'Silver', 'Copper', 'Amber',
  'Indigo', 'Scarlet', 'Ashen', 'Lantern',
] as const;
const NOUNS = [
  'Heron', 'Jackal', 'Badger', 'Falcon', 'Hyena', 'Gecko', 'Mongoose', 'Pangolin', 'Kestrel', 'Lynx', 'Otter', 'Raven',
  'Crane', 'Viper', 'Weasel', 'Bison', 'Cobra', 'Coyote', 'Dingo', 'Eagle', 'Ferret', 'Fox', 'Hare', 'Hawk',
  'Ibis', 'Impala', 'Kite', 'Lemur', 'Leopard', 'Lion', 'Magpie', 'Marten', 'Mole', 'Moth', 'Newt', 'Owl',
  'Panther', 'Parrot', 'Pelican', 'Puma', 'Python', 'Ram', 'Rook', 'Sable', 'Serval', 'Shrike', 'Sparrow', 'Stork',
  'Swallow', 'Swift', 'Tern', 'Tiger', 'Toad', 'Vulture', 'Warthog', 'Wolf', 'Wren', 'Zebra', 'Antelope', 'Buffalo',
  'Cheetah', 'Gazelle', 'Okapi', 'Oryx',
] as const;

/** A stable name for an address: an adjective, an animal and a number (64 × 64 × 100 = 409,600 of them). */
export function nameFor(address: string): string {
  // FNV-1a over the lower-case address: the same name for the same wallet, however its letters are cased
  let h = 0x811c9dc5;
  for (const c of address.toLowerCase()) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  const a = ADJECTIVES[h % ADJECTIVES.length]!;
  const n = NOUNS[Math.floor(h / ADJECTIVES.length) % NOUNS.length]!;
  const d = Math.floor(h / (ADJECTIVES.length * NOUNS.length)) % 100;
  return `${a} ${n} ${d}`;
}

/** What a player is called: the name they chose, or the one their address gives them. */
export const displayName = (p: { name?: string | null; address: string }): string => p.name || nameFor(p.address);
