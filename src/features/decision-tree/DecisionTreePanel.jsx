import React, { useId, useMemo, useRef, useState } from 'react';
import { defaultDecisionTree } from '@core/decisionTree.js';
import { decisionProviders } from '@core/api/decisionContract.js';
import {
  emptyPrompt, promptError, PromptFields,
} from '@ui/molecules/PromptFields/PromptFields.jsx';
import {
  Button, Dropdown, Icon, Input, PanelScreenHeader, SettingsGroup,
  SortableStack, Switch, Textarea, UnsavedChangesBar,
} from '@ui/index.js';
import './DecisionTreePanel.css';

const questions = { choice: 'Choice', score: 'Score', noul: 'Noul' };
const modes = { options: 'Actions per level', threshold: 'Threshold' };
const actions = {
  noop: 'No operation', regenerate: 'Regenerate',
  inject: 'Inject message', node: 'Run child node',
};
const branches = { then: 'Then', else: 'Else' };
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

function newAction(type = 'noop', key = makeId('action')) {
  if (type === 'node') return { key, type, node: prepare(defaultDecisionTree()).root };
  return type === 'inject' ? { key, type, ...emptyPrompt } : { key, type };
}

// Action keys belong to the editor, not to the saved tree.
function mapTree({ enabled, root }, transform) {
  function visit(node, path) {
    const questions = node.questions.map((question, i) => {
      const at = `${path} › Question ${i + 1}`;
      if (!Number.isFinite(question.threshold)) {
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
    return { ...node, questions };
  }
  return { enabled, root: visit(root, 'Root') };
}

function prepare(config) {
  return mapTree(config, (action) => ({
    ...action, key: makeId('action'),
    ...(action.type === 'inject' && { ttl: action.ttl ?? emptyPrompt.ttl }),
  }));
}

function serialize({ type, node, role, depth, content, ttl }, at) {
  if (type === 'node') return { type, node };
  if (type !== 'inject') return { type };
  const error = promptError({ depth, ttl });
  if (error) throw new Error(`${at}: ${error}`);
  return { type, role, depth, content, ttl };
}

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

function EntryHeader({ label, items, index, update, reorder, disclosure }) {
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

function ActionList({ label, items, update, open }) {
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
            <EntryHeader label={`Action ${index + 1}`} items={items}
              index={index} update={update} />
            <Select label="Action type" labels={actions} value={action.type}
              onChange={(type) => {
                if (type !== action.type) replace(newAction(type, action.key));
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
              <p className="bb-decision-tree__hint">Regenerate ends the entire tree.</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function QuestionEditor({ items, index, update, reorder, open }) {
  const id = useId();
  const [expanded, toggle] = useState(true);
  const question = items[index];
  const { type, mode, options, threshold } = question;
  const replace = (next) => update(replaceAt(items, [index], next));
  const patch = (fields) => replace({ ...question, ...fields });
  const bind = bindFields(question, replace);
  const byThreshold = type === 'noul' || (type === 'score' && mode === 'threshold');
  const optionName = type === 'score' ? 'Level' : 'Option';
  const label = `Question ${index + 1}`;
  const cutoff = threshold === '' ? 0.5 : threshold;

  function branch(path, title, caption = title) {
    return (
      <ActionList key={path[0]} label={caption}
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
        <Select label="Question type" labels={questions} value={type} onChange={selectType} />
        <Text rows={2} label="Question instructions" {...bind('instructions')} />
        {type === 'score' && (
          <Select label="Branch mode" labels={modes} value={mode}
            onChange={(mode) => patch({ mode, threshold: cutoff })} />
        )}
        {type !== 'noul' && (
          <div className="bb-decision-tree__options">
            <p className="bb-decision-tree__hint">
              {type === 'score' ? 'Score levels start at 0.' : 'Each choice uses its option ID.'}
            </p>
            {options.map((option, i) => {
              const title = optionLabel(type, i);
              const update = bind('options').onChange;
              return (
                <div className="bb-decision-tree__option" key={option.id}>
                  <EntryHeader label={title} items={options} index={i} update={update} />
                  <Text label={`${optionName} label`} value={option.label}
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
            <Input id={`${id}-threshold`} type="number" step="any" label="Threshold"
              hint="Then applies when the answer is at or above this value."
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

function NodeEditor({ node, connections, onChange, open, saving, title }) {
  const [moveStatus, setMoveStatus] = useState('');
  const { connectionId, questions: items } = node;
  const missing = connectionId && !connections.some(({ id }) => id === connectionId);
  const options = [
    { value: '', label: 'Use active decision connection' },
    ...(missing ? [{ value: connectionId, label: `Missing: ${connectionId}` }] : []),
    ...connections.map(({ id, name, provider, defaultModel }) => ({
      value: id,
      label: [name || id, decisionProviders[provider]?.label || provider, defaultModel]
        .filter(Boolean).join(' · '),
    })),
  ];
  const bind = bindFields(node, onChange);
  const update = bind('questions').onChange;

  function reorder(from, to) {
    update(move(items, from, to));
    setMoveStatus(`Question ${from + 1} moved to position ${to + 1}.`);
  }

  return (
    <>
      <SettingsGroup title={title} surface="plain">
        <div className="bb-decision-tree__fields">
          <Select label="Decision connection" options={options} {...bind('connectionId')} />
          {missing && (
            <p className="bb-decision-tree__notice">
              This node skips execution until its fixed connection is available.
            </p>
          )}
          <Text rows={3} label="State" {...bind('state')} />
          <Text rows={3} label="Node instructions" {...bind('instructions')} />
          <p className="bb-decision-tree__hint">
            State, instructions, and injected content accept server macros such as {'{{lastMessage}}'}.
          </p>
        </div>
      </SettingsGroup>
      <SettingsGroup title="Questions" description="Run questions in list order." surface="plain">
        <div className="bb-decision-tree__fields">
          <SortableStack items={items} getKey={(item) => item.id} onReorder={reorder}
            ignoreDragSelector="*" disabled={saving}
            renderItem={(item, index, { isGhost }) => isGhost ? (
              <div className="bb-decision-tree__question" aria-hidden="true">
                Question {index + 1}: {questions[item.type]}
              </div>
            ) : (
              <QuestionEditor items={items} index={index} update={update}
                reorder={reorder} open={open} />
            )} />
          <span className="bb-decision-tree__sr-only" role="status">{moveStatus}</span>
          <AddButton onClick={() => update([...items, newQuestion()])}>Add question</AddButton>
        </div>
      </SettingsGroup>
    </>
  );
}

export function DecisionTreePanel({
  config, onSave, connections = [], onOpenAddConnection, onBack,
}) {
  const source = useMemo(() => prepare(config ?? defaultDecisionTree()), [config]);
  const [draft, setDraft] = useState(null);
  const [trail, setTrail] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef(null);
  const tree = draft ?? source;
  const path = trail.flatMap((step) => step.path);
  const node = path.reduce((value, key) => value?.[key], tree.root);
  const inChild = Boolean(trail.length && node);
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
      await onSave(mapTree(draft, serialize));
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
        <PanelScreenHeader title="Decision Tree" icon="codeBranch"
          subtitle={inChild ? trail.at(-1).label : 'Evaluate complete replies'}
          backLabel={inChild ? 'Back to parent node' : 'Back to Plugins'}
          onBack={inChild || onBack ? back : undefined}
          actions={(
            <Switch bare title="Enable decision tree" checked={tree.enabled}
              disabled={saving} onChange={(enabled) => edit({ ...tree, enabled })} />
          )} />
      </div>
      <fieldset className="bb-decision-tree__body" disabled={saving}>
        {!connections.length && (
          <div className="bb-decision-tree__notice bb-decision-tree__row">
            <span>Add a decision connection to run the tree. You can edit it now.</span>
            <Button size="sm" icon="plus" onClick={() => onOpenAddConnection('decisions')}>
              Add connection
            </Button>
          </div>
        )}
        <NodeEditor key={JSON.stringify(nodePath)} node={node ?? tree.root}
          title={inChild ? `Child node ${trail.length}` : 'Root node'}
          connections={connections} saving={saving}
          onChange={(next) => edit({ ...tree, root: replaceAt(tree.root, nodePath, next) })}
          open={(path, label) => navigate([...(inChild ? trail : []), { path, label }])} />
        {!inChild && (
          <Button size="sm" variant="b2" icon="refresh"
            onClick={() => edit(prepare(defaultDecisionTree()))}>Reset to defaults</Button>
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
