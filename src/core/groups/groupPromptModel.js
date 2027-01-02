/**
 * Isomorphic Group Chat prompt assembly, auto-naming, and settings normalization.
 * Shared by the server prompt compiler and client Prompt Manager / GroupSheet.
 */
import {
  DEFAULT_GROUP_LIQUID_TEMPLATES,
  renderLiquidTemplateIfLoaded,
} from '../macros/liquidDefaults.js';

export const DEFAULT_GROUP_SYSTEM_PROMPT = [
  'You are roleplaying a group scene with multiple characters in a single cohesive narrative response.',
  'At the very end of your response, append a hidden tag listing the exact card names of the active characters who participated in this message, in the order they first appeared (comma-separated):',
  '<replied_chars>First Character, Second Character</replied_chars>',
  'If no active character appeared in this message, omit the tag. Only list active characters (never include {{user}}).',
].join('\n');

export const GROUP_SUBPROMPTS = Object.freeze({
  descriptions:
    '### This section contains characters descriptions. The AI should accurately convey the original descriptions provided by the system.',
  personalities: '### This section contains characters personalities.',
  scenarios: '### [Story buildup and other miscellaneous information.]',
  examples:
    '### [The information within <Characters_MessagesExamples> is not to be taken literally as what happens within the current story.]',
});

/**
 * Formats the canonical Group Chat display name:
 * - With scenario card: "<Scenario> group: <Member1>, <Member2>"
 * - Without scenario card: "group: <Member1>, <Member2>"
 */
export function formatGroupName({ scenarioName = '', memberNames = [] } = {}) {
  const cleanScenario = String(scenarioName || '').trim();
  const cleanMembers = (Array.isArray(memberNames) ? memberNames : [])
    .map((n) => String(n || '').trim())
    .filter(Boolean);
  const prefix = cleanScenario ? `${cleanScenario} group` : 'group';
  return cleanMembers.length > 0 ? `${prefix}: ${cleanMembers.join(', ')}` : prefix;
}

/**
 * Formats the canonical Group Chat session title / filename prefix:
 * - With scenario card: "<Scenario> group #1"
 * - Without scenario card: "group #1"
 */
export function formatGroupChatTitle({ scenarioName = '', chatNumber = 1 } = {}) {
  const cleanScenario = String(scenarioName || '').trim();
  const number = Number(chatNumber);
  const resolvedNumber = Number.isSafeInteger(number) && number > 0 ? number : 1;
  const prefix = cleanScenario ? `${cleanScenario} group` : 'group';
  return `${prefix} #${resolvedNumber}`;
}

/**
 * Normalizes group prompt configuration fields from a group JSON record.
 */
export function normalizeGroupPromptSettings(group = {}) {
  return {
    scenarioCard: String(group?.scenarioCard ?? group?.scenario_card ?? '').trim(),
    lorebook: String(group?.lorebook ?? group?.world ?? '').trim(),
    customName: Boolean(group?.customName ?? group?.bb_custom_name),
    scenarioOverride: String(group?.scenarioOverride ?? group?.scenario_override ?? '').trim(),
    subprompts:
      group?.subprompts !== undefined
        ? Boolean(group.subprompts)
        : group?.bb_subprompts !== undefined
          ? Boolean(group.bb_subprompts)
          : true,
    excludeExamples:
      group?.excludeExamples !== undefined
        ? Boolean(group.excludeExamples)
        : Boolean(group?.bb_exclude_examples),
    systemPromptEnabled:
      group?.systemPromptEnabled !== undefined
        ? Boolean(group.systemPromptEnabled)
        : group?.bb_group_system_prompt_enabled !== undefined
          ? Boolean(group.bb_group_system_prompt_enabled)
          : true,
    systemPrompt:
      typeof (group?.systemPrompt ?? group?.bb_group_system_prompt) === 'string' &&
      String(group?.systemPrompt ?? group?.bb_group_system_prompt).trim()
        ? String(group?.systemPrompt ?? group?.bb_group_system_prompt)
        : DEFAULT_GROUP_SYSTEM_PROMPT,
    joinPrefix: String(group?.joinPrefix ?? group?.generation_mode_join_prefix ?? ''),
    joinSuffix: String(group?.joinSuffix ?? group?.generation_mode_join_suffix ?? ''),
  };
}

