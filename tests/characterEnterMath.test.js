import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveCharacterTimelineDescriptor,
  computePortraitFlightTransform,
} from '../src/ui/organisms/CharacterEnterStage/characterEnterMath.js';
import { buildTimelineEnterMapModel } from '../src/ui/atoms/TimelineEnterVisual/timelineEnterMapMath.js';

describe('characterEnterMath — timeline descriptors & distortion-free FLIP geometry', () => {
  test('resolves clean Chat #N and Branch #M / Intro #K labels without status eyebrows or counts', () => {
    const sampleChats = [
      { fileName: 'Elowen - 2026-11-18@12h00m00s.jsonl', messageCount: 12 },
      { fileName: 'Elowen - 2026-11-20@18h10m00s.jsonl', messageCount: 24 },
      {
        fileName: 'Elowen - 2026-11-20@18h10m00s - Branch #3.jsonl',
        parentChat: 'Elowen - 2026-11-20@18h10m00s.jsonl',
        messageCount: 15,
      },
    ];

    const main = resolveCharacterTimelineDescriptor({
      activeChatFile: 'Elowen - 2026-11-20@18h10m00s.jsonl',
      chats: sampleChats,
    });
    assert.equal(main.variant, 'main');
    assert.equal(main.chatNumber, 2);
    assert.equal(main.branchNumber, 1);
    assert.equal(main.chatLabel, 'Chat #2');
    assert.equal(main.branchLabel, 'Branch #1');
    assert.equal(main.title, 'Chat #2 · Branch #1');
    assert.equal('eyebrow' in main, false);
    assert.equal('subtitle' in main, false);

    const suffixBranch = resolveCharacterTimelineDescriptor({
      activeChatFile: 'Elowen - 2026-11-20@18h10m00s - Branch #3.jsonl',
      chats: sampleChats,
      isBranchChild: true,
    });
    assert.equal(suffixBranch.variant, 'branch');
    assert.equal(suffixBranch.chatNumber, 2);
    assert.equal(suffixBranch.branchNumber, 3);
    assert.equal(suffixBranch.chatLabel, 'Chat #2');
    assert.equal(suffixBranch.branchLabel, 'Branch #3');

    const prefixBranch = resolveCharacterTimelineDescriptor({
      activeChatFile: 'Branch #7 - Moonlit Archive.jsonl',
    });
    assert.equal(prefixBranch.variant, 'branch');
    assert.equal(prefixBranch.chatLabel, 'Chat #1');
    assert.equal(prefixBranch.branchLabel, 'Branch #7');

    const intro = resolveCharacterTimelineDescriptor({
      activeChatFile: '',
      chats: sampleChats,
      activeIntroIdx: 1,
    });
    assert.equal(intro.variant, 'intro');
    assert.equal(intro.chatLabel, 'Chat #3');
    assert.equal(intro.branchLabel, 'Intro #2');
  });

  test('computes uncropped uniform 2:3 -> 2:3 FLIP transform on desktop', () => {
    const sourceRect = { left: 500, top: 240, width: 132, height: 198 };
    const targetRect = { left: 260, top: 520, width: 80, height: 120 };

    const flight = computePortraitFlightTransform(sourceRect, targetRect, {
      sourceRadiusPx: 12,
      targetRadiusPx: 7,
    });

    assert.ok(flight);
    assert.equal(flight.insetTop, 0);
    assert.equal(flight.insetBottom, 0);
    assert.equal(flight.insetLeft, 0);
    assert.equal(flight.insetRight, 0);
    assert.ok(Math.abs(flight.scale - 80 / 132) < 0.002);

    // Source center (566, 339) -> Target center (300, 580) => dx = -266, dy = +241
    assert.equal(flight.dx, -266);
    assert.equal(flight.dy, 241);
  });

  test('computes focal-aligned 2:3 -> 1:1 square FLIP transform on mobile without stretching', () => {
    const sourceRect = { left: 140, top: 200, width: 112, height: 168 };
    const targetRect = { left: 20, top: 480, width: 36, height: 36 };

    const flight = computePortraitFlightTransform(sourceRect, targetRect, {
      sourceRadiusPx: 12,
      targetRadiusPx: 9,
      focalX: 0.5,
      focalY: 0.2,
    });

    assert.ok(flight);
    // Uniform cover scale matches width ratio (36 / 112 = 0.3214) rather than squashing Y
    assert.ok(Math.abs(flight.scale - 36 / 112) < 0.002);
    assert.equal(flight.insetLeft, 0);
    assert.equal(flight.insetRight, 0);
    // Unscaled visible height is 112px out of 168px => 56px cropped (20% top = 11.2, 80% bottom = 44.8)
    assert.ok(Math.abs(flight.insetTop - 11.2) < 0.01);
    assert.ok(Math.abs(flight.insetBottom - 44.8) < 0.01);

    // Verify visible cropped box center lands exactly on target center (38, 498)
    const visibleOffsetY = (flight.insetTop - flight.insetBottom) / 2;
    const landedVisibleCenterY =
      sourceRect.top + sourceRect.height / 2 + flight.dy + visibleOffsetY * flight.scale;
    assert.ok(Math.abs(landedVisibleCenterY - (targetRect.top + targetRect.height / 2)) < 0.05);
  });

  test('builds simplified real timeline map model and centers camera on active branch', () => {
    const chats = [
      { fileName: 'Archive.jsonl', messageCount: 20 },
      { fileName: 'Archive - Branch #1.jsonl', parentChat: 'Archive.jsonl', messageCount: 15 },
      { fileName: 'Archive - Branch #2.jsonl', parentChat: 'Archive.jsonl', messageCount: 8 },
      {
        fileName: 'Archive - Branch #3.jsonl',
        parentChat: 'Archive - Branch #1.jsonl',
        messageCount: 30,
      },
    ];

    const model = buildTimelineEnterMapModel({
      chats,
      activeChatFile: 'Archive - Branch #3.jsonl',
      stageWidth: 118,
      stageHeight: 52,
    });

    assert.equal(model.status, 'ready');
    assert.equal(model.nodes.length, 4);
    assert.equal(model.edges.length, 3);
    assert.equal(model.activeNode?.id, 'Archive - Branch #3.jsonl');

    // Ancestor chain: Archive -> Branch #1 -> Branch #3 are on active path; Branch #2 is muted
    const byId = new Map(model.nodes.map((n) => [n.id, n]));
    assert.equal(byId.get('Archive.jsonl')?.isOnActivePath, true);
    assert.equal(byId.get('Archive - Branch #1.jsonl')?.isOnActivePath, true);
    assert.equal(byId.get('Archive - Branch #3.jsonl')?.isActive, true);
    assert.equal(byId.get('Archive - Branch #2.jsonl')?.isOnActivePath, false);

    // Marks parent fork node and exact spawn edge leading into the newly created branch
    assert.equal(model.parentNode?.id, 'Archive - Branch #1.jsonl');
    const spawnEdges = model.edges.filter((e) => e.isSpawnEdge);
    assert.equal(spawnEdges.length, 1);
    assert.equal(spawnEdges[0].fromId, 'Archive - Branch #1.jsonl');
    assert.equal(spawnEdges[0].toId, 'Archive - Branch #3.jsonl');
    assert.ok(model.spawnStartTransform.includes('translate3d('));
  });

  test('keeps pinTop timeline notifications anchored above standard notifications without overlapping', async () => {
    const { orderAndTrimToasts, enqueueToastItem } = await import(
      '../src/ui/molecules/Toast/toastUtils.js'
    );

    let queue = [];
    queue = enqueueToastItem(queue, {
      id: 'enter-1',
      dedupeKey: 'character-enter-timeline',
      pinTop: true,
      badge: 'Chat #2',
      title: 'Branch #3',
      message: 'Elowen Vane',
    });

    // Subsequent standard notifications must appear BELOW the pinned timeline toast
    queue = enqueueToastItem(queue, {
      id: 'err-1',
      dedupeKey: 'err-1',
      pinTop: false,
      title: 'Saved',
      message: 'Preset updated',
    });
    queue = enqueueToastItem(queue, {
      id: 'err-2',
      dedupeKey: 'err-2',
      pinTop: false,
      title: 'Connection',
      message: 'Synced models',
    });

    assert.deepEqual(
      queue.map((t) => t.id),
      ['enter-1', 'err-2', 'err-1'],
    );

    // Updating the pinned timeline toast resets its cycle without bumping count when resetCount=true
    queue = enqueueToastItem(queue, {
      id: 'enter-1',
      dedupeKey: 'character-enter-timeline',
      pinTop: true,
      resetCount: true,
      badge: 'Chat #2',
      title: 'Branch #4',
      message: 'Elowen Vane',
    });
    assert.equal(queue[0].id, 'enter-1');
    assert.equal(queue[0].title, 'Branch #4');
    assert.equal(queue[0].count, 1);
    assert.equal(queue[0].resetToken, 1);

    const trimmed = orderAndTrimToasts(queue, 3);
    assert.equal(trimmed.length, 3);
    assert.equal(trimmed[0].pinTop, true);
  });
});
