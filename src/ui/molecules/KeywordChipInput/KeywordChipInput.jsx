import React, { useState, useRef, useMemo } from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import {
  inspectKeywordToken,
  splitKeywordInputTokens,
  mergeUniqueKeywords,
  shouldCommitDraftOnComma,
} from './keywordChipMath.js';
import './KeywordChipInput.css';

function KeywordChipItem({ item, disabled, onEdit, onRemove }) {
  const tipText = !item.valid
    ? `Invalid regex: ${item.error}`
    : item.isRegex
      ? `Regex key (${item.token}) · Click to edit`
      : 'Click to edit keyword';

  return (
    <Tooltip content={tipText}>
      <span
        className={[
          'bb-kw-chip',
          item.isRegex ? 'bb-kw-chip--regex' : '',
          !item.valid ? 'bb-kw-chip--invalid' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {item.isRegex && (
          <span className="bb-kw-chip__kind" aria-hidden="true">
            <Icon name={item.valid ? 'regex' : 'errorCircle'} size={11} />
          </span>
        )}
        <button
          type="button"
          disabled={disabled}
          className="bb-kw-chip__label-btn"
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
        >
          {item.token}
        </button>
        {!disabled && (
          <button
            type="button"
            className="bb-kw-chip__remove"
            aria-label={`Remove ${item.token}`}
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
          >
            <Icon name="close" size={11} />
          </button>
        )}
      </span>
    </Tooltip>
  );
}


/**
 * KeywordChipInput — Reusable Material You (M3) Molecule for authoring keyword
 * and `/regex/flags` trigger lists without raw comma-separated string clutter.
 */
export function KeywordChipInput({
  label = '',
  hint = '',
  headerRight = null,
  values = [],
  onChange,
  placeholder = 'Type keyword or /regex/i and press Enter...',
  emptyPlaceholder,
  disabled = false,
  allowClearAll = true,
  size = 'md',
  id,
  inputRef = null,
  className = '',
}) {
  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const innerInputRef = useRef(null);

  const safeValues = useMemo(
    () => (Array.isArray(values) ? values : []).map((v) => String(v ?? '').trim()).filter(Boolean),
    [values],
  );
  const inspectedItems = useMemo(
    () => safeValues.map((token) => inspectKeywordToken(token)),
    [safeValues],
  );
  const invalidItem = useMemo(
    () => inspectedItems.find((item) => !item.valid) || null,
    [inspectedItems],
  );

  const assignInputRef = (node) => {
    innerInputRef.current = node;
    if (typeof inputRef === 'function') inputRef(node);
    else if (inputRef) inputRef.current = node;
  };

  const commitRawText = (rawText) => {
    const parsedTokens = splitKeywordInputTokens(rawText);
    if (parsedTokens.length === 0) {
      setDraft('');
      return false;
    }
    const { values: merged } = mergeUniqueKeywords(safeValues, parsedTokens);
    setDraft('');
    if (merged.length !== safeValues.length || merged.some((v, i) => v !== safeValues[i])) {
      onChange?.(merged);
    }
    return true;
  };

  const handleInputChange = (e) => {
    const nextVal = e.target.value;
    if (shouldCommitDraftOnComma(nextVal)) {
      commitRawText(nextVal.slice(0, -1));
      return;
    }
    setDraft(nextVal);
  };

  const handleKeyDown = (e) => {
    if (disabled) return;
    if (e.key === 'Enter' && draft.trim()) {
      e.preventDefault();
      e.stopPropagation();
      commitRawText(draft);
      return;
    }
    if (e.key === 'Backspace' && draft === '' && safeValues.length > 0) {
      e.preventDefault();
      onChange?.(safeValues.slice(0, -1));
    }
  };

  const handlePaste = (e) => {
    if (disabled) return;
    const text = e.clipboardData?.getData('text') || '';
    if (!text) return;
    const tokens = splitKeywordInputTokens(text);
    if (tokens.length > 1 || /[,\r\n]/.test(text)) {
      e.preventDefault();
      commitRawText(draft.trim() ? `${draft},${text}` : text);
    }
  };

  const handleEditChip = (idx) => {
    if (disabled) return;
    const target = safeValues[idx];
    if (!target) return;
    const remaining = safeValues.filter((_, i) => i !== idx);
    onChange?.(
      draft.trim() ? mergeUniqueKeywords(remaining, splitKeywordInputTokens(draft)).values : remaining,
    );
    setDraft(target);
    requestAnimationFrame(() => {
      const el = innerInputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(target.length, target.length);
      }
    });
  };

  const boxNode = (
    <div
      className={[
        'bb-kw-input',
        size === 'sm' ? 'bb-kw-input--sm' : '',
        focused ? 'is-focused' : '',
        invalidItem ? 'is-invalid' : '',
        disabled ? 'is-disabled' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={() => !disabled && innerInputRef.current?.focus()}
    >
      <div className="bb-kw-input__chips">
        {inspectedItems.map((item, idx) => (
          <KeywordChipItem
            key={`${item.token}-${idx}`}
            item={item}
            disabled={disabled}
            onEdit={() => handleEditChip(idx)}
            onRemove={() => !disabled && onChange?.(safeValues.filter((_, i) => i !== idx))}
          />
        ))}
        <input
          ref={assignInputRef}
          id={id}
          type="text"
          value={draft}
          disabled={disabled}
          spellCheck={false}
          autoComplete="off"
          placeholder={safeValues.length === 0 ? emptyPlaceholder || placeholder : 'Add more...'}
          className="bb-kw-input__field"
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            if (draft.trim()) commitRawText(draft);
          }}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
        />
      </div>

      {allowClearAll && !disabled && safeValues.length > 1 && (
        <Tooltip content={`Clear all (${safeValues.length})`}>
          <button
            type="button"
            className="bb-kw-input__clear"
            aria-label="Clear all keywords"
            onClick={(e) => {
              e.stopPropagation();
              setDraft('');
              onChange?.([]);
              innerInputRef.current?.focus();
            }}
          >
            <Icon name="close" size={13} />
          </button>
        </Tooltip>
      )}
    </div>
  );

  if (!label && !headerRight && !hint && !invalidItem) {
    return <div className={`bb-kw-field ${className}`.trim()}>{boxNode}</div>;
  }

  return (
    <div className={`bb-m3-field bb-kw-field ${className}`.trim()}>
      {(label || headerRight) && (
        <div className="bb-m3-field__label-row">
          {label ? (
            <label htmlFor={id} className="bb-m3-field__label">
              {label}
            </label>
          ) : (
            <span />
          )}
          {headerRight && <div className="bb-m3-field__label-extra">{headerRight}</div>}
        </div>
      )}
      {boxNode}
      {invalidItem ? (
        <span className="bb-kw-field__error">
          <Icon name="errorCircle" size={13} />
          <span>
            Invalid regex <code>{invalidItem.token}</code>: {invalidItem.error}
          </span>
        </span>
      ) : (
        hint && <span className="bb-m3-field__hint">{hint}</span>
      )}
    </div>
  );
}
