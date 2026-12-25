import React, { useId } from 'react';
import { Input, Textarea } from '@ui/atoms/Input/Input.jsx';
import { Dropdown } from '@ui/molecules/Dropdown/Dropdown.jsx';
import './PromptFields.css';

const roles = ['System', 'User', 'Assistant'].map((label) => ({
  label, value: label.toLowerCase(),
}));
export const emptyPrompt = { role: 'system', depth: -1, ttl: 2, content: '' };

export function promptError({ depth, ttl }) {
  if (!Number.isSafeInteger(depth) || depth >= 0) {
    return 'Depth requires a negative integer.';
  }
  if (!Number.isSafeInteger(ttl) || ttl < 1) {
    return 'TTL requires a positive integer.';
  }
}

export function PromptFields({ prompt, onChange, disabled, template = false }) {
  const id = useId();
  const number = (name, bounds) => ({
    id: `${id}-${name}`, type: 'number', step: 1, ...bounds, disabled,
    required: !template, value: prompt[name],
    'aria-invalid': !Number.isSafeInteger(prompt[name]) ||
      prompt[name] < (bounds.min ?? -Infinity) ||
      prompt[name] > (bounds.max ?? Infinity) || undefined,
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
        <Input label="Depth" hint="−1 after the last message."
          {...number('depth', { max: -1 })} />
        <Input label={template ? 'TTL' : 'TTL (messages)'}
          {...number('ttl', { min: 1 })}
          hint={template ? 'Positive integer. Default: 2.' : undefined} />
      </div>
      <Textarea id={`${id}-content`} label={template ? 'Content' : 'Prompt content'}
        rows={template ? 3 : 2} required={!template} disabled={disabled}
        value={prompt.content} onChange={(e) => onChange({ content: e.target.value })} />
    </>
  );
}
