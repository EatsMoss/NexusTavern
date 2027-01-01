import React, { useId } from 'react';
import { defaultDecisionTtl } from '@core/chats/decisionContract.js';
import { Input, Textarea } from '@ui/atoms/Input/Input.jsx';
import { Dropdown } from '@ui/molecules/Dropdown/Dropdown.jsx';
import './PromptFields.css';

const roles = ['System', 'User', 'Assistant'].map((label) => ({
  label, value: label.toLowerCase(),
}));
export const emptyPrompt = { role: 'system', depth: -1, ttl: 2, content: '' };

export function promptError({ depth, ttl }) {
  if (!Number.isSafeInteger(depth)) return 'Enter a whole number for depth.';
  if (!Number.isSafeInteger(ttl) || ttl < 1) {
    return 'TTL requires a positive integer.';
  }
}

export function PromptFields({ prompt, onChange, disabled, template = false }) {
  const id = useId();
  const number = (name, min) => ({
    id: `${id}-${name}`, type: 'number', step: 1, min, disabled,
    required: !template, value: prompt[name],
    'aria-invalid': !Number.isSafeInteger(prompt[name]) ||
      prompt[name] < (min ?? -Infinity) || undefined,
    onChange: ({ target }) => onChange({
      [name]: target.value ? target.valueAsNumber : '',
    }),
  });

  return (
    <>
      <Dropdown label="Role" options={roles} value={prompt.role}
        searchable={false} allowStars={false} disabled={disabled}
        onChange={(role) => onChange({ role })} />
      <div className="bb-prompt-fields">
        <Input label="Depth" {...number('depth')}
          hint="0 before the first message, 1 after it. −1 after the last, −2 before it." />
        <Input label="TTL (messages)" {...number('ttl', 1)}
          hint={template
            ? `Default: ${defaultDecisionTtl}. Each new message counts.`
            : 'Your message counts. Use 2 to include the next reply.'} />
      </div>
      <Textarea id={`${id}-content`} label={template ? 'Content' : 'Prompt content'}
        rows={template ? 3 : 2} required={!template} disabled={disabled}
        value={prompt.content} onChange={(e) => onChange({ content: e.target.value })} />
    </>
  );
}
