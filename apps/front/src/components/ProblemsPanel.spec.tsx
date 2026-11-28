// @vitest-environment jsdom
import type { LintFindingDto } from '@rdlc-designer/contracts';
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { makeProjection } from '@/lib/bench';
import { INITIAL_PANEL_LAYOUT } from '@/lib/panelLayout';
import { renderUi, t } from '@/test/render';
import { ProblemsPanel, type ProblemsPanelProps } from './ProblemsPanel';

const panels = (problemsSized = false): ProblemsPanelProps['panels'] => ({
  layout: {
    ...INITIAL_PANEL_LAYOUT,
    sizes: { ...INITIAL_PANEL_LAYOUT.sizes, problems: 300 },
    problemsSized,
  },
  setSize: vi.fn(),
  resetSize: vi.fn(),
  setInspectorCollapsed: vi.fn(),
});

function setup(findings: LintFindingDto[], overrides: Partial<ProblemsPanelProps> = {}) {
  const props: ProblemsPanelProps = {
    findings,
    projection: makeProjection(2),
    onSelectItem: vi.fn(),
    onClose: vi.fn(),
    panels: panels(),
    ...overrides,
  };
  return { props, ...renderUi(<ProblemsPanel {...props} />) };
}

const finding = (extra: Partial<LintFindingDto>): LintFindingDto => ({
  rule: 'customRule',
  severity: 'warning',
  ...extra,
});

describe('ProblemsPanel', () => {
  it('sin hallazgos lo dice y no pinta lista', () => {
    setup([]);
    expect(screen.getByText(t('lint.empty'))).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('ordena por severidad y antepone su etiqueta', () => {
    setup([
      finding({ rule: 'c', severity: 'hint' }),
      finding({ rule: 'a', severity: 'error' }),
      finding({ rule: 'b', severity: 'warning' }),
    ]);
    expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      `${t('lint.severity.error')}:a`,
      `${t('lint.severity.warning')}:b`,
      `${t('lint.severity.hint')}:c`,
    ]);
  });

  it('un hallazgo de un item existente lleva a él', async () => {
    const { user, props } = setup([finding({ itemId: 'Textbox2', location: 'Value' })]);
    const row = screen.getByRole('listitem');
    expect(within(row).getByText('Textbox2 · Value')).toBeTruthy();

    await user.click(within(row).getByRole('button'));
    expect(props.onSelectItem).toHaveBeenCalledExactlyOnceWith('Textbox2');
  });

  it.each<[string, Partial<LintFindingDto>]>([
    ['sin item', {}],
    ['de un item que ya no existe', { itemId: 'Ghost' }],
    ['del código', { location: 'Code' }],
  ])('un hallazgo %s no es pulsable', (_, extra) => {
    setup([finding(extra)]);
    expect(within(screen.getByRole('listitem')).queryByRole('button')).toBeNull();
  });

  it('pinta repetidos sin avisar de claves duplicadas', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([finding({ itemId: 'Textbox1' }), finding({ itemId: 'Textbox1' })]);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('se cierra con su botón', async () => {
    const { user, props } = setup([]);
    await user.click(screen.getByRole('button', { name: t('lint.hide') }));
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it('sin alto fijado sigue al contenido; con él, usa el elegido', () => {
    setup([]);
    const region = () => screen.getByRole('region', { name: t('lint.title') });
    expect(region().style.height).toBe('');
    expect(region().style.maxHeight).toBe('224px');
  });

  it('con alto fijado lo aplica y el asidero lo redimensiona', async () => {
    const fixed = panels(true);
    const { user } = setup([], { panels: fixed });
    expect(screen.getByRole('region', { name: t('lint.title') }).style.height).toBe('300px');

    const separator = screen.getByRole('separator');
    expect(separator.getAttribute('aria-valuenow')).toBe('300');
    separator.focus();
    await user.keyboard('{End}');
    expect(fixed.setSize).toHaveBeenCalledWith('problems', expect.any(Number));
    await user.dblClick(separator);
    expect(fixed.resetSize).toHaveBeenCalledWith('problems');
  });
});
