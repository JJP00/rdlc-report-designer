export const AVAILABLE_FONTS_PORT = Symbol('AvailableFontsPort');

export interface AvailableFontsPort {
  list(): Promise<string[]>;
}
