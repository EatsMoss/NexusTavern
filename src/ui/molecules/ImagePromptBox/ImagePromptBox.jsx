import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MessageRecapBox } from '../MessageRecapBox/MessageRecapBox.jsx';
import { Textarea } from '../../atoms/Input/Input.jsx';
import { createComfyAutosave } from '@core/comfyui/autosave.js';
import { validateComfyFinalPrompts } from '@core/comfyui/generation.js';

/** Final image prompt, immediately editable when expanded with serialized autosaving. */
export function ImagePromptBox({ prompt = '', variantId, generating = false, onSavePrompt, disabled = false, open, onOpenChange, resizeState, className = '' }) {
  const [draft, setDraft] = useState(prompt);
  const [saveFailed, setSaveFailed] = useState(false);
  const draftRef = useRef(prompt);
  const savedRef = useRef(prompt);
  const queueRef = useRef(null);
  const activeVariantRef = useRef(variantId);
  const wasGeneratingRef = useRef(generating);
  const canEdit = Boolean(onSavePrompt) && !disabled;
  const textareaNodeRef = useRef(null);
  const attachTextarea = useCallback((node) => {
    const previous = textareaNodeRef.current;
    if (previous && resizeState) resizeState.current = previous.style.height;
    textareaNodeRef.current = node;
    if (node && resizeState?.current) node.style.height = resizeState.current;
  }, [resizeState]);

  useEffect(() => {
    let mounted = true;
    const queue = createComfyAutosave(async ({ value, save, variantId: savedVariantId }) => {
      validateComfyFinalPrompts({ positive: value, negative: '' });
      if (await save(value) === false) throw new Error('Could not save the image prompt.');
      if (activeVariantRef.current === savedVariantId) savedRef.current = value;
    }, (nextStatus) => { if (mounted) setSaveFailed(nextStatus.startsWith('Not saved:')); }, 350);
    queueRef.current = queue;
    return () => {
      mounted = false;
      void queue.flush();
      queueRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const variantChanged = activeVariantRef.current !== variantId;
    const preserveDraft = variantChanged && wasGeneratingRef.current && draftRef.current !== savedRef.current;
    activeVariantRef.current = variantId;
    wasGeneratingRef.current = generating;
    if (preserveDraft) {
      savedRef.current = prompt;
      queueRef.current?.enqueue({ value: draftRef.current, save: onSavePrompt, variantId });
      return;
    }
    if (variantChanged) {
      draftRef.current = prompt;
      savedRef.current = prompt;
      setDraft(prompt);
      setSaveFailed(false);
      return;
    }
    if (draftRef.current === savedRef.current) {
      draftRef.current = prompt;
      savedRef.current = prompt;
      setDraft(prompt);
    }
  }, [prompt, variantId, generating, onSavePrompt]);

  const handleChange = (event) => {
    if (!canEdit) return;
    const value = event.target.value;
    draftRef.current = value;
    setDraft(value);
    queueRef.current?.enqueue({ value, save: onSavePrompt, variantId });
  };

  const handleBlur = () => {
    if (!canEdit || draftRef.current === savedRef.current) return;
    queueRef.current?.enqueue({ value: draftRef.current, save: onSavePrompt, variantId });
    void queueRef.current?.flush();
  };

  return (
    <MessageRecapBox
      recapText={draft}
      label="Image Prompt"
      icon="images"
      open={open}
      onOpenChange={onOpenChange}
      helpTooltip="Final positive prompt, including prefixes and review edits. Changes save automatically for the next image swipe."
      className={className}
    >
      <div className="bb-recap-box__editor">
        <Textarea
          textareaRef={attachTextarea}
          rows={4}
          value={draft}
          onChange={handleChange}
          onBlur={handleBlur}
          readOnly={!canEdit}
          aria-label="Image Prompt"
          placeholder="Final positive prompt for the next image swipe..."
          status={saveFailed ? 'invalid' : ''}
        />
      </div>
    </MessageRecapBox>
  );
}