import React, { useMemo, useState } from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Badge } from '@ui/atoms/Badge/Badge.jsx';
import { Button } from '@ui/atoms/Button/Button.jsx';
import { Divider } from '@ui/atoms/Divider/Divider.jsx';
import { Input } from '@ui/atoms/Input/Input.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { MODEL_GROUP_LIMITS, validateModelGroupMembers } from '@core/api-hub/modelGroups.js';
import './ModelGroupAssign.css';

/**
 * ModelGroupAssign — one-step pane for sending a model into a group.
 *
 * Model groups are explicit: the user decides which models are interchangeable variants of the
 * same model, and Model Failover later retries them in the declared order. This pane is the single
 * place that decision is made for a model, and it stays a two-choice question:
 *
 *  - click an existing group → the model moves there, the pane returns to the list;
 *  - click "New group" → type a name → the model moves into the new group, same return.
 *
 * A new group starts with this one model on purpose: it grows later when the user clicks `layers`
 * on another model and sends it into the same group.
 *
 * Rendered inside `ConnectionModelPicker` as the `assign` pane, so it owns only the two choices and
 * leaves the sheet chrome to the picker.
 */
export function ModelGroupAssign({
  model = null,
  models = [],
  groups = [],
  busy = false,
  onAssignToGroup,
  onCreateGroup,
}) {
  const [creating, setCreating] = useState(false);
  const [draftLabel, setDraftLabel] = useState('');
  const [feedback, setFeedback] = useState(null);

  const modelNameById = useMemo(() => {
    const map = new Map();
    for (const entry of models) {
      if (entry?.id) map.set(entry.id, entry.name || entry.id);
    }
    return map;
  }, [models]);

  const knownModelIds = useMemo(() => models.map((m) => m.id).filter(Boolean), [models]);
  const ownerGroup = useMemo(
    () => groups.find((group) => (group.members || []).includes(model?.id)) || null,
    [groups, model?.id],
  );

  const submitCreate = async () => {
    // A group is created with exactly the model the pane was opened for.
    const validation = validateModelGroupMembers(model?.id ? [model.id] : [], { knownModelIds });
    if (!validation.ok) {
      setFeedback({ type: 'error', text: validation.error });
      return;
    }
    setFeedback(null);
    try {
      await onCreateGroup?.({
        // An unnamed group falls back to the model name, so Create works without typing.
        label: draftLabel.trim() || modelNameById.get(model.id) || model.id,
        members: validation.members,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Could not create the group' });
    }
  };

  const assignTo = async (group) => {
    setFeedback(null);
    try {
      await onAssignToGroup?.(group);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Could not update the group' });
    }
  };

  const modelLabel = model ? modelNameById.get(model.id) || model.name || model.id : '';

  if (!model) return null;

  return (
    <div className="bb-model-assign">
      <div className="bb-model-assign__subject">
        <Icon name="layers" size={15} />
        <span className="bb-model-assign__subject-name">{modelLabel}</span>
        {ownerGroup ? (
          <Badge size="xs" variant="tonal">
            in {ownerGroup.label}
          </Badge>
        ) : (
          <Badge size="xs" muted>
            not grouped
          </Badge>
        )}
      </div>

      {feedback && (
        <div
          className={`bb-model-assign__feedback ${feedback.type === 'error' ? 'is-error' : ''}`}
          role="alert"
        >
          {feedback.text}
        </div>
      )}

      {ownerGroup ? (
        <div className="bb-model-assign__note">
          <Icon name="check" size={15} />
          <span>
            This model is already in <strong>{ownerGroup.label}</strong>. A model lives in one
            group at a time — remove it there before moving it elsewhere.
          </span>
        </div>
      ) : (
        <>
          <div className="bb-model-assign__section-label">
            <span>Send to an existing group</span>
          </div>
          {groups.length === 0 ? (
            <div className="bb-model-assign__empty">
              <span className="bb-model-assign__hint">
                No groups on this connection yet — create one below.
              </span>
            </div>
          ) : (
            <div className="bb-model-assign__groups">
              {groups.map((group) => (
                <Tooltip key={group.id} content={`Send ${modelLabel} to ${group.label}`}>
                  <button
                    type="button"
                    className="bb-model-assign__group"
                    disabled={busy}
                    onClick={() => assignTo(group)}
                  >
                    <span className="bb-model-assign__group-lead">
                      <Icon name="layers" size={15} />
                      <span className="bb-model-assign__group-name">{group.label}</span>
                    </span>
                    <Badge counter size="xs" mono>
                      {(group.members || []).length}
                    </Badge>
                    <Icon name="plus" size={15} />
                  </button>
                </Tooltip>
              ))}
            </div>
          )}

          <Divider />

          <div className="bb-model-assign__section-label">
            <span>Or create a new group</span>
          </div>

          {creating ? (
            <div className="bb-model-assign__create">
              <Input
                size="sm"
                autoFocus
                placeholder={`Group name (${modelLabel})`}
                aria-label="Group name"
                value={draftLabel}
                maxLength={MODEL_GROUP_LIMITS.maxLabelLength}
                onChange={(e) => setDraftLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submitCreate();
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setCreating(false);
                    setDraftLabel('');
                  }
                }}
              />
              <div className="bb-model-assign__create-actions">
                <Button
                  variant="b2"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setCreating(false);
                    setDraftLabel('');
                    setFeedback(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  variant="b1"
                  size="sm"
                  emphasis="filled"
                  disabled={busy}
                  onClick={submitCreate}
                >
                  Create group
                </Button>
              </div>
            </div>
          ) : (
            <Button
              variant="b1"
              size="sm"
              emphasis="tonal"
              fullWidth
              icon={<Icon name="layers" size={16} />}
              onClick={() => {
                setFeedback(null);
                setCreating(true);
              }}
            >
              New group
            </Button>
          )}
        </>
      )}
    </div>
  );
}
