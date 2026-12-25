import React, { useId, useMemo, useRef, useState } from 'react';
import { defaultDecisionTree } from '@core/decisionTree.js';
import { decisionProviders } from '@core/api/decisionContract.js';
import {
  Button, Dropdown, Icon, Input, PanelScreenHeader, SettingsGroup,
  SortableStack, Switch, Textarea, UnsavedChangesBar,
} from '@ui/index.js';
import './DecisionTreePanel.css';

const QUESTION_TYPES = [
  { value: 'choice', label: 'Choice' },
  { value: 'score', label: 'Score' },
  { value: 'noul', label: 'Noul' },
];
const SCORE_MODES = [
  { value: 'options', label: 'Actions per level' },
  { value: 'threshold', label: 'Threshold' },
];
const ACTION_TYPES = [
  { value: 'noop', label: 'No operation' },
  { value: 'regenerate', label: 'Regenerate' },
  { value: 'inject', label: 'Inject message' },
  { value: 'node', label: 'Run child node' },
];
const ROLES = [
  { value: 'system', label: 'System' },
  { value: 'user', label: 'User' },
  { value: 'assistant', label: 'Assistant' },
];
const MACRO_HINT = 'State, instructions, and injected content accept server macros '+
  'such as {{lastMessage}}.';

function makeId(prefix) {
  const suffix = globalThis.crypto?.randomUUID?.()
    ?? Math.random().toString(36).slice(2);
  return `${prefix}_${suffix}`;
}

function newOption(index, type = 'choice') {
  return { id: makeId('option'), label: optionLabel(type, index), actions: [] };
}

function newQuestion() {
  return {
    id: makeId('question'), type: 'choice', instructions: '',
    options: [newOption(0), newOption(1)],
    mode: 'options', threshold: 0.5, then: [], else: [],
  };
}

function newAction(type = 'noop', key = makeId('action')) {
  if (type === 'node') {
    return { key, type, node: prepareNode(defaultDecisionTree().root) };
  }
  if (type === 'inject') {
    return { key, type, role: 'system', depth: -1, content: '', ttl: 2 };
  }
  return { key, type };
}

function optionLabel(type, index) {
  return type === 'score' ? `Level ${index}` : `Option ${index + 1}`;
}

function mapNode(node, mapAction, checkQuestion, path = 'Root') {
  return {
    ...node,
    questions: node.questions.map((question, index) => {
      const location = `${path} › Question ${index + 1}`;
      checkQuestion?.(question, location);
      const actionsAt = (actions, branch) => actions.map((action, i) => {
        const at = `${location} › ${branch} › Action ${i + 1}`;
        const next = mapAction(action, at);
        return next.type === 'node'
          ? { ...next, node: mapNode(next.node, mapAction, checkQuestion, at) }
          : next;
      });
      return {
        ...question,
        options: question.options.map((option, i) => ({
          ...option,
          actions: actionsAt(option.actions, optionLabel(question.type, i)),
        })),
        then: actionsAt(question.then, 'Then'),
        else: actionsAt(question.else, 'Else'),
      };
    }),
  };
}

function prepareNode(node) {
  return mapNode(node, (action) => ({
    ...action, key: makeId('action'),
    ...(action.type === 'inject' && { ttl: action.ttl ?? 2 }),
  }));
}

function prepareConfig({ enabled, root }) {
  return { enabled, root: prepareNode(root) };
}

function serializeAction({ type, node, role, depth, content, ttl }, at) {
  if (type === 'node') return { type, node };
  if (type !== 'inject') return { type };
  if (!Number.isInteger(depth) || depth >= 0) {
    throw new Error(`${at}: Depth requires a negative integer.`);
  }
  if (!Number.isInteger(ttl) || ttl < 1) {
    throw new Error(`${at}: TTL requires a positive integer.`);
  }
  return { type, role, depth, content, ttl };
}

function serializeConfig({ enabled, root }) {
  const serialized = mapNode(root, serializeAction, ({ threshold }, at) => {
    if (!Number.isFinite(threshold)) {
      throw new Error(`${at}: Threshold requires a number.`);
    }
  });
  return { enabled, root: serialized };
}

function move(items, from, to) {
  if (from === to || to < 0 || to >= items.length) return items;
  const next = [...items];
  next.splice(from, 1);
  next.splice(to, 0, items[from]);
  return next;
}

function replaceAt(value, path, replacement) {
  if (!path.length) return replacement;
  const [key, ...rest] = path;
  const next = replaceAt(value[key], rest, replacement);
  return Array.isArray(value)
    ? value.map((item, index) => index === key ? next : item)
    : { ...value, [key]: next };
}

function entryControls(items, index, onChange) {
  return {
    index,
    count: items.length,
    onMove: (to) => onChange(move(items, index, to)),
    onRemove: () => onChange(items.filter((_, i) => i !== index)),
  };
}

