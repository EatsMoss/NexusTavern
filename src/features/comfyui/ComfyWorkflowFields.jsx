import React, { useId, useMemo } from 'react';
import { Badge, Dropdown, SettingsCard, SettingsExpander, SettingsGroup, TypedValueField } from '@ui/index.js';
import { describeComfyFields, fieldKey, parseComfyFieldValue, resolveComfySettings, validateComfySettings } from '@core/comfyui/fields.js';
import { COMFY_PARAMETER_LABELS, groupComfyControls, resolveComfyDimensions } from '@core/comfyui/presentation.js';

export function ComfyWorkflowFields({ workspace, generationOnly = false }) {
  const { config, connection, busy, saveWorkflow, notify } = workspace;
  const imported = config.imported;
  const definitions = useMemo(() => connection.definitions || {}, [connection.definitions]);
  const settings = resolveComfySettings(imported, config.workflowSettings);
  const fieldId = useId();
  const nodes = useMemo(() => describeComfyFields(imported, definitions), [imported, definitions]);
  const fields = nodes.flatMap((node) => node.fields.map((field) => ({ ...field, title: node.title })));
  const { parameters, models, additional } = groupComfyControls(nodes);
  const dimensions = resolveComfyDimensions(imported, settings.values);
  const textFields = fields.filter((field) => ['text', 'textarea'].includes(field.kind));
  const integers = fields.filter((field) => field.kind === 'number' && field.type === 'INT');
  const optionsFor = (list) => list.map((field) => ({ value: field.key, label: `${field.title} · ${field.nodeId} · ${field.inputName}` }));
  const refKey = (ref) => ref ? fieldKey(ref.nodeId, ref.inputName) : '';
  const toRef = (key) => { const [nodeId, inputName] = JSON.parse(key); return { nodeId, inputName }; };
  function commit(next) {
    try {
      const validated = validateComfySettings(imported, definitions, next);
      saveWorkflow(imported.importedAt, validated);
    } catch (error) { notify(`ComfyUI binding failed: ${error.message}`, 'error'); }
  }
  function renderField(field) {
    const value = Object.hasOwn(settings.values, field.key) ? settings.values[field.key] : field.value;
    const label = COMFY_PARAMETER_LABELS[field.inputName] || field.inputName.replaceAll('_', ' ');
    return (
      <SettingsCard key={field.key} title={label} description={`${field.title} · ${field.nodeId}`} wrapNarrow
        control={
          <TypedValueField id={`${fieldId}-comfy-${encodeURIComponent(field.key)}`} ariaLabel={label}
            kind={field.kind} value={value} options={field.options || []} min={field.config.min}
            max={field.type === 'INT' ? Math.min(field.config.max ?? Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER) : field.config.max}
            step={field.config.step || (field.type === 'INT' ? 1 : 0.1)} disabled={busy}
            validate={(raw) => parseComfyFieldValue(field, raw)}
            onError={(message) => notify(`ComfyUI input not saved: ${message}`, 'error')}
            onChange={(nextValue) => commit({ ...settings, values: { ...settings.values, [field.key]: nextValue } })} />
        } />
    );
  }
  const promptKeys = new Set(['positive', 'negative'].map((role) => refKey(settings.bindings[role])).filter(Boolean));
  return <>
    <SettingsGroup title={generationOnly ? undefined : 'Generation Settings'} icon="sliders" surface={generationOnly ? 'plain' : 'container'}>
      {parameters.map((field) => <React.Fragment key={field.key}>
        {renderField(field)}
        {field.inputName === 'megapixels' && dimensions.map((size) => <SettingsCard key={size.nodeId} title="Output size" description={`Width × Height · ${size.nodeId}`}
          control={<Badge variant="neutral" mono>{size.width && size.height ? `${size.width} × ${size.height}` : 'Unresolved'}</Badge>} />)}
      </React.Fragment>)}
      {!parameters.some((field) => field.inputName === 'megapixels') && dimensions.map((size) => <SettingsCard key={size.nodeId} title="Output size"
        control={<Badge variant="neutral" mono>{size.width && size.height ? `${size.width} × ${size.height}` : 'Unresolved'}</Badge>} />)}
      {models.length > 0 && <SettingsExpander title="Models" description="Diffusion model, text encoder and VAE">
        {models.map(renderField)}
      </SettingsExpander>}
    </SettingsGroup>
    {!generationOnly && <SettingsGroup title="Workflow Setup" icon="fileCode">
      <SettingsExpander title="Bindings & Additional Settings" description="Prompt destinations and less common workflow options"
        defaultOpen={!settings.bindings.positive || !settings.bindings.seeds.length}>
      <SettingsCard title="Prompt destinations" description="The image's prompt text is not reused.">
      <div className="bb-comfy-panel__fields">
        {['positive', 'negative'].map((role) => <Dropdown key={role} label={role === 'positive' ? 'Positive field' : 'Negative field'} disabled={busy} value={refKey(settings.bindings[role])} options={[{ value: '', label: role === 'negative' ? 'Not used' : 'Select a field' }, ...optionsFor(textFields)]} allowStars={false} onChange={(key) => commit({ ...settings, bindings: { ...settings.bindings, [role]: key ? toRef(key) : null } })} />)}
        <Dropdown label="Seed targets" hint="Select only the integer fields intended as seeds. Other numeric parameters are never changed automatically." disabled={busy} multiple value={settings.bindings.seeds.map(refKey)} options={optionsFor(integers)} allowStars={false} onChange={(keys) => commit({ ...settings, bindings: { ...settings.bindings, seeds: keys.map(toRef) } })} />
      </div>
      </SettingsCard>
      {additional.filter((field) => !promptKeys.has(field.key)).map(renderField)}
      </SettingsExpander>
    </SettingsGroup>}
  </>;
}