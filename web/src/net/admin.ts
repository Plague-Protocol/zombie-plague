// The operator's page (/admin on the site, listed in the nav for admins). Like plague-celo's /admin: server health, players, live rooms,
// the stake contracts (gas, fees, paused), settlements, and the accounts whose replays fail. Who may see it is
// decided by the server (a signed-in wallet in ADMIN_ADDRESSES, or one holding a contract's admin role). Pausing a
// contract and taking the fees out are sent from the admin's own wallet straight to the contracts.
import { account, apiBase, signIn } from './account';

interface Overview {
  you: string;
  server: { uptimeS: number; rssMb: number; db: string; content: number; rules?: string; node: string };
  players: { accounts: number; runs: number; runs24h: number; failed24h: number; accounts24h: number; rounds24h: number };
  rooms: Array<{ code: string; state: string; seats: number; connected: number; stack: string | null; onChain: string | null; elapsedS: number }>;
  stacks: Array<{ symbol: string; rooms?: string; paused?: boolean; feeManager?: string; fees?: string; held?: string; roomCount?: string; gas?: string; error?: string }>;
  settlements: Array<{ roomId: string; winners: string[]; status: string; tx: string | null; error: string | null }>;
  suspicious: Array<{ address: string; name: string | null; failed: number; ok: number; reason?: string | null }>;
}

interface Check { accountId: string; address: string; name: string | null; status: string; labels: string[]; sessionId: string | null; updatedAt: string }
interface PlayerRow { id: string; address: string; name: string | null; createdAt: string }
interface PlayerRecord {
  id: string; address: string; name: string | null; createdAt: string; cash: number; kit: string[]; okRuns: number; failed7d: number; cities: string[];
  loans: Array<{ item: string; dueAt: string }>; verification: { status: string; labels: string[] } | null;
  runs: Array<{ night: number; chapter: number; outcome: string; lossReason: string | null; secondsLeft: number; kills: number; replayOk: boolean; reason: string | null; at: string }>;
  ledger: Array<{ delta: number; reason: string; ref: string; at: string }>;
}
interface PlayerMoney { address: string; in: string; out: string; owed: string; how: string }
interface RoomMoney {
  id: string; host: string; stake: string; maxPlayers: number; state: string; createdAt: number; expiresAt: number; startedAt: number | null; endedAt: number | null;
  staked: string; pot: string; winners: string[]; share: string; fee: string; refunded: string; reclaimed: string; owed: string; why: string | null;
  txs: { created: string; started: string | null; ended: string | null }; players: PlayerMoney[];
  settlement: { status: string; error: string | null; tx: string | null } | null; issues: string[];
}
interface Totals {
  rooms: number; started: number; settled: number; refundedRooms: number; staked: string; staked30d: string; paidToWinners: string; refunded: string; reclaimed: string;
  leftBeforeStart: string; fees: string; fees30d: string; feesWithdrawn: string; emergency: string; owed: string; expectHeld: string; expectFees: string;
}
interface FundsView {
  on: boolean; syncing?: boolean;
  stacks: Array<{ symbol: string; cursor: number | null; error: string | null; reclaimAfter: number; onChain: { held: string; fees: string } | null; totals: Totals; attention: RoomMoney[]; rooms: RoomMoney[] }>;
  topups: { count: number; cash: number; recent: Array<{ address: string; name: string | null; cash: number; tx: string; at: string }>; config: { symbol: string; rate: number; treasury: string; decimals: number } | null };
}

