import React, { forwardRef, useCallback, useRef } from 'react';
import { Input, Textarea } from '@ui/atoms/Input/Input.jsx';
import { MacroAutocomplete } from './MacroAutocomplete.jsx';
import { useMacroTextControl } from './useMacroTextControl.js';

function MacroTextField({ multiline, forwardedRef, inputRef, textareaRef, value = '', onValueChange,
  onKeyDown, onSelect, onFocus, onBlur, onCompositionStart, onCompositionEnd, ...props }) {
  const elementRef = useRef(null);
  const assignRef = useCallback((element) => {
    elementRef.current = element;
    for (const ref of [forwardedRef, inputRef, textareaRef]) {
      if (typeof ref === 'function') ref(element);
      else if (ref) ref.current = element;
    }
  }, [forwardedRef, inputRef, textareaRef]);
  const adapter = useMacroTextControl({ value, onValueChange, inputRef: elementRef, enabled: !props.disabled && !props.readOnly });
  const controlProps = {
    ...props, value, ...adapter.macros.editorProps,
    onChange: (event) => { adapter.recordChange(event); onValueChange?.(event.target.value); },
    onKeyDown: (event) => { if (!adapter.onKeyDown(event)) onKeyDown?.(event); },
    onSelect: (event) => { adapter.captureSelection(); onSelect?.(event); },
    onFocus: (event) => { adapter.captureSelection(); onFocus?.(event); },
    onBlur: (event) => { adapter.macros.close(); onBlur?.(event); },
    onCompositionStart: (event) => { adapter.macros.onCompositionStart(); onCompositionStart?.(event); },
    onCompositionEnd: (event) => { adapter.macros.onCompositionEnd(); adapter.captureSelection(); onCompositionEnd?.(event); },
  };
  return <>
    {multiline ? <Textarea {...controlProps} ref={assignRef} /> : <Input {...controlProps} inputRef={assignRef} />}
    <MacroAutocomplete controller={adapter.macros} anchorRef={elementRef} getAnchorRect={adapter.getAnchorRect} />
  </>;
}

export const MacroInput = forwardRef(function MacroInput(props, ref) {
  return <MacroTextField {...props} forwardedRef={ref} multiline={false} />;
});

export const MacroTextarea = forwardRef(function MacroTextarea(props, ref) {
  return <MacroTextField {...props} forwardedRef={ref} multiline />;
});