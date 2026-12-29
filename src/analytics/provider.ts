// OWNER: analytics. Provider-registration contract reserved for P2. NOT USED IN P1.
//
// P1 ships no provider: events stay in the bounded in-memory buffer and never leave the page.
// A P2 provider (after a privacy decision) implements AnalyticsProvider and is passed to
// createTelemetry(provider). Rules a provider MUST follow:
//   1. It receives only sanitised TelemetryEvent batches (allowlisted types and fields).
//   2. It MUST NOT add identifiers: no user, device, install or session ids, advertising ids,
//      email, names, IP-derived or precise location, or fingerprinting signals.
//   3. It MUST NOT persist events or ids across sessions without a separate privacy review.
//   4. It is called only while the player has opted in; disable() and reset() drop unsent events.
//   5. Network transport, if any, is a P2 change that must also update the "no runtime network
//      requests" rule in the P1 brief and tests/unit/analytics/no-network.test.ts.
import type { TelemetryEvent, TelemetrySink } from '../contracts';

export interface AnalyticsProvider extends TelemetrySink {
  /** Short, constant provider name for diagnostics (not sent anywhere). */
  readonly name: string;
  send(events: readonly TelemetryEvent[]): void;
}
