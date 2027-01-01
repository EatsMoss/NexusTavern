import React, { useId, useMemo, useRef, useState } from 'react';
import {
  decisionModelLabel, decisionProviders, defaultDecisionTree, defaultDecisionTtl,
  regenerationLimit,
} from '@core/chats/decisionContract.js';
import {
  emptyPrompt, promptError, PromptFields,
} from '@ui/molecules/PromptFields/PromptFields.jsx';
import {
  Button, Dropdown, Icon, Input, PanelScreenHeader, SettingsGroup,
  SegmentedGroup, SortableStack, Switch, Textarea, UnsavedChangesBar,
} from '@ui/index.js';
import './DecisionTreePanel.css';

const questions = { choice: 'Choice', score: 'Score', noul: 'Noul' };
const modes = { options: 'Actions per level', threshold: 'Threshold' };
const phases = [
  { value: 'before', label: 'Before reply' },
  { value: 'after', label: 'After reply' },
];
const beforeActions = {
  noop: 'No operation', inject: 'Inject message', node: 'Run child node',
};
const actions = { ...beforeActions, regenerate: 'Regenerate' };
const branches = { then: 'Then', else: 'Else' };
const usesThreshold = ({ type, mode }) =>
  type === 'noul' || (type === 'score' && mode === 'threshold');
const optionLabel = (type, i) => type === 'score' ? `Level ${i}` : `Option ${i + 1}`;

