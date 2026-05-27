"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useMemo, useRef, useState } from "react";

type Mode = "chat" | "agent";

/* ------------------------------------------------------------------ */
/* Triage payload (the agent's JSON output contract)                  */
/* ------------------------------------------------------------------ */

type TriagePayload = {
  issueType: string;
  orderSummary: {
    orderId?: string;
    item?: string;
    deliveryStatus?: string;
    originalDeliveryDate?: string | null;
    revisedDeliveryDate?: string | null;
    daysLate?: number;
  };
  policyMatch: {
    title?: string;
    appliedRules?: string[];
  };
  decision: {
    action: string;
    summary?: string;
    escalate?: boolean;
  };
  customerReply: string;
  internalNote: string;
  trace: string[];
};

function isTriagePayload(value: unknown): value is TriagePayload {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.issueType === "string" &&
    typeof v.orderSummary === "object" &&
    typeof v.policyMatch === "object" &&
    typeof v.decision === "object" &&
    typeof (v.decision as Record<string, unknown>).action === "string" &&
    typeof v.customerReply === "string" &&
    typeof v.internalNote === "string" &&
    Array.isArray(v.trace)
  );
}

/**
 * Pull the LAST fenced ```json block out of a string and JSON.parse it.
 * The agent is instructed to emit ONLY a fenced block, but small models
 * sometimes leak prose — taking the last block is the most resilient.
 */
