# NexusTavern — Classic Macro Compatibility

NexusTavern implements its own modular, isomorphic macro engine in `src/core/macros/`.
It does not load or copy SillyTavern scripts and does not use the Handlebars library.
The compatibility reference is https://docs.sillytavern.app/usage/core-concepts/macros/.

## Syntax

- Names are case-insensitive: `{{user}}`, `{{USER}}`, and `{{ user }}`.
- Arguments support `::`, a space for a single argument, and legacy `:` syntax.
- Nested classic macros are supported, including variable names: `{{getvar::{{char}}_mood}}`.
- Expressions execute left-to-right within each input string.
- Comments use `{{// comment}}` and end at the first `}}`, as in classic syntax.
- `{{trim}}` removes adjacent newlines, not ordinary spaces.
- Legacy name placeholders: `<USER>`, `<BOT>`, `<CHAR>`, `<GROUP>`, `<CHARIFNOTGROUP>`.
- Unknown macros and known macros without available context remain literal text.
- Expansion is bounded to prevent recursive values from hanging the application.

Experimental scoped blocks, conditions, flags, filters, and variable shorthand are
outside this task. Slash commands and third-party extension macros are not implemented.

## Supported families

| Family | Macros |
| --- | --- |
| Names | `user`, `char`, `group`, `groupNotMuted`, `charIfNotGroup`, `notChar` |
| Card and persona | `description`, `personality`, `scenario`, `persona`, `charPrompt`, `charInstruction`, `charDepthPrompt`, `charCreatorNotes`, `charVersion`, `charFirstMessage`, `mesExamplesRaw`, `original` |
| History | `lastMessage`, `lastChatMessage`, `lastUserMessage`, `lastCharMessage`, `lastMessageId`, `allChatRange`, `currentSwipeId`, `lastSwipeId`, `firstIncludedMessageId`, `firstDisplayedMessageId` |
| Variables | `getvar`, `setvar`, `addvar`, `incvar`, `decvar`, `hasvar`, `deletevar`, and their `globalvar` equivalents |
| Random | `random`, `pick`, `roll` |
| Dates | `time`, `date`, `weekday`, `isodate`, `isotime`, `datetimeformat`, `timeDiff`, `idleDuration` |
| Runtime | `model`, `maxPrompt`, `maxContextTokens`, `maxResponseTokens`, `lastGenerationType`, `input`, `isMobile` when supplied by the client |
| Templates | `systemPrompt`, `defaultSystemPrompt`, `authorsNote`, `charAuthorsNote`, `defaultAuthorsNote`, `instruct*`, `chatSeparator`, `chatStart`, `reasoningPrefix`, `reasoningSuffix`, `reasoningSeparator` |
| Utilities | `newline`, `space`, `noop`, `trim`, `reverse`, `outlet` |

`lastChatMessage` is a NexusTavern compatibility alias for ST's `lastMessage`.
`charFirstMessage::0` is the primary greeting; subsequent indices select alternate greetings.
Message IDs are zero-based; swipe IDs are one-based.
`firstIncludedMessageId` is finalized after prompt history budgeting, or `-1` if no history is included.
`firstDisplayedMessageId` is supplied only by the display path.

## Variables and evaluation lifecycle

- Local variables use `chat_metadata.variables` in the ST-compatible JSONL header.
- Global variables use `settings.json -> extension_settings.variables.global`.
- Prompt previews evaluate an isolated variable snapshot and never save it.
- Saved generation output commits variable changes. Empty output and unsaved requests do not.
- A fallback recompiles from persisted state; only the selected successful attempt is saved.
- Display reads variables but suppresses mutation macros, including nested mutation arguments.
- Historical prompt messages are currently evaluated in the compiler's tail-first budget traversal;
  cross-message variable mutation order is not equivalent to a chronological script interpreter.
- Global settings and chat output are separate atomic file writes, not a cross-file transaction.

## Random and date boundaries

`pick` is stable for chat, source ID, position, choices, and optional seed; the specific selection
is not guaranteed to match SillyTavern's hash. No `/reroll-pick` command is provided.
`random` rerolls during prompt compilation. Display random/dice values are deterministic per
chat/source to avoid rerolling on React renders; they are not persisted roll results.
Dice support `NdS`, `dS`, and an optional integer `+K`/`-K`, with bounded dice count;
extended dice grammar is not implemented.

`time::UTC+3` and `time::UTC-03:30` are supported. `isotime` is local `HH:mm`.
Date formatting supports common year/month/day/weekday/hour/minute/second/millisecond,
AM/PM and Unix timestamp tokens, plus `[literal text]`; it is not the full Moment API.
Durations use English human-readable units.

## Explicit limitations

- No Text Completion word-ban backend: `{{banned::word}}` remains literal.
- No image generation subsystem: `{{charPrefix}}` and `{{charNegativePrefix}}` remain literal.
- No ST extension registry: `{{hasExtension::name}}` remains literal unless an explicit registry
  is supplied to the engine. The application does not pretend that ST extensions are installed.
- Group macro values support an explicitly supplied group context; current prompt generation
  is one-on-one. In solo chats, group names resolve to the character name.
- Instruct macros expose selected preset fields; they do not activate Text Completion or apply
  instruct formatting to a Chat Completion request. `mesExamples` currently falls back to raw
  examples, while `mesExamplesRaw` is explicitly raw.
- Outlet content is collected from activated World Info entries with position `7` and
  `outletName`, and inserted only through `{{outlet::key}}`. Cross-outlet references during
  the scan and outlet references in card fields expanded before the scan are not implemented.
- The display path supplies card/persona, history, swipe, model, and saved variable context.
  Generation-only token budgets, Instruct templates, and outlets are not supplied to display;
  those expressions remain literal rather than claiming a value that is unavailable.
- `firstIncludedMessageId` supports direct placeholders in the compiled prompt. Using it
  inside a state-changing macro before budgeting is not supported; it is not a script variable.
- Field editors retain source macros; autocomplete inserts source expressions without evaluating them.

## Editor autocomplete

- Type `{{` to discover implemented classic macros and filter their names as you type.
- Use Up/Down and Enter/Tab, or select with a mouse/touch. Escape dismisses suggestions.
- Shift+Enter, modifier shortcuts and IME composition retain their normal editor behavior.
- Required-argument macros insert `::` and leave the caret before the closing braces.
- Existing closing braces, surrounding text and nested macro expressions are preserved.
- Shared `MarkdownEditor` enables discovery in plain and Live Markdown modes, including
  character definitions, personas, greetings, prompts, World Info and message editing.
- Chat composition, prompt utility templates and Message Recap rules use the same UI-kit
  controller. `MacroInput` and `MacroTextarea` expose `value` / `onValueChange` contracts.
- Suggestions are a non-modal opaque M3 surface anchored at the caret. They keep editor focus
  and adapt to the visual viewport, including the on-screen keyboard, without a modal scrim.
- Runtime/template availability still depends on the evaluation context described above.
- API keys, CSS, regex patterns and ordinary metadata inputs are not macro editors.

## Checks

Run from `C:\AI\bookbound-app`:

```powershell
npm.cmd run lint
npm.cmd test
npm.cmd run build
```

Macro tests cover parsing, context, display, template fields, outlets, history budgeting,
and isolated filesystem persistence without writing to the real user profile.