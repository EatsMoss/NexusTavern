import React, { useState, useEffect, useRef } from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Input } from '../../atoms/Input/Input.jsx';
import { ProgressIndicator } from '../../atoms/ProgressIndicator/ProgressIndicator.jsx';
import { Modal } from '../Modal/Modal.jsx';
import './ChatRenameModal.css';

export function ChatRenameModal({
  open = false,
  target = null,
  aiEnabled = false,
  saving = false,
  onGenerateTitle,
  onSave,
  onClose,
}) {
  const [draft, setDraft] = useState('');
  const [generating, setGenerating] = useState(false);
  const [hasGeneratedOnce, setHasGeneratedOnce] = useState(false);
  const [lastGenerated, setLastGenerated] = useState('');
  const [genError, setGenError] = useState('');
  const inputWrapRef = useRef(null);

  useEffect(() => {
    if (!open || !target) return;
    setDraft(target.currentTitle || '');
    setGenerating(false);
    setHasGeneratedOnce(false);
    setLastGenerated('');
    setGenError('');
    const raf = requestAnimationFrame(() => {
      const inp = inputWrapRef.current?.querySelector('input');
      if (inp) {
        inp.focus();
        inp.select();
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [open, target]);

  const isTimeline = target?.kind === 'timeline';
  const busy = Boolean(saving || generating);
  const cleanDraft = String(draft ?? '').trim();

  const handleGenerate = async () => {
    if (!onGenerateTitle || !target || busy) return;
    setGenerating(true);
    setGenError('');
    try {
      const generated = await onGenerateTitle({
        kind: isTimeline ? 'timeline' : 'branch',
        file: target.contextFile || target.targetFile,
        previousTitle: lastGenerated || cleanDraft || '',
      });
      if (generated) {
        setDraft(generated);
        setLastGenerated(generated);
        setHasGeneratedOnce(true);
        requestAnimationFrame(() => {
          inputWrapRef.current?.querySelector('input')?.focus();
        });
      }
    } catch (err) {
      setGenError(err?.message || 'Failed to generate title');
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmit = (e) => {
    if (e) e.preventDefault();
    if (busy || !target) return;
    onSave?.(cleanDraft);
  };

  return (
    <Modal
      open={Boolean(open && target)}
      onClose={() => !busy && onClose?.()}
      title={isTimeline ? 'Rename Timeline' : 'Rename Chat Branch'}
      subtitle={
        target?.defaultTitle
          ? `Default: ${target.defaultTitle}`
          : isTimeline
            ? 'Set a custom display title for this timeline'
            : 'Set a custom display title for this chat branch'
      }
      icon="edit"
      width={460}
      footer={
        <div className="bb-chat-rename__footer">
          {target?.hasCustomTitle ? (
            <Button
              variant="b2"
              size="sm"
              icon="undo"
              disabled={busy}
              title="Clear custom title and restore original name"
              onClick={() => !busy && onSave?.('')}
            >
              Reset Default
            </Button>
          ) : (
            <span />
          )}

          <div className="bb-chat-rename__footer-right">
            <Button variant="b1" emphasis="outlined" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              icon="check"
              disabled={busy}
              onClick={handleSubmit}
            >
              {saving ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </div>
      }
    >
      {target && (
        <form className="bb-chat-rename" onSubmit={handleSubmit}>
          <div ref={inputWrapRef} className="bb-chat-rename__field">
            <Input
              label={isTimeline ? 'Timeline Title' : 'Chat / Branch Title'}
              value={draft}
              maxLength={100}
              disabled={busy}
              placeholder={
                target.defaultTitle || (isTimeline ? 'Timeline title...' : 'Branch title...')
              }
              hint="Leave blank or click Reset Default to restore the default name."
              onChange={(e) => setDraft(e.target.value)}
            />
          </div>

          {aiEnabled && onGenerateTitle && (
            <div className="bb-chat-rename__ai-bar">
              <div className="bb-chat-rename__ai-info">
                <Icon name="autoFix" size={15} className="bb-chat-rename__ai-icon" />
                <span className="bb-chat-rename__ai-text">
                  {generating
                    ? 'Generating title from recent dialogue...'
                    : hasGeneratedOnce
                      ? 'Want another variant? Click Regenerate.'
                      : 'Generate a concise title from chat context via AI'}
                </span>
              </div>

              <Button
                type="button"
                variant="b1"
                size="sm"
                emphasis="tonal"
                icon={
                  generating ? (
                    <ProgressIndicator variant="circular" size="xs" />
                  ) : hasGeneratedOnce ? (
                    'refresh'
                  ) : (
                    'autoFix'
                  )
                }
                disabled={busy}
                onClick={handleGenerate}
              >
                {generating ? 'Generating...' : hasGeneratedOnce ? 'Regenerate' : 'Generate'}
              </Button>
            </div>
          )}

          {genError && (
            <div className="bb-chat-rename__error" role="alert">
              <Icon name="errorCircle" size={14} />
              <span>{genError}</span>
            </div>
          )}
        </form>
      )}
    </Modal>
  );
}
