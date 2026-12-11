# Zombie Plague: MiniPay integration manifest

For the MiniPay technical team: every contract call, wallet request and outside address the Mini App uses, so they can
be reviewed and whitelisted. Addresses marked _TBD_ are filled in at the mainnet deployment and sent before listing;
after listing, none of the contracts, method signatures or origins below change without re-whitelisting first.

- App: https://www.zplague.xyz (game and site, one origin)
- Network: Celo mainnet (chain id 42220)
- Contact: support@zplague.xyz

## 1. How a player gets in

The wallet is connected automatically when the app opens in MiniPay (`window.ethereum.isMiniPay`): there is no
"Connect wallet" button. Players play straight away, with no time limit and no sign-in wall.

To have their nights counted (leaderboards, rewards), the app asks once for a sign-in signature (`personal_sign`) on
the first visit. The message is plain text, gas-free, and moves no funds:

```
Zombie Plague sign-in
nonce: <32 hex characters, single use, valid 5 minutes>
```

The sign-in then renews itself each time the app opens, so the player is not asked again. A player who cancels keeps
playing; their nights simply are not counted until they sign in.

**Fallback (only if a MiniPay version cannot sign messages):** the app proves the address with one call to the SignIn
contract instead (section 2.3), a network fee under $0.01. The app checks the balance first; with less than a cent in
USDT, USDC and USDm it sends no transaction and offers `https://link.minipay.xyz/add_cash` instead.

## 2. Contract calls the player's wallet makes

Transactions are legacy (no EIP-1559 fields) and set neither gas nor `feeCurrency`: MiniPay estimates the gas and picks
the fee currency. Every user-facing method appears below; sample Celoscan transactions for each are supplied with the
listing.

### 2.1 Staked rooms: PlagueRooms (one UUPS proxy per stake token)

| Token | PlagueRooms proxy |
|---|---|
| USDT `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` | _TBD_ |
| USDm `0x765DE816845861e75A25fCA122bb6898B8B1282a` | _TBD_ |

| Function | Selector | Called when |
|---|---|---|
| `createRoom(uint8 maxPlayers, uint96 stake, uint40 expirySecs)` | `0x097f1288` | A player opens a staked room (expiry is always 900 s) |
| `joinRoom(uint256 roomId)` | `0x9cfc4b45` | A player joins a waiting room (the stake is read from the chain, never typed) |
| `startGame(uint256 roomId)` | `0xe5ed1d59` | The host starts the round |
| `leaveRoom(uint256 roomId)` | `0x779db573` | A player leaves a room that has not started (stake refunded) |
| `cancelRoom(uint256 roomId)` | `0x2d172edf` | The host closes a room that has not started (everyone refunded) |
| `reclaim(uint256 roomId)` | `0x2dabbeed` | A player takes their own stake back from a started room the server never paid out (only after `reclaimAfter`, at least 1 hour; a "Take it back" button on the staked rooms screen) |
| `claim(uint256 roomId)` | `0x379607f5` | A player collects a payout the token refused when the room was settled, which the contract holds for them (a "Collect" button) |

Read-only (`eth_call`): `getRoom(uint256)` `0x6d8a74cb`, `hosting(address)` `0xa543f5ae`, `activeRooms()` `0x74b454a5`,
`maxActiveRooms()` `0xe48bf1bc`. Which rooms a player can reclaim or claim from is listed by the game server
(`GET /staked/mine`, from the contract's events), so the app never scans the chain itself.

Winners are paid by the contract itself when the game server settles the round (`settle`, called by the server's own
key, not by players). The stake sits in a separate custody contract (PotEscrow) that only PlagueRooms can move.

### 2.2 The stablecoins (USDT, USDC, USDm)

| Function | Selector | Called when |
|---|---|---|
| `approve(address spender, uint256 amount)` | `0x095ea7b3` | Before creating or joining a room: spender is that token's PlagueRooms proxy, amount is exactly the stake |
| `transfer(address to, uint256 amount)` | `0xa9059cbb` | Armoury deposit (buying in-game ZP, which cannot be withdrawn): `to` is the game treasury _TBD_, never a user-entered address. Paid in whichever of USDT, USDC or USDm covers it (the one the wallet holds most of) |

Read-only: `allowance(address,address)` `0xdd62ed3e`, `balanceOf(address)` `0x70a08231` (USDT, USDC, USDm). Before any
stake or deposit reaches the wallet, the app checks the balance covers the amount plus a cent for the network fee; when
it does not, it says how much is missing and offers MiniPay's Add cash.

### 2.3 SignIn (fallback sign-in only)

| Contract | Function | Selector |
|---|---|---|
| SignIn _TBD_ | `hello(bytes32 code)` | `0xb391e505` |

Emits `Hello(address indexed who, bytes32 indexed code)`. Holds no funds, keeps no state, has no owner.

## 3. Wallet (EIP-1193) requests

| Method | Use |
|---|---|
| `eth_requestAccounts` | The connected address (resolves at once in MiniPay) |
| `eth_chainId` | Confirm Celo mainnet before any transaction |
| `personal_sign` | The one-time sign-in message (section 1) |
| `eth_sendTransaction` | The calls in section 2 |
| `eth_call` | The reads in section 2 |
| `eth_getTransactionReceipt` | Pending, then success or failure, for each transaction |

`wallet_switchEthereumChain` is only used outside MiniPay; in MiniPay a wrong network shows a message instead.

## 4. Origins the app loads or calls

| Origin | What |
|---|---|
| `https://www.zplague.xyz` (and `https://zplague.xyz`, which redirects to it) | The app: HTML, JS, CSS, 3D models, sounds, fonts (all self-hosted) |
| `https://api.zplague.xyz` (HTTPS and WSS) | The game server: sign-in, scores, leaderboards, multiplayer rooms |
| `https://link.minipay.xyz` | The Add cash deeplink |
| `https://celoscan.io` | Receipt links for transactions |
| `https://wa.me` | "Challenge a friend" share links, opened only when the player taps them |
| `https://deduce.zplague.xyz` | Our companion game, a link in the footer |

No analytics or advertising scripts, and no third-party CDNs. Google and passkey sign-in (thirdweb) are not offered or
loaded inside MiniPay. Identity checks for cash-out (Didit, `https://verification.didit.me`) are opened only when a
player starts a withdrawal; this is not yet live.

## 5. What the app never does

- Show, copy or share a wallet address. Players are shown by the name they chose or, until they choose one, a name
  made from their wallet ("Quiet Heron 27"). Outside MiniPay the profile shows the player their own shortened address
  (Google and passkey players need it to receive funds); in MiniPay it is not shown at all.
- Ask for a withdrawal to an address typed or pasted by the player.
- Ask for an approval larger than the exact stake.
- Show or ask for CELO.

## 6. Pages and wording

- About (`/about`), Privacy (`/privacy`) and Terms (`/terms`), linked from every page's footer, with How to play
  (`/how-to-play`) as the how-to-use page.
- Every page's footer says: "Operated by the Zombie Plague team. Not affiliated with Opera or MiniPay."
- The app says Deposit, Network fee and Stablecoin, never top-up, gas or crypto.