/**
 * Resolves a safe display/tag name for a character card.
 */
export function resolveGroupMemberTagName(card = {}) {
  const rawName = String(card?.name || '').trim();
  if (rawName) return rawName;
  const avatar = String(card?.avatar || card?.id || '').trim();
  return avatar.replace(/\.[^.]+$/, '') || 'Character';
}

function wrapMemberField(name, rawValue, { joinPrefix = '', joinSuffix = '' } = {}) {
  const value = String(rawValue || '').trim();
  if (!value) return '';
  const parts = [];
  if (joinPrefix) parts.push(joinPrefix);
  parts.push(`#${name}`);
  parts.push(`<${name}>`);
  parts.push(value);
  parts.push(`</${name}>`);
  parts.push('- - -');
  if (joinSuffix) parts.push(joinSuffix);
  return parts.join('\n');
}

function wrapSection(tagName, items, { subprompt = '', prependStart = false } = {}) {
  const nonEmpty = items.filter(Boolean);
  if (nonEmpty.length === 0) return '';
  const lines = [];
  if (prependStart) lines.push('<START>');
  lines.push(`<${tagName}>`);
  if (subprompt) {
    lines.push('');
    lines.push(subprompt);
  }
  lines.push(nonEmpty.join('\n'));
  lines.push(`</${tagName}>`);
  return lines.join('\n');
}

/**
 * Builds structured, clearly delimited group character card prompt blocks
 * (Descriptions, Personalities, Scenarios, Dialogue Examples) for all active
 * members in their configured roster order, plus an optional dedicated Scenario card.
 */
