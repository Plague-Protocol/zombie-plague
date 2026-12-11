// What a player is told when something fails. The wallet, thirdweb, viem and the browser word their errors for
// developers ("Something went wrong opening pop-up", "User rejected the request. Details: ... Version: viem@2"); this
// turns the ones we know into a sentence for a person, and keeps the rest from dumping a wall of library text.
const KNOWN: Array<[RegExp, string]> = [
  [/opening pop-?up|popup.*blocked/i, 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.'],
  [/closed (the )?(login )?window|window closed/i, 'The sign-in window was closed. Try again when you are ready.'],
  [/user (rejected|denied|cancel)|rejected the request|request rejected|action_rejected|\b4001\b/i, 'You cancelled it in your wallet. Nothing was spent.'],
  [/insufficient (funds|balance)|exceeds balance|transfer amount exceeds/i, 'Not enough in your wallet for that.'],
  [/failed to fetch|networkerror|load failed|network request failed|timed? ?out|aborted/i, 'The connection dropped. Check it and try again.'],
  [/no wallet|no provider/i, 'No wallet found. Open the game in MiniPay or a wallet browser.'],
  [/passkey|webauthn|notallowederror/i, 'The passkey was not accepted. Try again.'],
  // the staked-rooms contract's own refusals, by their error selectors (a wallet shows the revert data, not a name)
  [/HostBusy|0xbfe71158/i, 'You already have a staked room waiting for players. Start it or close it first.'],
  [/TooManyRooms|0x664b228b/i, 'Every staked room is in use right now. Try again in a few minutes.'],
  [/ReclaimNotOpen|0x2bf6e8bd/i, 'Not yet: a stake can be taken back only once the round has gone unpaid for a while.'],
  [/NothingOwed|0x797dba54/i, 'Nothing is held for you in that room: it may have been collected already.'],
  [/NotInRoom|0x70d3cfbb/i, 'You have no stake in that room: it may have been taken back already.'],
];
/** A sentence a player can act on, for whatever was thrown. `fallback` when it is only library noise. */
export function plain(e: unknown, fallback: string): string {
  const raw = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  if (!raw) return fallback;
  for (const [re, say] of KNOWN) if (re.test(raw)) return say;
  // our own messages are short sentences; library ones are long, carry addresses, or name their version
  return raw.length > 90 || /viem|thirdweb|Details:|Version:|0x[0-9a-f]{8}|Request Arguments|\bat \w+\./i.test(raw) ? fallback : raw;
}
