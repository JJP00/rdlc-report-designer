export const UPDATE_PREFERENCE_PORT = Symbol('UpdatePreferencePort');

export interface UpdatePreferencePort {
  readSkippedVersion(): Promise<string | null>;
  writeSkippedVersion(version: string): Promise<void>;
}
