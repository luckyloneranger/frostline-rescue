// OWNER: cosmetics (P2-7). Provider-neutral purchase interface plus a local TEST provider.
// No store SDK, no network, no real payments. A live provider (App Store / Google Play / web) needs
// store accounts and is an operational block; it would implement PurchaseProvider and nothing else
// in the game would change. Everything here is clearly TEST MODE in the UI.

export interface PurchaseRequest {
  readonly productId: string;
}

export type PurchaseResult =
  | { readonly status: 'success'; readonly productId: string; readonly transactionId: string }
  | { readonly status: 'cancelled' }
  | { readonly status: 'failed'; readonly reason: string };

export interface PurchaseProvider {
  readonly id: string;
  /** True for providers that never move real money. The UI shows a TEST MODE label for these. */
  readonly testMode: boolean;
  purchase(request: PurchaseRequest): Promise<PurchaseResult>;
}

export type TestOutcome = 'success' | 'cancel' | 'fail';
export const TEST_OUTCOMES: readonly TestOutcome[] = ['success', 'cancel', 'fail'];

export interface TestPurchaseProvider extends PurchaseProvider {
  readonly testMode: true;
  outcome: TestOutcome;
  /** Number of purchase calls received (tests). */
  readonly calls: number;
}

/** Local provider: resolves from memory with the chosen outcome. Never touches the network. */
export function createTestPurchaseProvider(initial: TestOutcome = 'success'): TestPurchaseProvider {
  let calls = 0;
  const p: TestPurchaseProvider = {
    id: 'local-test',
    testMode: true,
    outcome: initial,
    get calls() {
      return calls;
    },
    async purchase(request) {
      calls++;
      if (p.outcome === 'cancel') return { status: 'cancelled' };
      if (p.outcome === 'fail') return { status: 'failed', reason: 'test-failure' };
      return { status: 'success', productId: request.productId, transactionId: `test-${calls}` };
    },
  };
  return p;
}
