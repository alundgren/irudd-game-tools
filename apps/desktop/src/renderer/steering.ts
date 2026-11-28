import type { RecipientRoute, SteeringStatus } from "@irudd/workshop/wire";

export function describeRoute(route: RecipientRoute): string {
  switch (route.transport) {
    case "claude-channel":
      return `Claude Code session ${route.conversation ?? "(session ID not reported)"} through its MCP server ${route.server}, instance ${route.instance}`;
    case "inbox":
      return `${hostNames[route.host]} inbox${route.conversation ? ` for ${route.conversation}` : ""} on this machine; the agent reads it itself`;
  }
}

export const hostNames = { agent: "Agent", "claude-code": "Claude Code", codex: "Codex" } as const;

export const statusText: Record<SteeringStatus, string> = {
  queued: "Queued",
  dispatching: "Handing to the host",
  "host-accepted": "Host accepted",
  "inbox-only": "Waiting in the inbox",
  "delivery-unknown": "Delivery unknown",
  failed: "Refused by the host",
  acknowledged: "Agent acknowledged",
  proposed: "Awaiting review",
  "proposal-discarded": "Proposal discarded",
  "proposal-superseded": "Proposal superseded",
  applied: "Applied",
  revoked: "Revoked",
  cancelled: "Cancelled",
};

export function time(ms: number | null | undefined): string {
  return ms ? new Date(ms).toLocaleTimeString() : "";
}

type Compose = (text: string, send?: Event) => void;

let compose: Compose | undefined;
export function registerComposer(handler: Compose) {
  compose = handler;
  return () => {
    if (compose === handler) compose = undefined;
  };
}

export function fillSteering(text: string, send?: Event) {
  requestAnimationFrame(() => compose?.(text, send));
}
