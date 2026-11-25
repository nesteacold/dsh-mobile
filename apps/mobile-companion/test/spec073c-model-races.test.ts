// Spec 073 reviewer fixes — REAL controller transitions for the per-session model tokens.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AppController } from '../src/app-state';

type Deferred = { promise: Promise<Record<string, unknown>>; resolve: (value: Record<string, unknown>) => void; reject: (error: unknown) => void };
const defer = (): Deferred => {
  let resolve!: Deferred['resolve']; let reject!: Deferred['reject'];
  const promise = new Promise<Record<string, unknown>>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
};

class FakeClient {
  state: string = 'ready';
  readonly pending: Array<{ type: string; params: Record<string, unknown>; d: Deferred }> = [];
  request(type: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const d = defer();
    this.pending.push({ type, params, d });
    return d.promise;
  }
  on(): () => void { return () => undefined; }
  close(): void { this.state = 'closed'; }
}

const modelAnswer = (provider: string, model: string) => ({
  current: { provider, model },
  groups: [{ id: provider, name: provider, models: [{ id: model, name: model }] }],
});

function controllerWith(client: FakeClient): AppController {
  const controller = new AppController({ locale: () => 'en' });
  (controller as unknown as { client: FakeClient }).client = client;
  return controller;
}
const modelsOf = (client: FakeClient) => client.pending.filter((p) => p.type === 'models');
const selectsOf = (client: FakeClient) => client.pending.filter((p) => p.type === 'select-model');
const emitSelection = (controller: AppController, sessionId: string, provider: string, model: string): void => {
  (controller as unknown as { onEvent(frame: Record<string, unknown>): void }).onEvent({
    sessionId,
    event: { type: 'model/selection', data: { provider, model } },
  });
};
const mapSizes = (controller: AppController) => {
  const state = controller as unknown as { sessionModels: Map<string, unknown>; sessionModelTokens: Map<string, number> };
  return { models: state.sessionModels.size, tokens: state.sessionModelTokens.size, ids: [...state.sessionModels.keys()], tokenIds: [...state.sessionModelTokens.keys()] };
};

