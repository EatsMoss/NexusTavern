import React from 'react';
import { Input, Textarea } from '../../atoms/Input/Input.jsx';
import {
  SettingsGroup,
  SettingsExpander,
  SettingsSubRow,
} from '../../molecules/SettingsCard/SettingsCard.jsx';

export function PresetPromptsUtilities({ oaiData = {}, patchOaiField }) {
  return (
    <SettingsGroup title="Prompt Utilities & Formats" icon="paragraph">
      <SettingsExpander
        title="Context Wrapping Templates"
        description="Format templates for World Info ({0}), Scenario ({{scenario}}) & Personality ({{personality}})"
        defaultOpen={false}
      >
        <SettingsSubRow
          title="World Info Format ({0})"
          description="Wrapper applied around injected Lorebook / World Info entries"
        >
          <Input
            aria-label="World Info Format ({0})"
            value={oaiData.wi_format || ''}
            onChange={(e) => patchOaiField?.({ wi_format: e.target.value })}
          />
        </SettingsSubRow>

        <SettingsSubRow
          title="Scenario Format ({{scenario}})"
          description="Wrapper applied around the character card Scenario block"
        >
          <Input
            aria-label="Scenario Format ({{scenario}})"
            value={oaiData.scenario_format || ''}
            onChange={(e) => patchOaiField?.({ scenario_format: e.target.value })}
          />
        </SettingsSubRow>

        <SettingsSubRow
          title="Personality Format ({{personality}})"
          description="Wrapper applied around the character card Personality block"
        >
          <Input
            aria-label="Personality Format ({{personality}})"
            value={oaiData.personality_format || ''}
            onChange={(e) => patchOaiField?.({ personality_format: e.target.value })}
          />
        </SettingsSubRow>
      </SettingsExpander>

      <SettingsExpander
        title="Conversation & Continue Nudges"
        description="System boundary markers for new chats, examples, groups & continue generation"
        defaultOpen={false}
      >
        <SettingsSubRow
          title="New Chat & Example Markers"
          description="Inserted at the start of main chat history and before example dialogue blocks"
        >
          <div className="bb-samplers-grid-2col">
            <Input
              label="New Chat Prompt"
              value={oaiData.new_chat_prompt || ''}
              onChange={(e) => patchOaiField?.({ new_chat_prompt: e.target.value })}
            />
            <Input
              label="New Example Chat"
              value={oaiData.new_example_chat_prompt || ''}
              onChange={(e) => patchOaiField?.({ new_example_chat_prompt: e.target.value })}
            />
          </div>
        </SettingsSubRow>

        <SettingsSubRow
          title="Group Chat Markers"
          description="Header and turn nudge injected during multi-character group chats"
        >
          <div className="bb-samplers-grid-2col">
            <Input
              label="New Group Chat Prompt"
              value={oaiData.new_group_chat_prompt || ''}
              onChange={(e) => patchOaiField?.({ new_group_chat_prompt: e.target.value })}
            />
            <Input
              label="Group Nudge Prompt"
              value={oaiData.group_nudge_prompt || ''}
              onChange={(e) => patchOaiField?.({ group_nudge_prompt: e.target.value })}
            />
          </div>
        </SettingsSubRow>

        <SettingsSubRow
          title="Continue Nudge Prompt"
          description="System instruction appended when requesting the AI to continue its last message"
        >
          <Textarea
            aria-label="Continue Nudge Prompt"
            rows={2}
            value={oaiData.continue_nudge_prompt || ''}
            onChange={(e) => patchOaiField?.({ continue_nudge_prompt: e.target.value })}
          />
        </SettingsSubRow>
      </SettingsExpander>
    </SettingsGroup>
  );
}


