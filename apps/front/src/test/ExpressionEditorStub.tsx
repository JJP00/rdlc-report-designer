/**
 * Sustituto del editor Monaco en jsdom: un `textarea` con el mismo contrato
 * (cada tecla → `onChange`, blur o Intro → `onCommit`, Escape → `onCancel` y
 * foco por `ref`). Se usa con `vi.mock('./ExpressionEditor', …)`.
 */
import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import type {
  ExpressionEditorHandle,
  ExpressionEditorProps,
} from '@/components/panels/ExpressionEditor';

export const ExpressionEditor = forwardRef<ExpressionEditorHandle, ExpressionEditorProps>(
  function ExpressionEditorStub({ value, ariaLabel, onChange, onCommit, onSubmit, onCancel }, ref) {
    const inputRef = useRef<HTMLTextAreaElement | null>(null);
    const [typed, setTyped] = useState({ source: value, text: value });
    // Un valor externo nuevo sustituye lo tecleado, como en el editor real.
    if (typed.source !== value) setTyped({ source: value, text: value });
    useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }), []);

    return (
      <textarea
        ref={inputRef}
        aria-label={ariaLabel}
        value={typed.text}
        onChange={(event) => {
          setTyped({ source: value, text: event.target.value });
          onChange?.(event.target.value);
        }}
        onBlur={(event) => onCommit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            onCommit(event.currentTarget.value);
            onSubmit?.(event.currentTarget.value);
          }
          if (event.key === 'Escape') onCancel?.();
        }}
      />
    );
  },
);
