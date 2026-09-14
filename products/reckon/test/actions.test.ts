import { describe, expect, test } from "bun:test";

import { ActionController, BrowserCommitUncertainError, GuardedBrowserAdapter, guardedBrowserAdapters, type BrowserCommitResult, type BrowserObservation, type BrowserRecipe, type BrowserVerification, type GuardedBrowserPort } from "../src/actions.ts";
import { ApprovalAuthority, type ApprovalReceipt } from "../src/approval.ts";
import { makeDecisionCard, makeEvidenceBundle } from "../src/agent-records.ts";
import { assertTransition, type RunState } from "../src/agent-state.ts";

class SyntheticBrowser implements GuardedBrowserPort {
  observations: BrowserObservation[];
  commitResult: BrowserCommitResult;
  verification: BrowserVerification;
  commits = 0;
  verifies = 0;

  constructor(observations: BrowserObservation[]) {
    this.observations = [...observations];
    this.commitResult = { outcome: "submitted", effectId: "effect-1", requests: [request()], evidence: { page: "confirmation" } };
    this.verification = { outcome: "verified", evidence: { confirmation: "effect-1" } };
  }

  observe(_recipe: BrowserRecipe): Promise<BrowserObservation> {
    const value = this.observations.shift();
    if (value === undefined) throw new Error("Synthetic browser has no observation");
    return Promise.resolve(value);
  }

  commit(_recipe: BrowserRecipe, _receipt: ApprovalReceipt): Promise<BrowserCommitResult> {
    this.commits += 1;
    return Promise.resolve(this.commitResult);
  }

  verify(_recipe: BrowserRecipe, _result: BrowserCommitResult): Promise<BrowserVerification> {
    this.verifies += 1;
    return Promise.resolve(this.verification);
  }
}

function request() {
  return { method: "POST", url: "https://shop.example/checkout", bodyDigest: "d".repeat(64) };
}

function observation(price = "USD 20.00"): BrowserObservation {
  return {
    origin: "https://shop.example",
    selectors: { submit: "button[data-submit]", price: "[data-price]" },
    terms: { price, recipient: "person-handle" },
    availability: "in-stock",
    observedRequests: [{ method: "GET", url: "https://shop.example/item", bodyDigest: null }],
    mutationCount: 0,
  };
}

function draft() {
  return {
    proposalId: "proposal-1",
    taskId: "task-1",
    kind: "purchase" as const,
    origin: "https://shop.example/item",
    selectors: { submit: "button[data-submit]", price: "[data-price]" },
    payload: { sku: "lamp", quantity: 1 },
    commitRequests: [request()],
    connectorScopes: ["merchant:shop"],
    effectCeiling: { maxRequests: 1, maxAmountMinor: 2000, currency: "USD", allowedOrigins: ["https://shop.example"] },
    idempotencyKey: "purchase-1",
    preparedAt: "2026-09-02T14:00:00.000Z",
    expiresAt: "2026-09-02T14:10:00.000Z",
  };
}

async function ready(port: SyntheticBrowser) {
  const adapter = new GuardedBrowserAdapter("purchase", port);
  const prepared = await adapter.prepare(draft());
  const card = makeDecisionCard({
    cardId: "card-1",
    taskId: "task-1",
    bullets: ["Buy lamp for USD 20 today.", "Risk: delivery date is unknown."],
    proposal: prepared.proposal,
    evidence: makeEvidenceBundle({ items: [], unknowns: ["Delivery date is unknown."], criticNodeId: "critic-1" }),
    createdAt: draft().preparedAt,
    expiresAt: draft().expiresAt,
  });
  const authority = ApprovalAuthority.generate();
  const receipt = authority.issue(card, "2026-09-02T14:01:00.000Z");
  return { adapter, prepared, card, receipt };
}

class SyntheticControl {
  state: RunState = "approved";
  readonly receipt: ApprovalReceipt;
  readonly transitions: RunState[] = [];
  consumed = false;

  constructor(receipt: ApprovalReceipt) {
    this.receipt = receipt;
  }

  consumeReceipt(receiptId: string): ApprovalReceipt {
    if (receiptId !== this.receipt.receiptId) throw new Error("No approval receipt");
    if (this.consumed) throw new Error("Approval receipt has already been consumed");
    this.consumed = true;
    return this.receipt;
  }

  transition(_nodeId: string, state: RunState): void {
    assertTransition(this.state, state);
    this.state = state;
    this.transitions.push(state);
  }
}

