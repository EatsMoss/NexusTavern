import React, { useState } from 'react';
import { Icon, Button } from '@ui/index.js';
import './AgentActivityCards.css';

export function AgentPlanCard({ plan }) {
  const [collapsed, setCollapsed] = useState(false);
  if (!plan || !Array.isArray(plan.steps) || plan.steps.length === 0) return null;

  const doneCount = plan.steps.filter((s) => s.status === 'done').length;

  return (
    <div className="bb-agent-card bb-agent-card--plan">
      <button
        type="button"
        className="bb-agent-card__header"
        onClick={() => setCollapsed((v) => !v)}
        aria-expanded={!collapsed}
      >
        <Icon name="list" size={16} className="bb-agent-card__header-icon" />
        <span className="bb-agent-card__title">{plan.title || 'Task Plan'}</span>
        <span className="bb-agent-card__badge">
          {doneCount}/{plan.steps.length}
        </span>
        <Icon
          name={collapsed ? 'chevronDown' : 'chevronUp'}
          size={15}
          className="bb-agent-card__chevron"
        />
      </button>

      {!collapsed && (
        <ul className="bb-agent-plan__list">
          {plan.steps.map((step, idx) => (
            <li key={`${idx}-${step.title}`} className={`bb-agent-plan__step is-${step.status}`}>
              <span className="bb-agent-plan__status-dot" aria-hidden="true">
                {step.status === 'done' ? (
                  <Icon name="check" size={13} />
                ) : step.status === 'in_progress' ? (
                  <Icon name="sparkles" size={13} />
                ) : (
                  <span className="bb-agent-plan__bullet" />
                )}
              </span>
              <span className="bb-agent-plan__step-text">{step.title}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AgentActionsCard({
  actions = [],
  onOpenLorebook,
  onOpenSettings,
  onUndoAction,
  undoBusyId = '',
}) {
  if (!Array.isArray(actions) || actions.length === 0) return null;

  return (
    <div className="bb-agent-card bb-agent-card--actions">
      <div className="bb-agent-card__header bb-agent-card__header--static">
        <Icon name="sparkles" size={16} className="bb-agent-card__header-icon" />
        <span className="bb-agent-card__title">Actions</span>
        <span className="bb-agent-card__badge">{actions.length}</span>
      </div>
      <div className="bb-agent-actions__list">
        {actions.map((action) => {
          const iconName =
            action.targetType === 'lorebook'
              ? 'bookAtlas'
              : action.targetType === 'settings'
                ? 'settings'
                : 'search';
          const isReverted = action.status === 'reverted';
          const isBusy = undoBusyId === action.id;

          return (
            <div key={action.id || action.title} className={`bb-agent-actions__row is-${action.status}`}>
              <span className="bb-agent-actions__icon">
                <Icon name={iconName} size={16} />
              </span>
              <div className="bb-agent-actions__meta">
                <div className="bb-agent-actions__title">
                  {action.title}
                  {isReverted && <span className="bb-agent-actions__tag">Reverted</span>}
                </div>
                {action.summary && <div className="bb-agent-actions__summary">{action.summary}</div>}
              </div>
              <div className="bb-agent-actions__controls">
                {action.targetType === 'lorebook' && action.targetId && !isReverted && onOpenLorebook && (
                  <Button
                    type="button"
                    variant="b3"
                    size="sm"
                    onClick={() => onOpenLorebook(action.targetId)}
                  >
                    Open
                  </Button>
                )}
                {action.targetType === 'settings' && !isReverted && onOpenSettings && (
                  <Button
                    type="button"
                    variant="b3"
                    size="sm"
                    onClick={() => onOpenSettings()}
                  >
                    Settings
                  </Button>
                )}
                {action.undo && !isReverted && onUndoAction && (
                  <Button
                    type="button"
                    variant="b3"
                    size="sm"
                    disabled={Boolean(undoBusyId)}
                    onClick={() => onUndoAction(action)}
                  >
                    {isBusy ? 'Undoing...' : 'Undo'}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AgentQuestionCard({
  questionPrompt,
  disabled = false,
  onSubmitAnswers,
}) {
  const questions = Array.isArray(questionPrompt?.questions) ? questionPrompt.questions : [];
  const [selections, setSelections] = useState(() => ({}));
  const [customText, setCustomText] = useState(() => ({}));

  if (!questionPrompt || questions.length === 0) return null;

  if (questionPrompt.answered) {
    return (
      <div className="bb-agent-card bb-agent-card--questions is-answered">
        <div className="bb-agent-card__header bb-agent-card__header--static">
          <Icon name="check" size={16} className="bb-agent-card__header-icon" />
          <span className="bb-agent-card__title">Clarification answered</span>
        </div>
        {questionPrompt.answers && (
          <div className="bb-agent-questions__summary">
            {questions.map((q) => {
              const ans = questionPrompt.answers[q.id];
              return (
                <div key={q.id} className="bb-agent-questions__summary-row">
                  <span className="bb-agent-questions__summary-q">{q.question}</span>
                  <span className="bb-agent-questions__summary-a">
                    {Array.isArray(ans) ? ans.join(', ') : String(ans || '—')}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const toggleOption = (q, option) => {
    setSelections((prev) => {
      if (q.multiSelect) {
        const current = Array.isArray(prev[q.id]) ? prev[q.id] : [];
        const exists = current.includes(option);
        return {
          ...prev,
          [q.id]: exists ? current.filter((item) => item !== option) : [...current, option],
        };
      }
      return { ...prev, [q.id]: [option] };
    });
  };

  const canSubmit = questions.every((q) => {
    const picked = Array.isArray(selections[q.id]) ? selections[q.id] : [];
    const custom = String(customText[q.id] || '').trim();
    return picked.length > 0 || custom.length > 0;
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!canSubmit || disabled) return;
    const answers = {};
    const lines = [];
    for (const q of questions) {
      const picked = Array.isArray(selections[q.id]) ? [...selections[q.id]] : [];
      const custom = String(customText[q.id] || '').trim();
      if (custom) picked.push(custom);
      answers[q.id] = q.multiSelect ? picked : picked[0] || '';
      lines.push(`- **${q.question}**: ${picked.join(', ')}`);
    }
    onSubmitAnswers?.({
      answers,
      formattedReply: lines.join('\n'),
    });
  };

  return (
    <form className="bb-agent-card bb-agent-card--questions" onSubmit={handleSubmit}>
      <div className="bb-agent-card__header bb-agent-card__header--static">
        <Icon name="help" size={16} className="bb-agent-card__header-icon" />
        <span className="bb-agent-card__title">Quick questions before continuing</span>
      </div>

      {questionPrompt.intro && (
        <p className="bb-agent-questions__intro">{questionPrompt.intro}</p>
      )}

      <div className="bb-agent-questions__body">
        {questions.map((q, qIdx) => {
          const picked = Array.isArray(selections[q.id]) ? selections[q.id] : [];
          return (
            <div key={q.id} className="bb-agent-questions__item">
              <div className="bb-agent-questions__label">
                <span className="bb-agent-questions__num">{qIdx + 1}.</span> {q.question}
                {q.multiSelect && <span className="bb-agent-questions__hint">Multiple choice</span>}
              </div>

              <div className="bb-agent-questions__options">
                {q.options.map((opt) => {
                  const isSelected = picked.includes(opt);
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={disabled}
                      className={`bb-agent-questions__chip${isSelected ? ' is-selected' : ''}`}
                      onClick={() => toggleOption(q, opt)}
                    >
                      <span className="bb-agent-questions__chip-dot" aria-hidden="true">
                        {isSelected && <Icon name="check" size={12} />}
                      </span>
                      <span>{opt}</span>
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                className="bb-agent-questions__custom"
                disabled={disabled}
                placeholder="Or type a custom answer..."
                value={customText[q.id] || ''}
                onChange={(e) =>
                  setCustomText((prev) => ({ ...prev, [q.id]: e.target.value }))
                }
              />
            </div>
          );
        })}
      </div>

      <div className="bb-agent-questions__footer">
        <Button type="submit" variant="b1" size="sm" disabled={!canSubmit || disabled}>
          Continue
        </Button>
      </div>
    </form>
  );
}
