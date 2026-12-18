# MavunoShield

Parametric drought micro-insurance for Kenyan smallholder farmers, built for a hackathon demo on **CKB Testnet Fiber (FNN v0.10.1)**.

Farmers get a dynamic quote for a county + ward + crop + cover amount, pay a small RUSD premium over a private Fiber channel, and the pool locks the full payout in a **sha256 hold invoice (HTLC)**. A weather oracle later evaluates Open-Meteo rainfall (live, historical replay, or a clearly labelled simulated demo input) and calls the farmer node to either reveal the preimage and **settle the payout** or **cancel the hold** and return escrow to the pool. M-Pesa/Daraja is not used anywhere: premiums and payouts move as testnet **RUSD** on Fiber.

> This is a hackathon prototype on CKB Testnet. RUSD and CKB here have no real monetary value, and the app is not a licensed insurance product.

---

## What is real vs demo

| Part | Status |
| --- | --- |
| Two local FNN v0.10.1 nodes (`pool` and `farmer`) | **Real**, running as native `fnn.exe` processes |
| Private one-way RUSD channels between the two nodes | **Real** Fiber channels on CKB Testnet |
| Premium payment farmer -> pool | **Real** `send_payment` keysend over the premium channel |
| Payout lock pool -> farmer | **Real** `new_invoice` hold invoice + `send_payment`; farmer node receives a held TLC |
| Drought payout | **Real** `settle_invoice` with the sha256 preimage on the farmer node |
| No-drought outcome | **Real** `cancel_invoice`; held TLC is returned to the pool |
| Open-Meteo live rainfall | **Real** observed precipitation for the ward coordinates, last 30 complete days |
| Open-Meteo historical replay | **Real** ERA5 archive data over a past 30-day window |
| Simulated drought input | **Demo** operator-entered rainfall, labelled `SIMULATED` everywhere; Fiber settlement is still real |
| Product economics | **Demo**: fixed FX `1 RUSD = KES 130`, 8% base rate x ward risk multiplier, demo risk multipliers |
| 30-day insurance window vs hold validity | **Demo acceleration**: the weather window is 30 days, but the on-node hold is valid for **7 days** (see below) |
| Accounts and data isolation | **Real local accounts**: email + password, scrypt hashes, HttpOnly session cookies, and per-user policies/ledger |
| Production auth hardening | **Demo**: no email verification, password reset, rate limiting, or hosted identity provider |
| Production oracle | **Not production-ready** (see [Trust boundary & limitations](#trust-boundary--limitations)) |

### Why the hold invoice is valid for 7 days

FNN v0.10.1 caps a held TLC's `final_expiry_delta` at 14 days, so a literal 30-day on-node hold is not possible. MavunoShield shows the product's 30-day rainfall window but creates hold invoices with:

- `expiry = 7 days` (`HOLD_INVOICE_EXPIRY_SECONDS`)
- `final_expiry_delta = 7 days` (`HOLD_FINAL_EXPIRY_DELTA_MS`)

Settle/cancel during the demo window before the hold expires. This is defined in `src/lib/fiber/workflows.ts`.

---

## Architecture

```
Browser (Next.js pages + client components)
   │  fetch /api/* (same origin, no RPC URLs exposed)
   ▼
Next.js 16 App Router server
   ├── src/lib/fiber/client.ts      typed JSON-RPC client (server only)
   │      ├──► pool   FNN RPC  http://127.0.0.1:8227  (peer 8228)
   │      └──► farmer FNN RPC  http://127.0.0.1:8237  (peer 8238)
   ├── src/lib/fiber/workflows.ts   activation, evaluation, settlement, refunds
   ├── src/lib/oracle/*             Open-Meteo forecast + archive, verdict logic
   ├── src/lib/policies.ts          SQLite persistence, events, ledger, ownership
   └── node:sqlite                  data/mavunoshield.db (WAL)
```

The app now uses real local accounts: `src/lib/auth.ts` issues hashed session tokens in HttpOnly cookies, and `src/lib/users.ts` handles signup, scrypt password hashes and the demo account. Every policy and wallet query is scoped to the signed-in user.

### Payment flows

**1. Quote + activation** (`POST /api/policies` or `activatePolicy(policyId)`):

1. Server prices the policy from the selected ward, crop and cover.
2. Farmer node sends the premium to the pool node: `send_payment` with `keysend: true` over the **farmer -> pool** private RUSD channel.
3. Farmer node creates a hold invoice for the cover amount: `new_invoice` with `payment_hash` only, `hash_algorithm: "sha256"`, RUSD UDT script, and no preimage supplied.
4. Pool node pays the hold invoice: `send_payment` with the BOLT-11 invoice over the **pool -> farmer** private RUSD channel.
5. The farmer node accepts the HTLC and holds it; invoice status becomes `Received`. Policy status becomes `LOCKED`.

The sha256 **preimage stays in the backend database** (`policy_secrets`), not on the Fiber nodes. The farmer node only knows the payment hash.

**2. Drought verdict -> payout** (`POST /api/policies/[id]/evaluate` with `mode: live | historical | simulated`):

1. Oracle computes the verdict: rainfall over 30 days `< 15 mm` is a drought.
2. For drought, the backend calls the farmer node's `settle_invoice(payment_hash, payment_preimage)`. FNN validates `sha256(preimage) == payment_hash` and claims the held HTLC; pool -> farmer RUSD settles, invoice becomes `Paid`, policy becomes `PAID_OUT`.

**3. No-drought verdict**:

1. Backend calls farmer `cancel_invoice(payment_hash)`.
2. The held TLC is removed and escrow returns to the pool; invoice becomes `Cancelled`, pool payment becomes `Failed` with `InvoiceCancelled`, policy becomes `RETURNED`. The premium is not refunded under the demo policy terms.

**4. Activation failure compensation**:

If the premium payment succeeds but the hold invoice cannot be created/funded, the workflow best-effort cancels any hold invoice and refunds the premium from pool -> farmer via a real RUSD keysend. Status ends as `REFUNDED` (or `REFUND_PENDING` / `ACTIVATION_FAILED` if compensation also fails). See `PolicyActivationError` and events in the policy timeline.

### Policy states

`QUOTED -> ACTIVATING -> LOCKED -> PAID_OUT` or `RETURNED`

Failure/edge states: `ACTIVATION_FAILED`, `REFUND_PENDING`, `REFUNDED`, `EXPIRED`.

---

## Product rules implemented

- **Phase 1 counties**: Nakuru, Kiambu, Uasin Gishu, Machakos, Meru.
- **Wards**: 4 wards per county (20 total), each with real latitude/longitude, risk multiplier, climate note and common crops. See `src/lib/wards.ts`.
- **Cover**: KES 500 - KES 2,500 (KES 100 steps; default KES 2,500).
- **Premium**: `round(coverKes x 8% x wardRiskMultiplier)` rounded to the nearest KES 5, with a KES 40 floor.
- **Trigger**: strictly under `15 mm` rainfall over a `30`-day window (`DROUGHT`); `>= 15 mm` is `NO_DROUGHT`.
- **FX**: fixed demo rate `1 RUSD = KES 130.00`, configurable via `KES_PER_RUSD`; passed from the server to the quote wizard so client preview matches server pricing.
- **Accounts**: email + password signup/login with scrypt hashes and HttpOnly session cookies; policies, wallet entries, and policy pages are isolated per user.
- **Accounting**: RUSD has 8 decimals (`1 RUSD = 100,000,000` base units). Amounts are stored as integer base-unit strings and converted with `BigInt` math (`src/lib/pricing.ts`, `src/lib/format.ts`).
- **Weather coordinates**: quotes and evaluations use the ward's lat/lon, queried from Open-Meteo (global forecasts/archive at 0.25 degree resolution, not a ward-level station).

---

## Repository layout

```
src/
  app/
    layout.tsx                    Root fonts + global CSS
    (auth)/
      layout.tsx                  Minimal auth shell; redirects signed-in users
      login/page.tsx              Email + password login
      signup/page.tsx             Self-serve account creation
    (app)/
      layout.tsx                  Auth guard + signed-in app shell
      page.tsx                    Home dashboard (scoped to signed-in farmer)
      quote/page.tsx              Three-step cover wizard
      policies/page.tsx           Policy list + status filters
      policies/[id]/page.tsx      Friendly cover detail + activity timeline
      rain/page.tsx               Live / demo rainfall check and payout
      wallet/page.tsx             Per-user payout balance + activity
      account/page.tsx            Profile and sign out
      oracle/page.tsx             Redirect to /rain for old links
      api/                        auth, health, fiber/status, weather, policies, wallet
    globals.css                   Tailwind v4 theme + visual primitives
  components/                     App shell, nav, auth form, quote wizard, rain check, UI
  lib/
    auth.ts, users.ts             Sessions, signup, password hashing, demo account
    pricing.ts, wards.ts, format.ts, crypto.ts, validation.ts
    db.ts, policies.ts, types.ts, errors.ts, status-meta.ts
    oracle/open-meteo.ts, oracle/verdict.ts
    fiber/client.ts, fiber/status.ts, fiber/workflows.ts
scripts/
  start-fnn.ps1, stop-fnn.ps1     Start/stop the two local FNN nodes
  fiber-bootstrap.ts              Peer connect + open/accept RUSD channels, top-up
  fiber-status.ts                 CLI status for nodes/channels/liquidity
  fund-rusd.ts                    Claim testnet RUSD from the public Stable++ faucet
  seed.ts                         Seed a demo draft for the demo account
  demo-reset.ts                   Cancel open holds, then clear policy data (keeps users)
  oracle-tick.ts                  CLI oracle evaluation of LOCKED policies
tests/core.test.ts                Pricing, verdict, wards, crypto, validation tests
infra/fnn/
  bin/fnn.exe, fnn-cli.exe, ckb-cli.exe
  nodes/pool/, nodes/farmer/      Node configs, CKB wallets, Fiber stores, logs
data/mavunoshield.db              App SQLite database (created at runtime)
```

`infra/fnn/bin`, node data and the temporary faucet key are local-only and ignored via `.gitignore`. Do not commit node keystores or `.stablepp-faucet-key`.

---

## Prerequisites

- **Node.js 24** (the app uses the built-in `node:sqlite` `DatabaseSync` API; no native SQLite dependency).
- **npm** (repo uses npm scripts; no pnpm/yarn).
- **FNN v0.10.1** (`fnn.exe`, `fnn-cli.exe`) and `ckb-cli.exe` for this workspace. The provisioned copies live in `infra/fnn/bin/` and require Windows PowerShell for the start/stop scripts.
- Internet access for Open-Meteo and CKB Testnet RPC.
- Two provisioned local FNN nodes:
  - Pool: RPC `127.0.0.1:8227`, P2P `127.0.0.1:8228`
  - Farmer: RPC `127.0.0.1:8237`, P2P `127.0.0.1:8238`

The two nodes each need CKB testnet capacity (102 CKB was funded in development) and RUSD UDT for channel funding. In development each node held 20 RUSD from the Stable++ faucet. Node directories already contain their generated keys and CKB wallets; if you are setting up on a new machine, provision the two node configs/keys under `infra/fnn/nodes/{pool,farmer}` and fund their CKB addresses before running the bootstrap.

---

## Quick start

```powershell
# 1. Install dependencies (Node 24)
npm install

# 2. Optional: copy local env defaults
Copy-Item .env.example .env.local

# 3. Start both local FNN v0.10.1 nodes (idempotent)
npm run fiber:start

# 4. Check nodes, channels, and liquidity
npm run fiber:status

# 5. On a fresh setup / after funding wallets, open the RUSD channels
npm run fiber:bootstrap

# 6. Start the app
npm run dev
# open http://localhost:3000
# sign up, or use demo@mavunoshield.local / mavuno2026
```

The first request bootstraps the `users`/`sessions` tables and claims any pre-auth demo policies into the demo account. Existing data is preserved. There is no M-Pesa or phone-number login.

If the nodes have not been bootstrapped yet, claim RUSD to the **CKB addresses** first (each wallet needs RUSD on-chain to fund its outgoing channel):

```powershell
npx tsx scripts/fund-rusd.ts <node-ckb-address> 20
npm run fiber:bootstrap
```

Development node identities (testnet only):

| Node | Fiber pubkey | CKB testnet address |
| --- | --- | --- |
| Pool | `0283d87209b7eda0af4ed1df94e36aec54a6163755d7ce061dbfcefdf595f5491e` | `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq2pl6pn50d2ak36jal7hturfla23j9e4aq4w75fp` |
| Farmer | `03c96fa2f8970e1faed7b6831d3064fdf358d6ad58f3064962294bea47ac835e9d` | `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqdw2pmj87yzhk0elhaz4rku0m6d877lq9sgksahm` |

`scripts/fund-rusd.ts` signs the same claim transaction as the public Stable++ testnet faucet using a local faucet key at `infra/fnn/nodes/.stablepp-faucet-key` (or `STABLEPP_FAUCET_PRIVATE_KEY`). It is a testnet bootstrapping helper only; never use it with real assets, and use the faucet sparingly.

### How `fiber:bootstrap` opens channels

- Connects pool <-> farmer peers if they are not already connected.
- Opens channels **sequentially**, waiting for each new channel to reach `ChannelReady` before opening the next.
- Uses `open_channel` with `public: false`, `one_way: true`, RUSD script and explicit funding amount.
- The receiving node accepts with `accept_channel({ temporary_channel_id, funding_amount: "0x0" })`. FNN v0.10.1 does not auto-accept these one-way UDT channels, and the incoming request is not listed on the acceptor before acceptance, so the bootstrap calls `accept_channel` directly using the `temporary_channel_id` returned by `open_channel`.
- Default targets: **5 RUSD premium channel balance** (farmer -> pool) and **19.5 RUSD payout channel balance** (pool -> farmer), enough for one full KES 2,500 payout. Targets are measured against funded channel balance so re-running bootstrap while a hold is active does not mistake locked escrow for missing capacity; with no holds outstanding, channel balance equals spendable capacity.
- Channel reserve: 0.001 RUSD is kept on the funder side of a channel (observed on opened channels), so the script adds a 0.001 RUSD buffer when funding a shortfall.

### Liquidity for multiple / repeated demo policies

Current channel roles are private and directional: premiums move farmer -> pool; payouts move pool -> farmer. Funds cannot be automatically rebalanced between those channels.

- One full KES 2,500 cover needs `2500 / 130 = 19.23076924 RUSD` of pool payout liquidity.
- Initial bootstrap gives ~19.5 RUSD payout liquidity: one full cover at a time.
- Default premium capacity ~5 RUSD covers roughly three typical premiums (KES 150-200 each at KES 130/RUSD).
- `npm run fiber:status`, the UI and activation checks count **available outbound liquidity**, i.e. pool local balance minus TLCs already held in open payout invoices. A locked hold therefore reduces the pool's capacity for a new payout even though its total channel balance is unchanged until settlement.

To run **two full KES 2,500 policies concurrently** (e.g. one no-drought and one drought), top up pool payout capacity to 39 RUSD spendable while no hold is active (so the 39 RUSD channel-balance target is fully spendable):

```powershell
# Claim an extra 20 RUSD to the pool CKB address, wait for testnet confirmation
npx tsx scripts/fund-rusd.ts ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq2pl6pn50d2ak36jal7hturfla23j9e4aq4w75fp 20

# Open an additional pool -> farmer payout channel to reach 39 RUSD spendable
npm run fiber:bootstrap -- --top-up

# Verify
npm run fiber:status
```

Top-up options: `--premium-target <RUSD>`, `--payout-target <RUSD>`, or env `PREMIUM_TARGET_RUSD` / `PAYOUT_TARGET_RUSD`. If a hold is already active, settle or cancel it before topping up; otherwise the locked TLC continues to reduce spendable liquidity below the target even after the channel balance target is met (the script prints the held amount when this happens).

Note: a settled payout moves RUSD into the farmer's payout channel balance. `npm run demo:reset` clears the app database and releases open holds, but it **does not reset Fiber wallets, channels or already-settled payouts**. To repeat a full-payout demo, use smaller covers or fund/top up more testnet RUSD.

---

## Environment variables

Copy `.env.example` to `.env.local` if you want overrides.

| Variable | Default | Purpose |
| --- | --- | --- |
| `POOL_FIBER_RPC_URL` | `http://127.0.0.1:8227` | Pool FNN JSON-RPC URL (server side only) |
| `FARMER_FIBER_RPC_URL` | `http://127.0.0.1:8237` | Farmer FNN JSON-RPC URL (server side only) |
| `FIBER_SECRET_KEY_PASSWORD` | `mavunoshield-local-fnn-2026` in `start-fnn.ps1` | Password that unlocks both local FNN keystores |
| `MAVUNOSHIELD_DB_PATH` | `data/mavunoshield.db` | SQLite database file path |
| `MAVUNOSHIELD_COOKIE_SECURE` | unset (`false`) | Set to `true` to mark the session cookie `Secure` when serving over HTTPS |
| `KES_PER_RUSD` | `130` | Fixed demo FX rate used by quotes and settlement conversion |
| `PREMIUM_TARGET_RUSD` | bootstrap CLI default | Optional override for bootstrap premium capacity target |
| `PAYOUT_TARGET_RUSD` | bootstrap CLI default | Optional override for bootstrap payout liquidity target |
| `STABLEPP_FAUCET_PRIVATE_KEY` | key file | Optional override for the testnet faucet claim helper |

Never expose FNN RPC ports to the browser or the public internet. The app only talks to FNN from server-side code.

---

## CLI scripts

| Command | What it does |
| --- | --- |
| `npm run fiber:start` | Starts pool then farmer `fnn.exe` if their RPC is not already answering; writes PID files and logs under `infra/fnn/nodes/<role>/`. |
| `npm run fiber:stop` | Stops local MavunoShield FNN processes recorded in PID files; preserves node data/channels. |
| `npm run fiber:status` | Prints live nodes, channels, usable liquidity and readiness. Exits 1 if not ready for policies. Add `-- --json` for machine-readable output. |
| `npm run fiber:bootstrap` | Connects peers and opens/accepts RUSD channels until targets are met. Add `-- --top-up` for 39 RUSD payout target. |
| `npm run db:seed` | Seeds one clean `QUOTED` demo draft (Wanjiku Kamau, Nakuru Town East, Maize, KES 2,500). No funds move. Skips if the DB already has policies. |
| `npm run db:seed -- --activate` | Same, then activates it on Fiber (premium payment + hold lock). |
| `npm run demo:reset` | Cancels outstanding hold invoices on the farmer node, then clears policies/events/ledger/secrets from SQLite. Refuses to clear if cancellation fails, unless `-- --force` is passed. |
| `npm run oracle:tick` | Evaluates every `LOCKED` policy using **live** Open-Meteo rainfall and settles/cancels on Fiber. |
| `npm run oracle:tick -- --mode historical --end-date 2023-02-28` | Replays the 30-day ERA5 archive window ending on that date (default end date is 5 days ago, Nairobi). |
| `npm run oracle:tick -- --mode simulated --rainfall-mm 8.4` | Labels the verdict simulated for a demo and executes real Fiber settlement/cancellation. `--policy <ID>` limits to one policy. |
| `npx tsx scripts/fund-rusd.ts <address> [amountRusd]` | Bootstraps testnet RUSD from the public Stable++ faucet (default 20 RUSD). |
| `npm run lint` | TypeScript check (`tsc --noEmit`). |
| `npm test` | Unit tests via `tsx --test tests/*.test.ts`. |
| `npm run build` / `npm start` | Production build / serve. |

---

## Demo walkthrough

1. **Start Fiber and verify readiness**
   ```powershell
   npm run fiber:start
   npm run fiber:status
   ```
   Expect both nodes online, private payout and premium channels `READY`, and `Ready for policies: YES`.

2. **Clean app state (optional)**
   ```powershell
   npm run demo:reset
   npm run db:seed
   ```
   Or skip the seed and create a quote through the UI.

3. **Sign in or create an account**:
   - Open `/signup` to create a local account (full name, email, optional phone, password of 8+ characters), or open `/login` and use the demo account (`demo@mavunoshield.local` / `mavuno2026`, also available via the "Use demo account" button).
   - Each account sees only its own policies and wallet. Sign out from `/account`.

4. **Get a quote** at `/quote`:
   - Choose county + ward (e.g. Nakuru -> Nakuru Town East), crop, cover amount. The farmer name and phone come from the signed-in account.
   - The live Open-Meteo rainfall preview loads for the ward coordinates; premium previews update dynamically using the server FX rate. The max cover is capped by the pool's available payout liquidity.
   - Clicking activate calls `POST /api/policies`, which prices server-side, pays the premium farmer -> pool via keysend, creates the sha256 hold invoice on the farmer node, and funds it from the pool node. The overlay reports the activation steps and opens the policy page.
   - `/policies/[id]` shows the cover details and a plain-language activity timeline.

5. **Check rainfall** at `/rain` (or via `npm run oracle:tick`):
   - Select the `LOCKED` policy and a mode:
     - **Live Open-Meteo**: sums observed rainfall for the last 30 complete days; verdict computed from data. Development check for Nakuru Town East returned `61.8 mm` -> `NO_DROUGHT`.
     - **Historical replay** (CLI): ERA5 archive for a chosen 30-day window. Development check for Nakuru Town East ending `2023-02-28` returned `0.4 mm` -> `DROUGHT`.
     - **Demo amount**: operator-entered mm figure, clearly labelled as demo input; settlement remains real on Fiber.
   - **Drought** -> farmer node `settle_invoice` with the stored preimage -> held TLC settles -> policy `PAID_OUT`, RUSD appears in the farmer payout channel and `/wallet`.
   - **No drought** -> farmer node `cancel_invoice` -> escrow returns to pool -> policy `RETURNED`.
   - The result shows the verdict source, rainfall amount vs threshold, and whether the payout was sent or the cover ended.

6. **Review** `/policies`, `/policies/[id]`, `/wallet`, `/account`, and `npm run fiber:status` to confirm channel balances and ledger entries.

### Suggested two-policy demo

With `--top-up` completed (39 RUSD payout liquidity):

| Policy | Ward | Mode | Expected result |
| --- | --- | --- | --- |
| Policy A | Nakuru Town East (or any ward with live rainfall >= 15 mm) | Live Open-Meteo | `RETURNED` - hold cancelled, escrow back to pool |
| Policy B | Nakuru Town East | Historical replay ending `2023-02-28` (0.4 mm) or Simulated `8.4 mm` | `PAID_OUT` - real hold settlement to farmer wallet |

Always check the live preview/weather panel before relying on a specific live or historical value; Open-Meteo values can change as new observations arrive. Historical presets like `2023-02-28` were verified for Nakuru Town East only.

---

## API routes

All routes run on the Node.js runtime and return `Cache-Control: no-store`. Every route except `/api/health` and the `/api/auth/*` endpoints requires a signed-in session (`mavuno_session` cookie); unauthenticated calls return `401`.

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Liveness check. |
| `POST` | `/api/auth/signup` | Create a local account (`{ name, email, phone?, password }`), start a 30-day session and set the HttpOnly cookie. |
| `POST` | `/api/auth/login` | Sign in with email + password and start a session. |
| `POST` | `/api/auth/logout` | End the current session and clear the cookie. |
| `GET` | `/api/fiber/status` | Aggregated node/channel/liquidity status from both FNN nodes. Never throws for an offline node; returns offline summaries/notes. |
| `GET` | `/api/weather?county=...&ward=...&mode=live\|historical&days=30&endDate=YYYY-MM-DD` | Open-Meteo rainfall preview/evaluation data for a supported ward (or `latitude`/`longitude`). Historical end dates are limited to archive-safe past dates (at least 5 days before Nairobi today); future dates rejected. |
| `GET` | `/api/policies?status=...&limit=...` | List the signed-in user's policies, newest first. |
| `POST` | `/api/policies` | Validate quote request, create a policy owned by the signed-in user, and activate it on Fiber (premium + hold lock). Returns `201` with the `LOCKED` policy, or an error with `policyId`/`policy`/`refunded`. The farmer name and phone come from the account, not the request body. |
| `GET` | `/api/policies/[id]` | Policy details with events and ledger, if owned by the signed-in user. |
| `POST` | `/api/policies/[id]/evaluate` | Evaluate an owned `LOCKED` policy (`{ mode, simulatedRainfallMm?, endDate? }`) and settle/cancel the hold. Idempotent reconciliation if node state already finalized. |
| `GET` | `/api/wallet` | RUSD ledger entries for the signed-in user's wallet page. |

Validation uses Zod schemas in `src/lib/validation.ts`; request bodies are re-priced server-side and client-supplied premiums are never trusted. Page routes live under `(app)` (guarded by `requireUser()`) and `(auth)` (login/signup, redirecting signed-in users to `/`).

---

## Data model (SQLite)

- `users` - local accounts: name, unique email, optional phone, scrypt password hash (16-byte random salt, 64-byte key), timestamps. The seeded demo account (`usr_demo`) is created on first use.
- `sessions` - SHA-256 hashes of random 32-byte session tokens with `user_id` and 30-day expiry. Raw tokens exist only in the HttpOnly `mavuno_session` cookie. Adding `user_id` to older databases and adopting pre-auth policies into the demo account happens automatically on first open.
- `policies` - owning `user_id`, farmer, ward/lat/lon, cover/premium KES and RUSD base units, FX rate, threshold/window, status, verdict mode/rainfall/note, premium/hold/payout hashes, timestamps.
- `policy_secrets` - the 32-byte hex sha256 **preimage** and payment hash per policy, plus the hold invoice address. Never returned by API routes or rendered.
- `policy_events` - append-only timeline (quote created, activation started, premium sent/paid, hold invoice created, lock submitted, payout locked, verdict requested, preimage revealed, payout settled, hold cancelled, failures/refunds).
- `ledger_entries` - RUSD movement trail: `premium_payment`, `payout`, `premium_refund`. Hold locks and cancellations are recorded as policy events (HTLC state changes do not move the final ledger balance until settlement).

The DB uses WAL mode, foreign keys, and `BEGIN IMMEDIATE` transactions for multi-statement writes. Per-policy async workflows are serialized with a process-local lock. `npm run demo:reset` clears policies, events, secrets and ledger entries but keeps `users` and active sessions.

---

## Verified testnet artefacts (development)

These were executed against CKB Testnet during development and are recorded for evidence:

- RUSD faucet claims: pool tx `0x175e39bd7bbeb15bab03ef1454b340e1c07831faf9a344e4ef0091b0cb37a431`, farmer tx `0x6a1b866018638b62142c5d03f606735f8f28b250577e8fce46a69b240fb47ce5` (20 RUSD each), plus a later pool top-up claim `0x4e795a07503c2832fde53fefdc7e7a63da7eeb6026fc540439a28704c64ff31a`.
- Payout escrow channel (pool -> farmer, RUSD): channel id `0x789aca1d15c4a6e21b0959372869ce555711460f12284499466920f6c66c2ce6`, funded `19.5 RUSD`.
- Premium channel (farmer -> pool, RUSD): channel id `0x471ff9d68627d9badd324efb9c6f29c283551d11fff352fa235360ff1c32e1a5`, funded `2 RUSD`.
- Real keysend premium farmer -> pool: payment hash `0xb33fcd22ec496561e234fb798a7be2f3004d35e464d15fac7a8e130ed6e6c4bc`, status `Success`.
- Real hold-invoice payout: `new_invoice` -> pool `send_payment` -> invoice `Received` -> `settle_invoice` with preimage -> invoice `Paid`, pool payment `Success`, fee `0x0`; payment hash `0xccc70e3f1473fe2706abaf06920ca0b48d91785ad071f4dd192c516417c71f1e`.
- Real hold-invoice cancellation: invoice `Received` -> `cancel_invoice` -> invoice `Cancelled`, pool payment `Failed` with `InvoiceCancelled`, channel TLC balances restored to `0x0`; payment hash `0xcc57d63b5de1d9188bac81bb8be1e709fdcd6b8b4a6eaf39d37f650beb7c656f`.
- Open-Meteo checks at Nakuru Town East (`-0.3031, 36.08`): live 30 complete days `61.8 mm`; archive `2023-01-30..2023-02-28` `0.4 mm`.

Payment hashes are Fiber off-chain payments; they are not CKB on-chain transaction hashes.

---

## Testing and checks

```powershell
npm run lint     # TypeScript, no emit
npm test         # unit tests: pricing, FX/base-unit math, verdict thresholds/modes, wards, crypto, validation, formatting
npm run build    # Next.js 16 production build
```

`tests/core.test.ts` does not need Fiber or network access. End-to-end settlement checks require both local FNN nodes running with ready channels.

---

## Trust boundary & limitations

MavunoShield demonstrates real Fiber payment and hold-invoice mechanics, but it is **not trustless**:

- **Custodial demo setup**: one backend process controls both FNN nodes (pool and farmer) over local RPC and holds the node keystore password and hold-invoice preimage. In production, the farmer should control their own node/wallet, and the pool its own; the oracle should only be able to trigger settlement when conditions are verifiably met.
- **Centralized oracle**: rainfall data comes from Open-Meteo and the backend decides the verdict and submits the preimage or cancellation. It is an operator-run oracle, not a decentralized/attested oracle network. Simulated mode is intentionally an operator override for demos and is labelled as such.
- **Testnet only**: KES <-> RUSD uses a fixed demo FX rate; RUSD is a CKB Testnet asset with no real-world value. There is no M-Pesa integration.
- **Accelerated hold validity**: FNN v0.10.1 limits held TLC expiry to 14 days; MavunoShield uses a 7-day hold while displaying a 30-day product rainfall window. On expiry, the hold cannot be settled and the policy is reconciled as `EXPIRED`.
- **Local demo accounts, not production auth**: email + password accounts with scrypt hashes and HttpOnly session cookies isolate policies and wallets for local testing, but there is no KYC, email verification, password reset, rate limiting, operator role or CSRF hardening, and the demo credentials are printed on the login page. Do not expose it publicly as-is. Local RPC ports bind to `127.0.0.1`.
- **Ward risk & pricing are demo assumptions**: risk multipliers and 8% base rate are illustrative, not actuarially priced. Weather at 0.25 degree grid resolution is not a farm-level measurement.
- **SQLite single-writer**: sufficient for a local single-process demo; not a horizontally scaled deployment. Per-policy workflow locking is process-local.
- **No automatic rebalancing**: directional channels must be re-funded/top-up as described above; settled payouts stay in the farmer's payout channel and are real testnet state.
- **Regulatory**: parametric insurance and payout of funds to farmers are regulated activities in Kenya. This prototype is for demonstration only and is not an insurance policy or financial service.

### Path to production

Separate farmer/pool nodes and keys; design a trust-minimized or multi-oracle weather attestation with dispute handling; use longer-lived or renewable escrow mechanisms when FNN supports them; harden auth for production (email verification, password reset, roles, rate limiting, HTTPS-only cookies); add audit logs, monitoring, idempotency keys and a proper database; perform actuarial pricing and regulatory compliance; integrate local-currency payout rails if needed.
