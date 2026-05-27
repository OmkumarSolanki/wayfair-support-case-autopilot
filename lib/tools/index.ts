import { tool } from "ai";
import { z } from "zod";

import ordersJson from "@/lib/mock-data/orders.json";
import policiesJson from "@/lib/mock-data/policies.json";
import paymentsJson from "@/lib/mock-data/payments.json";

/* ------------------------------------------------------------------ */
/* Demo tools — kept for the Chat-mode toggle in the starter UI.      */
/* The Agent-mode researchAgent below uses ONLY the 3 support tools.  */
/* ------------------------------------------------------------------ */

export const getWeather = tool({
  description: "Get the current weather for a city",
  inputSchema: z.object({
    city: z.string().describe("City name, e.g. Boston"),
    units: z
      .enum(["fahrenheit", "celsius"])
      .optional()
      .describe("Temperature units"),
  }),
  execute: async ({ city, units = "fahrenheit" }) => {
    const tempF = 55 + Math.floor(Math.random() * 30);
    const tempC = Math.round(((tempF - 32) * 5) / 9);
    return {
      city,
      condition: ["sunny", "cloudy", "rainy", "windy"][
        Math.floor(Math.random() * 4)
      ],
      temperature: units === "celsius" ? tempC : tempF,
      units,
      source: "demo-tool",
    };
  },
});

export const calculate = tool({
  description: "Evaluate a basic math expression (numbers and + - * / parentheses)",
  inputSchema: z.object({
    expression: z
      .string()
      .describe("Math expression, e.g. (17 * 23) + 4"),
  }),
  execute: async ({ expression }) => {
    const sanitized = expression.replace(/[^0-9+\-*/().\s]/g, "");
    if (!sanitized.trim()) {
      return { error: "Invalid expression" };
    }
    const result = Function(`"use strict"; return (${sanitized})`)();
    return { expression, result };
  },
});

/* ------------------------------------------------------------------ */
/* Support Case Autopilot tools (Track 3 — Customer Service & FinOps) */
/*                                                                    */
/* The agent must REASON from the data these tools return — do NOT    */
/* encode policy / refund / escalate logic in TypeScript here.        */
/* These tools are intentionally thin: read JSON, return JSON.        */
/* ------------------------------------------------------------------ */

const orders = ordersJson as Record<string, unknown>;
const policies = policiesJson as Record<string, unknown>;
const payments = paymentsJson as Record<string, unknown>;

export const getOrder = tool({
  description:
    "Look up a Wayfair order by its order ID (format WF-#####). " +
    "Returns the full order record (item, delivery status, original and revised " +
    "delivery dates, days late, reschedule count, customer tier).",
  inputSchema: z.object({
    orderId: z
      .string()
      .describe("Order ID in the format WF-#####, e.g. WF-48291"),
  }),
  execute: async ({ orderId }) => {
    const record = orders[orderId];
    if (!record) {
      return { error: "not found", orderId };
    }
    return record;
  },
});

export const getPolicy = tool({
  description:
    "Fetch the Wayfair policy for a given support issue type. " +
    "Returns the policy title and an array of plain-English rules the agent must reason over.",
  inputSchema: z.object({
    issueType: z
      .enum(["delivery_delay", "refund_request", "damaged_item"])
      .describe("Classification of the support ticket"),
  }),
  execute: async ({ issueType }) => {
    const record = policies[issueType];
    if (!record) {
      return { error: "not found", issueType };
    }
    return record;
  },
});

export const getPayment = tool({
  description:
    "Look up the payment record for a Wayfair order by order ID. " +
    "Returns amount paid, payment method, delivery fee, and refundable balance.",
  inputSchema: z.object({
    orderId: z
      .string()
      .describe("Order ID in the format WF-#####, e.g. WF-48291"),
  }),
  execute: async ({ orderId }) => {
    const record = payments[orderId];
    if (!record) {
      return { error: "not found", orderId };
    }
    return record;
  },
});

/* ------------------------------------------------------------------ */
/* Tool sets                                                          */
/* ------------------------------------------------------------------ */

export const chatTools = {
  getWeather,
  calculate,
};

/**
 * Agent-mode tools = exactly the 3 support tools.
 * Keys are snake_case so the model sees them as `get_order`, `get_policy`,
 * `get_payment` — matching the names used in the system prompt.
 */
export const agentTools = {
  get_order: getOrder,
  get_policy: getPolicy,
  get_payment: getPayment,
};
