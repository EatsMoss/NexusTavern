import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePromptNameAndEmoji,
  sanitizeXmlTagName,
  createNewPromptEntry,
  createNewXmlGroupPair,
  buildPromptTree,
  flattenPromptTree,
  resolvePromptEditorTarget,
  applyEditedPromptToOrdered,
  buildExtensionInjectedPrompts,
  buildExtensionPromptConfigPatch,
  computeTotalEnabledTreeTokens,
  MESSAGE_RECAP_OPENING_PROMPT_ID,
  MESSAGE_RECAP_CLOSING_PROMPT_ID,
} from '../src/core/presets/promptGroupsModel.js';
import { normalizeRecapConfig } from '../src/core/recap/recapEngine.js';
import { estimateHistorySliceTokenBreakdown } from '../src/core/presets/tokenEstimator.js';
import { normalizeRegexScript, REGEX_PLACEMENT } from '../src/core/regex/regexEngine.js';

describe('promptGroupsModel — SillyTavern + BookboundUI XML group round-trip', () => {
  it('extracts leading emojis & trims Braille blanks while leaving grp_XXXX markers untouched', () => {
    const norm = normalizePromptNameAndEmoji('\u2800\u2800🎭 Character Voice Rules');
    assert.equal(norm.bb_icon, '🎭');
    assert.equal(norm.name, 'Character Voice Rules');

    const groupMarker = normalizePromptNameAndEmoji('▼ [grp_0001] <system_rules>', '📜');
    assert.equal(groupMarker.name, '▼ [grp_0001] <system_rules>');
    assert.equal(groupMarker.bb_icon, '📜');

    assert.equal(sanitizeXmlTagName('  <Core Lore & Rules!> '), 'core_lore_rules');
    assert.equal(sanitizeXmlTagName('123-tag'), 'grp_123-tag');
  });

  it('round-trips Level 1 & nested Level 2 XML prompt groups (`grp_XXXX`) with role/injection inheritance', () => {
    const outerPair = createNewXmlGroupPair([], 'world_frame');
    outerPair.openPrompt.content = 'Preamble text\n<world_frame>';
    outerPair.closePrompt.content = '</world_frame>\nPostamble text';
    outerPair.openPrompt.role = 'user';
    outerPair.openPrompt.injection_position = 1;
    outerPair.openPrompt.injection_depth = 2;
    outerPair.openPrompt.injection_order = 85;
    outerPair.openPrompt.bb_icon = '🌍';

    const innerOpen = createNewPromptEntry({
      identifier: 'inner_open',
      name: '▽ [grp_0002] <sub_rules>',
      content: '<sub_rules>',
      enabled: true,
    });
    const innerChild = createNewPromptEntry({
      identifier: 'inner_prompt',
      name: '⚔️ Combat Pacing',
      content: 'Keep exchanges grounded and tactical.',
      role: 'system',
      enabled: true,
    });
    const innerClose = createNewPromptEntry({
      identifier: 'inner_close',
      name: '[△ grp_0002] </sub_rules>',
      content: '</sub_rules>',
      enabled: true,
    });
    const chatHistoryMarker = createNewPromptEntry({
      identifier: 'chatHistory',
      name: 'Chat History',
      marker: true,
      enabled: false,
    });

    const initialList = [
      outerPair.openPrompt,
      innerOpen,
      innerChild,
      innerClose,
      outerPair.closePrompt,
      chatHistoryMarker,
    ];

    const tree = buildPromptTree(initialList, { chatHistoryTokens: 320 });
    assert.equal(tree.length, 2);
    assert.equal(tree[0].type, 'group');
    assert.equal(tree[0].groupId, 'grp_0001');
    assert.equal(tree[0].xmlTag, 'world_frame');
    assert.equal(tree[0].preamble, 'Preamble text');
    assert.equal(tree[0].postamble, 'Postamble text');
    assert.equal(tree[0].bb_icon, '🌍');
    assert.equal(tree[0].hasSubgroups, true);
    assert.equal(tree[0].children[0].type, 'group');
    assert.equal(tree[0].children[0].level, 2);
    assert.equal(tree[0].children[0].groupId, 'grp_0002');

    const flattened = flattenPromptTree(tree);
    assert.equal(flattened.length, 6);
    assert.equal(flattened[0].name, '▼ [grp_0001] <world_frame>');
    assert.equal(flattened[0].content, 'Preamble text\n<world_frame>');
    assert.equal(flattened[1].name, '▽ [grp_0002] <sub_rules>');
    assert.equal(flattened[2].name, 'Combat Pacing');
    assert.equal(flattened[2].bb_icon, '⚔️');
    assert.equal(flattened[2].role, 'user');
    assert.equal(flattened[2].injection_position, 1);
    assert.equal(flattened[2].injection_depth, 2);
    assert.equal(flattened[2].injection_order, 85);
    assert.equal(flattened[3].name, '[△ grp_0002] </sub_rules>');
    assert.equal(flattened[4].name, '[▲ grp_0001] </world_frame>');
    assert.equal(flattened[4].content, '</world_frame>\nPostamble text');
    assert.equal(flattened[5].identifier, 'chatHistory');
    assert.equal(flattened[5].enabled, true);
  });

  it('computes accurate Recap token savings even with ungrouped <story|ru> regex and Braille spaces', () => {
    const recapCfg = normalizeRecapConfig({
      schemaVersion: 2,
      enabled: true,
      stripEnabled: true,
      keepFullDepth: 2,
      stripFindRegex: '/(`{3})?\\s*<story|ru>[\\s\\S]*?<\\/story|ru>\\s?(`{3})?\\s*/gi',
    });
    assert.equal(
      recapCfg.stripFindRegex,
      '/(`{3})?\\s*<(?:story|ru)>[\\s\\S]*?<\\/(?:story|ru)>\\s?(`{3})?\\s*/gi',
    );

    const brailleSpaceScript = normalizeRegexScript({
      id: 'space_user',
      scriptName: 'space_user',
      findRegex: '/ /g',
      replaceString: '\u2800',
      placement: [REGEX_PLACEMENT.USER_INPUT],
      promptOnly: true,
      disabled: false,
    });

    const history = [
      {
        isUser: false,
        text: '<story>\nДлинный подробный русский отыгрыш на много предложений, который должен вырезаться рекапом для экономии контекста в старых сообщениях.\n</story>\n<recap>\nShort English summary.\n</recap>',
      },
      { isUser: true, text: 'Я внимательно слушаю её ответ и делаю шаг вперёд.' },
      { isUser: false, text: 'Latest uncompressed reply.' },
      { isUser: true, text: 'Latest user turn.' },
    ];

    const breakdown = estimateHistorySliceTokenBreakdown(
      history,
      { charName: 'Aika', userName: 'Player' },
      { regexScripts: [brailleSpaceScript], recapConfig: recapCfg },
    );

    assert.ok(breakdown.savedTokens >= 40, `Expected >=40 saved tokens, got ${breakdown.savedTokens}`);
    assert.ok(breakdown.activeTokens < breakdown.rawTokens);
  });

  it('assigns a valid unique identifier when duplicating a prompt with identifier: undefined and recovers missing IDs', () => {
    const sourcePrompt = createNewPromptEntry({
      identifier: 'main',
      name: 'Main',
      defaultName: 'Main Prompt',
      content: 'Write vividly.',
      system_prompt: true,
    });

    const cloned = createNewPromptEntry({
      ...sourcePrompt,
      identifier: undefined,
      defaultName: null,
      name: `${sourcePrompt.name} (Copy)`,
      system_prompt: false,
      marker: false,
    });

    assert.equal(typeof cloned.identifier, 'string');
    assert.ok(cloned.identifier.length > 0);
    assert.notEqual(cloned.identifier, sourcePrompt.identifier);
    assert.equal(cloned.defaultName, null);

    // Also verify recovery of an already-saved draft entry missing `identifier`
    const legacyBrokenCopy = {
      name: 'Main (Copy)',
      role: 'system',
      content: 'Legacy copy without id',
      enabled: true,
    };
    const list = [sourcePrompt, legacyBrokenCopy];
    const tree = buildPromptTree(list);
    assert.equal(tree[1].prompt.identifier, 'pm_recovered_2');

    const resolved = resolvePromptEditorTarget(list, {
      mode: 'prompt',
      id: tree[1].prompt.identifier,
    });
    assert.ok(resolved);
    assert.equal(resolved.target.name, 'Main (Copy)');

    const updatedList = applyEditedPromptToOrdered(list, {
      ...resolved.target,
      content: 'Edited legacy copy content',
    });
    assert.equal(updatedList[1].identifier, 'pm_recovered_2');
    assert.equal(updatedList[1].content, 'Edited legacy copy content');
  });

  it('builds editable extension inject prompt entries at their configured anchors when Message Recap is enabled', () => {
    const disabledEntries = buildExtensionInjectedPrompts({
      charName: 'Elowen',
      userName: 'Traveler',
      recapConfig: { enabled: false, openingEnabled: true, closingEnabled: true },
    });
    assert.equal(disabledEntries.length, 0);

    const activeEntries = buildExtensionInjectedPrompts({
      charName: 'Elowen',
      userName: 'Traveler',
      recapConfig: {
        enabled: true,
        openingEnabled: true,
        openingRole: 'system',
        openingPosition: 'before_history',
        openingPrompt: 'Write <story> and <recap> for {{char}} and {{user}}.',
        closingEnabled: true,
        closingRole: 'user',
        closingPosition: 'after_all',
        closingPrompt: 'Remember the <recap> block.',
      },
    });
    assert.equal(activeEntries.length, 2);

    assert.equal(activeEntries[0].id, MESSAGE_RECAP_OPENING_PROMPT_ID);
    assert.equal(activeEntries[0].extensionIcon, 'scissors');
    assert.equal(activeEntries[0].slotAnchor, 'before_chat_history');
    assert.equal(activeEntries[0].prompt.role, 'system');
    assert.equal(activeEntries[0].prompt.injection_position, 0);
    assert.ok(activeEntries[0].tokens > 0);

    assert.equal(activeEntries[1].id, MESSAGE_RECAP_CLOSING_PROMPT_ID);
    assert.equal(activeEntries[1].extensionIcon, 'scissors');
    assert.equal(activeEntries[1].slotAnchor, 'after_all');
    assert.equal(activeEntries[1].prompt.role, 'user');
    assert.equal(activeEntries[1].prompt.injection_position, 0);
    assert.ok(activeEntries[1].tokens > 0);

    const depthEntries = buildExtensionInjectedPrompts({
      recapConfig: {
        enabled: true,
        openingEnabled: true,
        openingPosition: 'depth',
        openingDepth: 5,
        closingEnabled: true,
        closingPosition: 'depth',
        closingDepth: 1,
      },
    });
    assert.equal(depthEntries[0].slotAnchor, 'before_chat_history');
    assert.equal(depthEntries[0].prompt.injection_position, 1);
    assert.equal(depthEntries[0].prompt.injection_depth, 5);

    assert.equal(depthEntries[1].slotAnchor, 'after_chat_history');
    assert.equal(depthEntries[1].prompt.injection_position, 1);
    assert.equal(depthEntries[1].prompt.injection_depth, 1);

    const tree = buildPromptTree([
      createNewPromptEntry({
        identifier: 'main',
        name: 'Main',
        content: 'Base system rules',
        enabled: true,
      }),
    ]);
    const baseTokens = computeTotalEnabledTreeTokens(tree, {});
    const withRecapTokens = computeTotalEnabledTreeTokens(tree, {
      recapConfig: {
        enabled: true,
        openingEnabled: true,
        closingEnabled: true,
      },
    });
    assert.ok(withRecapTokens > baseTokens);

    // Resolve extension prompt target for editing in PromptEditorSheet
    const tokenCtx = {
      recapConfig: {
        enabled: true,
        openingEnabled: true,
        openingRole: 'system',
        openingPosition: 'before_history',
        openingPrompt: 'Custom opening protocol',
        closingEnabled: true,
        closingRole: 'user',
        closingPosition: 'depth',
        closingDepth: 3,
        closingPrompt: 'Custom closing reminder',
      },
    };
    const openingTarget = resolvePromptEditorTarget(
      [],
      { mode: 'prompt', id: MESSAGE_RECAP_OPENING_PROMPT_ID },
      tokenCtx,
    );
    assert.ok(openingTarget);
    assert.equal(openingTarget.target.isExtensionInject, true);
    assert.equal(openingTarget.target.content, 'Custom opening protocol');

    const openingPatch = buildExtensionPromptConfigPatch({
      ...openingTarget.target,
      role: 'user',
      injection_position: 1,
      injection_depth: 6,
      content: 'Updated opening rules from PromptEditorSheet',
    });
    assert.deepEqual(openingPatch, {
      extensionId: 'recap',
      patch: {
        openingRole: 'user',
        openingPosition: 'depth',
        openingDepth: 6,
        openingPrompt: 'Updated opening rules from PromptEditorSheet',
        openingEnabled: true,
      },
    });

    const closingTarget = resolvePromptEditorTarget(
      [],
      { mode: 'prompt', id: MESSAGE_RECAP_CLOSING_PROMPT_ID },
      tokenCtx,
    );
    assert.ok(closingTarget);
    assert.equal(closingTarget.target.injection_position, 1);
    assert.equal(closingTarget.target.injection_depth, 3);

    const closingPatch = buildExtensionPromptConfigPatch({
      ...closingTarget.target,
      role: 'system',
      injection_position: 0,
      content: 'Updated closing reminder from PromptEditorSheet',
    });
    assert.deepEqual(closingPatch, {
      extensionId: 'recap',
      patch: {
        closingRole: 'system',
        closingPosition: 'after_all',
        closingPrompt: 'Updated closing reminder from PromptEditorSheet',
        closingEnabled: true,
      },
    });
  });
});
