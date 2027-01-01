import React, { useState } from 'react';
import { PluginModelPicker } from '../../tools/plugin-sdk/ui.jsx';

export function PluginModelPickerFixture() {
  const [value, setValue] = useState(null);
  const [empty, setEmpty] = useState(false);
  const [disabled, setDisabled] = useState(false);
  const targets = [{ connectionId: 'one', connectionName: 'First connection', modelId: 'shared', modelName: 'First model', protocol: 'openai', isCurrent: true },
    { connectionId: 'two', connectionName: 'Second connection', modelId: 'shared', modelName: 'Second model', protocol: 'anthropic', isCurrent: false }];
  return <section>
    <PluginModelPicker targets={empty ? [] : targets} value={value} onChange={setValue} disabled={disabled} />
    <output aria-label="Plugin selection">{JSON.stringify(value)}</output>
    <button onClick={() => setEmpty(!empty)}>Toggle targets</button>
    <button onClick={() => setDisabled(!disabled)}>Toggle disabled</button>
  </section>;
}