describe('spec 073 model tokens: real controller transitions', () => {
  it('overlapping listModels(A): older reply resolving last NEVER wins', async () => {
    const client = new FakeClient(); const controller = controllerWith(client);
    try {
      controller.openSession('A');
      const older = controller.listModels('A'); const newer = controller.listModels('A');
      const reqs = modelsOf(client);
      assert.equal(reqs.length, 2);
      reqs[1]!.d.resolve(modelAnswer('new-provider', 'new-model'));
      reqs[0]!.d.resolve(modelAnswer('old-provider', 'old-model'));
      await Promise.all([older, newer]);
      assert.equal(controller.snapshot().currentModel?.id, 'new-model');
      assert.equal(controller.snapshot().currentModel?.provider, 'new-provider');
    } finally { controller.stop(); }
  });

  it('selectModel superseded by a live model/selection does not overwrite newer state', async () => {
    const client = new FakeClient(); const controller = controllerWith(client);
    try {
      controller.openSession('A');
      const selecting = controller.selectModel({ sessionId: 'A', modelId: 'picked', provider: 'prov' });
      emitSelection(controller, 'A', 'live', 'live-model');
      assert.equal(controller.snapshot().currentModel?.id, 'live-model');
      selectsOf(client)[0]!.d.resolve({ kind: 'select-model', selected: { provider: 'prov', model: 'picked' } });
      const result = await selecting;
      assert.equal(result.ok, false);
      assert.equal(controller.snapshot().currentModel?.id, 'live-model');
    } finally { controller.stop(); }
  });

  it('model/selection with empty or whitespace sessionId is ignored', () => {
    const client = new FakeClient(); const controller = controllerWith(client);
    try {
      controller.openSession('A');
      for (const sessionId of ['', '   ']) emitSelection(controller, sessionId, 'x', 'leak');
      assert.equal(controller.snapshot().currentModel, null);
    } finally { controller.stop(); }
  });

  it('openSession(A) -> openSession(B) hides A immediately and B lists its own model', async () => {
    const client = new FakeClient(); const controller = controllerWith(client);
    try {
      controller.openSession('A');
      const a = controller.listModels('A');
      modelsOf(client)[0]!.d.resolve(modelAnswer('pa', 'model-a'));
      await a;
      assert.equal(controller.snapshot().currentModel?.id, 'model-a');
      controller.openSession('B');
      assert.equal(controller.snapshot().currentModel, null);
      const b = controller.listModels('B');
      assert.equal(modelsOf(client)[1]!.params.sessionId, 'B');
      modelsOf(client)[1]!.d.resolve(modelAnswer('pb', 'model-b'));
      await b;
      assert.equal(controller.snapshot().currentModel?.id, 'model-b');
    } finally { controller.stop(); }
  });

  it('listModels error after disconnect does not mutate catalog error/state', async () => {
    const client = new FakeClient(); const controller = controllerWith(client);
    try {
      controller.openSession('A');
      const pending = controller.listModels('A');
      const before = controller.snapshot();
      assert.equal(before.modelsState, 'loading');
      (controller as unknown as { client: FakeClient | null }).client = null;
      modelsOf(client)[0]!.d.reject(new Error('stale disconnect'));
      await pending;
      const after = controller.snapshot();
      // A reply from a replaced connection is not an answer: it must not be recorded as a Host
      // failure (no modelsError) and must not keep the composer in 'loading'/'error' for it.
      const beforeError = before.modelsError;
      assert.equal(after.modelsError, beforeError === null ? null : beforeError);
      assert.notEqual(after.modelsError, 'client/disconnected');
      assert.notEqual(after.modelsState, 'error');
      assert.deepEqual(after.models, before.models);
    } finally { controller.stop(); }
  });

  it('uncontested selectModel applies the accepted receipt to the open session', async () => {
    const client = new FakeClient(); const controller = controllerWith(client);
    try {
      controller.openSession('A');
      const selecting = controller.selectModel({ sessionId: 'A', modelId: 'picked', provider: 'prov' });
      selectsOf(client)[0]!.d.resolve({ kind: 'select-model', selected: { provider: 'prov', model: 'picked' } });
      const result = await selecting;
      assert.equal(result.ok, true, `selectModel should apply: ${result.ok ? '' : result.code}`);
      assert.equal(controller.snapshot().currentModel?.id, 'picked');
      assert.equal(controller.snapshot().currentModel?.provider, 'prov');
    } finally { controller.stop(); }
  });

  it('listModels(A) superseded by a live model/selection updates catalog without overwriting A with stale current', async () => {
    const client = new FakeClient(); const controller = controllerWith(client);
    try {
      controller.openSession('A');
      const reading = controller.listModels('A');
      emitSelection(controller, 'A', 'live', 'live-model');
      const req = modelsOf(client)[0]!;
      assert.ok(req, 'the models request is in flight (still the latest catalog)');
      req.d.resolve(modelAnswer('old', 'stale-model'));
      await reading;
      assert.equal(controller.snapshot().currentModel?.id, 'live-model', 'live selection kept');
      assert.equal(controller.snapshot().currentModel?.provider, 'live');
      assert.deepEqual(controller.snapshot().models.map((m) => m.id), ['stale-model'], 'catalog updated');
    } finally { controller.stop(); }
  });

  it('listModels(A) superseded by a live model/selection does not clear A when reply has no current', async () => {
    const client = new FakeClient(); const controller = controllerWith(client);
    try {
      controller.openSession('A');
      const reading = controller.listModels('A');
      emitSelection(controller, 'A', 'live', 'live-model');
      const req = modelsOf(client)[0]!;
      assert.ok(req, 'the models request is in flight (still the latest catalog)');
      req.d.resolve({ kind: 'models', models: [{ id: 'x', label: 'X', provider: 'p' }] });
      await reading;
      assert.equal(controller.snapshot().currentModel?.id, 'live-model', 'live selection not cleared to null');
      assert.deepEqual(controller.snapshot().models.map((m) => m.id), ['x'], 'catalog updated');
    } finally { controller.stop(); }
  });

  it('listModels(A) losing both catalog and session races does not delete selectModel(A) token', async () => {
    const client = new FakeClient(); const controller = controllerWith(client);
    try {
      controller.openSession('A');
      const staleReadA = controller.listModels('A');
      const selectingA = controller.selectModel({ sessionId: 'A', modelId: 'picked', provider: 'prov' });
      const readB = controller.listModels('B');
      const [reqA, reqB] = modelsOf(client);
      assert.ok(reqA && reqB);
      reqA.d.resolve(modelAnswer('old', 'stale-model'));
      await staleReadA;
      selectsOf(client)[0]!.d.resolve({ kind: 'select-model', selected: { provider: 'prov', model: 'picked' } });
      const result = await selectingA;
      assert.equal(result.ok, true, `selectModel(A) must still succeed: ${result.ok ? '' : result.code}`);
      assert.equal(controller.snapshot().currentModel?.id, 'picked');
      assert.equal(controller.snapshot().currentModel?.provider, 'prov');
      reqB.d.resolve(modelAnswer('pb', 'model-b'));
      await readB;
    } finally { controller.stop(); }
  });

  it('superseded failed listModels(A) is a pure no-op and preserves cached model for A', async () => {
    const client = new FakeClient(); const controller = controllerWith(client);
    try {
      controller.openSession('A');
      const firstA = controller.listModels('A');
      modelsOf(client)[0]!.d.resolve(modelAnswer('pa', 'model-a'));
      await firstA;
      const staleFailA = controller.listModels('A');
      controller.openSession('B');
      const readB = controller.listModels('B');
      const [, reqFailA, reqB] = modelsOf(client);
      assert.ok(reqFailA && reqB);
      reqFailA.d.reject(new Error('superseded failure'));
      await staleFailA;
      const state = controller as unknown as { sessionModels: Map<string, { id: string }> };
      assert.equal(state.sessionModels.get('A')?.id, 'model-a', 'cached model for A preserved');
      reqB.d.resolve(modelAnswer('pb', 'model-b'));
      await readB;
    } finally { controller.stop(); }
  });

  it('listModels(A) then listModels(B): A still lands although B owns catalogCurrent', async () => {
    const client = new FakeClient(); const controller = controllerWith(client);
    try {
      controller.openSession('A');
      const a = controller.listModels('A');
      controller.openSession('B');
      const b = controller.listModels('B');
      const [reqA, reqB] = modelsOf(client);
      assert.ok(reqA && reqB);
      reqB!.d.resolve(modelAnswer('pb', 'model-b'));
      reqA!.d.resolve(modelAnswer('pa', 'model-a'));
      await Promise.all([a, b]);
      const state = controller as unknown as { sessionModels: Map<string, { id: string }> };
      assert.equal(state.sessionModels.get('A')?.id, 'model-a', 'A updated by its own valid reply');
      assert.equal(controller.snapshot().currentModel?.id, 'model-b', 'B still the open session');
    } finally { controller.stop(); }
  });

  it('eviction drops a real victim from BOTH maps and keeps them key-consistent', async () => {
    const client = new FakeClient(); const controller = controllerWith(client);
    const inFlight: Array<Promise<void>> = [];
    try {
      controller.openSession('s0');
      const victim = controller.listModels('s0');
      inFlight.push(victim);
      modelsOf(client)[0]!.d.resolve(modelAnswer('p0', 'model-s0'));
      await victim;
      const state = controller as unknown as {
        sessionModels: Map<string, { id: string }>;
        sessionModelTokens: Map<string, number>;
      };
      assert.equal(state.sessionModels.has('s0'), true, 'cached first');
      assert.equal(state.sessionModelTokens.has('s0'), true, 'token cached first');
      // Switch to another open session and cache it so 's0' is non-open while 'active' is protected.
      controller.openSession('active');
      const active = controller.listModels('active');
      inFlight.push(active);
      modelsOf(client)[1]!.d.resolve(modelAnswer('pa', 'model-active'));
      await active;
      assert.equal(state.sessionModels.has('active'), true, 'active cached first');
      assert.equal(state.sessionModelTokens.has('active'), true, 'active token cached first');
      // 210 token-only reads, ALL kept in flight so the token bound is genuinely exceeded.
      for (let i = 0; i < 210; i++) inFlight.push(controller.listModels(`x${i}`));
      assert.equal(state.sessionModelTokens.has('s0'), false, 'victim evicted from tokens');
      assert.equal(state.sessionModels.has('s0'), false, 'victim evicted from models too');
      assert.equal(state.sessionModelTokens.has('active'), true, 'open session token protected from eviction');
      assert.equal(state.sessionModels.has('active'), true, 'open session model protected from eviction');
      assert.equal(controller.snapshot().currentModel?.id, 'model-active', 'open session model still active');
      assert.ok(state.sessionModelTokens.size <= 200, 'token map bounded');
      for (const key of state.sessionModels.keys()) {
        assert.equal(state.sessionModelTokens.has(key), true, `model key ${key} must have a token`);
      }
      for (const req of modelsOf(client).filter((r) => r.params.sessionId !== 's0' && r.params.sessionId !== 'active')) {
        req.d.reject(new Error('no model'));
      }
    } finally {
      for (const req of modelsOf(client)) req.d.reject(new Error('test teardown'));
      await Promise.allSettled(inFlight);
      controller.stop();
    }
  });
});