export function buildGroupCharacterCards(
  orderedMemberCards = [],
  {
    scenarioCard = null,
    disabledMembers = [],
    forcedSpeakerAvatar = '',
    scenarioOverride = '',
    subprompts = true,
    excludeExamples = false,
    joinPrefix = '',
    joinSuffix = '',
    groupName = '',
    userName = '',
    liquidTemplates = null,
  } = {},
) {
  const disabledSet = new Set(
    (Array.isArray(disabledMembers) ? disabledMembers : []).map((x) => String(x || '').trim()),
  );
  const forcedAvatar = String(forcedSpeakerAvatar || '').trim();

  const activeMembers = [];
  const descriptions = [];
  const personalities = [];
  const scenarios = [];
  const examples = [];

  for (const card of Array.isArray(orderedMemberCards) ? orderedMemberCards : []) {
    if (!card || typeof card !== 'object') continue;
    const avatarKey = String(card.avatar || card.id || '').trim();
    if (avatarKey && disabledSet.has(avatarKey) && avatarKey !== forcedAvatar) {
      continue;
    }

    const name = resolveGroupMemberTagName(card);
    activeMembers.push({
      avatar: avatarKey,
      name,
      card,
    });

    const descBlock = wrapMemberField(name, card.description, { joinPrefix, joinSuffix });
    if (descBlock) descriptions.push(descBlock);

    const persBlock = wrapMemberField(name, card.personality, { joinPrefix, joinSuffix });
    if (persBlock) personalities.push(persBlock);

    const scenBlock = wrapMemberField(name, card.scenario, { joinPrefix, joinSuffix });
    if (scenBlock) scenarios.push(scenBlock);

    const exBlock = wrapMemberField(name, card.mes_example, { joinPrefix, joinSuffix });
    if (exBlock) examples.push(exBlock);
  }

  // Combine optional scenario card text with explicit scenarioOverride
  const scenarioCardParts = [];
  if (scenarioCard && typeof scenarioCard === 'object') {
    const sDesc = String(scenarioCard.description || '').trim();
    const sScen = String(scenarioCard.scenario || '').trim();
    if (sDesc) scenarioCardParts.push(sDesc);
    if (sScen && sScen !== sDesc) scenarioCardParts.push(sScen);
  }
  const cleanScenarioOverride = [
    ...scenarioCardParts,
    String(scenarioOverride || '').trim(),
  ]
    .filter(Boolean)
    .join('\n\n')
    .trim();

  if (liquidTemplates?.enabled) {
    const liquidChars = activeMembers.map((m) => ({
      id: m.avatar,
      avatar: m.avatar,
      name: m.name,
      nickname: String(m.card?.nickname || ''),
      description: String(m.card?.description || ''),
      personality: String(m.card?.personality || ''),
      scenario: String(m.card?.scenario || ''),
      mes_example: String(m.card?.mes_example || ''),
    }));
    const liquidCtx = {
      characters: liquidChars,
      members: activeMembers.map((m) => m.name),
      group: String(groupName || ''),
      user: String(userName || ''),
      scenario_card: scenarioCard
        ? {
            id: String(scenarioCard.avatar || scenarioCard.id || ''),
            name: resolveGroupMemberTagName(scenarioCard),
            description: String(scenarioCard.description || ''),
            scenario: String(scenarioCard.scenario || ''),
          }
        : null,
      scenario_override: cleanScenarioOverride,
      settings: {
        subprompts: Boolean(subprompts),
        exclude_examples: Boolean(excludeExamples),
      },
    };
    const tpls = liquidTemplates.groupTemplates || DEFAULT_GROUP_LIQUID_TEMPLATES;
    const renderSlot = (key, fallback) => {
      const tpl = tpls[key] || DEFAULT_GROUP_LIQUID_TEMPLATES[key];
      const res = renderLiquidTemplateIfLoaded(tpl, liquidCtx);
      return res.ok ? res.output.trim() : fallback;
    };

    const fallbackDesc = wrapSection('Characters_descriptions', descriptions, {
      subprompt: subprompts ? GROUP_SUBPROMPTS.descriptions : '',
    });
    const fallbackPers = wrapSection('Characters_personalities', personalities, {
      subprompt: subprompts ? GROUP_SUBPROMPTS.personalities : '',
    });
    const fallbackScen = cleanScenarioOverride
      ? cleanScenarioOverride
      : wrapSection('Characters_Scenarios', scenarios, {
          subprompt: subprompts ? GROUP_SUBPROMPTS.scenarios : '',
        });
    const fallbackEx = excludeExamples
      ? ''
      : wrapSection('Characters_MessagesExamples', examples, {
          subprompt: subprompts ? GROUP_SUBPROMPTS.examples : '',
          prependStart: true,
        });

    return {
      activeMembers,
      activeMemberNames: activeMembers.map((m) => m.name),
      description: renderSlot('description', fallbackDesc),
      personality: renderSlot('personality', fallbackPers),
      scenario: renderSlot('scenario', fallbackScen),
      examples: renderSlot('examples', fallbackEx),
    };
  }

  const descriptionText = wrapSection('Characters_descriptions', descriptions, {
    subprompt: subprompts ? GROUP_SUBPROMPTS.descriptions : '',
  });

  const personalityText = wrapSection('Characters_personalities', personalities, {
    subprompt: subprompts ? GROUP_SUBPROMPTS.personalities : '',
  });

  const scenarioText = cleanScenarioOverride
    ? cleanScenarioOverride
    : wrapSection('Characters_Scenarios', scenarios, {
        subprompt: subprompts ? GROUP_SUBPROMPTS.scenarios : '',
      });

  const examplesText = excludeExamples
    ? ''
    : wrapSection('Characters_MessagesExamples', examples, {
        subprompt: subprompts ? GROUP_SUBPROMPTS.examples : '',
        prependStart: true,
      });

  return {
    activeMembers,
    activeMemberNames: activeMembers.map((m) => m.name),
    description: descriptionText,
    personality: personalityText,
    scenario: scenarioText,
    examples: examplesText,
  };
}

/**
 * Formats the Group Chat inline character tag instruction with the current active roster.
 */
export function buildGroupSystemInstruction({
  systemPrompt = DEFAULT_GROUP_SYSTEM_PROMPT,
  groupName = '',
  activeMemberNames = [],
} = {}) {
  const base = String(systemPrompt || '').trim();
  if (!base) return '';
  const rosterLine =
    Array.isArray(activeMemberNames) && activeMemberNames.length > 0
      ? `\nActive characters in "${groupName || 'Group'}" (use these exact names in <replied_chars>): ${activeMemberNames.join(', ')}.`
      : '';
  return `${base}${rosterLine}`;
}
