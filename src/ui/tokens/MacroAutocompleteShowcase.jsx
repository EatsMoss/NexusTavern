import React, { useState } from 'react';
import { MacroInput, MacroTextarea } from '@ui/molecules/MacroAutocomplete/MacroTextField.jsx';

export function MacroAutocompleteShowcase() {
  const [value, setValue] = useState('Hello, ');
  const [template, setTemplate] = useState('');
  return (
    <article className="bb-m3-field">
      <h3 className="bb-t3-heading">Macro Autocomplete</h3>
      <p className="bb-caption-text">Type {'{{'} to discover supported macros. Use arrows and Enter / Tab, or tap a suggestion. Esc dismisses the list.</p>
      <MacroTextarea id="bb-macro-playground" value={value} onValueChange={setValue} label="Macro playground" rows={4} />
      <MacroInput id="bb-macro-template" value={template} onValueChange={setTemplate} label="Single-line template" />
    </article>
  );
}