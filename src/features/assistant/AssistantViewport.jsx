import React, { useEffect, useRef, useState } from 'react';
import {
  Icon,
  Button,
  Badge,
  Tooltip,
  SafeImage,
  OverlayScrollArea,
  MessageDecorator,
} from '@ui/index.js';
import { AssistantHeroLogo } from './AssistantHeroLogo.jsx';
import {
  ASSISTANT_GREETING_SUBTITLE,
  ASSISTANT_LOREBOOK_EXAMPLE_PROMPT,
  ASSISTANT_APP_QUESTION_PROMPT,
} from '@core/assistant/assistantContracts.js';
import {
  AgentPlanCard,
  AgentActionsCard,
  AgentQuestionCard,
} from './AgentActivityCards.jsx';
import './AssistantViewport.css';

function AssistantReasoningBlock({ reasoning = '', webFetchActions = [], isStreaming = false }) {
  const [open, setOpen] = useState(false);
  const hasReasoning = Boolean(reasoning && reasoning.trim());
  const hasWeb = Array.isArray(webFetchActions) && webFetchActions.length > 0;
  if (!hasReasoning && !hasWeb) return null;

  const label = isStreaming
    ? hasWeb
      ? 'Thinking & reading sources...'
      : 'Thinking...'
    : hasWeb
      ? 'Reasoning and source reading finished.'
      : 'Reasoning finished.';

  return (
    <div className="bb-assistant-msg__reasoning">
      <button
        type="button"
        className="bb-assistant-msg__reasoning-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <Icon name="sparkles" size={14} />
        <span>{label}</span>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} size={14} />
      </button>
      {open && (
        <div className="bb-assistant-msg__reasoning-body">
          {hasWeb && (
            <div className="bb-assistant-msg__sources">
              {webFetchActions.map((item, idx) => (
                <a
                  key={`${item.callId || idx}-${item.url}`}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bb-assistant-msg__source-pill"
                >
                  <Icon name="globe" size={12} />
                  <span>{item.title || item.url}</span>
                </a>
              ))}
            </div>
          )}
          {hasReasoning && <pre className="bb-assistant-msg__reasoning-text">{reasoning}</pre>}
        </div>
      )}
    </div>
  );
}

