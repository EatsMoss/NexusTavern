import React, { useState } from 'react';
import { Input, Textarea } from '../../atoms/Input/Input.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { Dropdown } from '../Dropdown/Dropdown.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { stepNumericValue } from './numericStep.js';
import './TypedValueField.css';

export function TypedValueField({ id, label, ariaLabel = label, kind, value, options = [], hint = '', min, max, step, disabled = false, validate, onChange, onError }) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState('');
  const [previousValue, setPreviousValue] = useState(value);
  if (!Object.is(previousValue, value)) {
    setPreviousValue(value);
    setDraft(value);
    setError('');
  }
  function change(raw) {
    setDraft(raw);
    try {
      const parsed = validate ? validate(raw) : raw;
      setError('');
      onChange(parsed);
    } catch (err) {
      setError(err.message);
      if (kind === 'combo' || kind === 'boolean') onError?.(`${label}: ${err.message}`);
    }
  }
  const common = { id, label, disabled, hint, 'aria-label': ariaLabel, 'aria-invalid': Boolean(error), onBlur: () => { if (error) onError?.(`${ariaLabel}: ${error}`); } };
  const numericStep = Number(step) > 0 ? Number(step) : 1;
  const nextValue = (direction) => stepNumericValue(draft, direction, { step: numericStep, min, max });
  function stepValue(direction) {
    const next = nextValue(direction);
    if (next !== null && next !== Number(draft)) change(next);
  }
  let control;
  if (kind === 'combo') control = <Dropdown label={label} placeholder={ariaLabel} disabled={disabled} value={JSON.stringify(draft)} options={options.map((option) => ({ value: JSON.stringify(option), label: String(option) }))} onChange={(selected) => change(JSON.parse(selected))} allowStars={false} hint={hint} />;
  else if (kind === 'boolean') control = <div className="bb-typed-value-field__boolean"><label htmlFor={id}>{label}</label><Switch id={id} checked={Boolean(draft)} disabled={disabled} onChange={change} title={label} /></div>;
  else if (kind === 'textarea') control = <Textarea {...common} value={draft} rows={4} onChange={(event) => change(event.target.value)} />;
  else if (kind === 'number') control = (
      <Input {...common} type="number" min={min} max={max} step={numericStep} value={draft}
        className="bb-typed-value-field__numeric-input"
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            stepValue(event.key === 'ArrowUp' ? 1 : -1);
          }
        }}
        trailing={<span className="bb-typed-value-field__steps">
          {[-1, 1].map((direction) => (
        <Button key={direction} type="button" variant="b2" size="sm"
          icon={<span className="bb-typed-value-field__step-symbol" aria-hidden="true">{direction < 0 ? '−' : '+'}</span>}
          className="bb-typed-value-field__step"
          aria-label={`${direction < 0 ? 'Decrease' : 'Increase'} ${ariaLabel || 'value'}`}
          title={`${direction < 0 ? 'Decrease' : 'Increase'} by ${numericStep}`}
          disabled={disabled || nextValue(direction) === null || nextValue(direction) === Number(draft)}
          onClick={() => stepValue(direction)} />
          ))}
        </span>} />
  );
  else if (kind === 'text') control = <Input {...common} type="text" value={draft} onChange={(event) => change(event.target.value)} />;
  else control = <div className="bb-typed-value-field__readonly"><span>{label}</span><code>{typeof value === 'string' ? value : JSON.stringify(value)}</code>{hint && <small>{hint}</small>}</div>;
  return <div className={`bb-typed-value-field ${error ? 'is-invalid' : ''}`}>{control}</div>;
}