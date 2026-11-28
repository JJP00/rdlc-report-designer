/**
 * Apoyo de los tests de componentes (entorno `jsdom`, por fichero con
 * `// @vitest-environment jsdom`): monta con i18n en inglés, desmonta tras cada
 * test y rellena lo que jsdom no trae y los componentes usan.
 */
import { createTranslatorFor } from '@rdlc-designer/i18n';
import { I18nProvider } from '@rdlc-designer/i18n/react';
import { cleanup, render, type RenderResult } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { ReactElement, ReactNode } from 'react';
import { afterEach } from 'vitest';

export const { t } = createTranslatorFor('en');

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;
Element.prototype.scrollIntoView ??= () => {};
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.setPointerCapture ??= () => {};
Element.prototype.releasePointerCapture ??= () => {};

afterEach(cleanup);

function Wrapper({ children }: { children: ReactNode }): ReactNode {
  return (
    <I18nProvider initialLocale="en" initialPreference="en">
      {children}
    </I18nProvider>
  );
}

export function renderUi(ui: ReactElement): RenderResult & { user: UserEvent } {
  const user = userEvent.setup();
  const view: RenderResult = render(ui, { wrapper: Wrapper });
  return { user, ...view };
}
