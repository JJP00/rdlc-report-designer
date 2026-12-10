import { BUSINESS_CENTRAL_FONT_FAMILIES } from '@rdlc-designer/contracts';
import type { AvailableFontsPort } from '../../application/ports/out/AvailableFontsPort.js';

export class BusinessCentralFontsAdapter implements AvailableFontsPort {
  async list(): Promise<string[]> {
    return [...BUSINESS_CENTRAL_FONT_FAMILIES];
  }
}