describe("guarded browser action boundary", () => {
  test("observe-only preparation refuses mutations and cross-origin traffic", async () => {
    const mutating = new SyntheticBrowser([{ ...observation(), mutationCount: 1 }]);
    await expect(new GuardedBrowserAdapter("purchase", mutating).prepare(draft())).rejects.toThrow("mutation");
    const crossing = new SyntheticBrowser([{ ...observation(), observedRequests: [{ method: "GET", url: "https://tracker.example/pixel", bodyDigest: null }] }]);
    await expect(new GuardedBrowserAdapter("purchase", crossing).prepare(draft())).rejects.toThrow("crossed origin");
  });

  test("Yes commits once and completion waits for verification", async () => {
    const port = new SyntheticBrowser([observation(), observation()]);
    const value = await ready(port);
    const control = new SyntheticControl(value.receipt);
    const outcome = await new ActionController().execute({
      nodeId: "node-1", card: value.card, receiptId: value.receipt.receiptId, prepared: value.prepared, adapter: value.adapter, control, at: "2026-09-02T14:02:00.000Z",
    });
    expect(outcome.state).toBe("completed");
    expect(port.commits).toBe(1);
    expect(port.verifies).toBe(1);
    expect(control.transitions).toEqual(["committing", "verifying-effect", "completed"]);
  });

  test("changed price becomes stale before submission", async () => {
    const port = new SyntheticBrowser([observation(), observation("USD 21.00")]);
    const value = await ready(port);
    const control = new SyntheticControl(value.receipt);
    const outcome = await new ActionController().execute({
      nodeId: "node-1", card: value.card, receiptId: value.receipt.receiptId, prepared: value.prepared, adapter: value.adapter, control, at: "2026-09-02T14:02:00.000Z",
    });
    expect(outcome.state).toBe("stale");
    expect(port.commits).toBe(0);
    expect(control.transitions).toEqual(["committing", "stale"]);
  });

  test("ambiguous external outcomes are uncertain and never auto-retried", async () => {
    const port = new SyntheticBrowser([observation(), observation()]);
    port.commitResult = { ...port.commitResult, outcome: "ambiguous", effectId: null };
    const value = await ready(port);
    const control = new SyntheticControl(value.receipt);
    const outcome = await new ActionController().execute({
      nodeId: "node-1", card: value.card, receiptId: value.receipt.receiptId, prepared: value.prepared, adapter: value.adapter, control, at: "2026-09-02T14:02:00.000Z",
    });
    expect(outcome.state).toBe("uncertain");
    expect(port.commits).toBe(1);
    expect(port.verifies).toBe(0);
    expect(() => control.transition("node-1", "committing")).toThrow("Invalid");

    const verificationFailure = new SyntheticBrowser([observation(), observation()]);
    verificationFailure.verify = () => Promise.reject(new Error("confirmation service unavailable"));
    const failedValue = await ready(verificationFailure);
    const failedControl = new SyntheticControl(failedValue.receipt);
    const failed = await new ActionController().execute({
      nodeId: "node-verify", card: failedValue.card, receiptId: failedValue.receipt.receiptId,
      prepared: failedValue.prepared, adapter: failedValue.adapter, control: failedControl, at: "2026-09-02T14:02:00.000Z",
    });
    expect(failed.state).toBe("uncertain");
    expect(failedControl.transitions).toEqual(["committing", "verifying-effect", "uncertain"]);
  });

  test("pre-submit boundary errors become stale while post-submit shape errors become uncertain", async () => {
    const before = new SyntheticBrowser([observation(), observation()]);
    before.commit = () => Promise.reject(new Error("selector drifted before submission"));
    const beforeValue = await ready(before);
    const beforeOutcome = await new ActionController().execute({
      nodeId: "node-1", card: beforeValue.card, receiptId: beforeValue.receipt.receiptId, prepared: beforeValue.prepared, adapter: beforeValue.adapter, control: new SyntheticControl(beforeValue.receipt), at: "2026-09-02T14:02:00.000Z",
    });
    expect(beforeOutcome.state).toBe("stale");

    const after = new SyntheticBrowser([observation(), observation()]);
    after.commitResult = { ...after.commitResult, requests: [{ ...request(), url: "https://other.example/checkout" }] };
    const afterValue = await ready(after);
    const afterOutcome = await new ActionController().execute({
      nodeId: "node-2", card: afterValue.card, receiptId: afterValue.receipt.receiptId, prepared: afterValue.prepared, adapter: afterValue.adapter, control: new SyntheticControl(afterValue.receipt), at: "2026-09-02T14:02:00.000Z",
    });
    expect(afterOutcome.state).toBe("uncertain");

    const cleanup = new SyntheticBrowser([observation(), observation()]);
    cleanup.commit = () => Promise.reject(new BrowserCommitUncertainError(cleanup.commitResult, new Error("profile persistence unavailable")));
    const cleanupValue = await ready(cleanup);
    const cleanupControl = new SyntheticControl(cleanupValue.receipt);
    const cleanupOutcome = await new ActionController().execute({
      nodeId: "node-3", card: cleanupValue.card, receiptId: cleanupValue.receipt.receiptId, prepared: cleanupValue.prepared,
      adapter: cleanupValue.adapter, control: cleanupControl, at: "2026-09-02T14:02:00.000Z",
    });
    expect(cleanupOutcome.state).toBe("uncertain");
    expect(cleanupControl.transitions).toEqual(["committing", "uncertain"]);
    expect(() => cleanupControl.transition("node-3", "committing")).toThrow("Invalid");
  });

  test("execution without the exact receipt cannot reach the adapter", async () => {
    const port = new SyntheticBrowser([observation()]);
    const value = await ready(port);
    const control = new SyntheticControl(value.receipt);
    await expect(new ActionController().execute({
      nodeId: "node-1", card: value.card, receiptId: "missing", prepared: value.prepared, adapter: value.adapter, control, at: "2026-09-02T14:02:00.000Z",
    })).rejects.toThrow("No approval receipt");
    expect(port.commits).toBe(0);
  });

  test("a reconstructed recipe cannot exceed the card and receipt authority", async () => {
    const port = new SyntheticBrowser([observation(), observation()]);
    const value = await ready(port);
    const crossing = {
      ...value.prepared,
      recipe: {
        ...value.prepared.recipe,
        origin: "https://ungranted.example",
        commitRequests: [{ ...request(), url: "https://ungranted.example/checkout" }],
      },
    };
    await expect(value.adapter.commit(crossing, value.receipt)).rejects.toThrow("digest-bound payload");
    expect(port.commits).toBe(0);
  });

  test("every material action kind resolves through the same guarded broker", () => {
    const adapters = guardedBrowserAdapters(new SyntheticBrowser([]));
    expect([...adapters.keys()]).toEqual(["purchase", "booking", "cancellation", "refill-request", "message", "email", "calendar"]);
  });
});
