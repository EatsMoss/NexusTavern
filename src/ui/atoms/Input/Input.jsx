import React, { forwardRef, useRef, useCallback } from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { ScrollIndicator } from '@ui/atoms/ScrollIndicator/ScrollIndicator.jsx';
import './Input.css';

export function Input({
  label,
  hint,
  size = 'md',
  icon = null,
  trailing = null,
  pill = false,
  mono = false,
  onClear = null,
  clearTitle = 'Clear',
  title,
  tooltip,
  className = '',
  id,
  inputRef,
  onWheel,
  ...rest
}) {
  const tipContent = tooltip !== undefined ? tooltip : title;
  const handleWheel = (e) => {
    if (
      rest.type === 'number' &&
      typeof document !== 'undefined' &&
      document.activeElement === e.currentTarget
    ) {
      e.currentTarget.blur();
    }
    onWheel?.(e);
  };

  const showClear =
    typeof onClear === 'function' &&
    !rest.disabled &&
    Boolean(String(rest.value ?? ''));

  const inputClasses = [
    'bb-m3-input',
    size === 'sm' ? 'bb-m3-input--sm' : '',
    icon ? 'bb-m3-input--has-icon' : '',
    showClear ? 'bb-m3-input--has-clear' : '',
    trailing ? 'bb-m3-input--has-trailing' : '',
    pill ? 'bb-m3-input--pill' : '',
    mono ? 'bb-m3-input--mono' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const content = (
    <div className="bb-m3-input-wrap">
      {icon && (
        <span className="bb-m3-input__icon" aria-hidden="true">
          {typeof icon === 'string' ? (
            <Icon name={icon} size={size === 'sm' ? 14 : 15} />
          ) : (
            icon
          )}
        </span>
      )}
      <input
        ref={inputRef}
        id={id}
        onWheel={handleWheel}
        className={inputClasses}
        {...rest}
      />
      {showClear && (
        <Tooltip content={clearTitle}>
          <button
            type="button"
            className="bb-m3-input__clear"
            aria-label={clearTitle}
            onClick={() => onClear()}
          >
            <Icon name="close" size={size === 'sm' ? 12 : 13} />
          </button>
        </Tooltip>
      )}
      {trailing && <span className="bb-m3-input__trailing">{trailing}</span>}
    </div>
  );

  const wrappedContent = tipContent ? (
    <Tooltip content={tipContent}>{content}</Tooltip>
  ) : (
    content
  );

  if (!label && !hint) return wrappedContent;

  return (
    <div className="bb-m3-field">
      {label && (
        <div className="bb-m3-field__label-row">
          <label htmlFor={id} className="bb-m3-field__label">
            {label}
          </label>
        </div>
      )}
      {wrappedContent}
      {hint && <span className="bb-m3-field__hint">{hint}</span>}
    </div>
  );
}

export function SearchInput({
  value = '',
  onChange,
  onClear,
  placeholder = 'Search...',
  size = 'md', // 'sm' (28px, popovers) | 'md' (32px, panels)
  trailing = null,
  className = '',
  inputClassName = '',
  autoFocus = false,
  inputRef,
  ...rest
}) {
  const innerRef = React.useRef(null);

  React.useEffect(() => {
    if (autoFocus) innerRef.current?.focus();
  }, [autoFocus]);

  const assignRef = (node) => {
    innerRef.current = node;
    if (typeof inputRef === 'function') inputRef(node);
    else if (inputRef) inputRef.current = node;
  };

  const hasClear = Boolean(value);
  const hasTrailing = Boolean(trailing);

  return (
    <div
      className={[
        'bb-m3-search',
        `bb-m3-search--${size}`,
        hasClear ? 'bb-m3-search--has-clear' : '',
        hasTrailing ? 'bb-m3-search--has-trailing' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="bb-m3-search__field">
        <Icon name="search" size={size === 'sm' ? 14 : 17} className="bb-m3-search__icon" />
        <input
          ref={assignRef}
          type="text"
          value={value}
          onChange={(e) => onChange?.(e.target.value, e)}
          placeholder={placeholder}
          className={`bb-m3-input ${inputClassName}`.trim()}
          {...rest}
        />
        {(hasClear || hasTrailing) && (
          <div className="bb-m3-search__actions">
            {hasClear && (
              <button
                type="button"
                aria-label="Clear search"
                className="bb-m3-search__clear"
                onClick={() => {
                  onChange?.('');
                  onClear?.();
                  innerRef.current?.focus();
                }}
              >
                <Icon name="close" size={14} />
              </button>
            )}
            {trailing}
          </div>
        )}
      </div>
    </div>
  );
}

export const Textarea = forwardRef(function Textarea(
  {
    label,
    headerRight = null,
    hint,
    monospace = false,
    mono = false,
    status = '', // '' | 'invalid' | 'warning'
    className = '',
    wrapClassName = '',
    textareaRef,
    id,
    ...rest
  },
  forwardedRef,
) {
  const innerRef = useRef(null);
  const useMono = Boolean(monospace || mono);

  const assignRef = useCallback(
    (node) => {
      innerRef.current = node;
      if (typeof textareaRef === 'function') textareaRef(node);
      else if (textareaRef) textareaRef.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    },
    [textareaRef, forwardedRef],
  );

  const isNonResizable = className.includes('no-resize');
  const textareaClasses = [
    'bb-m3-textarea',
    'bb-scrollbar--hidden',
    useMono ? 'bb-m3-textarea--mono' : '',
    status === 'invalid' ? 'is-invalid' : '',
    status === 'warning' ? 'is-warning' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const control = (
    <div className={`bb-m3-textarea-wrap ${wrapClassName}`.trim()}>
      <textarea
        ref={assignRef}
        id={id}
        className={textareaClasses}
        {...rest}
      />
      <ScrollIndicator
        scrollRef={innerRef}
        variant="compact"
        watchValue={rest.value}
        className={isNonResizable ? '' : 'bb-m3-textarea__scroll'}
      />
    </div>
  );

  if (!label && !headerRight && !hint) return control;

  return (
    <div className="bb-m3-field">
      {(label || headerRight) && (
        <div className="bb-m3-field__label-row">
          {label && (
            <label htmlFor={id} className="bb-m3-field__label">
              {label}
            </label>
          )}
          {headerRight && <div className="bb-m3-field__label-extra">{headerRight}</div>}
        </div>
      )}
      {control}
      {hint && <span className="bb-m3-field__hint">{hint}</span>}
    </div>
  );
});
