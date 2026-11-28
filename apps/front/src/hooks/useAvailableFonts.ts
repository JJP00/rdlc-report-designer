import { BUSINESS_CENTRAL_FONT_FAMILIES } from '@rdlc-designer/contracts';
import { useEffect, useState } from 'react';

export function useAvailableFonts(): string[] {
  const [fonts, setFonts] = useState<string[]>(() => [...BUSINESS_CENTRAL_FONT_FAMILIES]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        if (typeof window.api?.listFonts !== 'function') return;
        const result = await window.api.listFonts();
        if (!cancelled && result.ok && result.fonts.length > 0) setFonts(result.fonts);
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return fonts;
}
