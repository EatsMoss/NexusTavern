import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ASSISTANT_CARD_AVATAR,
  DEFAULT_ASSISTANT_CARD_NAME,
  DEFAULT_RP_CARD_AVATAR,
  DEFAULT_RP_CARD_NAME,
  NEXUS_HIGH_FIRST_INTRO_TITLE,
  buildNexusAssistantCardPngBuffer,
  buildNexusHighCardPngBuffer,
  buildNexusHighCharacterMeta,
} from '../server/defaults/defaultCards.js';
import { isPngBuffer, readCardFromPngBuffer } from '../server/services/pngCardCodec.js';

test('defaultCards — Nexus Assistant & Nexus High PNG Spec v2/v3 cards', async (t) => {
  await t.test('builds valid PNG card for Nexus Assistant with concise persona-free description', () => {
    const buf = buildNexusAssistantCardPngBuffer();
    assert.equal(isPngBuffer(buf), true);
    assert.equal(buf.readUInt32BE(16), 800);
    assert.equal(buf.readUInt32BE(20), 1200);

    const parsed = readCardFromPngBuffer(buf, DEFAULT_ASSISTANT_CARD_AVATAR);
    assert.equal(parsed.name, DEFAULT_ASSISTANT_CARD_NAME);
    assert.equal(parsed.hasCharaChunk, true);
    assert.equal(parsed.hasCcv3Chunk, true);
    assert.ok(parsed.description.length > 20 && parsed.description.length < 320);
    assert.ok(parsed.first_mes.length > 0);
  });

  await t.test('builds valid SFW PNG card for Nexus High with campus exploration start & ceremony mention', () => {
    const buf = buildNexusHighCardPngBuffer();
    assert.equal(isPngBuffer(buf), true);
    assert.equal(buf.readUInt32BE(16), 1024);
    assert.equal(buf.readUInt32BE(20), 1536);

    const parsed = readCardFromPngBuffer(buf, DEFAULT_RP_CARD_AVATAR);
    assert.equal(parsed.name, DEFAULT_RP_CARD_NAME);
    assert.equal(parsed.hasCharaChunk, true);
    assert.equal(parsed.hasCcv3Chunk, true);
    assert.ok(parsed.description.includes('**Takita**'));
    assert.ok(parsed.description.includes('**Fenri**'));
    assert.ok(parsed.description.includes('Mr. Snuffles'));
    assert.ok(parsed.description.includes('students and stuff'));
    assert.ok(parsed.first_mes.toLowerCase().includes('entrance ceremony'));
    assert.ok(parsed.first_mes.toLowerCase().includes('tomato juice'));

    const meta = buildNexusHighCharacterMeta();
    assert.equal(meta.avatar, DEFAULT_RP_CARD_AVATAR);
    assert.equal(meta.introsMeta[0]?.title, NEXUS_HIGH_FIRST_INTRO_TITLE);

    const lowerAll = `${parsed.description}\n${parsed.first_mes}`.toLowerCase();
    for (const nsfwWord of ['dickgirl', 'cock', 'futa', 'masturbat', 'horny', 'semen', 'rape']) {
      assert.equal(lowerAll.includes(nsfwWord), false, `Unexpected NSFW term: ${nsfwWord}`);
    }
  });
});
