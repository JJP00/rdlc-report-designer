// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderUi, t } from '@/test/render';
import { StatusBar, type StatusBarProps } from './StatusBar';

const base: StatusBarProps = {
  status: 'Ready',
  path: 'C:\\reports\\a.rdlc',
  dirty: false,
  stats: '3 items',
  reloads: 0,
};

const summary = (errors: number, warnings: number, hints: number) =>
  t('lint.summary', { errors, warnings, hints });

describe('StatusBar', () => {
  it('anuncia el estado y muestra ruta y conteo', () => {
    renderUi(<StatusBar {...base} />);
    expect(screen.getByRole('status').textContent).toBe('Ready');
    expect(screen.getByTitle(base.path!).textContent).toBe(base.path);
    expect(screen.getByText('3 items')).toBeTruthy();
  });

  it('sin documento solo queda el estado', () => {
    renderUi(<StatusBar {...base} path={null} />);
    expect(screen.queryByText('3 items')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('marca los cambios sin guardar', () => {
    renderUi(<StatusBar {...base} dirty />);
    expect(screen.getByTitle(base.path!).textContent).toBe(`${base.path} *`);
  });

  it('solo cuenta las recargas cuando las hay', () => {
    const { rerender } = renderUi(<StatusBar {...base} />);
    expect(screen.queryByText(t('status.reloads', { count: 2 }))).toBeNull();
    rerender(<StatusBar {...base} reloads={2} />);
    expect(screen.getByText(t('status.reloads', { count: 2 }))).toBeTruthy();
  });

  it('sin lint o sin manejador no hay indicador de problemas', () => {
    const { rerender } = renderUi(<StatusBar {...base} problems={null} />);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<StatusBar {...base} problems={{ error: 1, warning: 0, hint: 0 }} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('el indicador abre y cierra el panel', async () => {
    const onToggle = vi.fn();
    const problems = { error: 0, warning: 0, hint: 0 };
    const { user, rerender } = renderUi(
      <StatusBar {...base} problems={problems} onToggleProblems={onToggle} />,
    );
    const button = screen.getByRole('button', { name: summary(0, 0, 0) });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.title).toBe(t('lint.toggle'));
    expect(button.textContent).toBe(t('lint.empty'));

    await user.click(button);
    expect(onToggle).toHaveBeenCalledOnce();

    rerender(<StatusBar {...base} problems={problems} problemsOpen onToggleProblems={onToggle} />);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.title).toBe(t('lint.hide'));
  });

  it.each([
    [{ error: 2, warning: 0, hint: 0 }, '2'],
    [{ error: 0, warning: 3, hint: 0 }, '3'],
    [{ error: 0, warning: 0, hint: 4 }, '4'],
    [{ error: 2, warning: 3, hint: 4 }, '234'],
  ])('solo pinta las severidades presentes (%o)', (problems, text) => {
    renderUi(<StatusBar {...base} problems={problems} onToggleProblems={() => {}} />);
    const button = screen.getByRole('button');
    expect(button.textContent).toBe(text);
    expect(button.getAttribute('aria-label')).toBe(
      summary(problems.error, problems.warning, problems.hint),
    );
  });
});