function bindFields(fields, onChange) {
  return (name) => ({
    value: fields[name],
    onChange: (value) => onChange({ ...fields, [name]: value }),
  });
}

function AddButton(props) {
  return <Button size="sm" emphasis="outlined" icon="plus" {...props} />;
}

function TextField({ multiline = false, onChange, ...props }) {
  const id = useId();
  const Field = multiline ? Textarea : Input;
  return <Field {...props} id={id} onChange={(e) => onChange(e.target.value)} />;
}

function NumberField({ value, min, max, step, onChange, ...props }) {
  const id = useId();
  const invalid = !Number.isFinite(value) || value < (min ?? -Infinity)
    || value > (max ?? Infinity) || (step === 1 && !Number.isInteger(value));

  return (
    <Input
      {...props}
      id={id}
      type="number"
      value={value}
      min={min}
      max={max}
      step={step}
      aria-invalid={invalid || undefined}
      onChange={({ target }) => onChange(target.value ? target.valueAsNumber : '')}
    />
  );
}

function SelectField(props) {
  return <Dropdown searchable={false} allowStars={false} {...props} />;
}

function EntryHeader({ label, index, count, onMove, onRemove, drag, disclosure }) {
  const expanded = disclosure?.expanded;
  return (
    <div className="bb-decision-tree__row">
      <div className="bb-decision-tree__title">
        {drag && (
          <span
            className="bb-decision-tree__grip"
            data-bb-drag-handle
            title="Drag to reorder"
            aria-hidden="true"
          >
            <Icon name="gripVertical" size={16} />
          </span>
        )}
        {disclosure ? (
          <Button
            variant="b2"
            size="sm"
            icon={expanded ? 'chevronDown' : 'chevronRight'}
            aria-expanded={expanded}
            aria-controls={disclosure.id}
            onClick={disclosure.onToggle}
          >
            {label}
          </Button>
        ) : <strong>{label}</strong>}
      </div>
      <div className="bb-decision-tree__controls">
        {count > 1 && [-1, 1].map((offset) => {
          const to = index + offset;
          const unavailable = to < 0 || to >= count;
          const direction = offset < 0 ? 'up' : 'down';
          return (
            <Button
              key={offset}
              variant="b2"
              size="sm"
              icon={offset < 0 ? 'chevronUp' : 'chevronDown'}
              aria-label={`Move ${label.toLowerCase()} ${direction}`}
              aria-disabled={unavailable || undefined}
              onClick={() => { if (!unavailable) onMove(to); }}
            />
          );
        })}
        <Button
          variant="b2"
          size="sm"
          icon="trash"
          aria-label={`Remove ${label.toLowerCase()}`}
          onClick={onRemove}
        />
      </div>
    </div>
  );
}

