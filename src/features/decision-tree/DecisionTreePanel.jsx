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
  const label = type === 'score' ? `Level ${index}` : `Option ${index + 1}`;
  return { id: makeId('option'), label, actions: [] };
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

function prepareActions(actions) {
  return actions.map((action) => ({
    ...action,
    key: makeId('action'),
    ...(action.type === 'node' ? { node: prepareNode(action.node) } : {}),
    ...(action.type === 'inject' ? { ttl: action.ttl ?? 2 } : {}),
  }));
}

function prepareNode(node) {
  return {
    ...node,
    questions: node.questions.map((question) => ({
      ...question,
      options: question.options.map((option) => ({
        ...option, actions: prepareActions(option.actions),
      })),
      then: prepareActions(question.then),
      else: prepareActions(question.else),
    })),
  };
}

function prepareConfig({ enabled, root }) {
  return { enabled, root: prepareNode(root) };
}

function serializeActions(actions, branch) {
  return actions.map(({ type, node, role, depth, content, ttl }, index) => {
    const path = `${branch} › Action ${index + 1}`;
    if (type === 'node') return { type, node: serializeNode(node, path) };
    if (type !== 'inject') return { type };
    if (!Number.isInteger(depth) || depth >= 0) {
      throw new Error(`${path}: Depth requires a negative integer.`);
    }
    if (!Number.isInteger(ttl) || ttl < 1) {
      throw new Error(`${path}: TTL requires a positive integer.`);
    }
    return { type, role, depth, content, ttl };
  });
}

function serializeNode({ connectionId, state, instructions, questions }, path) {
  return {
    connectionId, state, instructions,
    questions: questions.map((question, index) => {
      const { id, type, instructions, options, mode, threshold } = question;
      const location = `${path} › Question ${index + 1}`;
      if (!Number.isFinite(threshold)) {
        throw new Error(`${location}: Threshold requires a number.`);
      }
      return {
        id, type, instructions, mode, threshold,
        options: options.map(({ id, label, actions }, i) => {
          const branch = type === 'score' ? `Level ${i}` : `Option ${i + 1}`;
          return { id, label, actions: serializeActions(actions, `${location} › ${branch}`) };
        }),
        then: serializeActions(question.then, `${location} › Then`),
        else: serializeActions(question.else, `${location} › Else`),
      };
    }),
  };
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
        <Button
          size="sm"
          emphasis="outlined"
          icon="plus"
          aria-label={`Add action to ${label.toLowerCase()}`}
          onClick={() => onChange([...actions, newAction()])}
        >
          Add action
        </Button>
      </div>
      {actions.map((action, index) => {
        const update = (next) => onChange(replaceAt(actions, [index], next));
        const patch = (fields) => update({ ...action, ...fields });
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
                <SelectField
                  label="Role"
                  options={ROLES}
                  value={action.role}
                  onChange={(role) => patch({ role })}
                />
                <div className="bb-decision-tree__numbers">
                  <NumberField
                    label="Depth"
                    hint="−1 after the last message."
                    max={-1}
                    step={1}
                    value={action.depth}
                    onChange={(depth) => patch({ depth })}
                  />
                  <NumberField
                    label="TTL"
                    hint="Positive integer. Default: 2."
                    min={1}
                    step={1}
                    value={action.ttl}
                    onChange={(ttl) => patch({ ttl })}
                  />
                </div>
                <TextField
                  multiline
                  label="Content"
                  rows={3}
                  value={action.content}
                  onChange={(content) => patch({ content })}
                />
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
  const byThreshold = type === 'noul' || (type === 'score' && mode === 'threshold');
  const optionName = type === 'score' ? 'Level' : 'Option';
  const label = `Question ${controls.index + 1}`;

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
          value={question.instructions}
          onChange={(instructions) => patch({ instructions })}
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
              const number = type === 'score' ? index : index + 1;
              return (
                <div className="bb-decision-tree__option" key={option.id}>
                  <EntryHeader
                    label={`${optionName} ${number}`}
                    {...entryControls(options, index, (options) => patch({ options }))}
                  />
                  <TextField
                    label={`${optionName} label`}
                    value={option.label}
                    onChange={(label) => onChange(replaceAt(
                      question, [...optionPath, 'label'], label,
                    ))}
                  />
                  {!byThreshold && (
                    <ActionList
                      label={`${optionName} ${number} actions`}
                      actions={option.actions}
                      onChange={(actions) => onChange(replaceAt(
                        question, [...optionPath, 'actions'], actions,
                      ))}
                      onOpenChild={(index) => onOpenChild([
                        ...optionPath, 'actions', index, 'node',
                      ], `${optionName} ${number} › Action ${index + 1}`)}
                    />
                  )}
                </div>
              );
            })}
            <Button
              size="sm"
              emphasis="outlined"
              icon="plus"
              onClick={() => patch({
                              options: [...options, newOption(options.length, type)],
                            })}
            >
              Add {optionName.toLowerCase()}
            </Button>
          </div>
        )}
        {byThreshold && (
          <>
            <NumberField
              label="Threshold"
              hint="Then applies when the answer is at or above this value."
              step="any"
              value={question.threshold}
              onChange={(threshold) => patch({ threshold })}
            />
            {['then', 'else'].map((branch) => {
              const label = branch === 'then' ? 'Then' : 'Else';
              return (
                <ActionList
                  key={branch}
                  label={label}
                  actions={question[branch]}
                  onChange={(actions) => patch({ [branch]: actions })}
                  onOpenChild={(index) => onOpenChild(
                    [branch, index, 'node'], `${label} › Action ${index + 1}`,
                  )}
                />
              );
            })}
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
  const patch = (fields) => onChange({ ...node, ...fields });
  const updateQuestions = (questions) => patch({ questions });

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
            value={connectionId}
            onChange={(connectionId) => patch({ connectionId })}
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
            value={node.state}
            onChange={(state) => patch({ state })}
          />
          <TextField
            multiline
            label="Node instructions"
            rows={3}
            value={node.instructions}
            onChange={(instructions) => patch({ instructions })}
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
          <Button
            size="sm"
            emphasis="outlined"
            icon="plus"
            onClick={() => updateQuestions([...questions, newQuestion()])}
          >
            Add question
          </Button>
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
      const next = { enabled: draft.enabled, root: serializeNode(draft.root, 'Root') };
      await onSave(next);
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
