import { useT } from '@rdlc-designer/i18n/react';
import { forwardRef, useEffect, useImperativeHandle, useRef, type ReactNode } from 'react';
import { setExpressionInserter } from '@/lib/expressionEditor';
import type { ExpressionEditorHandles, FocusCaret } from '@/lib/monacoSetup';

export interface ExpressionEditorProps {
  value: string;
  mode: 'expression' | 'code';
  onCommit: (value: string) => void;
  onSubmit?: (value: string) => void;
  onChange?: (value: string) => void;
  onCancel?: () => void;
  ariaLabel: string;
  placeholder?: string;
  height?: number;
}

export interface ExpressionEditorHandle {
  focus(caret?: FocusCaret): void;
}

export const ExpressionEditor = forwardRef<ExpressionEditorHandle, ExpressionEditorProps>(
  function ExpressionEditor(
    { value, mode, onCommit, onSubmit, onChange, onCancel, ariaLabel, placeholder, height },
    ref,
  ): ReactNode {
    const t = useT();
    const containerRef = useRef<HTMLDivElement | null>(null);
    const editorRef = useRef<ExpressionEditorHandles | null>(null);
    const pendingFocusRef = useRef<{ caret?: FocusCaret } | null>(null);
    const valueRef = useRef(value);
    const ariaLabelRef = useRef(ariaLabel);
    const commitRef = useRef(onCommit);
    const submitRef = useRef(onSubmit);
    const changeRef = useRef(onChange);
    const cancelRef = useRef(onCancel);

    useEffect(() => {
      valueRef.current = value;
      ariaLabelRef.current = ariaLabel;
      commitRef.current = onCommit;
      submitRef.current = onSubmit;
      changeRef.current = onChange;
      cancelRef.current = onCancel;
    });

    useImperativeHandle(
      ref,
      () => ({
        focus: (caret) => {
          if (editorRef.current) editorRef.current.focus(caret);
          else pendingFocusRef.current = { caret };
        },
      }),
      [],
    );

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      let cancelled = false;
      let disposed = false;
      let handles: ExpressionEditorHandles | null = null;
      void (async () => {
        const host = await import('@/lib/monacoSetup');
        if (cancelled) return;

        handles = host.createExpressionEditor(
          container,
          { value: valueRef.current ?? '', mode, ariaLabel: ariaLabelRef.current, placeholder, t },
          {
            onCommit: () => {
              if (disposed) return;
              const current = handles?.getValue();
              if (current !== undefined) commitRef.current(current);
            },
            onSubmit: () => {
              if (disposed) return;
              const current = handles?.getValue();
              if (current === undefined) return;
              commitRef.current(current);
              submitRef.current?.(current);
            },
            onChange: () => {
              if (disposed) return;
              const current = handles?.getValue();
              if (current !== undefined) changeRef.current?.(current);
            },
            ...(cancelRef.current
              ? {
                  onCancel: () => {
                    if (!disposed) cancelRef.current?.();
                  },
                }
              : {}),
            onFocus: () => {
              if (disposed) return;
              setExpressionInserter((expression) => handles?.insertAtCursor(expression));
            },
          },
        );
        editorRef.current = handles;
        const pending = pendingFocusRef.current;
        pendingFocusRef.current = null;
        if (pending) handles.focus(pending.caret);
      })();

      return () => {
        cancelled = true;
        disposed = true;
        setExpressionInserter(null);
        editorRef.current = null;
        handles?.dispose();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      editorRef.current?.updateValue(value ?? '');
    }, [value]);

    useEffect(() => {
      editorRef.current?.setAriaLabel(ariaLabel);
    }, [ariaLabel]);

    return (
      <div
        ref={containerRef}
        aria-label={ariaLabel}
        className="overflow-hidden rounded-md border bg-white dark:bg-[#1e1e1e]"
        style={{ height: height ?? (mode === 'code' ? 380 : 58) }}
      />
    );
  },
);
