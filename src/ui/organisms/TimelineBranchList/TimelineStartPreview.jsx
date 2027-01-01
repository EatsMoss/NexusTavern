import React, { useEffect, useRef, useState } from 'react';
import { fetchChatWindow } from '@core/chats/chatsApi.js';
import { PopoverSheet } from '../../molecules/PopoverSheet/PopoverSheet.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';

export function TimelineStartPreview({ group, chatCardId }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const previewRef = useRef(null);
  const introTitle = group.introTitle !== group.title ? group.introTitle : '';
  const title = introTitle ? `Start · ${introTitle}` : 'Story start';

  useEffect(() => {
    const el = previewRef.current;
    if (!el) return undefined;
    const measure = () => setTruncated(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [group.startPreview]);

  useEffect(() => {
    if (!open || text !== null) return undefined;
    let cancelled = false;
    setError('');
    if (!chatCardId) {
      setError('Unable to load the full start.');
      return undefined;
    }
    fetchChatWindow(chatCardId, { file: group.rootFile, beforeIndex: 1, limit: 1 })
      .then((result) => {
        if (cancelled) return;
        const first = result?.messages?.find((message) => Number(message.index) === 0);
        if (!first) throw new Error('Story start not found.');
        setText(String(first.mes || '')
          .replace(/<(?:think|thinking|reasoning|thinking_block)>[\s\S]*?<\/(?:think|thinking|reasoning|thinking_block)>/gi, '')
          .replace(/<[^>]+>/g, ' ')
          .trim());
      })
      .catch(() => { if (!cancelled) setError('Unable to load the full start.'); });
    return () => { cancelled = true; };
  }, [open, text, chatCardId, group.rootFile, attempt]);

  return (
    <PopoverSheet
      open={open} onOpenChange={setOpen} title={title} icon="bookOpen"
      appearance="picker" mobileSheet={false} align="left" width={460}
      avoidAnchorOverlap
      maxHeight="min(480px, calc(100dvh - 32px))"
      className="bb-tl-start-popover" popoverClassName="bb-tl-start-popover__surface"
      renderTrigger={({ open: expanded, toggle }) => (
        <button type="button" className="bb-tl-group-card__start"
          aria-label={`Read ${title}`} aria-haspopup="dialog" aria-expanded={expanded}
          onClick={(event) => { event.stopPropagation(); toggle(); }}>
          <span className="bb-tl-group-card__start-head">
            <span className="bb-tl-group-card__start-label">Start</span>
            {introTitle && <span className="bb-tl-group-card__start-intro">{introTitle}</span>}
            <Icon name="chevronDown" size={14} className={`bb-tl-start-popover__chevron ${expanded ? 'is-open' : ''}`} />
          </span>
          {group.startPreview && <span ref={previewRef}
            className={`bb-tl-group-card__start-preview ${truncated ? 'is-truncated' : ''}`}>
            {group.startPreview}
          </span>}
        </button>
      )}
    >
      {group.startSummary && (
        <div className="bb-tl-start-popover__text" style={{ marginBottom: text ? '12px' : 0 }}>
          {group.startSummary}
        </div>
      )}
      {text !== null ? <div className="bb-tl-start-popover__text" style={group.startSummary ? { opacity: 0.78, paddingTop: '10px', borderTop: '1px solid var(--bb-border-subtle, rgba(255,255,255,0.08))' } : undefined}>{text}</div>
        : error ? <div role="alert">{error}<Button size="sm" onClick={() => setAttempt((value) => value + 1)}>Retry</Button></div>
          : <div role="status">Loading story start…</div>}
    </PopoverSheet>
  );
}