export function AssistantViewport({
  messages = [],
  isGenerating = false,
  lowGpu = false,
  lastRpCharacter = null,
  onContinueLastRp,
  onPrefillPrompt,
  onCopyMessage,
  onRegenerateMessage,
  onDeleteMessage,
  onSubmitAgentAnswers,
  onOpenLorebook,
  onOpenSettings,
  onUndoAgentAction,
  undoBusyId = '',
  composerNode = null,
}) {
  const scrollViewportRef = useRef(null);
  const [copiedId, setCopiedId] = useState('');
  const isEmpty = !Array.isArray(messages) || messages.length === 0;

  useEffect(() => {
    if (isEmpty) return;
    const el = scrollViewportRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, isGenerating, isEmpty]);

  const handleCopy = (msg) => {
    const text = String(msg?.text || '');
    if (!text) return;
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    onCopyMessage?.(msg);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId((prev) => (prev === msg.id ? '' : prev)), 1400);
  };

  return (
    <div className={`bb-assistant-viewport${isEmpty ? ' is-empty' : ' has-messages'}`}>
      {isEmpty ? (
        <div className="bb-assistant-home">
          <div className="bb-assistant-home__hero">
            <AssistantHeroLogo size={116} lowGpu={lowGpu} />
            <Badge variant="tonal" size="sm">Alpha for Testing</Badge>
            <p className="bb-assistant-home__subtitle">{ASSISTANT_GREETING_SUBTITLE}</p>
          </div>

          <div className="bb-assistant-home__suggestions-wrap">
            <div className="bb-assistant-home__suggestions" role="list">
              <button
                type="button"
                className="bb-assistant-home__suggestion"
                disabled={!lastRpCharacter}
                title={lastRpCharacter?.name ? `Continue RP with ${lastRpCharacter.name}` : 'No recent RP'}
                onClick={() => onContinueLastRp?.()}
              >
                <span className="bb-assistant-home__suggestion-icon bb-assistant-home__suggestion-icon--avatar">
                  {lastRpCharacter?.avatarUrl ? (
                    <SafeImage
                      src={lastRpCharacter.avatarUrl}
                      alt={lastRpCharacter.name || 'Last character'}
                      className="bb-assistant-home__rp-avatar"
                    />
                  ) : (
                    <Icon name="addressCard" size={14} />
                  )}
                </span>
                <span className="bb-assistant-home__suggestion-title">
                  Continue last RP
                  {lastRpCharacter?.name && (
                    <span className="bb-assistant-home__suggestion-char">
                      {' '}
                      · {lastRpCharacter.name}
                    </span>
                  )}
                </span>
              </button>

              <button
                type="button"
                className="bb-assistant-home__suggestion"
                onClick={() => onPrefillPrompt?.(ASSISTANT_LOREBOOK_EXAMPLE_PROMPT)}
              >
                <span className="bb-assistant-home__suggestion-icon">
                  <Icon name="bookAtlas" size={14} />
                </span>
                <span className="bb-assistant-home__suggestion-title">
                  Start creating a lorebook
                </span>
              </button>

              <button
                type="button"
                className="bb-assistant-home__suggestion"
                onClick={() => onPrefillPrompt?.(ASSISTANT_APP_QUESTION_PROMPT)}
              >
                <span className="bb-assistant-home__suggestion-icon">
                  <Icon name="help" size={14} />
                </span>
                <span className="bb-assistant-home__suggestion-title">
                  Ask a question about the app
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <OverlayScrollArea
          className="bb-assistant-thread__scroll"
          viewportClassName="bb-assistant-thread__viewport"
          viewportRef={scrollViewportRef}
        >
            <div className="bb-assistant-thread__inner">
              {messages.map((msg, idx) => {
                const isLast = idx === messages.length - 1;
                if (msg.isUser) {
                  return (
                    <div key={msg.id || idx} className="bb-assistant-msg bb-assistant-msg--user">
                      <div className="bb-assistant-msg__bubble">
                        <div className="bb-assistant-msg__user-text">{msg.text}</div>
                        {Array.isArray(msg.attachments) && msg.attachments.length > 0 && (
                          <div className="bb-assistant-msg__attachments">
                            {msg.attachments.map((att, aIdx) => (
                              <span key={att.id || aIdx} className="bb-assistant-msg__att-chip">
                                <Icon name="paperclip" size={13} />
                                <span>{att.name || 'Attachment'}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="bb-assistant-msg__actions bb-assistant-msg__actions--user">
                        <Tooltip content={copiedId === msg.id ? 'Copied' : 'Copy'}>
                          <Button
                            type="button"
                            variant="b3"
                            size="sm"
                            icon={copiedId === msg.id ? 'check' : 'copy'}
                            aria-label="Copy message"
                            onClick={() => handleCopy(msg)}
                          />
                        </Tooltip>
                        {!isGenerating && onDeleteMessage && (
                          <Tooltip content="Delete">
                            <Button
                              type="button"
                              variant="b3"
                              size="sm"
                              icon="trash"
                              aria-label="Delete message"
                              onClick={() => onDeleteMessage(msg)}
                            />
                          </Tooltip>
                        )}
                      </div>
                    </div>
                  );
                }

                const activity = msg.agentActivity || null;
                const waitingForTokens =
                  Boolean(msg.isStreaming) &&
                  !msg.text &&
                  !activity?.plan &&
                  !(activity?.actions?.length > 0) &&
                  !activity?.questionPrompt;

                return (
                  <div key={msg.id || idx} className="bb-assistant-msg bb-assistant-msg--assistant">
                    <div className="bb-assistant-msg__assistant-content">
                      <AssistantReasoningBlock
                        reasoning={msg.reasoning}
                        webFetchActions={msg.webFetchActions}
                        isStreaming={Boolean(msg.isStreaming)}
                      />

                      {activity?.plan && <AgentPlanCard plan={activity.plan} />}

                      {activity?.actions?.length > 0 && (
                        <AgentActionsCard
                          actions={activity.actions}
                          onOpenLorebook={onOpenLorebook}
                          onOpenSettings={onOpenSettings}
                          onUndoAction={(action) => onUndoAgentAction?.(msg, action)}
                          undoBusyId={undoBusyId}
                        />
                      )}

                      {waitingForTokens && (
                        <div className="bb-assistant-msg__typing">
                          <span className="bb-assistant-msg__dot" />
                          <span className="bb-assistant-msg__dot" />
                          <span className="bb-assistant-msg__dot" />
                        </div>
                      )}

                      {msg.text && (
                        <div className="bb-assistant-msg__markdown">
                          <MessageDecorator text={msg.text} isStreaming={Boolean(msg.isStreaming)} />
                        </div>
                      )}

                      {activity?.questionPrompt && (
                        <AgentQuestionCard
                          questionPrompt={activity.questionPrompt}
                          disabled={isGenerating}
                          onSubmitAnswers={(payload) => onSubmitAgentAnswers?.(msg, payload)}
                        />
                      )}

                      {!msg.isStreaming && (
                        <div className="bb-assistant-msg__actions">
                          <Tooltip content={copiedId === msg.id ? 'Copied' : 'Copy'}>
                            <Button
                              type="button"
                              variant="b3"
                              size="sm"
                              icon={copiedId === msg.id ? 'check' : 'copy'}
                              aria-label="Copy response"
                              onClick={() => handleCopy(msg)}
                            />
                          </Tooltip>
                          {isLast && onRegenerateMessage && (
                            <Tooltip content="Regenerate">
                              <Button
                                type="button"
                                variant="b3"
                                size="sm"
                                icon="refresh"
                                aria-label="Regenerate response"
                                disabled={isGenerating}
                                onClick={() => onRegenerateMessage(msg)}
                              />
                            </Tooltip>
                          )}
                          {onDeleteMessage && (
                            <Tooltip content="Delete">
                              <Button
                                type="button"
                                variant="b3"
                                size="sm"
                                icon="trash"
                                aria-label="Delete message"
                                disabled={isGenerating}
                                onClick={() => onDeleteMessage(msg)}
                              />
                            </Tooltip>
                          )}
                          {msg.model && (
                            <span className="bb-assistant-msg__model-meta">{msg.model}</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </OverlayScrollArea>
      )}

      <div className="bb-assistant-thread__composer">{composerNode}</div>
    </div>
  );
}