function parseTriagePayload(text: string): TriagePayload | null {
  if (!text) return null;
  const fenceRe = /```json\s*([\s\S]*?)\s*```/gi;
  const matches: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(text)) !== null) {
    matches.push(m[1]);
  }
  // Fallback: a bare {...} block if no fence
  let candidate = matches.length > 0 ? matches[matches.length - 1] : null;
  if (!candidate) {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start !== -1 && end > start) {
      candidate = text.slice(start, end + 1);
    }
  }
  if (!candidate) return null;
  try {
    const parsed = JSON.parse(candidate);
    return isTriagePayload(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function getMessageText(message: UIMessage): string {
  return message.parts
    .filter((p): p is Extract<UIMessage["parts"][number], { type: "text" }> =>
      p.type === "text",
    )
    .map((p) => p.text)
    .join("\n");
}

/* ------------------------------------------------------------------ */
/* File helpers                                                        */
/* ------------------------------------------------------------------ */

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/* ------------------------------------------------------------------ */
/* Generic message-part renderer (tool breadcrumbs, images, text)     */
/* ------------------------------------------------------------------ */

function MessagePart({
  part,
  messageId,
  index,
}: {
  part: UIMessage["parts"][number];
  messageId: string;
  index: number;
}) {
  if (part.type === "text") {
    return (
      <p className="whitespace-pre-wrap text-sm leading-relaxed">{part.text}</p>
    );
  }

  if (part.type === "file" && part.mediaType?.startsWith("image/")) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={part.url}
        alt={part.filename ?? "Uploaded image"}
        className="mt-2 max-h-48 rounded-lg border border-zinc-800 object-contain"
      />
    );
  }

  if (part.type.startsWith("tool-")) {
    const label = part.type.replace("tool-", "");
    const state = "state" in part ? part.state : "unknown";
    return (
      <div
        key={`${messageId}-tool-${index}`}
        className="mt-2 rounded-lg border border-[#FF5C28]/30 bg-[rgb(255_92_40/0.12)] px-3 py-2 text-xs"
      >
        <div className="font-medium text-[#FF5C28]">Tool: {label}</div>
        <div className="mt-1 text-zinc-400">
          {state === "input-available" && "Calling…"}
          {state === "output-available" && "Done"}
          {state === "output-error" && "Error"}
        </div>
      </div>
    );
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* Triage cards                                                        */
/* ------------------------------------------------------------------ */

function Card({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-xl border border-zinc-200 bg-white p-4 shadow-sm ${className}`}
    >
      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
        {label}
      </div>
      {children}
    </section>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          /* clipboard blocked — silent */
        }
      }}
      className="rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:border-zinc-400 hover:text-zinc-900"
    >
      {copied ? "Copied!" : "Copy"}
    </button>
  );
}

function IssueTypeBadge({ issueType }: { issueType: string }) {
  const label = issueType.replace(/_/g, " ");
  return (
    <span className="inline-flex items-center rounded-full bg-zinc-900 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-white">
      {label}
    </span>
  );
}

function DecisionCard({ decision }: { decision: TriagePayload["decision"] }) {
  const isEscalate = decision.escalate === true || decision.action === "escalate";
  const wrap = isEscalate
    ? "border-amber-400 bg-amber-50"
    : "border-emerald-400 bg-emerald-50";
  const accent = isEscalate ? "text-amber-700" : "text-emerald-700";
  const pill = isEscalate
    ? "bg-amber-600 text-white"
    : "bg-emerald-600 text-white";

  return (
    <section
      className={`rounded-xl border-2 p-4 shadow-sm ${wrap}`}
      aria-live="polite"
    >
      <div className={`mb-2 text-[11px] font-semibold uppercase tracking-wider ${accent}`}>
        Decision
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide ${pill}`}
        >
          {decision.action.replace(/_/g, " ")}
        </span>
      </div>
      {decision.summary && (
        <p className="mt-3 text-sm leading-relaxed text-zinc-800">
          {decision.summary}
        </p>
      )}
    </section>
  );
}

function OrderSummaryCard({
  summary,
}: {
  summary: TriagePayload["orderSummary"];
}) {
  const rows: Array<[string, string | number | null | undefined]> = [
    ["Order", summary.orderId],
    ["Item", summary.item],
    ["Status", summary.deliveryStatus],
    ["Original delivery", summary.originalDeliveryDate],
    ["Revised delivery", summary.revisedDeliveryDate ?? "—"],
    ["Days late", summary.daysLate],
  ];
  return (
    <Card label="Order Summary">
      <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-col">
            <dt className="text-[11px] uppercase tracking-wide text-zinc-500">
              {k}
            </dt>
            <dd className="text-zinc-900">{v == null || v === "" ? "—" : String(v)}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function PolicyCard({ policy }: { policy: TriagePayload["policyMatch"] }) {
  const rules = policy.appliedRules ?? [];
  return (
    <Card label="Policy Match">
      {policy.title && (
        <h3 className="mb-2 text-sm font-semibold text-zinc-900">{policy.title}</h3>
      )}
      {rules.length === 0 ? (
        <p className="text-sm text-zinc-500">No matching rules applied.</p>
      ) : (
        <ul className="list-disc space-y-1 pl-5 text-sm text-zinc-800">
          {rules.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function CustomerReplyCard({ reply }: { reply: string }) {
  return (
    <Card label="Customer Reply">
      <div className="rounded-lg bg-zinc-50 p-3 ring-1 ring-zinc-200">
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-900">
          {reply}
        </p>
      </div>
      <div className="mt-2 flex justify-end">
        <CopyButton text={reply} />
      </div>
    </Card>
  );
}

function InternalNoteCard({ note }: { note: string }) {
  return (
    <Card label="Internal Note">
      <p className="whitespace-pre-wrap text-sm italic leading-relaxed text-zinc-700">
        {note}
      </p>
    </Card>
  );
}

function TraceCard({ trace }: { trace: string[] }) {
  return (
    <Card label="Trace">
      <ol className="space-y-1.5 text-sm text-zinc-800">
        {trace.map((line, i) => (
          <li key={i} className="flex gap-3">
            <span className="mt-0.5 inline-flex h-5 w-5 flex-none items-center justify-center rounded-full bg-zinc-900 text-[11px] font-semibold text-white">
              {i + 1}
            </span>
            <span className="font-mono text-[13px] leading-relaxed">{line}</span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function TriageResult({ payload }: { payload: TriagePayload }) {
  return (
    <div className="space-y-3">
      <Card label="Issue Type">
        <IssueTypeBadge issueType={payload.issueType} />
      </Card>
      <OrderSummaryCard summary={payload.orderSummary} />
      <PolicyCard policy={payload.policyMatch} />
      <DecisionCard decision={payload.decision} />
      <CustomerReplyCard reply={payload.customerReply} />
      <InternalNoteCard note={payload.internalNote} />
      <TraceCard trace={payload.trace} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Assistant message — tries triage cards first, falls back to text   */
/* ------------------------------------------------------------------ */

function AssistantMessage({ message }: { message: UIMessage }) {
  const text = getMessageText(message);
  const payload = parseTriagePayload(text);

  // Tool-call breadcrumbs are kept visible regardless of mode so the demo
  // viewer sees get_order → get_policy → get_payment before cards land.
  const toolParts = message.parts
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.type.startsWith("tool-"));

  if (payload) {
    return (
      <div className="w-full max-w-[95%] space-y-3">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-zinc-100">
          <div className="mb-1 text-xs font-medium uppercase tracking-wide text-[#FF5C28]">
            assistant
          </div>
          {toolParts.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {toolParts.map(({ p, i }) => (
                <MessagePart
                  key={`${message.id}-${i}`}
                  part={p}
                  messageId={message.id}
                  index={i}
                />
              ))}
            </div>
          ) : (
            <p className="text-xs text-zinc-400">
              Triage complete — see the decision below.
            </p>
          )}
        </div>
        <TriageResult payload={payload} />
      </div>
    );
  }

  // Fallback — no parseable triage JSON. Render the standard assistant bubble.
  return (
    <div className="max-w-[85%] rounded-2xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-zinc-100">
      <div className="mb-1 text-xs font-medium uppercase tracking-wide text-[#FF5C28]">
        assistant
      </div>
      {message.parts.map((part, index) => (
        <MessagePart
          key={`${message.id}-${index}`}
          part={part}
          messageId={message.id}
          index={index}
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main chat app                                                       */
/* ------------------------------------------------------------------ */

const SAMPLE_TICKETS = {
  approval:
    "Re: Order #WF-48291 — My sofa still hasn't arrived. The delivery date has been pushed twice now and I'm getting frustrated. I'd like a refund or to reschedule.",
  escalate:
    "Re: Order #WF-31002 — I'd like to return the accent chair. It just doesn't match my living room. Please refund me.",
};

export function ChatApp() {
  const [mode, setMode] = useState<Mode>("agent");
  const [input, setInput] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        body: { mode },
      }),
    [mode],
  );

  const { messages, sendMessage, status, error, stop } = useChat({ transport });

  const isBusy = status === "streaming" || status === "submitted";

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const text = input.trim();
    if (!text && !imageFile) return;

    const parts: Array<
      | { type: "text"; text: string }
      | { type: "file"; mediaType: string; url: string; filename?: string }
    > = [];

    if (imageFile) {
      parts.push({
        type: "file",
        mediaType: imageFile.type || "image/png",
        url: await fileToDataUrl(imageFile),
        filename: imageFile.name,
      });
    }

    if (text) {
      parts.push({ type: "text", text });
    }

    sendMessage({ parts });
    setInput("");
    setImageFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  return (
    <div className="flex min-h-full flex-col bg-black">
      <header className="border-b border-zinc-800 bg-black">
        <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[#FF5C28]">
              Wayfair · Track 3
            </p>
            <h1 className="text-xl font-semibold tracking-tight text-white">
              Support Case Autopilot
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              Paste a support ticket — the agent pulls the order, policy, and
              payment, reasons to a decision, and drafts the reply.
            </p>
          </div>

          <div className="flex rounded-full border border-zinc-800 bg-zinc-950 p-1">
            <button
              type="button"
              onClick={() => setMode("chat")}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
                mode === "chat"
                  ? "bg-[#FF5C28] text-black"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => setMode("agent")}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
                mode === "agent"
                  ? "bg-[#FF5C28] text-black"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              Agent
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-6">
        <div className="mb-4 rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-sm text-zinc-400">
          {mode === "agent" ? (
            <div className="space-y-2">
              <p>
                <span className="font-medium text-[#FF5C28]">Agent mode</span> —
                paste a Wayfair support ticket below. The agent classifies the
                issue, calls{" "}
                <code className="rounded bg-zinc-900 px-1 text-zinc-200">
                  get_order
                </code>
                ,{" "}
                <code className="rounded bg-zinc-900 px-1 text-zinc-200">
                  get_policy
                </code>
                , and{" "}
                <code className="rounded bg-zinc-900 px-1 text-zinc-200">
                  get_payment
                </code>
                , and reasons to a policy-backed decision.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setInput(SAMPLE_TICKETS.approval)}
                  className="rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 hover:border-[#FF5C28] hover:text-[#FF5C28]"
                >
                  Load sofa ticket (WF-48291)
                </button>
                <button
                  type="button"
                  onClick={() => setInput(SAMPLE_TICKETS.escalate)}
                  className="rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 hover:border-[#FF5C28] hover:text-[#FF5C28]"
                >
                  Load chair ticket (WF-31002)
                </button>
              </div>
            </div>
          ) : (
            <p>
              <span className="font-medium text-[#FF5C28]">Chat mode</span> —
              fast replies with basic demo tools. Switch to{" "}
              <span className="font-medium text-[#FF5C28]">Agent</span> to run
              Support Case Autopilot.
            </p>
          )}
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 p-4">
          {messages.length === 0 && (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center text-center text-zinc-500">
              <p className="text-lg font-medium text-zinc-200">
                Paste a support ticket to triage
              </p>
              <p className="mt-2 max-w-md text-sm">
                Try one of the sample tickets above, or write your own
                referencing an order ID like{" "}
                <span className="font-mono text-zinc-300">WF-48291</span>.
              </p>
            </div>
          )}

          {messages.map((message) => (
            <div
              key={message.id}
              className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
            >
              {message.role === "user" ? (
                <div className="max-w-[85%] rounded-2xl bg-[#FF5C28] px-4 py-3 text-black">
                  <div className="mb-1 text-xs font-medium uppercase tracking-wide text-black/60">
                    user
                  </div>
                  {message.parts.map((part, index) => (
                    <MessagePart
                      key={`${message.id}-${index}`}
                      part={part}
                      messageId={message.id}
                      index={index}
                    />
                  ))}
                </div>
              ) : (
                <AssistantMessage message={message} />
              )}
            </div>
          ))}

          {isBusy && (
            <div className="flex items-center gap-2 text-sm text-zinc-400">
              <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-[#FF5C28]" />
              {mode === "agent" ? "Agent running…" : "Thinking…"}
            </div>
          )}
        </div>

        {error && (
          <p className="mt-3 rounded-lg border border-red-900/50 bg-red-950/40 px-3 py-2 text-sm text-red-400">
            {error.message}
          </p>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {imageFile && (
            <div className="flex items-center gap-2 text-sm text-zinc-400">
              <span>
                Image:{" "}
                <span className="text-[#FF5C28]">{imageFile.name}</span>
              </span>
              <button
                type="button"
                className="text-[#FF5C28] hover:text-[#ff7347] hover:underline"
                onClick={() => {
                  setImageFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
              >
                Remove
              </button>
            </div>
          )}

          <div className="flex gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) setImageFile(file);
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm font-medium text-zinc-200 hover:border-[#FF5C28] hover:text-[#FF5C28]"
              title="Attach image for multimodal reasoning"
            >
              Image
            </button>
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={
                mode === "agent"
                  ? "Paste a support ticket (must reference WF-#####)…"
                  : "Send a message…"
              }
              className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2 text-sm text-white outline-none placeholder:text-zinc-500 focus:border-[#FF5C28] focus:ring-2 focus:ring-[#FF5C28]/30"
              disabled={isBusy}
            />
            {isBusy ? (
              <button
                type="button"
                onClick={() => stop()}
                className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-200 hover:border-[#FF5C28]"
              >
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() && !imageFile}
                className="rounded-xl bg-[#FF5C28] px-4 py-2 text-sm font-medium text-black hover:bg-[#ff7347] disabled:opacity-40"
              >
                Send
              </button>
            )}
          </div>
        </form>
      </main>
    </div>
  );
}
