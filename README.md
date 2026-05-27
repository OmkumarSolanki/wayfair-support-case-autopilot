# Support Case Autopilot

Track 3 (Customer Service & FinOps) entry for the **Wayfair × Subconscious** hackathon. An AI agent that triages Wayfair customer-support tickets end-to-end: classifies the issue, pulls the order / policy / payment records via tools, reasons over the data, and emits a policy-backed decision plus a customer reply and an internal note for the next rep.

Built on **Subconscious** (TIM-Qwen3.6-27b) with the **Vercel AI SDK** `ToolLoopAgent`, on top of the [hack-webapp-starter](https://github.com/subconscious-systems/hack-webapp-starter).

**Sponsors:** Wayfair · Subconscious · Baseten · Cloudflare

---

## What it does

Paste a Wayfair support ticket (must reference an order ID like `WF-#####`). The agent:

1. **Classifies** the issue: `delivery_delay`, `refund_request`, or `damaged_item`.
2. **Calls three tools** in order: `get_order` → `get_policy` → `get_payment`.
3. **Reasons** over the returned policy rules + order facts + payment facts.
4. **Decides** one action: `reschedule_with_credit`, `full_refund`, `store_credit`, or `escalate`.
5. **Outputs** a single fenced ```json block matching a strict contract — rendered in the UI as 7 cards (Issue Type, Order Summary, Policy Match, Decision, Customer Reply, Internal Note, Trace).

The decision is not hardcoded in TypeScript. The model reads the policy text and the data, and chooses the action that fits.

---

## Quick start

**1. Get a Subconscious API key**

Sign up at [subconscious.dev/platform](https://www.subconscious.dev/platform) and copy your key (`sky_...`).

**2. Install + configure**

```bash
pnpm install
cp .env.example .env.local
# Set SUBCONSCIOUS_API_KEY in .env.local
```

**3. Run**

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). Make sure the toggle is in **Agent** mode.

---

## Try the demo

Two pre-loaded sample tickets are wired into the UI.

### Ticket A — `WF-48291` (approval / reschedule)

> Re: Order #WF-48291 — My sofa still hasn't arrived. The delivery date has been pushed twice now and I'm getting frustrated. I'd like a refund or to reschedule.

**Expected outcome:** `reschedule_with_credit`. The agent reads the delivery-delay policy, sees the order is 11 days late and rescheduled twice for a Wayfair Plus member, and approves a $79 delivery-fee credit plus a $124.90 (10%) goodwill credit. Decision card renders green.

### Ticket B — `WF-31002` (escalation — the edge case)

> Re: Order #WF-31002 — I'd like to return the accent chair. It just doesn't match my living room. Please refund me.

**Expected outcome:** `escalate`, `escalate: true`. The order was delivered 51 days ago, outside the 30-day return window. Policy says change-of-mind returns outside the window must not be auto-approved. The agent refuses to invent a refund and escalates. Decision card renders amber.

Both outcomes are deterministic with the seeded mock data.

---

## How it's built

| Concern | File |
|---|---|
| Agent prompt + JSON output contract | `lib/agents/index.ts` |
| Three support tools (`get_order`, `get_policy`, `get_payment`) | `lib/tools/index.ts` |
| Mock data (orders, policies, payments) | `lib/mock-data/` |
| Streaming API route | `app/api/chat/route.ts` |
| Triage UI — 7-card results view | `components/chat-app.tsx` |
| Subconscious model provider | `lib/subconscious.ts` |

### Agent loop

`researchAgent` in `lib/agents/index.ts` is a Vercel AI SDK `ToolLoopAgent` with `stepCountIs(30)` and a system prompt that locks the model into a 5-step procedure (classify → extract orderId → call 3 tools → reason → emit fenced JSON).

### Output contract

The agent's final message is a single fenced ```json block:

```json
{
  "issueType": "delivery_delay | refund_request | damaged_item",
  "orderSummary": { "orderId", "item", "deliveryStatus", "originalDeliveryDate", "revisedDeliveryDate", "daysLate" },
  "policyMatch":  { "title", "appliedRules": ["..."] },
  "decision":     { "action": "reschedule_with_credit | full_refund | store_credit | escalate", "summary", "escalate": false },
  "customerReply": "...",
  "internalNote":  "...",
  "trace": ["Classified ticket as ...", "get_order(...): ...", "..."]
}
```

The UI parses the last fenced block in the assistant's reply (resilient to small-model prose leakage) and renders the seven cards.

---

## Environment

| Variable | Required |
|---|---|
| `SUBCONSCIOUS_API_KEY` | Yes — [get one here](https://www.subconscious.dev/platform) |

---

## Deploy

```bash
pnpm build && pnpm start
```

Works on Vercel, Cloudflare, or any Node host. Set `SUBCONSCIOUS_API_KEY` on the host.

---

## Credits

- **Starter:** [hack-webapp-starter](https://github.com/subconscious-systems/hack-webapp-starter)
- **Agent runtime:** [Subconscious](https://www.subconscious.dev) (TIM-Qwen3.6-27b)
- **SDK:** [Vercel AI SDK](https://ai-sdk.dev/docs/agents/overview)

---

## Links

- [Subconscious Platform](https://www.subconscious.dev/platform) — API keys
- [Subconscious Docs](https://docs.subconscious.dev)
- [Vercel AI SDK — Agents](https://ai-sdk.dev/docs/agents/overview)
