import { Inject, Injectable } from '@nestjs/common';
import { IPC_EVENTS, type UpdateState } from '@rdlc-designer/contracts';
import { EVENT_BUS_PORT, type EventBusPort } from '../ports/out/EventBusPort.js';
import {
  UPDATE_PREFERENCE_PORT,
  type UpdatePreferencePort,
} from '../ports/out/UpdatePreferencePort.js';
import { UPDATER_PORT, type UpdaterPort } from '../ports/out/UpdaterPort.js';

@Injectable()
export class UpdateService {
  private state: UpdateState;
  private checking = false;
  private restartRequested = false;

  constructor(
    @Inject(UPDATER_PORT) private readonly updater: UpdaterPort,
    @Inject(UPDATE_PREFERENCE_PORT) private readonly preference: UpdatePreferencePort,
    @Inject(EVENT_BUS_PORT) private readonly events: EventBusPort,
  ) {
    this.state = this.baseState('idle');
  }

  getState(): UpdateState {
    return this.state;
  }

  async checkAutomatically(): Promise<UpdateState> {
    return this.check(false);
  }

  async checkManually(): Promise<UpdateState> {
    return this.check(true);
  }

  async download(): Promise<UpdateState> {
    const offered = this.state.version;
    if (this.state.status !== 'available' || !offered) return this.state;
    if (!this.updater.canInstall) return this.state;

    this.publish({ ...this.state, status: 'downloading', percent: 0 });
    try {
      await this.updater.download((percent) => {
        if (this.state.status !== 'downloading') return;
        this.publish({ ...this.state, percent: Math.min(100, Math.max(0, Math.round(percent))) });
      });
    } catch (error) {
      this.publish(this.errorState(error, offered, this.state.notes));
      return this.state;
    }
    this.updater.setInstallOnQuit(true);
    const { percent: _percent, ...rest } = this.state;
    this.publish({ ...rest, status: 'downloaded' });
    return this.state;
  }

  requestInstall(): boolean {
    if (this.state.status !== 'downloaded') return false;
    this.restartRequested = true;
    return true;
  }

  cancelRestart(): void {
    this.restartRequested = false;
  }

  takeRestartRequest(): boolean {
    const requested = this.restartRequested;
    this.restartRequested = false;
    return requested;
  }

  quitAndInstall(): void {
    this.updater.quitAndInstall();
  }

  async skip(): Promise<UpdateState> {
    const offered = this.state.version;
    if (!offered || (this.state.status !== 'available' && this.state.status !== 'error')) {
      return this.state;
    }
    await this.preference.writeSkippedVersion(offered);
    this.publish(this.baseState('idle'));
    return this.state;
  }

  openReleasePage(): Promise<void> {
    return this.updater.openReleasePage();
  }

  private async check(manual: boolean): Promise<UpdateState> {
    if (this.checking) return this.state;
    const { status } = this.state;
    if (status === 'downloading' || status === 'downloaded') return this.state;
    if (status === 'available') return this.state;

    this.checking = true;
    if (manual) this.publish(this.baseState('checking'));
    try {
      const found = await this.updater.check();
      if (!found) {
        this.publish(this.baseState(manual ? 'upToDate' : 'idle'));
        return this.state;
      }
      if (!manual && (await this.preference.readSkippedVersion()) === found.version) {
        this.publish(this.baseState('idle'));
        return this.state;
      }
      const notes = await this.safeNotes(found.version);
      this.publish({ ...this.baseState('available'), version: found.version, notes });
    } catch (error) {
      this.publish(manual ? this.errorState(error) : this.baseState('idle'));
    } finally {
      this.checking = false;
    }
    return this.state;
  }

  private async safeNotes(version: string): Promise<string | null> {
    try {
      return await this.updater.fetchReleaseNotes(version);
    } catch {
      return null;
    }
  }

  private baseState(status: UpdateState['status']): UpdateState {
    return {
      status,
      currentVersion: this.updater.currentVersion,
      canInstall: this.updater.canInstall,
    };
  }

  private errorState(error: unknown, version?: string, notes?: string | null): UpdateState {
    return {
      ...this.baseState('error'),
      ...(version ? { version } : {}),
      ...(notes !== undefined ? { notes } : {}),
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }

  private publish(next: UpdateState): void {
    this.state = next;
    this.events.send(IPC_EVENTS.updateStateChanged, next);
  }
}