function ActionList({ label, actions, onChange, onOpenChild }) {
  return (
    <div className="bb-decision-tree__branch">
      <div className="bb-decision-tree__row">
        <strong>{label}</strong>
        <AddButton
          aria-label={`Add action to ${label.toLowerCase()}`}
          onClick={() => onChange([...actions, newAction()])}
        >
          Add action
        </AddButton>
      </div>
      {actions.map((action, index) => {
        const update = (next) => onChange(replaceAt(actions, [index], next));
        const bind = bindFields(action, update);
        return (
          <div className="bb-decision-tree__action" key={action.key}>
            <EntryHeader
              label={`Action ${index + 1}`}
              {...entryControls(actions, index, onChange)}
            />
            <SelectField
              label="Action type"
              options={ACTION_TYPES}
              value={action.type}
              onChange={(type) => {
                if (type !== action.type) update(newAction(type, action.key));
              }}
            />
            {action.type === 'inject' && (
              <>
                <SelectField label="Role" options={ROLES} {...bind('role')} />
                <div className="bb-decision-tree__numbers">
                  <NumberField
                    label="Depth"
                    hint="−1 after the last message."
                    max={-1}
                    step={1}
                    {...bind('depth')}
                  />
                  <NumberField
                    label="TTL"
                    hint="Positive integer. Default: 2."
                    min={1}
                    step={1}
                    {...bind('ttl')}
                  />
                </div>
                <TextField multiline label="Content" rows={3} {...bind('content')} />
              </>
            )}
            {action.type === 'node' && (
              <Button size="sm" icon="codeBranch" onClick={() => onOpenChild(index)}>
                Edit child node
              </Button>
            )}
            {action.type === 'regenerate' && (
              <p className="bb-decision-tree__hint">Regenerate ends the entire tree.</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function QuestionEditor({ question, onChange, onOpenChild, ...controls }) {
  const id = useId();
  const [expanded, setExpanded] = useState(true);
  const { type, mode, options } = question;
  const patch = (fields) => onChange({ ...question, ...fields });
  const bind = bindFields(question, onChange);
  const byThreshold = type === 'noul' || (type === 'score' && mode === 'threshold');
  const optionName = type === 'score' ? 'Level' : 'Option';
  const label = `Question ${controls.index + 1}`;

  function branchActions(path, label, childLabel = label) {
    return {
      label,
      actions: path.reduce((value, key) => value[key], question),
      onChange: (actions) => onChange(replaceAt(question, path, actions)),
      onOpenChild: (index) => onOpenChild(
        [...path, index, 'node'], `${childLabel} › Action ${index + 1}`,
      ),
    };
  }

  function selectType(nextType) {
    if (nextType === type) return;
    patch({
      type: nextType,
      mode: nextType === 'noul' ? 'threshold' : 'options',
      threshold: question.threshold === '' ? 0.5 : question.threshold,
      options: nextType !== 'noul' && !options.length
              ? [newOption(0, nextType)] : options,
    });
  }

  return (
    <article className="bb-decision-tree__question">
      <EntryHeader
        label={label}
        {...controls}
        drag={controls.count > 1}
        disclosure={{ id, expanded, onToggle: () => setExpanded(!expanded) }}
      />
      <div id={id} hidden={!expanded} className="bb-decision-tree__fields">
        <SelectField
          label="Question type"
          options={QUESTION_TYPES}
          value={type}
          onChange={selectType}
        />
        <TextField
          multiline
          label="Question instructions"
          rows={2}
          {...bind('instructions')}
        />
        {type === 'score' && (
          <SelectField
            label="Branch mode"
            options={SCORE_MODES}
            value={mode}
            onChange={(mode) => patch({
                          mode, threshold: question.threshold === '' ? 0.5 : question.threshold,
                        })}
          />
        )}
        {type !== 'noul' && (
          <div className="bb-decision-tree__options">
            <p className="bb-decision-tree__hint">
              {type === 'score' ? 'Score levels start at 0.' : 'Each choice uses its option ID.'}
            </p>
            {options.map((option, index) => {
              const optionPath = ['options', index];
              const title = optionLabel(type, index);
              const bindOption = bindFields(option, (next) =>
                onChange(replaceAt(question, optionPath, next)));
              return (
                <div className="bb-decision-tree__option" key={option.id}>
                  <EntryHeader
                    label={title}
                    {...entryControls(options, index, (options) => patch({ options }))}
                  />
                  <TextField
                    label={`${optionName} label`}
                    {...bindOption('label')}
                  />
                  {!byThreshold && (
                    <ActionList {...branchActions(
                      [...optionPath, 'actions'], `${title} actions`, title,
                    )} />
                  )}
                </div>
              );
            })}
            <AddButton onClick={() => patch({
              options: [...options, newOption(options.length, type)],
            })}>
              Add {optionName.toLowerCase()}
            </AddButton>
          </div>
        )}
        {byThreshold && (
          <>
            <NumberField
              label="Threshold"
              hint="Then applies when the answer is at or above this value."
              step="any"
              {...bind('threshold')}
            />
            {Object.entries({ then: 'Then', else: 'Else' }).map(([key, label]) => (
              <ActionList key={key} {...branchActions([key], label)} />
            ))}
          </>
        )}
      </div>
    </article>
  );
}

function NodeEditor({ node, connections, onChange, onOpenChild, saving, title }) {
  const [moveStatus, setMoveStatus] = useState('');
  const { connectionId, questions } = node;
  const missing = connectionId && !connections.some(({ id }) => id === connectionId);
  const connectionOptions = [
    { value: '', label: 'Use active decision connection' },
    ...(missing ? [{ value: connectionId, label: `Missing: ${connectionId}` }] : []),
    ...connections.map(({ id, name, provider, defaultModel }) => ({
      value: id,
      label: [name || id, decisionProviders[provider]?.label || provider, defaultModel]
        .filter(Boolean).join(' · '),
    })),
  ];
  const bind = bindFields(node, onChange);
  const updateQuestions = bind('questions').onChange;

  function reorderQuestions(from, to) {
    updateQuestions(move(questions, from, to));
    setMoveStatus(`Question ${from + 1} moved to position ${to + 1}.`);
  }

  return (
    <>
      <SettingsGroup title={title} surface="plain">
        <div className="bb-decision-tree__fields">
          <SelectField
            label="Decision connection"
            options={connectionOptions}
            {...bind('connectionId')}
          />
          {missing && (
            <p className="bb-decision-tree__notice">
              This node skips execution until its fixed connection is available.
            </p>
          )}
          <TextField
            multiline
            label="State"
            rows={3}
            {...bind('state')}
          />
          <TextField
            multiline
            label="Node instructions"
            rows={3}
            {...bind('instructions')}
          />
          <p className="bb-decision-tree__hint">{MACRO_HINT}</p>
        </div>
      </SettingsGroup>
      <SettingsGroup title="Questions" description="Run questions in list order." surface="plain">
        <div className="bb-decision-tree__fields">
          <SortableStack
            items={questions}
            getKey={(question) => question.id}
            onReorder={reorderQuestions}
            ignoreDragSelector="*"
            disabled={saving}
            renderItem={(question, index, { isGhost }) => isGhost ? (
              <div className="bb-decision-tree__question" aria-hidden="true">
                Question {index + 1}: {QUESTION_TYPES.find(({ value }) => value === question.type)?.label}
              </div>
            ) : (
              <QuestionEditor
                question={question}
                {...entryControls(questions, index, updateQuestions)}
                onMove={(to) => reorderQuestions(index, to)}
                onChange={(next) => updateQuestions(replaceAt(questions, [index], next))}
                onOpenChild={(path, label) => onOpenChild(
                  ['questions', index, ...path], `Question ${index + 1} › ${label}`,
                )}
              />
            )}
          />
          <span className="bb-decision-tree__sr-only" role="status">{moveStatus}</span>
          <AddButton onClick={() => updateQuestions([...questions, newQuestion()])}>
            Add question
          </AddButton>
        </div>
      </SettingsGroup>
    </>
  );
}

export function DecisionTreePanel({
  config, onSave, connections = [], onOpenAddConnection, onBack,
}) {
  const source = useMemo(() => prepareConfig(config ?? defaultDecisionTree()), [config]);
  const [committed, setCommitted] = useState(null);
  const [draft, setDraft] = useState(null);
  const [trail, setTrail] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef(null);
  const tree = draft ?? (committed?.source === source ? committed.tree : source);
  const path = trail.flatMap((step) => step.path);
  const child = path.reduce((value, key) => value?.[key], tree.root);
  const inChild = Boolean(trail.length && child);
  const nodePath = inChild ? path : [];

  function navigate(next) {
    setTrail(next);
    heading.current?.focus();
  }

  function edit(next) {
    setDraft(next);
    setError('');
  }

  async function save() {
    if (!draft || saving) return;
    setError('');
    setSaving(true);
    try {
      await onSave(serializeConfig(draft));
      setCommitted({ source, tree: draft });
      setDraft(null);
    } catch (failure) {
      setError(failure?.message || 'The decision tree did not save.');
    } finally {
      setSaving(false);
    }
  }

  function back() {
    if (saving) return;
    if (inChild) navigate(trail.slice(0, -1));
    else if (!draft || window.confirm('Discard unsaved decision tree changes?')) onBack?.();
  }

  return (
    <section className="bb-decision-tree">
      <div ref={heading} tabIndex={-1}>
        <PanelScreenHeader
          title="Decision Tree"
          subtitle={inChild ? trail.at(-1).label : 'Evaluate complete replies'}
          icon="codeBranch"
          backLabel={inChild ? 'Back to parent node' : 'Back to Plugins'}
          onBack={inChild || onBack ? back : undefined}
          actions={(
            <Switch
              bare
              title="Enable decision tree"
              checked={tree.enabled}
              disabled={saving}
              onChange={(enabled) => edit({ ...tree, enabled })}
            />
          )}
        />
      </div>
      <fieldset className="bb-decision-tree__body" disabled={saving}>
        {!connections.length && (
          <div className="bb-decision-tree__notice bb-decision-tree__row">
            <span>Add a decision connection to run the tree. You can edit it now.</span>
            <Button
              size="sm"
              icon="plus"
              onClick={() => onOpenAddConnection('decisions')}
            >
              Add connection
            </Button>
          </div>
        )}
        <NodeEditor
          key={JSON.stringify(nodePath)}
          title={inChild ? `Child node ${trail.length}` : 'Root node'}
          node={child ?? tree.root}
          connections={connections}
          saving={saving}
          onChange={(node) => edit({ ...tree, root: replaceAt(tree.root, nodePath, node) })}
          onOpenChild={(path, label) => navigate([
            ...(inChild ? trail : []), { path, label },
          ])}
        />
        {!inChild && (
          <Button
            size="sm"
            variant="b2"
            icon="refresh"
            onClick={() => edit(prepareConfig(defaultDecisionTree()))}
          >
            Reset to defaults
          </Button>
        )}
      </fieldset>
      {draft && (
        <div className="bb-decision-tree__footer">
          {error && <p className="bb-decision-tree__error" role="alert">{error}</p>}
          <UnsavedChangesBar
            className="bb-decision-tree__save"
            shortcut=""
            saving={saving}
            onSave={save}
            onDiscard={() => { edit(null); navigate([]); }}
          />
        </div>
      )}
    </section>
  );
}