function makeId(prefix) {
  const suffix = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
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

function newAction(type = 'noop', key = makeId('action'), phase) {
  if (type === 'node') {
    return { key, type, node: prepare(defaultDecisionTree(phase)).root };
  }
  return type === 'inject'
    ? { key, type, ...emptyPrompt, ttl: defaultDecisionTtl } : { key, type };
}

// React uses keys to track actions across reorders. Omit them on save.
function mapTree({ enabled, root }, transform) {
  function visit(node, path) {
    const questions = node.questions.map((question, i) => {
      const at = `${path} › Question ${i + 1}`;
      if (transform === serialize && usesThreshold(question) &&
          !Number.isFinite(question.threshold)) {
        throw new Error(`${at}: Threshold requires a number.`);
      }
      const list = (items, label) => items.map((item, j) => {
        const location = `${at} › ${label} › Action ${j + 1}`;
        const action = transform(item, location);
        return action.type === 'node'
          ? { ...action, node: visit(action.node, location) } : action;
      });
      const options = question.options.map((option, j) => ({
        ...option, actions: list(option.actions, optionLabel(question.type, j)),
      }));
      return {
        ...question, options,
        then: list(question.then, 'Then'), else: list(question.else, 'Else'),
      };
    });
    return { connectionId: node.connectionId, state: node.state, questions };
  }
  return { enabled, root: visit(root, 'Decision Tree') };
}

function prepare(config) {
  return mapTree(config, (action) => ({
    ...action, key: makeId('action'),
    ...(action.type === 'inject' && { ttl: action.ttl ?? defaultDecisionTtl }),
  }));
}

function serialize({ type, node, role, depth, content, ttl, yolo }, at) {
  if (type === 'node') return { type, node };
  if (type === 'regenerate' && yolo) return { type, yolo };
  if (type !== 'inject') return { type };
  const error = promptError({ depth, ttl });
  if (error) throw new Error(`${at}: ${error}`);
  return { type, role, depth, content, ttl };
}
// Copy each ancestor so React sees a new root after a nested edit.
function replaceAt(value, [key, ...path], replacement) {
  if (key === undefined) return replacement;
  const copy = Array.isArray(value) ? [...value] : { ...value };
  copy[key] = replaceAt(value[key], path, replacement);
  return copy;
}

function bindFields(fields, onChange) {
  return (name) => ({
    value: fields[name], onChange: (value) => onChange({ ...fields, [name]: value }),
  });
}

function Select({ labels, ...props }) {
  const options = labels && Object.entries(labels).map(([value, label]) => ({ value, label }));
  return <Dropdown searchable={false} allowStars={false} options={options} {...props} />;
}

function Text({ rows, onChange, ...props }) {
  const Field = rows ? Textarea : Input;
  const id = useId();
  return <Field {...props} id={id} rows={rows} onChange={(e) => onChange(e.target.value)} />;
}

function AddButton(props) {
  return <Button size="sm" emphasis="outlined" icon="plus" {...props} />;
}

function move(items, from, to) {
  if (from === to || to < 0 || to >= items.length) return items;
  const next = [...items];
  next.splice(from, 1);
  next.splice(to, 0, items[from]);
  return next;
}

function EntryHeader({
  label, items, index, update, reorder, disclosure, children,
}) {
  const name = label.toLowerCase();
  const button = { size: 'sm', variant: 'b2' };
  const expanded = disclosure?.expanded;
  return (
    <div className="bb-decision-tree__row">
      <div className="bb-decision-tree__title">
        {reorder && items.length > 1 && (
          <span className="bb-decision-tree__grip" data-bb-drag-handle
            title="Drag to reorder" aria-hidden="true">
            <Icon name="gripVertical" size={16} />
          </span>
        )}
        {disclosure ? (
          <Button {...button} icon={expanded ? 'chevronDown' : 'chevronRight'}
            aria-expanded={expanded} aria-controls={disclosure.id}
            onClick={() => disclosure.toggle(!expanded)}>{label}</Button>
        ) : <strong>{label}</strong>}
        {children}
      </div>
      <div className="bb-decision-tree__controls">
        {items.length > 1 && [-1, 1].map((offset) => {
          const to = index + offset;
          const unavailable = to < 0 || to >= items.length;
          const direction = offset < 0 ? 'up' : 'down';
          return (
            <Button {...button} key={offset} aria-disabled={unavailable || undefined}
              icon={offset < 0 ? 'chevronUp' : 'chevronDown'}
              aria-label={`Move ${name} ${direction}`} onClick={() => {
                if (unavailable) return;
                if (reorder) reorder(index, to);
                else update(move(items, index, to));
              }} />
          );
        })}
        <Button {...button} icon="trash" aria-label={`Remove ${name}`}
          onClick={() => update(items.filter((_, i) => i !== index))} />
      </div>
    </div>
  );
}

function ActionList({ label, items, update, open, phase }) {
  return (
    <div className="bb-decision-tree__branch">
      <div className="bb-decision-tree__row">
        <strong>{label}</strong>
        <AddButton aria-label={`Add action to ${label.toLowerCase()}`}
          onClick={() => update([...items, newAction()])}>Add action</AddButton>
      </div>
      {items.map((action, index) => {
        const replace = (next) => update(replaceAt(items, [index], next));
        return (
          <div className="bb-decision-tree__action" key={action.key}>
            <EntryHeader label={`Action ${index + 1}`} items={items} index={index}
              update={(next) => update(next.length ? next : [newAction()])}>
              {action.type === 'regenerate' && (
                <Switch size="sm" inlineLabel="YOLO"
                  title="YOLO: ignore the retry limit for this action only"
                  checked={action.yolo ?? false}
                  onChange={(yolo) => replace({ ...action, yolo })} />
              )}
            </EntryHeader>
            <Select label="Action type" value={action.type}
              labels={phase === 'before' ? beforeActions : actions}
              onChange={(type) => {
                if (type !== action.type) replace(newAction(type, action.key, phase));
              }} />
            {action.type === 'inject' && (
              <PromptFields template prompt={action}
                onChange={(patch) => replace({ ...action, ...patch })} />
            )}
            {action.type === 'node' && (
              <Button size="sm" icon="codeBranch" onClick={() => open(index)}>
                Edit child node
              </Button>
            )}
            {action.type === 'regenerate' && (
              <p className="bb-decision-tree__hint">
                {action.yolo
                  ? 'No retry limit while this action triggers.'
                  : `Recheck each reply. Limit: ${regenerationLimit} retries per generation.`}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function QuestionEditor({ items, index, update, reorder, open, phase }) {
  const id = useId();
  const [expanded, toggle] = useState(true);
  const question = items[index];
  const { type, mode, options, threshold } = question;
  const replace = (next) => update(replaceAt(items, [index], next));
  const patch = (fields) => replace({ ...question, ...fields });
  const bind = bindFields(question, replace);
  const byThreshold = usesThreshold(question);
  const optionName = type === 'score' ? 'Level' : 'Option';
  const label = `Question ${index + 1}`;
  const cutoff = threshold === '' ? 0.5 : threshold;

  function branch(path, title, caption = title) {
    return (
      <ActionList key={path[0]} label={caption} phase={phase}
        items={path.reduce((value, key) => value[key], question)}
        update={(next) => replace(replaceAt(question, path, next))}
        open={(i) => open(['questions', index, ...path, i, 'node'],
          `${label} › ${title} › Action ${i + 1}`)} />
    );
  }

  function selectType(next) {
    if (next === type) return;
    patch({
      type: next, mode: next === 'noul' ? 'threshold' : 'options', threshold: cutoff,
      options: next !== 'noul' && !options.length ? [newOption(0, next)] : options,
    });
  }

  return (
    <article className="bb-decision-tree__question">
      <EntryHeader label={label} items={items} index={index} update={update}
        reorder={reorder} disclosure={{ id, expanded, toggle }} />
      <div id={id} hidden={!expanded} className="bb-decision-tree__fields">
        <Select label="Question type" labels={questions} value={type}
          onChange={selectType} />
        <Text rows={2} label="Question" {...bind('instructions')} />
        {type === 'score' && (
          <Select label="Branch mode" labels={modes} value={mode}
            onChange={(mode) => patch({ mode, threshold: cutoff })} />
        )}
        {type !== 'noul' && (
          <div className="bb-decision-tree__fields">
            <p className="bb-decision-tree__hint">
              {type === 'score'
                ? 'Describe when to assign each score. Scores start at 0.'
                : 'Each choice uses its option ID.'}
            </p>
            {options.map((option, i) => {
              const title = optionLabel(type, i);
              const update = bind('options').onChange;
              return (
                <div className="bb-decision-tree__option" key={option.id}>
                  <EntryHeader label={title} items={options} index={i} update={update} />
                  <Text label={`${optionName} description`} value={option.label}
                    onChange={(label) => update(replaceAt(options, [i, 'label'], label))} />
                  {!byThreshold && branch(['options', i, 'actions'], title, `${title} actions`)}
                </div>
              );
            })}
            <AddButton onClick={() => patch({
              options: [...options, newOption(options.length, type)],
            })}>Add {optionName.toLowerCase()}</AddButton>
          </div>
        )}
        {byThreshold && (
          <>
            <Input id={`${id}-threshold`} type="number" step="any" size="sm"
              label="Threshold" hint="At or above: Then. Below: Else."
              value={threshold} aria-invalid={!Number.isFinite(threshold) || undefined}
              onChange={({ target }) => patch({
                threshold: target.value ? target.valueAsNumber : '',
              })} />
            {Object.entries(branches).map(([key, title]) => branch([key], title))}
          </>
        )}
      </div>
    </article>
  );
}

function NodeEditor({
  node, connections, activeConnectionId, onChange, open, saving,
  onOpenAddConnection, phase,
}) {
  const [moveStatus, setMoveStatus] = useState('');
  const { connectionId, questions: items } = node;
  const available = connections.some(({ id }) =>
    id === (connectionId || activeConnectionId));
  const missing = connectionId && !available;
  const options = [
    { value: '', label: connections.length ? 'Use active connection' : 'No connections' },
    ...(missing ? [{ value: connectionId, label: `Missing: ${connectionId}` }] : []),
    ...connections.map(({ id, name, provider, defaultModel }) => ({
      value: id,
      label: [name || id, decisionProviders[provider]?.label || provider,
        decisionModelLabel({ provider, defaultModel })].filter(Boolean).join(' · '),
    })),
  ];
  const bind = bindFields(node, onChange);
  const update = bind('questions').onChange;

  function reorder(from, to) {
    update(move(items, from, to));
    setMoveStatus(`Question ${from + 1} moved to position ${to + 1}.`);
  }

  return (
    <SettingsGroup padded>
      <Select label="Decision connection" options={options} {...bind('connectionId')}
        disabled={!connections.length && !missing}

        triggerAction={!connections.length && (
          <AddButton onClick={() => onOpenAddConnection('decisions')}>
            Add connection
          </AddButton>
        )} />

      {!available && (
        <p className="bb-decision-tree__error" role="alert">
          {connections.length
            ? 'Select a decision connection to run this node.'
            : 'Add a decision connection to run this node.'}
        </p>
      )}
      <Text rows={2} label="State" {...bind('state')}
        hint="Use macros such as {{lastMessage}} in any text field." />
      <SettingsGroup title="Questions" surface="plain" actions={
        <AddButton onClick={() => update([...items, newQuestion()])}>
          Add question
        </AddButton>
      }>
        <SortableStack items={items} getKey={(item) => item.id} onReorder={reorder}
          ignoreDragSelector="*" disabled={saving}
          renderItem={(item, index, { isGhost }) => isGhost ? (
            <div className="bb-decision-tree__question" aria-hidden="true">
              Question {index + 1}: {questions[item.type]}
            </div>
          ) : (
            <QuestionEditor items={items} index={index} update={update}
              reorder={reorder} open={open} phase={phase} />
          )} />
        <span className="bb-decision-tree__sr-only" role="status">{moveStatus}</span>
      </SettingsGroup>
    </SettingsGroup>
  );
}

export function DecisionTreePanel({
  config, onSave, connections = [], activeConnectionId, onOpenAddConnection, onBack,
}) {
  const source = useMemo(() => ({
    after: prepare(config ?? defaultDecisionTree()),
    before: prepare(config?.before ?? defaultDecisionTree('before')),
  }), [config]);
  const [phase, setPhase] = useState('after');
  const [draft, setDraft] = useState(null);
  const [trail, setTrail] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef(null);
  const trees = draft ?? source;
  const tree = trees[phase];
  const path = trail.flatMap((step) => step.path);
  const node = path.reduce((value, key) => value?.[key], tree.root);
  const inChild = Boolean(trail.length && node);
  const nodePath = inChild ? path : [];

  function navigate(next) {
    setTrail(next);
    heading.current?.focus();
  }

  function edit(next) {
    setDraft(next ? { ...trees, [phase]: next } : null);
    setError('');
  }

  async function save() {
    if (!draft || saving) return;
    setError('');
    setSaving(true);
    try {
      await onSave({
        ...mapTree(draft.after, serialize),
        before: mapTree(draft.before, serialize),
      });
      setDraft(null);
    } catch (failure) {
      setError(failure.message);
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
        <PanelScreenHeader title="Decision Tree" icon="codeBranch"
          subtitle={inChild ? trail.at(-1).label : undefined}
          backLabel={inChild ? 'Back to parent node' : 'Back to Plugins'}
          onBack={inChild || onBack ? back : undefined} />
      </div>
      <fieldset className="bb-decision-tree__body" disabled={saving}>
        {!inChild && (
          <>
            <SegmentedGroup fullWidth options={phases} value={phase}
              onChange={setPhase} />
            <Switch label={`Run decisions ${phase} each reply`}
              checked={tree.enabled} disabled={saving}
              onChange={(enabled) => edit({ ...tree, enabled })} />
          </>
        )}
        <NodeEditor key={JSON.stringify([phase, ...nodePath])} phase={phase}
          node={node ?? tree.root} activeConnectionId={activeConnectionId}
          onOpenAddConnection={onOpenAddConnection}
          connections={connections} saving={saving}
          onChange={(next) => edit({ ...tree, root: replaceAt(tree.root, nodePath, next) })}
          open={(path, label) => navigate([...(inChild ? trail : []), { path, label }])} />
        {!inChild && (
          <Button size="sm" variant="b2" icon="refresh"
            onClick={() => edit(prepare(defaultDecisionTree(phase)))}>
            Reset to defaults
          </Button>
        )}
      </fieldset>
      {draft && (
        <div className="bb-decision-tree__footer">
          {error && <p className="bb-decision-tree__error" role="alert">{error}</p>}
          <UnsavedChangesBar className="bb-decision-tree__save" shortcut=""
            saving={saving} onSave={save} onDiscard={() => { edit(null); navigate([]); }} />
        </div>
      )}
    </section>
  );
}