const CSS = `
#admin { --g: #84cc16; position: fixed; inset: 0; z-index: 50; overflow-y: auto; background: radial-gradient(ellipse at 50% 0%, #0e1a0c, #040604 70%); color: #d4c9b2; font: 15px/1.45 system-ui, sans-serif; padding: 16px; }
#admin.inpage { position: static; inset: auto; z-index: auto; overflow: visible; background: transparent; padding: 0; }
#admin .cmd-kick { font: 15px/1 'VT323', monospace; letter-spacing: .3em; text-transform: uppercase; color: #e0483a; display: flex; align-items: center; gap: 8px; }
#admin .cmd-kick::before { content: ''; width: 7px; height: 7px; background: #e0483a; box-shadow: 0 0 8px #e0483a; transform: rotate(45deg); }
#admin h1 { margin: 4px 0 0; font: 400 38px/1 'Eater', system-ui, sans-serif; color: #efe6d2; text-shadow: 0 0 18px rgba(230,51,41,.35); }
#admin.inpage .cmd-ttl { display: none; }
#admin .cmd-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
#admin.inpage .cmd-head { justify-content: flex-end; margin-top: -4px; }
#admin .cmd-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
#admin .cmd-pill { display: inline-flex; align-items: center; max-width: 100%; font: 17px/1 'VT323', monospace; letter-spacing: .08em; padding: 5px 11px 4px;
  border: 1px solid rgba(132,204,22,.3); background: rgba(8,12,8,.85); color: #a0bb94; clip-path: polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px); }
#admin .cmd-pill i { display: inline-block; margin-right: 8px; width: 8px; height: 8px; border-radius: 50%; background: var(--g); box-shadow: 0 0 8px var(--g); animation: cmd-pulse 2s ease-in-out infinite; }
@keyframes cmd-pulse { 50% { opacity: .35; } }
#admin .cmd-pill.mem i { background: #f2b630; box-shadow: 0 0 8px #f2b630; }
#admin .cmd-pill b { color: #efe6d2; font-weight: 400; margin-left: 4px; }
/* stat tiles: the number large, an edge of colour under it */
#admin .cmd-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin-bottom: 14px; }
#admin .cmd-kpi { --kc: var(--g); position: relative; padding: 11px 14px 10px; background: linear-gradient(180deg, color-mix(in srgb, var(--kc) 10%, #0b110a), #070a07);
  border: 1px solid color-mix(in srgb, var(--kc) 28%, transparent); box-shadow: inset 0 -2px 0 color-mix(in srgb, var(--kc) 70%, transparent); min-width: 0; }
#admin .cmd-kpi::before { content: ''; position: absolute; top: -1px; left: -1px; width: 8px; height: 8px; border-top: 2px solid var(--kc); border-left: 2px solid var(--kc); }
#admin .cmd-kpi .k { font: 15px/1 'VT323', monospace; letter-spacing: .18em; text-transform: uppercase; color: color-mix(in srgb, var(--kc) 70%, #d4c9b2); }
#admin .cmd-kpi b { display: block; margin-top: 4px; font: 400 38px/1 'VT323', monospace; color: #f4f1e8; text-shadow: 0 0 14px color-mix(in srgb, var(--kc) 35%, transparent); }
#admin .cmd-kpi small { display: block; margin-top: 2px; color: #7d9a72; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#admin .cmd-kpi.warn { --kc: #f2b630; } #admin .cmd-kpi.bad { --kc: #ff5a4a; } #admin .cmd-kpi.good { --kc: #9be15d; } #admin .cmd-kpi.gold { --kc: #f2b630; }
#admin .cmd-kpi.warn b, #admin .cmd-kpi.bad b, #admin .cmd-kpi.gold b { color: color-mix(in srgb, var(--kc) 75%, #fff); }
#admin .cmd-kpi.i-r { --kc: #4f9dff; } #admin .cmd-kpi.i-o { --kc: #b26bff; }
#admin .cmd-kpis.mini { grid-template-columns: repeat(auto-fit, minmax(118px, 1fr)); margin: 0 0 12px; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; }
#admin .cmd-kpis.mini b { font-size: 30px; }
/* tabs, as the armoury's */
#admin .cmd-tabs { display: flex; gap: 4px; margin: 0 0 14px; padding: 4px; overflow-x: auto; background: rgba(6,9,6,.85); border: 1px solid rgba(132,204,22,.2); scrollbar-width: none; }
#admin .cmd-tabs button { flex: 1 0 auto; position: relative; font: 19px/1 'VT323', monospace; letter-spacing: .16em; text-transform: uppercase; padding: 9px 14px 8px; border: 0; border-radius: 0;
  background: none; color: #8fa785; clip-path: none; box-shadow: none; }
#admin .cmd-tabs button:hover { color: #efe6d2; filter: none; }
#admin .cmd-tabs button.on { background: linear-gradient(180deg, rgba(132,204,22,.22), rgba(132,204,22,.06)); color: #efe6d2; box-shadow: inset 0 -2px 0 var(--g); }
#admin .cmd-count { display: inline-block; margin-left: 7px; min-width: 18px; padding: 1px 5px 0; font-size: 15px; letter-spacing: 0; color: #160d02; background: #f2b630; box-shadow: 0 0 8px rgba(242,182,48,.55); }
/* panels with corner marks and a lit top edge */
#admin .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; align-items: start; }
#admin .card { position: relative; border-radius: 0; padding: 15px 17px; min-width: 0; background: linear-gradient(180deg, #0c140b, #070a07 70%); border: 1px solid rgba(132,204,22,.2);
  box-shadow: inset 0 2px 0 rgba(132,204,22,.55), 0 10px 26px rgba(0,0,0,.35); }
#admin .card::before, #admin .card::after { content: ''; position: absolute; width: 10px; height: 10px; border: 2px solid var(--g); pointer-events: none; }
#admin .card::before { top: -2px; left: -2px; border-right: 0; border-bottom: 0; } #admin .card::after { bottom: -2px; right: -2px; border-left: 0; border-top: 0; }
#admin .card h3 { display: flex; align-items: center; gap: 8px; margin: 0 0 12px; font: 19px/1 'VT323', monospace; letter-spacing: .2em; text-transform: uppercase; color: #c6e69a; }
#admin .card h3::before { content: ''; width: 6px; height: 6px; background: var(--g); box-shadow: 0 0 6px var(--g); transform: rotate(45deg); }
#admin .card h3 .n { margin-left: auto; font-size: 15px; letter-spacing: .1em; color: #7d9a72; padding: 2px 7px 1px; border: 1px solid rgba(132,204,22,.25); }
#admin .kv { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-bottom: 1px dashed rgba(132,204,22,.12); }
#admin .kv:last-of-type { border-bottom: 0; }
#admin .kv span { color: #8fa785; }
#admin .kv b { font-weight: 600; color: #efe6d2; text-align: right; word-break: break-all; font-variant-numeric: tabular-nums; }
#admin .warn { color: #f2b630 !important; } #admin .bad { color: #ff6b5e !important; } #admin .good { color: #9be15d !important; }
#admin .cmd-tbl { overflow-x: auto; margin: 0 -4px; }
#admin table { width: 100%; border-collapse: separate; border-spacing: 0 3px; font-size: 14px; }
#admin td, #admin th { text-align: left; padding: 7px 8px; vertical-align: middle; }
#admin td { word-break: break-word; font-variant-numeric: tabular-nums; background: rgba(0,0,0,.35); border-top: 1px solid rgba(255,255,255,.04); border-bottom: 1px solid rgba(255,255,255,.04); }
#admin td:first-child { box-shadow: inset 2px 0 0 rgba(132,204,22,.35); }
#admin th { font: 15px/1 'VT323', monospace; letter-spacing: .16em; text-transform: uppercase; color: #6b8e23; font-weight: 400; padding-bottom: 4px; }
#admin tr:hover td { background: rgba(132,204,22,.06); }
#admin td button + button { margin-left: 5px; }
#admin code { font: 13px ui-monospace, Menlo, monospace; color: #a0bb94; word-break: break-all; }
#admin .cmd-badge { display: inline-block; font: 15px/1 'VT323', monospace; letter-spacing: .12em; text-transform: uppercase; padding: 3px 8px 2px; border: 1px solid currentColor; background: color-mix(in srgb, currentColor 10%, transparent); }
#admin .cmd-none { color: #7d9a72; padding: 6px 0; }
#admin .cmd-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
#admin button { font: 400 18px/1 'VT323', monospace; letter-spacing: .14em; text-transform: uppercase; padding: 7px 16px 6px; border-radius: 0; border: 2px solid #9ad14a;
  background: linear-gradient(180deg, #9ad14a, #5f8a1c); color: #060b06; cursor: pointer; clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
#admin button:not(:disabled):hover { filter: brightness(1.12); }
#admin button.ghost { background: rgba(132,204,22,.07); color: #c6e69a; border-color: rgba(132,204,22,.5); }
#admin button.danger { background: rgba(224,72,58,.08); border-color: rgba(255,90,74,.65); color: #ff8a7b; }
#admin button.danger:hover { background: rgba(224,72,58,.18); }
#admin td button { padding: 4px 11px 3px; font-size: 15px; }
#admin button:disabled { opacity: .4; cursor: default; }
#admin .wide { grid-column: 1 / -1; }
#admin .msg { color: #f2b630; font: 18px 'VT323', monospace; letter-spacing: .06em; margin: -6px 0 10px; }
#admin .msg:empty { display: none; }
#admin .cmd-note { margin: 10px 0 0; color: #7d9a72; font-size: 13px; }
#admin .cmd-sub { margin: 14px 0 6px; font: 15px/1 'VT323', monospace; letter-spacing: .2em; text-transform: uppercase; color: #a3c47a; display: flex; align-items: center; gap: 8px; }
#admin .cmd-sub::after { content: ''; flex: 1; height: 1px; background: linear-gradient(90deg, rgba(132,204,22,.3), transparent); }
#admin .cmd-form { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
#admin .cmd-form input, #admin .cmd-form select, #admin input.cmd-find { font: 14px system-ui, sans-serif; background: #070b07; color: #efe6d2; border: 1px solid rgba(132,204,22,.35); border-radius: 0; padding: 7px 10px; min-width: 0; }
#admin .cmd-form input:focus, #admin .cmd-form select:focus, #admin input.cmd-find:focus { outline: none; border-color: var(--g); box-shadow: 0 0 0 1px var(--g), 0 0 12px rgba(132,204,22,.25); }
#admin .cmd-form input[name=title] { flex: 1 1 320px; } #admin .cmd-form input[name=body] { flex: 1 1 260px; } #admin .cmd-form input[name=to], #admin .cmd-form input[name=note] { flex: 1 1 200px; }
#admin .cmd-form label { color: #8fa785; font-size: 13px; display: flex; gap: 6px; align-items: center; }
#admin .cmd-form input[type=number] { width: 96px; }
#admin input.cmd-find { flex: 1; width: min(320px, 100%); font-family: ui-monospace, Menlo, monospace; }
#admin .cmd-gate { position: relative; max-width: 560px; padding: 22px; background: linear-gradient(180deg, #0c140b, #070a07); border: 1px solid rgba(132,204,22,.25); box-shadow: inset 0 2px 0 #e0483a; }
#admin .cmd-gate h2 { margin: 6px 0 8px; font: 400 30px/1 'Eater', system-ui, sans-serif; color: #efe6d2; }
#admin .cmd-gate p { margin: 0 0 14px; color: #a0bb94; }
#admin .cmd-sec { margin: 26px 0 10px; display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
#admin .cmd-sec h2 { margin: 0; font: 400 28px/1 'VT323', monospace; letter-spacing: .14em; text-transform: uppercase; color: #efe6d2; text-shadow: 0 0 14px rgba(132,204,22,.3); }
#admin .cmd-sec .grow, #admin .grow { flex: 1; }
#admin tr.cmd-more td { background: rgba(132,204,22,.04); }
#admin tr.cmd-open { cursor: pointer; }
#admin .cmd-issue { color: #f2b630; font-size: 13px; margin-top: 3px; }
#admin .cmd-ref { color: #8fa785; font-size: 12.5px; }
#admin a { color: #a8c46a; }
/* players: a list of slots, the record beside it */
#admin .cmd-plist { display: grid; gap: 4px; max-height: 520px; overflow-y: auto; }
#admin button.cmd-prow { display: grid; grid-template-columns: 30px 1fr auto; grid-template-rows: auto auto; column-gap: 10px; align-items: center; text-align: left; width: 100%;
  padding: 7px 9px; clip-path: none; background: rgba(0,0,0,.35); border: 1px solid rgba(132,204,22,.15); color: #d4c9b2; font: 14px/1.2 system-ui, sans-serif; letter-spacing: 0; text-transform: none; }
#admin button.cmd-prow i { grid-row: 1 / 3; width: 30px; height: 30px; display: grid; place-items: center; font: 20px/1 'VT323', monospace; font-style: normal; color: #060b06; background: linear-gradient(180deg, #b6e070, #6b9a2a); }
#admin button.cmd-prow b { color: #efe6d2; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#admin button.cmd-prow code { grid-column: 2; font-size: 12px; }
#admin button.cmd-prow small { grid-row: 1 / 3; grid-column: 3; color: #6d8264; font-size: 12px; }
#admin button.cmd-prow.on { border-color: #f2b630; background: linear-gradient(90deg, rgba(242,182,48,.14), rgba(0,0,0,.35)); box-shadow: 0 0 12px rgba(242,182,48,.15); }
#admin button.cmd-prow.on i { background: linear-gradient(180deg, #ffd36a, #c98f12); }
#admin .grid:has(.cmd-rec) { grid-template-columns: minmax(260px, 340px) 1fr; }
#admin .cmd-who { display: flex; align-items: center; gap: 14px; margin-bottom: 12px; flex-wrap: wrap; }
#admin .cmd-who h2 { margin: 0; font: 400 32px/1 'VT323', monospace; letter-spacing: .06em; color: #efe6d2; }
#admin .cmd-who .cmd-sub { margin: 4px 0 0; } #admin .cmd-who .cmd-sub::after { display: none; }
#admin .cmd-who > div:nth-child(2) { flex: 1; min-width: 0; }
#admin .cmd-av { width: 58px; height: 58px; display: grid; place-items: center; font: 40px/1 'VT323', monospace; color: #160d02; background: linear-gradient(180deg, #ffd36a, #c98f12);
  box-shadow: 0 0 18px rgba(242,182,48,.35); clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px); }
@media (max-width: 760px) { #admin .grid:has(.cmd-rec) { grid-template-columns: 1fr; } #admin .cmd-plist { max-height: 260px; } }
/* the console in the game look: cut corners, slanted tabs with marks */
#admin .cmd-kpi { clip-path: polygon(0 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 0 100%); transition: transform .15s; }
#admin .cmd-kpi:hover { transform: translateY(-2px); }
#admin .cmd-tabs { gap: 6px; padding: 6px; clip-path: polygon(0 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 12px 100%, 0 calc(100% - 12px)); }
#admin .cmd-tabs button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; clip-path: polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%); background: rgba(132,204,22,.04); }
#admin .cmd-tabs button .ti { display: inline-grid; place-items: center; width: 22px; height: 24px; font: 13px/1 sans-serif; letter-spacing: 0; color: #8fa785; background: rgba(132,204,22,.12);
  clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%); }
#admin .cmd-tabs button.on { background: linear-gradient(180deg, #9ad14a, #5f8a1c); color: #060b06; box-shadow: none; }
#admin .cmd-tabs button.on .ti { background: #060b06; color: #b6e04a; }
#admin .card { clip-path: polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 14px 100%, 0 calc(100% - 14px)); }
#admin .card::before { top: 0; left: 0; } #admin .card::after { display: none; }
#admin .cmd-gate { clip-path: polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%); }
#admin .cmd-badge { clip-path: polygon(5px 0, 100% 0, calc(100% - 5px) 100%, 0 100%); border: 0; padding: 4px 10px 3px; }
#admin td .gold, #admin .gold { color: #f2b630; font-weight: 600; }
/* sponsors: the form's two kinds as cards, each pool with how much of it is won */
#admin .cmd-spf input[name=sponsor] { flex: 1 1 220px; } #admin .cmd-spf input[name=url] { flex: 1 1 240px; }
#admin .cmd-mode { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; width: 100%; flex: 1 1 100%; margin-bottom: 4px; }
#admin .cmd-form .cmd-mode label { display: flex; cursor: pointer; font-size: inherit; }
#admin .cmd-mode input { position: absolute; opacity: 0; pointer-events: none; }
#admin .cmd-mode span { display: flex; flex: 1; flex-direction: column; gap: 4px; padding: 12px 14px; background: rgba(0,0,0,.35); border: 1px solid rgba(132,204,22,.2); color: #8fa785;
  clip-path: polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 0 100%); transition: border-color .15s, background .15s; }
#admin .cmd-mode b { font: 20px/1 'VT323', monospace; letter-spacing: .12em; text-transform: uppercase; color: #efe6d2; font-weight: 400; }
#admin .cmd-mode small { font-size: 12.5px; color: #7d9a72; }
#admin .cmd-mode input:checked + span { border-color: #f2b630; background: linear-gradient(180deg, rgba(242,182,48,.16), rgba(242,182,48,.03)); box-shadow: inset 0 -2px 0 #f2b630; }
#admin .cmd-mode input:checked + span b { color: #f2b630; }
#admin .cmd-mode input:disabled + span { opacity: .6; cursor: default; }
#admin .cmd-pools { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 10px; }
#admin .cmd-pool { --pc: #f2b630; position: relative; display: flex; flex-direction: column; gap: 9px; padding: 13px 14px; background: radial-gradient(ellipse 70% 80% at 0% 0%, color-mix(in srgb, var(--pc) 12%, transparent), transparent 70%), rgba(0,0,0,.4);
  border: 1px solid color-mix(in srgb, var(--pc) 30%, transparent); clip-path: polygon(0 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 0 100%); }
#admin .cmd-pool.ladder { --pc: #b26bff; }
#admin .cmd-pool.s-ended, #admin .cmd-pool.s-paid-out { opacity: .65; }
#admin .cmd-ptop { display: flex; align-items: flex-start; gap: 10px; }
#admin .cmd-pi { flex: none; display: grid; place-items: center; width: 38px; height: 42px; font: 18px/1 sans-serif; color: var(--pc); background: color-mix(in srgb, var(--pc) 16%, #070a07);
  clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%); filter: drop-shadow(0 0 6px color-mix(in srgb, var(--pc) 45%, transparent)); }
#admin .cmd-pn { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
#admin .cmd-pn small { font: 13px/1 'VT323', monospace; letter-spacing: .16em; text-transform: uppercase; color: var(--pc); }
#admin .cmd-pn b { font: 400 24px/1.05 'VT323', monospace; letter-spacing: .06em; color: #efe6d2; }
#admin .cmd-pn span { font-size: 13px; color: #a0bb94; }
#admin .cmd-pbar { height: 10px; background: rgba(255,255,255,.06); clip-path: polygon(0 0, 100% 0, calc(100% - 6px) 100%, 0 100%); }
#admin .cmd-pbar i { display: block; height: 100%; background: linear-gradient(90deg, color-mix(in srgb, var(--pc) 60%, #000), var(--pc)); box-shadow: 0 0 10px var(--pc); }
#admin .cmd-pnums { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12.5px; color: #8fa785; } #admin .cmd-pnums span:first-child { color: #efe6d2; font-weight: 600; }
#admin .cmd-pnums span:empty { display: none; }
#admin .cmd-pacts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; } #admin .cmd-pacts button { padding: 5px 12px 4px; font-size: 16px; } #admin .cmd-pacts a { font-size: 13px; margin-left: auto; }
@media (max-width: 560px) { #admin .cmd-mode { grid-template-columns: 1fr; } #admin .cmd-pools { grid-template-columns: 1fr; } #admin .cmd-tabs button { flex: 1 0 auto; } }
@media (max-width: 560px) { #admin .grid { grid-template-columns: 1fr; } #admin .cmd-kpi b { font-size: 30px; } #admin .cmd-tabs button { padding: 8px 10px 7px; font-size: 17px; } }
`;

