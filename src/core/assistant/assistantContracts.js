/**
 * Isomorphic contracts for NexusTavern Assistant Mode (home screen, non-RP chat,
 * and autonomous in-app agent harness).
 */

export const ASSISTANT_AVATAR_ID = '__nexustavern_assistant__';
export const ASSISTANT_DISPLAY_NAME = 'Assistant';
export const ASSISTANT_PRESET_NAME = 'NexusTavern - Base Assistant';
export const ASSISTANT_GREETING_SUBTITLE = 'Wonderful. How can I help you?';

export function isAssistantAvatar(value) {
  return String(value || '').trim() === ASSISTANT_AVATAR_ID;
}

export const ASSISTANT_LOREBOOK_EXAMPLE_PROMPT =
  'Help me build a detailed lorebook for Deltarune covering main characters, locations, mechanics, and key story lore.';

export const ASSISTANT_APP_QUESTION_PROMPT =
  'What can you help me do inside NexusTavern, and how do lorebooks and app settings work here?';

export const ASSISTANT_TOOL_NAMES = Object.freeze([
  'ask_user_questions',
  'update_agent_plan',
  'search_web',
  'list_lorebooks',
  'get_lorebook',
  'create_lorebook',
  'upsert_lorebook_entries',
  'delete_lorebook_entries',
  'update_lorebook_settings',
  'get_app_settings',
  'update_app_settings',
]);

export const ASSISTANT_AGENT_TOOL_DEFINITIONS = Object.freeze([
  {
    name: 'ask_user_questions',
    description:
      'Pause execution and ask the user 1 to 4 concise clarifying questions with selectable options (plus optional custom answer). Use this before starting large or ambiguous tasks like building a lorebook or changing multiple settings, or whenever a design choice needs user input.',
    parameters: {
      type: 'object',
      properties: {
        intro: {
          type: 'string',
          description: 'Optional brief one-sentence intro shown above the questions.',
        },
        questions: {
          type: 'array',
          description: '1 to 4 structured questions for the user.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Short unique identifier for this question.' },
              question: { type: 'string', description: 'Clear, concise question text.' },
              multiSelect: {
                type: 'boolean',
                description: 'True if the user may pick multiple options.',
              },
              options: {
                type: 'array',
                description: '2 to 5 concise selectable answer choices.',
                items: { type: 'string' },
              },
            },
            required: ['question', 'options'],
          },
        },
      },
      required: ['questions'],
    },
  },
  {
    name: 'update_agent_plan',
    description:
      'Create or update the visible task checklist for a multi-step task so the user can follow your progress.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short title for the task plan.' },
        steps: {
          type: 'array',
          description: 'Ordered checklist steps (2 to 10 items).',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Concise step description.' },
              status: {
                type: 'string',
                enum: ['pending', 'in_progress', 'done', 'skipped'],
              },
            },
            required: ['title', 'status'],
          },
        },
      },
      required: ['steps'],
    },
  },
  {
    name: 'search_web',
    description:
      'Search the public web, Wikipedia, or Fandom wikis for up-to-date information and URLs. Follow up with fetch_web_content on the best URLs to read full articles.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query keywords.' },
        source: {
          type: 'string',
          enum: ['auto', 'web', 'wikipedia', 'fandom'],
          description: 'Preferred source. Use wikipedia or fandom for game/fiction lore.',
        },
        wikiSubdomain: {
          type: 'string',
          description:
            'Optional Fandom wiki subdomain (e.g. "deltarune" for deltarune.fandom.com) when source is "fandom".',
        },
        limit: {
          type: 'integer',
          description: 'Maximum results to return (1-8, default 5).',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'list_lorebooks',
    description: 'List all existing lorebooks (World Info books) in NexusTavern with entry counts and bindings.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_lorebook',
    description: 'Read a lorebook by name, returning its entries and metadata.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Lorebook name.' },
        includeContent: {
          type: 'boolean',
          description: 'If true, include full entry content (truncated if very large). Default true.',
        },
      },
      required: ['name'],
    },
  },
  {
    name: 'create_lorebook',
    description: 'Create a new lorebook (World Info book), optionally with initial entries and global activation.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Name for the new lorebook.' },
        activateGlobally: {
          type: 'boolean',
          description: 'If true, enable this lorebook globally right away.',
        },
        entries: {
          type: 'array',
          description: 'Optional initial lore entries.',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Entry title/comment.' },
              keys: {
                type: 'array',
                items: { type: 'string' },
                description: 'Primary trigger keywords.',
              },
              secondaryKeys: {
                type: 'array',
                items: { type: 'string' },
                description: 'Optional secondary keywords.',
              },
              content: { type: 'string', description: 'Lore entry body text.' },
              constant: { type: 'boolean', description: 'Always active regardless of keywords.' },
              order: { type: 'integer', description: 'Insertion order (default 100).' },
              position: {
                type: 'integer',
                description: '0=Before Char, 1=After Char, 4=At Depth. Default 0.',
              },
              depth: { type: 'integer', description: 'Injection depth when position=4 (default 4).' },
              disable: { type: 'boolean', description: 'Whether entry starts disabled.' },
            },
            required: ['title', 'content'],
          },
        },
      },
      required: ['name'],
    },
  },
  {
    name: 'upsert_lorebook_entries',
    description:
      'Add new entries or update existing entries (matched by uid or title) in a lorebook. Can batch multiple entries in one call.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Target lorebook name.' },
        createIfMissing: {
          type: 'boolean',
          description: 'If true, create the lorebook automatically if it does not exist yet.',
        },
        entries: {
          type: 'array',
          description: 'One or more lore entries to add or update.',
          items: {
            type: 'object',
            properties: {
              uid: { type: 'integer', description: 'Optional existing entry UID to update.' },
              title: { type: 'string', description: 'Entry title/comment.' },
              keys: { type: 'array', items: { type: 'string' }, description: 'Primary trigger keywords.' },
              secondaryKeys: { type: 'array', items: { type: 'string' } },
              content: { type: 'string', description: 'Lore entry body text.' },
              constant: { type: 'boolean' },
              order: { type: 'integer' },
              position: { type: 'integer' },
              depth: { type: 'integer' },
              disable: { type: 'boolean' },
            },
            required: ['title', 'content'],
          },
        },
      },
      required: ['name', 'entries'],
    },
  },
  {
    name: 'delete_lorebook_entries',
    description: 'Delete specific entries from a lorebook by UID or title.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Target lorebook name.' },
        uids: { type: 'array', items: { type: 'integer' }, description: 'Entry UIDs to remove.' },
        titles: { type: 'array', items: { type: 'string' }, description: 'Entry titles to remove.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'update_lorebook_settings',
    description: 'Toggle whether a lorebook is globally active or update global World Info scan settings.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Optional lorebook name to toggle global activation.' },
        activateGlobally: { type: 'boolean', description: 'Enable or disable the named lorebook globally.' },
        depth: { type: 'integer', description: 'Default scan depth (0-100).' },
        budgetPercent: { type: 'integer', description: 'Context budget percent (1-100).' },
        recursive: { type: 'boolean', description: 'Enable recursive lore scanning.' },
      },
    },
  },
  {
    name: 'get_app_settings',
    description: 'Read current NexusTavern appearance, layout, and Chat & AI settings, plus available built-in theme presets.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'update_app_settings',
    description:
      'Update NexusTavern appearance, layout, or Chat & AI settings immediately. Only include fields you want to change.',
    parameters: {
      type: 'object',
      properties: {
        themePresetId: { type: 'string', description: 'Built-in or custom theme preset ID to apply.' },
        chatMessageStyle: {
          type: 'string',
          enum: ['classic', 'boxed', 'bubbles', 'minimal'],
          description: 'Chat message visual style.',
        },
        chatColumnMaxWidth: { type: 'integer', description: 'Max chat column width in pixels (560-1400).' },
        fontSize: { type: 'number', description: 'Base chat font size in pixels (12-24).' },
        lineHeight: { type: 'number', description: 'Chat line height (1.2-2.2).' },
        gpuMode: { type: 'string', enum: ['auto', 'high', 'low'], description: 'Visual effects GPU mode.' },
        enterToSend: {
          type: 'string',
          enum: ['enter', 'ctrl_enter'],
          description: 'Keyboard shortcut to send messages.',
        },
        showMessageTokens: { type: 'boolean', description: 'Show token counts on messages.' },
        showMessageTimer: { type: 'boolean', description: 'Show generation duration/speed badges.' },
        autoFixMarkdown: { type: 'boolean', description: 'Auto-fix generated Markdown formatting.' },
        autoScrollOnStream: { type: 'boolean', description: 'Auto-scroll chat during streaming.' },
        completionSoundEnabled: { type: 'boolean', description: 'Play chime when generation finishes.' },
      },
    },
  },
]);

