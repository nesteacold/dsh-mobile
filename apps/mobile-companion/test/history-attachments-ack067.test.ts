// Spec 067 — image metadata on history rows + bounded post-ack processing phase.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { coerceHistoryEvent } from '../src/core/history';
import { progressPhase, nextAckMarker, ACK_PROCESSING_WINDOW_MS, type AckMarker } from '../app/session/[id]';
import { MESSAGES } from '../i18n';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREEN = readFileSync(path.join(ROOT, 'app', 'session', '[id].tsx'), 'utf8');

describe('spec 067: image attachments', () => {
  it('reads live event.images and raw attachment metadata without ids in text', () => {
    const live = coerceHistoryEvent({ type: 'user/message', text: '', images: [{ attachmentId: 'secret-id', name: 'a.png', width: 12, height: 8, mediaType: 'image/png' }] });
    assert.equal(live?.text, '');
    assert.deepEqual(live?.images, [{ name: 'a.png', mediaType: 'image/png', width: 12, height: 8 }]);
    const raw = coerceHistoryEvent({ type: 'user/message', data: { message: { content: [{ type: 'image', attachment: { attachmentId: 'secret-id', name: 'b.jpg', height: 9 } }] } } });
    assert.equal(raw?.text, '');
    assert.deepEqual(raw?.images, [{ name: 'b.jpg', height: 9 }]);
    assert.equal(JSON.stringify(raw).includes('secret-id'), false);
    // The SHIPPED history shape carries user content in `data.content`, not `data.message.content`.
    const shaped = coerceHistoryEvent({
      type: 'user/message', seq: 1, time: 1,
      data: { content: [
        { type: 'text', text: 'xem anh' },
        { type: 'image', attachment: { attachmentId: 'att-1', mediaType: 'image/jpeg', bytes: 1234, width: 800, height: 600, name: 'photo.jpg' } },
      ] },
    });
    assert.equal(shaped?.text, 'xem anh');
    assert.deepEqual(shaped?.images, [{ name: 'photo.jpg', mediaType: 'image/jpeg', bytes: 1234, width: 800, height: 600 }]);
    const imageOnly = coerceHistoryEvent({
      type: 'user/message', seq: 2,
      data: { content: [{ type: 'image', attachment: { attachmentId: 'att-2', name: 'only.png' } }] },
    });
    assert.equal(imageOnly?.text, '');
    assert.deepEqual(imageOnly?.images, [{ name: 'only.png' }]);
    assert.equal(JSON.stringify(shaped).includes('att-1'), false);
    assert.equal(JSON.stringify(imageOnly).includes('att-2'), false);
  });

  it('renders bounded chips from metadata only', () => {
    assert.match(SCREEN, /testID="session-image-attachments"/);
    assert.match(SCREEN, /session\.imageAttachment/);
    assert.match(SCREEN, /maxWidth: 220/);
    assert.match(SCREEN, /numberOfLines=\{1\}/);
  });
});

describe('spec 067: post-ack phase', () => {
  it('is non-null right after ack and clears on failure/expiry', () => {
    const now = 1_000_000;
    assert.equal(progressPhase({ sending: false, outgoing: [], running: false, ackAt: now, now }), 'processing');
    assert.equal(progressPhase({ sending: false, outgoing: [{ status: 'failed' }], running: false, ackAt: now, now }), null);
    assert.equal(progressPhase({ sending: false, outgoing: [], running: false, ackAt: now, now: now + ACK_PROCESSING_WINDOW_MS }), null);
  });

  it('marker survives idle-after-ack, expires, clears on failure/switch and after running ends', () => {
    const now = 1_000_000;
    const marker: AckMarker = { sessionId: 's1', at: now, sawRunning: false };
    const base = { sessionId: 's1', state: 'idle', failed: false, now };
    assert.equal(nextAckMarker(marker, base)?.at, now, 'idle right after ack');
    assert.equal(nextAckMarker(marker, { ...base, now: now + ACK_PROCESSING_WINDOW_MS }), null, 'expired');
    assert.equal(nextAckMarker(marker, { ...base, failed: true }), null, 'failure');
    assert.equal(nextAckMarker(marker, { ...base, sessionId: 's2' }), null, 'session switch');
    const running = nextAckMarker(marker, { ...base, state: 'running' });
    assert.equal(running?.sawRunning, true);
    assert.equal(nextAckMarker(running, { ...base, state: 'idle' }), null, 'running ended');
  });

  it('filters raw images on contract rows too', () => {
    const row = coerceHistoryEvent({ role: 'user', text: 'x', images: [{ attachmentId: 'secret-id', name: 'a.png', bytes: 42 }] });
    assert.deepEqual(row?.images, [{ name: 'a.png', bytes: 42 }]);
    assert.equal(JSON.stringify(row).includes('secret-id'), false);
  });

  it('keeps localised keys in both locales', () => {
    assert.match(String(MESSAGES.en['session.imageAttachment']), /image/i);
    assert.match(String(MESSAGES.vi['session.imageAttachment']), /ảnh/i);
  });
});