const el = (tag: string, text = '', cls = '') => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const units = (wei: string | undefined, decimals: number) => {
  if (wei === undefined) return '?';
  const v = BigInt(wei), d = 10n ** BigInt(decimals);
  return `${v / d}.${(v % d).toString().padStart(decimals, '0').slice(0, 4)}`;
};
const EXPLORER: Record<number, string> = { 42220: 'https://celoscan.io', 11142220: 'https://celo-sepolia.blockscout.com', 44787: 'https://celo-alfajores.blockscout.com' };
const chainId = Number((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_CHAIN_ID ?? 42220);
const txLink = (tx: string | null | undefined): HTMLElement => {
  if (!tx) return document.createElement('span');
  const base = EXPLORER[chainId];
  const c = document.createElement('code'); c.textContent = `${tx.slice(0, 10)}…`; c.title = tx;
  if (!base) return c;
  const a = document.createElement('a'); a.href = `${base}/tx/${tx}`; a.target = '_blank'; a.rel = 'noopener'; a.append(c); return a;
};
const when = (s: number | null) => (s ? new Date(s * 1000).toISOString().slice(0, 16).replace('T', ' ') : '');
const ago = (s: number) => (s < 120 ? `${s}s` : s < 7200 ? `${Math.round(s / 60)}m` : s < 172800 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`);

/** The admin page, inside `parent` (a site page), or over everything. */
export function openAdmin(parent?: HTMLElement): void {
  if (!document.getElementById('admin-css')) { const st = el('style'); st.id = 'admin-css'; st.textContent = CSS; document.head.appendChild(st); }
  const root = el('div'); root.id = 'admin';
  if (parent) root.className = 'inpage';
  (parent ?? document.body).appendChild(root);
  let msg = '';
  let decimals: Record<string, number> = {};
  void import('./stake').then((m) => { decimals = Object.fromEntries(m.stakeConfigs().map((c) => [c.symbol, c.decimals])); });

  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T | number> {
    const me = account();
    const headers: Record<string, string> = me ? { authorization: `Bearer ${me.token}` } : {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(`${apiBase()}${path}`, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return r.ok ? ((await r.json()) as T) : r.status;
  }

  const kv = (k: string, v: string, cls = '') => { const row = el('div', '', 'kv'); row.append(el('span', k)); const b = el('b', v); if (cls) b.className = cls; row.append(b); return row; };
  const card = (title: string, wide = false, n?: number | string) => {
    const c = el('div', '', `card${wide ? ' wide' : ''}`); const h = el('h3', title);
    if (n !== undefined && n !== 0) h.append(el('span', String(n), 'n'));
    c.append(h); return c;
  };
  const wrap = (t: HTMLElement) => { const d = el('div', '', 'cmd-tbl'); d.append(t); return d; };
  const act = async (label: string, f: () => Promise<unknown>) => { msg = `${label}…`; await draw(false); try { await f(); msg = `${label}: done.`; } catch (e) { msg = `${label}: ${e instanceof Error ? e.message : 'failed'}`; } await draw(); };

  type Tab = 'overview' | 'players' | 'identity' | 'promos' | 'sponsors' | 'money';
  let tab: Tab = (() => { const t = sessionStorage.getItem('zp.admin.tab'); return t === 'players' || t === 'identity' || t === 'promos' || t === 'sponsors' || t === 'money' ? t : 'overview'; })();
  /** Live sponsor pools (for the tab's count), from the last look at them. */
  let livePools = 0;
  /** The identity checks (loaded with the page, for the tab's count) and the player open in the Players tab. */
  let checks: Check[] | null = null;
  let findQ = '', picked: string | null = null;

  async function draw(fetchIt = true): Promise<void> {
    const data = fetchIt ? await call<Overview>('GET', '/admin/overview').catch(() => 0) : last;
    if (fetchIt && typeof data !== 'number' && data) { const v = await call<Check[]>('GET', '/admin/verifications').catch(() => 0); checks = typeof v === 'number' ? null : v; }
    root.replaceChildren();
    if (typeof data === 'number' || !data) {
      const why = data === 403 ? (account() ? 'This wallet is not an admin. Sign in with one listed in ADMIN_ADDRESSES, or holding a contract admin role.' : 'Sign in with an admin wallet to see the server, players, rooms and contracts.') : 'The server is not answering. It may be restarting; try again in a moment.';
      const g = el('div', '', 'cmd-gate');
      g.append(el('div', 'Restricted', 'cmd-kick'), el('h2', 'Command console'), el('p', why));
      if (!account() && (window as unknown as { ethereum?: unknown }).ethereum) {
        const b = el('button', 'Sign in with wallet'); b.onclick = () => void signIn(apiBase()).then(() => draw(), (e: Error) => { msg = e.message; void draw(false); }); g.append(b);
      } else if (typeof data !== 'number' || data !== 403) { const b = el('button', 'Try again', 'ghost'); b.onclick = () => void draw(); g.append(b); }
      g.append(el('div', msg, 'msg'));
      root.append(g);
      return;
    }
    last = data;
    const o = data;
    // the console's head: what it is, the server's pulse, who is at it
    const head = el('div', '', 'cmd-head');
    const ttl = el('div', '', 'cmd-ttl'); ttl.append(el('div', 'Operator console', 'cmd-kick'), el('h1', 'Command'));
    const bar = el('div', '', 'cmd-bar');
    const up = el('span', '', `cmd-pill${o.server.db === 'memory' ? ' mem' : ''}`);
    up.append(el('i'), document.createTextNode('Up '), el('b', ago(o.server.uptimeS)), document.createTextNode(` · ${o.server.db === 'memory' ? 'memory store' : 'database'} · content v${o.server.content}`));
    const who = el('span', '', 'cmd-pill'); who.title = o.you; who.append(document.createTextNode('Admin '), el('b', `${o.you.slice(0, 6)}…${o.you.slice(-4)}`));
    const refresh = el('button', 'Refresh', 'ghost'); refresh.onclick = () => void draw();
    const back = el('button', 'Close', 'ghost'); back.onclick = () => root.remove();
    bar.append(up, who, refresh, ...(parent ? [] : [back]));
    head.append(ttl, bar);
    root.append(head, el('div', msg, 'msg'));

    const kpis = el('div', '', 'cmd-kpis');
    const held = (checks ?? []).filter((c) => c.status === 'pending').length;
    kpis.append(
      kpi('Accounts', String(o.players.accounts), `+${o.players.accounts24h} in 24 h`, '', 'p'),
      kpi('Runs', String(o.players.runs24h), `${o.players.runs.toLocaleString()} all time`, '', 'r'),
      kpi('Failed replays', String(o.players.failed24h), 'in 24 h', o.players.failed24h ? 'warn' : '', 'f'),
      kpi('Room rounds', String(o.players.rounds24h), 'in 24 h', '', 'o'),
      kpi('Rooms live', String(o.rooms.length), o.rooms.length ? `${o.rooms.reduce((a, r) => a + r.connected, 0)} players in them` : 'none open', o.rooms.length ? 'good' : '', 'l'),
    );
    root.append(kpis);

    const tabs = el('nav', '', 'cmd-tabs');
    const TABS: Array<[Tab, string, number?]> = [['overview', 'Overview'], ['players', 'Players'], ['identity', 'Identity', held], ['promos', 'Promotions'], ['sponsors', 'Sponsors', livePools], ['money', 'Money', o.settlements.filter((s) => s.status !== 'done').length]];
    const TAB_ICON: Record<Tab, string> = { overview: '\u25C8', players: '\u263A', identity: '\u29BF', promos: '\u2691', sponsors: '\u2756', money: '\u25CE' };
    for (const [k, label, n] of TABS) {
      const b = el('button', '', tab === k ? 'on' : '');
      b.append(el('span', TAB_ICON[k], 'ti'), document.createTextNode(label));
      if (n) b.append(el('span', String(n), 'cmd-count'));
      b.onclick = () => { tab = k; sessionStorage.setItem('zp.admin.tab', k); msg = ''; void draw(false); };
      tabs.append(b);
    }
    root.append(tabs);
    const grid = el('div', '', 'grid');
    root.append(grid);

    if (tab === 'players') { await playersTab(grid); return; }
    if (tab === 'identity') { identityTab(grid); return; }
    if (tab === 'promos') { grid.append(await promoCard()); return; }
    if (tab === 'sponsors') { await sponsorsTab(grid); return; }
    if (tab === 'money') { moneyTab(grid, o); return; }

    const srv = card('Server');
    srv.append(kv('Uptime', ago(o.server.uptimeS)), kv('Memory', `${o.server.rssMb} MB`, o.server.rssMb > 400 ? 'warn' : ''), kv('Store', o.server.db, o.server.db === 'memory' ? 'warn' : 'good'), kv('Content', `v${o.server.content}`),
      // the server must replay by the same rules as the site, or every night played on the site fails its replay
      kv('Rules', o.server.rules === __RULES__ ? `${__RULES__} (same as the site)` : `${o.server.rules ?? 'old'}, site ${__RULES__}: redeploy`, o.server.rules === __RULES__ ? 'good' : 'warn'),
      kv('Node', o.server.node));
    grid.append(srv);

    const rooms = card('Live rooms', false, o.rooms.length);
    if (!o.rooms.length) rooms.append(el('div', 'No rooms open right now.', 'cmd-none'));
    else {
      const t = el('table'); t.innerHTML = '<tr><th>Room</th><th>State</th><th>Seats</th><th>Time</th><th></th></tr>';
      for (const r of o.rooms) {
        const tr = el('tr');
        tr.append(el('td', r.onChain ? `${r.stack} #${r.onChain}` : r.code), el('td', r.state), el('td', `${r.connected}/${r.seats}`), el('td', r.state === 'playing' ? ago(r.elapsedS) : ''));
        const td = el('td'); const b = el('button', 'Close', 'danger');
        b.onclick = () => { if (confirm(`Close ${r.code}? Everyone in it is sent back.${r.onChain ? ' A started staked room is not paid by closing it: its players reclaim after the window.' : ''}`)) void act(`Close ${r.code}`, () => call('POST', `/admin/rooms/${encodeURIComponent(r.code)}/close`)); };
        td.append(b); tr.append(td); t.append(tr);
      }
      rooms.append(wrap(t));
    }
    grid.append(rooms);

    const sus = card('Failed replays · 7 days', true, o.suspicious.length);
    if (!o.suspicious.length) sus.append(el('div', 'None. Every run sent in replayed to what it claimed.', 'cmd-none'));
    else {
      const t = el('table'); t.innerHTML = '<tr><th>Account</th><th>Failed</th><th>Replayed</th><th></th></tr>';
      for (const x of o.suspicious) {
        const tr = el('tr'); const who = el('td');
        if (x.name) who.append(el('b', x.name), document.createTextNode(' '));
        who.append(el('code', x.address));
        if (x.reason) who.append(el('div', `Last: ${x.reason}`, 'cmd-note')); // why the last one failed
        const open = el('td'); const b = el('button', 'Open', 'ghost'); b.onclick = () => openPlayer(x.address); open.append(b);
        tr.append(who, el('td', String(x.failed), 'warn'), el('td', String(x.ok)), open); t.append(tr);
      }
      sus.append(wrap(t));
    }
    sus.append(el('p', 'A failed replay is a run whose log does not end the way the player said: a modified client, or a bug. Several from one account is worth a look. Each keeps its player out of staked rooms for 7 days. Failures from before 20 Nov 2026 are not counted (a server on older rules than the site failed honest nights), and a night played under other rules is now refused as an update, not a failure.', 'cmd-note'));
    grid.append(sus);
  }
  const kpi = (k: string, v: string, small: string, cls = '', icon = '') => {
    const d = el('div', '', `cmd-kpi${cls ? ` ${cls}` : ''}${icon ? ` i-${icon}` : ''}`); d.append(el('div', k, 'k'), el('b', v), el('small', small)); return d;
  };
  /** Go to the Players tab with one player open (from a row elsewhere). */
  const openPlayer = (q: string) => { tab = 'players'; sessionStorage.setItem('zp.admin.tab', 'players'); findQ = q; picked = null; void draw(false); };

  /** The money: the stake contracts (pause, fees), the settlements, and the funds below them. */
  function moneyTab(grid: HTMLElement, o: Overview): void {
    for (const s of o.stacks) {
      const c = card(`Stake contract · ${s.symbol}`);
      if (s.error) { c.append(kv('Error', s.error, 'bad')); grid.append(c); continue; }
      const dec = decimals[s.symbol] ?? 18;
      const gas = Number(BigInt(s.gas ?? '0') / 10n ** 14n) / 1e4;
      c.append(kv('Contract', s.rooms ?? '?'), kv('State', s.paused ? 'PAUSED' : 'open', s.paused ? 'bad' : 'good'), kv('Rooms created', s.roomCount ?? '?'),
        kv('Held in escrow', `${units(s.held, dec)} ${s.symbol}`), kv('Fees collected', `${units(s.fees, dec)} ${s.symbol}`),
        kv('Settle key gas', `${gas} CELO`, gas < 0.5 ? 'bad' : gas < 2 ? 'warn' : 'good'));
      const cfg = { chainId };
      const p = el('button', s.paused ? 'Unpause' : 'Pause new rooms', s.paused ? '' : 'danger');
      p.onclick = () => { if (s.paused || confirm(`Pause ${s.symbol} rooms? Nobody can create or join until unpaused. Rooms already started still settle.`)) void act(s.paused ? 'Unpause' : 'Pause', async () => (await import('./stake')).adminTx(cfg, s.rooms!, s.paused ? 'unpause' : 'pause')); };
      const w = el('button', 'Withdraw fees to this wallet', 'ghost');
      w.onclick = () => { if (confirm(`Send all ${units(s.fees, dec)} ${s.symbol} of fees to ${o.you}?`)) void act('Withdraw fees', async () => (await import('./stake')).adminTx(cfg, s.feeManager!, 'withdrawAll', o.you)); };
      const row = el('div', '', 'cmd-actions'); row.append(p, w);
      c.append(row);
      grid.append(c);
    }
    if (!o.stacks.length) { const c = card('Stake contracts'); c.append(el('div', 'Staked rooms are off on this server.', 'cmd-none'), el('p', 'Set STAKED=true with the contract addresses to turn them on.', 'cmd-note')); grid.append(c); }

    const st = card('Settlements', !o.stacks.length ? false : true, o.settlements.length ? `latest ${o.settlements.length}` : undefined);
    if (!o.settlements.length) st.append(el('div', 'No staked room has settled yet.', 'cmd-none'));
    else {
      const t = el('table'); t.innerHTML = '<tr><th>Room</th><th>Status</th><th>Winners</th><th>Transaction / error</th><th></th></tr>';
      for (const s of o.settlements) {
        const tr = el('tr');
        const stat = el('td'); stat.append(el('span', s.status, `cmd-badge ${s.status === 'done' ? 'good' : s.status === 'failed' ? 'bad' : 'warn'}`));
        const txd = el('td'); txd.append(s.tx ? txLink(s.tx) : el('span', s.error ?? '', s.error ? 'bad' : ''));
        tr.append(el('td', s.roomId), stat, el('td', String(s.winners.length)), txd);
        const td = el('td');
        if (s.status !== 'done') { const b = el('button', 'Retry'); b.onclick = () => void act(`Retry ${s.roomId}`, () => call('POST', `/admin/settlements/${encodeURIComponent(s.roomId)}/retry`)); td.append(b); }
        tr.append(td); t.append(tr);
      }
      st.append(wrap(t));
    }
    grid.append(st);
    const fundsBox = el('div', '', 'wide');
    fundsBox.append(el('div', 'Reading the money in staked rooms…', 'cmd-none'));
    grid.append(fundsBox);
    void drawFunds(fundsBox, false, o.stacks);
  }

  /** Players: find one (part of a name, the start of an address; empty: the newest), open their record, grant or take back ZP. */
  async function playersTab(grid: HTMLElement): Promise<void> {
    const side = card('Find a player');
    const f = document.createElement('form'); f.className = 'cmd-form';
    const q = el('input', '', 'cmd-find') as HTMLInputElement; q.placeholder = 'Name or 0x address'; q.value = findQ; q.name = 'q';
    const go = el('button', 'Search'); f.append(q, go);
    f.onsubmit = (e) => { e.preventDefault(); findQ = q.value.trim(); picked = null; void draw(false); };
    side.append(f);
    const list = await call<PlayerRow[]>('GET', `/admin/players?q=${encodeURIComponent(findQ)}`).catch(() => 0);
    const ul = el('div', '', 'cmd-plist');
    if (typeof list === 'number') ul.append(el('div', 'The player list did not load. This server may be older than the page: redeploy it.', 'cmd-none'));
    else if (!list.length) ul.append(el('div', findQ ? 'Nobody matches.' : 'No accounts yet.', 'cmd-none'));
    else {
      if (!picked && list.length === 1) picked = list[0]!.id;
      for (const p of list) {
        const b = el('button', '', `cmd-prow${picked === p.id ? ' on' : ''}`);
        b.append(el('i', (p.name ?? p.address.slice(2, 3)).slice(0, 1).toUpperCase()), el('b', p.name ?? 'No name'), el('code', `${p.address.slice(0, 8)}…${p.address.slice(-4)}`), el('small', new Date(p.createdAt).toISOString().slice(0, 10)));
        b.onclick = () => { picked = p.id; void draw(false); };
        ul.append(b);
      }
    }
    side.append(el('div', findQ ? `Matching "${findQ}"` : 'Newest accounts', 'cmd-sub'), ul);
    grid.append(side);
    const main = card('Player record', false);
    main.classList.add('cmd-rec');
    grid.append(main);
    if (!picked) { main.append(el('div', 'Pick a player on the left to see their bank, runs, cities, identity check and money moves.', 'cmd-none')); grid.append(grantCard()); return; }
    const r = await call<PlayerRecord>('GET', `/admin/players/${encodeURIComponent(picked)}`).catch(() => 0);
    if (typeof r === 'number') { main.append(el('div', 'That record did not load.', 'cmd-none')); return; }
    const top = el('div', '', 'cmd-who');
    const av = el('div', (r.name ?? r.address.slice(2, 3)).slice(0, 1).toUpperCase(), 'cmd-av');
    const nm = el('div'); nm.append(el('h2', r.name ?? 'No name'), el('code', r.address), el('div', `Joined ${new Date(r.createdAt).toISOString().slice(0, 10)}`, 'cmd-sub'));
    const v = r.verification;
    top.append(av, nm, el('span', v ? `ID ${v.status}` : 'ID not checked', `cmd-badge ${v?.status === 'verified' ? 'good' : v?.status === 'rejected' ? 'bad' : v ? 'warn' : ''}`));
    main.append(top);
    const tiles = el('div', '', 'cmd-kpis mini');
    tiles.append(kpi('ZP', r.cash.toLocaleString(), 'in the bank', 'gold'), kpi('Checked', String(r.okRuns), 'runs replayed fine'),
      kpi('Failed', String(r.failed7d), 'in 7 days', r.failed7d ? 'bad' : ''), kpi('Cities', String(r.cities.length), r.cities.join(', ') || 'none yet'), kpi('Kit', String(r.kit.length), r.loans.length ? `${r.loans.length} on loan` : 'owned'));
    main.append(tiles);
    // grant or take back, for this player
    const g = document.createElement('form'); g.className = 'cmd-form';
    g.innerHTML = '<input name="amount" type="number" min="1" max="100000" placeholder="ZP" required /><input name="note" maxlength="60" placeholder="Why (tester, bounty, mistake…)" required /><button type="submit" value="give">Grant</button><button type="submit" value="take" class="danger">Take back</button>';
    g.onsubmit = (e) => {
      e.preventDefault();
      const take = ((e as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'take';
      const val = (n: string) => (g.elements.namedItem(n) as HTMLInputElement).value.trim();
      const n = Number(val('amount')) * (take ? -1 : 1);
      if (take && !confirm(`Take ${-n} ZP back from ${r.name ?? r.address}?`)) return;
      void act(`${take ? 'Take back' : 'Grant'} ${Math.abs(n)} ZP`, () => grant(r.address, n, val('note')));
    };
    main.append(el('div', 'Grant or take back ZP', 'cmd-sub'), g);
    const runs = el('table'); runs.innerHTML = '<tr><th>When</th><th>Night</th><th>Ch.</th><th>Result</th><th>Kills</th><th>Replay</th></tr>';
    for (const x of r.runs) {
      const tr = el('tr'); const rep = el('td'); rep.append(el('span', x.replayOk ? 'ok' : 'failed', `cmd-badge ${x.replayOk ? 'good' : 'bad'}`)); if (!x.replayOk && x.reason) rep.append(el('div', x.reason, 'cmd-note'));
      tr.append(el('td', x.at.slice(0, 16).replace('T', ' ')), el('td', String(x.night)), el('td', String(x.chapter + 1)), el('td', x.outcome === 'won' ? `out · ${x.secondsLeft}s left` : x.lossReason ?? 'lost', x.outcome === 'won' ? 'good' : ''), el('td', String(x.kills)), rep);
      runs.append(tr);
    }
    main.append(el('div', 'Recent runs', 'cmd-sub'), r.runs.length ? wrap(runs) : el('div', 'No runs yet.', 'cmd-none'));
    const led = el('table'); led.innerHTML = '<tr><th>When</th><th>ZP</th><th>Why</th><th>Ref</th></tr>';
    for (const x of r.ledger) { const tr = el('tr'); tr.append(el('td', x.at.slice(0, 16).replace('T', ' ')), el('td', `${x.delta > 0 ? '+' : ''}${x.delta.toLocaleString()}`, x.delta > 0 ? 'good' : 'bad'), el('td', x.reason), el('td', x.ref, 'cmd-ref')); led.append(tr); }
    main.append(el('div', 'Money moves', 'cmd-sub'), r.ledger.length ? wrap(led) : el('div', 'No money moves yet.', 'cmd-none'));
  }
  const grant = async (to: string, amount: number, note: string) => {
    const r = await fetch(`${apiBase()}/admin/grant`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${account()?.token ?? ''}` }, body: JSON.stringify({ to, amount, note }) });
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    if (!r.ok) throw new Error(j.error ?? `refused (${r.status})`);
  };

  /** Identity checks (Didit): where each stands; a held one (a possible duplicate face) waits for an admin's call. */
  function identityTab(grid: HTMLElement): void {
    const c = card('Identity checks', true, checks?.length);
    if (!checks) { c.append(el('div', 'The checks did not load. This server may be older than the page, or checks are off.', 'cmd-none')); grid.append(c); return; }
    const by = (s: string) => checks!.filter((x) => x.status === s).length;
    const tiles = el('div', '', 'cmd-kpis mini');
    tiles.append(kpi('Held for you', String(by('pending')), 'waiting on a call', by('pending') ? 'warn' : ''), kpi('Verified', String(by('verified')), 'can cash out', 'good'),
      kpi('Turned down', String(by('rejected')), 'for good', by('rejected') ? 'bad' : ''), kpi('In progress', String(by('started') + by('retry')), 'started or retrying'));
    c.append(tiles);
    if (!checks.length) c.append(el('div', 'Nobody has started a check yet. They start at a first cash-out.', 'cmd-none'));
    else {
      const t = el('table'); t.innerHTML = '<tr><th>Player</th><th>Status</th><th>Why</th><th>Updated</th><th></th></tr>';
      const order = (s: string) => (s === 'pending' ? 0 : 1);
      for (const x of [...checks].sort((a, b) => order(a.status) - order(b.status))) {
        const tr = el('tr'); const who = el('td');
        if (x.name) who.append(el('b', x.name), document.createTextNode(' '));
        who.append(el('code', `${x.address.slice(0, 8)}…${x.address.slice(-4)}`));
        const st = el('td'); st.append(el('span', x.status, `cmd-badge ${x.status === 'verified' ? 'good' : x.status === 'rejected' ? 'bad' : x.status === 'pending' ? 'warn' : ''}`));
        const td = el('td');
        const decide = (status: 'verified' | 'rejected' | 'retry', label: string, cls: string, ask?: string) => {
          const b = el('button', label, cls);
          b.onclick = () => { if (!ask || confirm(ask)) void act(`${label} ${x.name ?? x.address.slice(0, 8)}`, async () => { const r = await call('POST', `/admin/verifications/${encodeURIComponent(x.accountId)}`, { status }); if (typeof r === 'number') throw new Error(`refused (${r})`); }); };
          return b;
        };
        if (x.status !== 'verified') td.append(decide('verified', 'Pass', '', `Pass ${x.name ?? x.address}'s identity check? They can then cash out.`));
        if (x.status !== 'rejected') td.append(decide('rejected', 'Reject', 'danger', `Turn ${x.name ?? x.address} down for good? They cannot cash out.`));
        if (x.status !== 'retry') td.append(decide('retry', 'Let retry', 'ghost'));
        const open = el('button', 'Open', 'ghost'); open.onclick = () => openPlayer(x.address); td.append(open);
        tr.append(who, st, el('td', x.labels.join(', '), 'cmd-ref'), el('td', x.updatedAt.slice(0, 16).replace('T', ' ')), td);
        t.append(tr);
      }
      c.append(wrap(t));
    }
    c.append(el('p', 'Didit keeps the documents and the face; this server keeps only where each check stands and Didit\'s reasons. Approved with a duplicate face counts as turned down until you pass it. Your call is written as the newest word on it, so a late webhook does not undo it.', 'cmd-note'));
    grid.append(c);
  }

  /** Promotions: the banner across the site. Make one (a deal may pay extra ZP on top-ups), see them all, end one. */
  /** Sponsors' prize pools: what is owed to players, the pool whose boxes are out tonight, a form to make or change one,
   *  each pool with how much of it has been won, and the latest prizes. */
  async function sponsorsTab(grid: HTMLElement): Promise<void> {
    interface Pool { id: string; sponsor: string; title: string; url: string | null; symbol: string; totalCents: number; mode: 'boxes' | 'ladder'; boxes: number; minCents: number; maxCents: number; dailyCapCents: number; board: string; shares: number[]; startsAt: string; endsAt: string; ended: boolean; settledAt: string | null; paidCents: number; winners: number }
    interface Win { id: string; poolId: string; cents: number; kind: string; at: string; sponsor: string; symbol: string; name: string | null; address: string }
    const d = await call<{ pools: Pool[]; owed: Array<{ symbol: string; cents: number; players: number }>; live: { id: string; name: string; boxes: number; symbol: string } | null; wins: Win[] }>('GET', '/admin/sponsors').catch(() => 0);
    if (typeof d === 'number') { grid.append(el('div', 'Could not load the sponsors.', 'cmd-none')); return; }
    const money = (cents: number, sym: string) => `${(cents / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${sym}`;
    const now = Date.now();
    const state = (p: Pool) => p.settledAt ? 'paid out' : p.ended || Date.parse(p.endsAt) <= now ? (p.mode === 'ladder' ? 'to pay out' : 'ended') : Date.parse(p.startsAt) > now ? 'scheduled' : p.paidCents >= p.totalCents ? 'spent' : 'live';
    livePools = d.pools.filter((p) => state(p) === 'live').length;

    // what is owed, by coin, and tonight's boxes
    const head = el('div', '', 'cmd-kpis mini wide');
    if (!d.owed.length) head.append(kpi('Owed to players', '0', 'nothing won yet', '', 'g'));
    for (const o of d.owed) head.append(kpi(`Owed · ${o.symbol}`, (o.cents / 100).toFixed(2), `${o.players} player${o.players === 1 ? '' : 's'}: paid at withdrawal`, 'gold', 'g'));
    head.append(kpi('Boxes tonight', d.live ? String(d.live.boxes) : '0', d.live ? `a district, from ${d.live.name}` : 'no boxes pool live', d.live ? 'good' : '', 'r'));
    head.append(kpi('Pools live', String(livePools), `${d.pools.length} in all`, '', 'l'));
    grid.append(head);

    // the form: make one, or change one
    const c = card('Sponsor a pool', true);
    const f = document.createElement('form'); f.className = 'cmd-form cmd-spf';
    f.innerHTML = `<div class="cmd-mode"><label><input type="radio" name="mode" value="boxes" checked /><span><b>\u2756 Boxes in the night</b><small>Prize boxes lie in the districts of solo nights; each one reached draws a prize once the night is checked.</small></span></label>
        <label><input type="radio" name="mode" value="ladder" /><span><b>\u2605 Prize ladder</b><small>Split among the top of a board when it ends: each place its share.</small></span></label></div>
      <input name="sponsor" maxlength="40" placeholder="Sponsor (e.g. Mama Put Foods)" required />
      <input name="title" maxlength="80" placeholder="Headline: Find the gold boxes this week" required />
      <input name="url" placeholder="Sponsor's link https://… (optional)" />
      <label>Coin <select name="symbol"><option>USDT</option><option>USDm</option><option>USDC</option></select></label>
      <label>Pool $ <input name="total" type="number" min="1" step="0.01" value="50" required /></label>
      <label data-for="boxes">Boxes a district <select name="boxes"><option>1</option><option selected>2</option><option>3</option></select></label>
      <label data-for="boxes">Smallest $ <input name="min" type="number" min="0.01" step="0.01" value="0.05" /></label>
      <label data-for="boxes">Biggest $ <input name="max" type="number" min="0.01" step="0.01" value="1" /></label>
      <label data-for="boxes">Daily cap a player $ <input name="cap" type="number" min="0" step="0.01" value="2" /></label>
      <label data-for="ladder">Board <select name="board"><option value="week">Week</option><option value="night">Tonight</option><option value="streak">Streak</option><option value="rooms">Rooms</option><option value="all">All time</option></select></label>
      <label data-for="ladder">Shares % <input name="shares" placeholder="50, 30, 20" value="50, 30, 20" /></label>
      <label>Starts <input name="starts" type="datetime-local" /></label>
      <label>Ends <input name="ends" type="datetime-local" required /></label>
      <button type="submit">Start the pool</button><button type="button" class="ghost" data-cancel hidden>Cancel edit</button>`;
    const val = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value.trim();
    const setv = (n: string, v: string) => { (f.elements.namedItem(n) as HTMLInputElement).value = v; };
    const modeOf = () => (f.querySelector<HTMLInputElement>('input[name=mode]:checked')?.value ?? 'boxes') as Pool['mode'];
    const fit = () => { for (const l of f.querySelectorAll<HTMLElement>('[data-for]')) l.hidden = l.dataset.for !== modeOf(); };
    for (const r of f.querySelectorAll<HTMLInputElement>('input[name=mode]')) r.onchange = fit;
    fit();
    const local = (iso: string) => { const x = new Date(iso); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
    setv('ends', local(new Date(now + 7 * 86400_000).toISOString()));
    const submit = f.querySelector<HTMLButtonElement>('button[type=submit]')!, cancel = f.querySelector<HTMLButtonElement>('[data-cancel]')!;
    const lock = (on: boolean) => { for (const n of ['mode', 'symbol', 'boxes', 'board']) for (const x of f.querySelectorAll<HTMLInputElement>(`[name=${n}]`)) x.disabled = on; };
    const edit = (p: Pool) => {
      f.dataset.edit = p.id;
      for (const r of f.querySelectorAll<HTMLInputElement>('input[name=mode]')) r.checked = r.value === p.mode;
      fit(); lock(true);
      setv('sponsor', p.sponsor); setv('title', p.title); setv('url', p.url ?? ''); setv('symbol', p.symbol); setv('total', (p.totalCents / 100).toFixed(2));
      setv('boxes', String(p.boxes || 2)); setv('min', (p.minCents / 100).toFixed(2)); setv('max', (p.maxCents / 100).toFixed(2)); setv('cap', (p.dailyCapCents / 100).toFixed(2));
      setv('board', p.board); setv('shares', p.shares.join(', ')); setv('starts', local(p.startsAt)); setv('ends', local(p.endsAt));
      submit.textContent = 'Save changes'; cancel.hidden = false; f.scrollIntoView({ block: 'center' });
    };
    cancel.onclick = () => { delete f.dataset.edit; lock(false); f.reset(); fit(); setv('ends', local(new Date(Date.now() + 7 * 86400_000).toISOString())); submit.textContent = 'Start the pool'; cancel.hidden = true; };
    const cents = (n: string) => Math.round(Number(val(n) || '0') * 100);
    f.onsubmit = (e) => {
      e.preventDefault();
      const editing = f.dataset.edit, mode = modeOf();
      const common = { sponsor: val('sponsor'), title: val('title'), url: val('url') || null, totalCents: cents('total'), endsAt: new Date(val('ends')).toISOString(), ...(val('starts') ? { startsAt: new Date(val('starts')).toISOString() } : {}) };
      const own = mode === 'boxes' ? { minCents: cents('min'), maxCents: cents('max'), dailyCapCents: cents('cap') } : { shares: val('shares').split(/[ ,]+/).filter(Boolean).map(Number) };
      const body = editing ? { ...common, ...own } : { ...common, ...own, mode, symbol: val('symbol'), ...(mode === 'boxes' ? { boxes: Number(val('boxes')) } : { board: val('board') }) };
      void act(editing ? 'Save pool' : 'Start pool', async () => {
        const r = await fetch(`${apiBase()}/admin/sponsors${editing ? `/${editing}` : ''}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${account()?.token ?? ''}` }, body: JSON.stringify(body) });
        if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `refused (${r.status})`);
      });
    };
    c.append(f, el('p', 'The sponsor pays the pool to the treasury first. What players win is owed to them in that coin, shown on their profile, and paid with a withdrawal after their identity check: it is never ZP. Boxes only lie in signed-in players\u2019 solo nights (not story, training or rooms); the server draws each box\u2019s prize, never the game. A ladder is paid out by you, once it has ended.', 'cmd-note'));
    grid.append(c);

    // the pools, newest first
    const pools = card('Pools', true, d.pools.length);
    if (!d.pools.length) pools.append(el('div', 'No sponsor pools yet. Start one above.', 'cmd-none'));
    const list = el('div', '', 'cmd-pools');
    for (const p of d.pools) {
      const st = state(p), frac = Math.min(1, p.paidCents / Math.max(1, p.totalCents));
      const box = el('div', '', `cmd-pool ${p.mode} s-${st.replace(/ /g, '-')}`);
      const top = el('div', '', 'cmd-ptop');
      top.append(el('span', p.mode === 'boxes' ? '\u2756' : '\u2605', 'cmd-pi'));
      const nm = el('div', '', 'cmd-pn'); nm.append(el('small', `${p.mode === 'boxes' ? `Boxes \u00b7 ${p.boxes} a district` : `Ladder \u00b7 ${p.board} board \u00b7 ${p.shares.join('/')}%`}`), el('b', p.sponsor), el('span', p.title));
      top.append(nm, el('span', st, `cmd-badge ${st === 'live' ? 'good' : st === 'to pay out' ? 'warn' : ''}`));
      const bar = el('div', '', 'cmd-pbar'); const fill = el('i'); fill.style.width = `${Math.round(frac * 100)}%`; bar.append(fill);
      const nums = el('div', '', 'cmd-pnums');
      nums.append(el('span', `${money(p.paidCents, p.symbol)} won of ${money(p.totalCents, p.symbol)}`), el('span', `${p.winners} winner${p.winners === 1 ? '' : 's'}`),
        el('span', p.mode === 'boxes' ? `prizes ${(p.minCents / 100).toFixed(2)}\u2013${money(p.maxCents, p.symbol)}${p.dailyCapCents ? ` \u00b7 cap ${money(p.dailyCapCents, p.symbol)}/day` : ''}` : ''),
        el('span', `ends ${new Date(p.endsAt).toLocaleString()}`));
      const acts = el('div', '', 'cmd-pacts');
      if (st === 'live' || st === 'scheduled' || st === 'spent') { const e = el('button', 'Edit', 'ghost'); e.onclick = () => edit(p); acts.append(e); }
      if (st === 'live' || st === 'scheduled' || st === 'spent') { const b = el('button', 'End now', 'danger'); b.onclick = () => { if (confirm(`End ${p.sponsor}\u2019s pool now?`)) void act('End pool', () => call('POST', `/admin/sponsors/${p.id}/end`)); }; acts.append(b); }
      if (st === 'to pay out') {
        const b = el('button', 'Pay out the ladder'); b.onclick = () => { if (confirm(`Pay ${money(p.totalCents, p.symbol)} out to the top ${p.shares.length} of the ${p.board} board?`)) void act('Pay out', async () => { const r = await call<{ paid: unknown[] }>('POST', `/admin/sponsors/${p.id}/settle`); if (typeof r === 'number') throw new Error(`refused (${r})`); }); };
        acts.append(b);
      }
      if (p.url) { const a = document.createElement('a'); a.href = p.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Sponsor\u2019s link'; acts.append(a); }
      box.append(top, bar, nums, acts);
      list.append(box);
    }
    pools.append(list);
    grid.append(pools);

    // the latest prizes
    const wins = card('Latest prizes', true, d.wins.length);
    if (!d.wins.length) wins.append(el('div', 'Nobody has won anything yet.', 'cmd-none'));
    else {
      const t = el('table'); t.innerHTML = '<tr><th>Player</th><th>Prize</th><th>From</th><th>How</th><th>When</th></tr>';
      for (const w of d.wins) {
        const tr = el('tr'); const who = el('td'); who.append(el('b', w.name ?? 'No name'), document.createTextNode(' '), el('code', `${w.address.slice(0, 6)}\u2026${w.address.slice(-4)}`));
        tr.append(who, el('td', money(w.cents, w.symbol), 'gold'), el('td', w.sponsor), el('td', w.kind === 'box' ? 'Box found' : 'Ladder place'), el('td', new Date(w.at).toLocaleString()));
        t.append(tr);
      }
      wins.append(wrap(t));
    }
    grid.append(wins);
  }

  async function promoCard(): Promise<HTMLElement> {
    interface P { id: string; kind: string; title: string; body: string; cta: { label: string; href: string } | null; startsAt: string; endsAt: string; topupBonus: number; discount: number; scope: string; ended: boolean }
    const c = card('Promotions', true);
    const list = await call<P[]>('GET', '/admin/promos').catch(() => 0);
    const f = document.createElement('form'); f.className = 'cmd-form';
    f.innerHTML = `<select name="kind"><option value="bounty">🏆 Bounty</option><option value="prize">🎁 Prize</option><option value="deal">⚡ Deal</option><option value="sale">🏷️ Sale</option><option value="news">📣 News</option></select>
      <input name="title" maxlength="80" placeholder="Headline: First out of the docks wins 5,000 ZP" required />
      <input name="body" maxlength="280" placeholder="One line more (optional)" />
      <input name="label" maxlength="24" placeholder="Button (e.g. Play now)" /><input name="href" placeholder="Button link: /play or https://…" />
      <label>Ends <input name="ends" type="datetime-local" required /></label>
      <label data-for="deal">Top-up bonus % <input name="bonus" type="number" min="0" max="200" value="0" /></label>
      <label data-for="sale">Discount % <input name="discount" type="number" min="0" max="90" value="20" /></label>
      <label data-for="sale">On <select name="scope"><option value="all">everything</option><option value="weapon">weapons</option><option value="gear">gear</option><option value="supply">supplies</option><option value="upgrade">upgrades</option><option value="survivor">survivors and perks</option></select></label>
      <button type="submit">Publish</button><button type="button" class="ghost" data-cancel hidden>Cancel edit</button>`;
    const kindSel = f.elements.namedItem('kind') as HTMLSelectElement;
    // only the fields that belong to the kind: a deal's bonus, a sale's discount
    const fit = () => { for (const l of f.querySelectorAll<HTMLElement>('[data-for]')) l.hidden = l.dataset.for !== kindSel.value; };
    kindSel.onchange = fit; fit();
    const local = (iso: string) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
    const submit = f.querySelector<HTMLButtonElement>('button[type=submit]')!, cancel = f.querySelector<HTMLButtonElement>('[data-cancel]')!;
    /** Load a promotion into the form to change it (its kind stays). */
    const edit = (p: P) => {
      const set = (n: string, v: string) => { (f.elements.namedItem(n) as HTMLInputElement).value = v; };
      f.dataset.edit = p.id; kindSel.value = p.kind; kindSel.disabled = true; fit();
      set('title', p.title); set('body', p.body); set('label', p.cta?.label ?? ''); set('href', p.cta?.href ?? ''); set('ends', local(p.endsAt));
      set('bonus', String(p.topupBonus)); set('discount', String(p.discount)); set('scope', p.scope);
      submit.textContent = 'Save changes'; cancel.hidden = false;
      f.scrollIntoView({ block: 'center' });
    };
    cancel.onclick = () => { delete f.dataset.edit; kindSel.disabled = false; submit.textContent = 'Publish'; cancel.hidden = true; f.reset(); fit(); };
    const ends = f.elements.namedItem('ends') as HTMLInputElement;
    const d = new Date(Date.now() + 86400_000); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); ends.value = d.toISOString().slice(0, 16);
    f.onsubmit = (e) => {
      e.preventDefault();
      const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value.trim();
      const kind = kindSel.value, editing = f.dataset.edit;
      const body = {
        ...(editing ? {} : { kind }), title: v('title'), body: v('body'), endsAt: new Date(v('ends')).toISOString(),
        topupBonus: kind === 'deal' ? Number(v('bonus')) || 0 : 0, discount: kind === 'sale' ? Number(v('discount')) || 0 : 0, scope: kind === 'sale' ? v('scope') : 'all',
        cta: v('label') && v('href') ? { label: v('label'), href: v('href') } : null,
      };
      void act(editing ? 'Save promotion' : 'Publish promotion', async () => { const r = await fetch(`${apiBase()}/admin/promos${editing ? `/${editing}` : ''}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${account()?.token ?? ''}` }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `refused (${r.status})`); });
    };
    c.append(f, el('p', 'Shows under the header on every page with a countdown, until it ends. A deal pays its bonus % extra ZP on every top-up while it runs; a sale takes its discount % off buying in the armoury (loans keep their fee). Edit changes one that is running or scheduled. Pay bounties and prizes with Grant ZP (or by hand for crypto).', 'cmd-note'));
    if (typeof list !== 'number' && list.length) {
      const t = el('table'); t.innerHTML = '<tr><th>Kind</th><th>Headline</th><th>Ends</th><th>State</th><th></th></tr>';
      for (const p of list) {
        const live = !p.ended && Date.parse(p.startsAt) <= Date.now() && Date.parse(p.endsAt) > Date.now();
        const tr = el('tr'); const st = el('td'); st.append(el('span', p.ended ? 'ended' : live ? 'live' : Date.parse(p.endsAt) <= Date.now() ? 'over' : 'scheduled', `cmd-badge ${live ? 'good' : ''}`));
        tr.append(el('td', p.kind + (p.topupBonus ? ` +${p.topupBonus}%` : '') + (p.discount ? ` −${p.discount}% ${p.scope}` : '')), el('td', p.title), el('td', new Date(p.endsAt).toLocaleString()), st);
        const td = el('td');
        if (!p.ended && Date.parse(p.endsAt) > Date.now()) { const e = el('button', 'Edit', 'ghost'); e.onclick = () => edit(p); td.append(e, document.createTextNode(' ')); }
        if (live) { const b = el('button', 'End now', 'danger'); b.onclick = () => void act('End promotion', () => call('POST', `/admin/promos/${p.id}/end`)); td.append(b); }
        tr.append(td); t.append(tr);
      }
      c.append(wrap(t));
    }
    return c;
  }

  /** Give ZP to a player: testers, a bounty or a prize paid. */
  function grantCard(): HTMLElement {
    const c = card('Grant ZP');
    const f = document.createElement('form'); f.className = 'cmd-form';
    f.innerHTML = '<input name="to" placeholder="Wallet address or player name" required /><input name="amount" type="number" min="1" max="100000" placeholder="ZP" required /><input name="note" maxlength="60" placeholder="Why (tester, bounty: docks…)" required /><button type="submit">Grant</button>';
    f.onsubmit = (e) => {
      e.preventDefault();
      const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value.trim();
      void act(`Grant ${v('amount')} ZP to ${v('to')}`, async () => {
        const r = await fetch(`${apiBase()}/admin/grant`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${account()?.token ?? ''}` }, body: JSON.stringify({ to: v('to'), amount: Number(v('amount')), note: v('note') }) });
        const j = (await r.json().catch(() => ({}))) as { error?: string; balance?: number };
        if (!r.ok) throw new Error(j.error ?? `refused (${r.status})`);
      });
    };
    c.append(f, el('p', 'Written in the ledger with your note. ZP is game currency: it is never paid out.', 'cmd-note'));
    return c;
  }

  /** The Funds section: totals, a check against the contracts, the rooms that need someone, every room's money, top-ups. */
  async function drawFunds(box: HTMLElement, sync: boolean, contracts: Overview['stacks']): Promise<void> {
    const f = await call<FundsView>('GET', `/admin/funds${sync ? '?sync=1' : ''}`).catch(() => 0);
    box.replaceChildren();
    const head = el('div', '', 'cmd-sec');
    head.append(el('h2', 'Funds'), el('span', '', 'grow'));
    const read = el('button', 'Read the chain now', 'ghost') as HTMLButtonElement;
    read.onclick = () => { read.disabled = true; read.textContent = 'Reading…'; void drawFunds(box, true, contracts); };
    head.append(read);
    box.append(head);
    if (typeof f === 'number' || !f) { box.append(el('div', 'The funds view did not load. Try Refresh.', 'cmd-none')); return; }
    if (f.syncing) box.append(el('p', 'Still reading the chain (the first read walks back through the contract history). These numbers fill in as it goes; read again in a minute.', 'cmd-note'));
    if (!f.on) box.append(el('div', 'Staked rooms are off on this server, so there is no stake money to account for.', 'cmd-none'));

    for (const s of f.stacks) {
      const dec = decimals[s.symbol] ?? 18;
      const u = (v: string | undefined) => `${units(v, dec)} ${s.symbol}`;
      const t = s.totals;
      const sub = el('div', '', 'cmd-sec'); sub.append(el('h2', s.symbol), el('span', `read to block ${s.cursor ?? '—'}`, 'cmd-pill'));
      if (s.error) sub.append(el('span', `chain read failed: ${s.error}`, 'bad'));
      box.append(sub);

      const kpis = el('div', '', 'cmd-kpis');
      const kpi = (k: string, v: string, small: string, cls = '') => { const d = el('div', '', `cmd-kpi${cls ? ` ${cls}` : ''}`); d.append(el('div', k, 'k'), el('b', v), el('small', small)); return d; };
      const back = BigInt(t.refunded) + BigInt(t.leftBeforeStart) + BigInt(t.reclaimed);
      kpis.append(
        kpi('Staked', units(t.staked, dec), `${units(t.staked30d, dec)} in 30 days · ${t.rooms} rooms`),
        kpi('Paid to winners', units(t.paidToWinners, dec), `${t.settled} rooms settled`),
        kpi('Given back', units(String(back), dec), `refunds ${units(t.refunded, dec)} · left ${units(t.leftBeforeStart, dec)} · reclaimed ${units(t.reclaimed, dec)}`),
        kpi('Fees earned', units(t.fees, dec), `${units(t.fees30d, dec)} in 30 days`, 'good'),
        kpi('Fees withdrawn', units(t.feesWithdrawn, dec), `${units(t.expectFees, dec)} still in the fee contract`),
        kpi('Owed, unclaimed', units(t.owed, dec), 'payouts the token refused', BigInt(t.owed) > 0n ? 'warn' : ''),
      );
      box.append(kpis);

      const grid = el('div', '', 'grid');
      box.append(grid);
      const rec = card('Check against the contracts');
      const diff = (chain: string | undefined, expect: string) => {
        if (chain === undefined) return { text: 'chain not answering', cls: 'warn' };
        const d = BigInt(chain) - BigInt(expect);
        return d === 0n ? { text: 'matches', cls: 'good' } : { text: `differs by ${units(String(d < 0n ? -d : d), dec)} (${d > 0n ? 'more' : 'less'} on chain)`, cls: 'bad' };
      };
      const h = diff(s.onChain?.held, t.expectHeld), fz = diff(s.onChain?.fees, t.expectFees);
      rec.append(kv('Escrow holds (chain)', s.onChain ? u(s.onChain.held) : '?'), kv('Escrow should hold (events)', u(t.expectHeld)), kv('Escrow', h.text, h.cls),
        kv('Fee contract holds (chain)', s.onChain ? u(s.onChain.fees) : '?'), kv('Fees should be (events)', u(t.expectFees)), kv('Fees', fz.text, fz.cls));
      if (BigInt(t.emergency) > 0n) rec.append(kv('Emergency withdrawals', u(t.emergency), 'bad'));
      rec.append(el('p', 'The escrow should hold exactly the stakes of rooms still open plus payouts waiting to be claimed. A difference means history the server has not read (set STAKE_FROM_BLOCK to the deploy block) or money moved outside the game.', 'cmd-note'));
      grid.append(rec);

      const policy = card('Refund rules');
      policy.append(
        kv('Waiting room past expiry', 'anyone can refund all (expireRoom)'),
        kv('Started, never settled', `each player reclaims after ${Math.round(s.reclaimAfter / 3600)} h`),
        kv('Nobody got out', 'all stakes back, no fee'),
        kv('Payout refused by token', 'held; player calls claim'),
      );
      grid.append(policy);

      // the rooms that need someone
      const att = card('Needs attention', true, s.attention.length);
      if (!s.attention.length) att.append(el('div', 'Nothing. Every room is either open, paid out or refunded.', 'cmd-none'));
      else {
        const tb = el('table'); tb.innerHTML = '<tr><th>Room</th><th>State</th><th>In the room</th><th>What is wrong</th><th></th></tr>';
        for (const r of s.attention) {
          const tr = el('tr');
          const what = el('td'); for (const i of r.issues) what.append(el('div', i, 'cmd-issue'));
          tr.append(el('td', `#${r.id}`), el('td', r.state), el('td', u(String(BigInt(r.pot) + BigInt(r.owed)))), what);
          const td = el('td');
          if (r.settlement && r.settlement.status !== 'done') { const b = el('button', 'Retry settlement'); b.onclick = () => void act(`Retry ${s.symbol}:${r.id}`, () => call('POST', `/admin/settlements/${encodeURIComponent(`${s.symbol}:${r.id}`)}/retry`)); td.append(b); }
          const rooms = contracts.find((c) => c.symbol === s.symbol)?.rooms;
          if (r.state === 'waiting' && rooms) {
            const b = el('button', 'Refund everyone', 'danger');
            b.onclick = () => { if (confirm(`Refund every stake in ${s.symbol} room #${r.id}? This sends expireRoom(${r.id}) from your wallet.`)) void act(`Refund #${r.id}`, async () => (await import('./stake')).adminTx({ chainId }, rooms, 'expireRoom', BigInt(r.id))); };
            td.append(b);
          }
          tr.append(td); tb.append(tr);
        }
        att.append(wrap(tb));
      }
      grid.append(att);

      // every room, newest first, searchable, with each player's money on a click
      const all = card('Rooms', true, s.rooms.length ? `latest ${s.rooms.length}` : undefined);
      const tools = el('div', '', 'cmd-actions');
      const find = el('input', '', 'cmd-find') as HTMLInputElement; find.placeholder = 'Room number or wallet address';
      const csv = el('button', 'Download CSV', 'ghost');
      csv.onclick = () => {
        const rows = [['room', 'state', 'created', 'started', 'ended', 'stake', 'player', 'in', 'out', 'owed', 'result', 'why', 'end_tx']];
        for (const r of s.rooms) for (const p of r.players) rows.push([r.id, r.state, when(r.createdAt), when(r.startedAt), when(r.endedAt), units(r.stake, dec), p.address, units(p.in, dec), units(p.out, dec), units(p.owed, dec), p.how, r.why ?? '', r.txs.ended ?? '']);
        const blob = new Blob([rows.map((x) => x.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `stakes-${s.symbol}-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      };
      tools.append(find, csv);
      all.append(tools);
      const tb = el('table');
      const fill = () => {
        const q = find.value.trim().toLowerCase().replace(/^#/, '');
        tb.innerHTML = '<tr><th>Room</th><th>State</th><th>Created</th><th>Players</th><th>Staked</th><th>Winners · share</th><th>Fee</th><th>Given back</th><th>Ended</th></tr>';
        const list = q ? s.rooms.filter((r) => r.id === q || r.players.some((p) => p.address.includes(q))) : s.rooms;
        if (!list.length) { const tr = el('tr'); const td = el('td', q ? 'No room matches.' : 'No staked room yet.', 'cmd-none'); (td as HTMLTableCellElement).colSpan = 9; tr.append(td); tb.append(tr); return; }
        for (const r of list) {
          const tr = el('tr', '', 'cmd-open');
          const state = el('td'); state.append(el('span', r.state, `cmd-badge ${r.state === 'settled' ? 'good' : r.state === 'refunded' ? '' : r.issues.length ? 'bad' : 'warn'}`));
          const ended = el('td'); ended.append(document.createTextNode(`${when(r.endedAt)} `), txLink(r.txs.ended));
          tr.append(el('td', `#${r.id}`), state, el('td', when(r.createdAt)), el('td', `${r.players.length}/${r.maxPlayers}`), el('td', u(r.staked)),
            el('td', r.winners.length ? `${r.winners.length} · ${units(r.share, dec)}` : ''), el('td', BigInt(r.fee) ? units(r.fee, dec) : ''),
            el('td', BigInt(r.refunded) + BigInt(r.reclaimed) ? units(String(BigInt(r.refunded) + BigInt(r.reclaimed)), dec) : ''), ended);
          tb.append(tr);
          let more: HTMLElement | null = null;
          tr.onclick = () => {
            if (more) { more.remove(); more = null; return; }
            more = el('tr', '', 'cmd-more');
            const td = el('td') as HTMLTableCellElement; td.colSpan = 9;
            const inner = el('table'); inner.innerHTML = '<tr><th>Player</th><th>Put in</th><th>Got back</th><th>Owed</th><th>Result</th></tr>';
            for (const p of r.players) {
              const pr = el('tr'); const who = el('td'); who.append(el('code', p.address));
              if (p.address === r.host) who.append(document.createTextNode(' host'));
              pr.append(who, el('td', units(p.in, dec)), el('td', units(p.out, dec)), el('td', BigInt(p.owed) ? units(p.owed, dec) : '', BigInt(p.owed) ? 'warn' : ''), el('td', p.how));
              inner.append(pr);
            }
            const meta = el('p', '', 'cmd-note');
            meta.append(document.createTextNode(`Created ${when(r.createdAt)} `), txLink(r.txs.created), document.createTextNode(r.startedAt ? ` · started ${when(r.startedAt)} ` : ''), txLink(r.txs.started),
              document.createTextNode(r.why ? ` · ${r.why}` : ''), document.createTextNode(r.settlement ? ` · server settlement: ${r.settlement.status}${r.settlement.error ? ` (${r.settlement.error})` : ''}` : ''));
            td.append(inner, meta); more.append(td); tr.after(more);
          };
        }
      };
      find.oninput = fill;
      fill();
      all.append(wrap(tb));
      grid.append(all);
    }

    // armoury top-ups: stablecoin paid to the treasury for game cash
    const tp = f.topups;
    const tc = card('Armoury top-ups', true, tp.count || undefined);
    if (!tp.config && !tp.count) tc.append(el('div', 'Top-ups are off on this server.', 'cmd-none'));
    else {
      const tokens = tp.config ? (tp.cash / tp.config.rate).toFixed(2) : '?';
      tc.append(kv('Top-ups', String(tp.count)), kv('ZP credited', tp.cash.toLocaleString()), kv('Paid in', `≈ ${tokens} ${tp.config?.symbol ?? ''}`, 'good'));
      if (tp.config) tc.append(kv('Treasury', tp.config.treasury));
      if (tp.recent.length) {
        const tb = el('table'); tb.innerHTML = '<tr><th>When</th><th>Account</th><th>ZP</th><th>Transaction</th></tr>';
        for (const x of tp.recent) {
          const tr = el('tr'); const who = el('td'); if (x.name) who.append(el('b', x.name), document.createTextNode(' ')); who.append(el('code', x.address));
          const txd = el('td'); txd.append(txLink(x.tx));
          tr.append(el('td', new Date(x.at).toISOString().slice(0, 16).replace('T', ' ')), who, el('td', x.cash.toLocaleString()), txd); tb.append(tr);
        }
        tc.append(wrap(tb));
      }
    }
    const g2 = el('div', '', 'grid'); g2.append(tc); box.append(g2);
  }
  let last: Overview | null = null;
  void draw();
}