export function normalizeAgentActivity(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const plan =
    raw.plan && typeof raw.plan === 'object' && Array.isArray(raw.plan.steps)
      ? {
          title: String(raw.plan.title || 'Task Plan'),
          steps: raw.plan.steps
            .filter((s) => s && typeof s.title === 'string' && s.title.trim())
            .slice(0, 12)
            .map((s) => ({
              title: s.title.trim(),
              status: ['pending', 'in_progress', 'done', 'skipped'].includes(s.status)
                ? s.status
                : 'pending',
            })),
        }
      : null;

  const actions = Array.isArray(raw.actions)
    ? raw.actions
        .filter((a) => a && typeof a === 'object')
        .slice(0, 40)
        .map((a) => ({
          id: String(a.id || ''),
          tool: String(a.tool || ''),
          status: ['running', 'success', 'failed', 'reverted'].includes(a.status) ? a.status : 'success',
          title: String(a.title || a.tool || 'Action'),
          summary: String(a.summary || ''),
          targetType: a.targetType ? String(a.targetType) : '',
          targetId: a.targetId ? String(a.targetId) : '',
          undo: a.undo && typeof a.undo === 'object' ? a.undo : null,
        }))
    : [];

  const questionPrompt =
    raw.questionPrompt && typeof raw.questionPrompt === 'object' && Array.isArray(raw.questionPrompt.questions)
      ? {
          callId: String(raw.questionPrompt.callId || ''),
          intro: String(raw.questionPrompt.intro || ''),
          answered: Boolean(raw.questionPrompt.answered),
          answers: raw.questionPrompt.answers && typeof raw.questionPrompt.answers === 'object'
            ? raw.questionPrompt.answers
            : null,
          questions: raw.questionPrompt.questions
            .filter((q) => q && typeof q.question === 'string' && Array.isArray(q.options))
            .slice(0, 4)
            .map((q, idx) => ({
              id: String(q.id || `q_${idx + 1}`),
              question: q.question.trim(),
              multiSelect: Boolean(q.multiSelect),
              options: q.options.map((o) => String(o || '').trim()).filter(Boolean).slice(0, 6),
            })),
        }
      : null;

  if (!plan && actions.length === 0 && !questionPrompt) return null;
  return { plan, actions, questionPrompt };
}
