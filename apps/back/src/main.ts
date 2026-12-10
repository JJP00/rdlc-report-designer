import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { app, BrowserWindow, dialog, ipcMain, Menu, session, type WebContents } from 'electron';
import log from 'electron-log/main';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { CatalogKey, MessageParams } from '@rdlc-designer/i18n';
import { IPC_CHANNELS, IPC_EVENTS, windowCloseConfirmationSchema } from '@rdlc-designer/contracts';
import { AppModule } from './app.module.js';
import { UpdateService } from './application/services/UpdateService.js';
import { ElectronEventBusAdapter } from './infrastructure/events/ElectronEventBusAdapter.js';
import { LocaleRuntime } from './application/services/LocaleRuntime.js';
import { IpcController } from './presentation/ipc/IpcController.js';
import { UpdateController } from './presentation/ipc/UpdateController.js';
import { findRdlcArg } from './lifecycle/reportArgs.js';
import { createWindowLifecycle, type WindowLifecycle } from './lifecycle/windowLifecycle.js';
import { isNavigationAllowed, isPermissionAllowed } from './security/navigation.js';

declare global {
  interface ImportMeta {
    readonly env: { readonly MODE: string };
  }
}

log.initialize();

if (process.env['RDLC_ENABLE_GPU'] !== '1') app.disableHardwareAcceleration();

if (process.env['RDLC_NO_HEAP_CAP'] !== '1') {
  app.commandLine.appendSwitch('js-flags', '--max-old-space-size=256');
}

const MIN_WIDTH_CSS_PX = 960;
const MIN_HEIGHT_CSS_PX = 600;

const E2E_MODE = import.meta.env.MODE === 'e2e';

let mainWindow: BrowserWindow | null = null;
let appUrl = '';

let lifecycle: WindowLifecycle | null = null;

let localeRuntime: LocaleRuntime | null = null;

let ipcController: IpcController | null = null;

let updateService: UpdateService | null = null;

const STARTUP_UPDATE_CHECK_DELAY_MS = 5000;

let queuedSecondInstanceFile: string | null = null;

function translate(key: CatalogKey, params?: MessageParams): string {
  return localeRuntime ? localeRuntime.translator.t(key, params) : key;
}

function hardenWebContents(contents: WebContents): void {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));

  contents.on('will-navigate', (event, url) => {
    if (isNavigationAllowed(url, appUrl)) return;
    event.preventDefault();
    log.warn(`[seguridad] navegación bloqueada: ${url}`);
  });

  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
    log.warn('[seguridad] webview bloqueado');
  });
}

function findInitialFile(): string | null {
  const fromEnv = process.env['RDLC_OPEN'];
  if (fromEnv) return fromEnv;
  return findRdlcArg(process.argv.slice(1));
}

async function createWindow(): Promise<BrowserWindow> {
  const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
  const bench = process.env['RDLC_BENCH'];
  const rendererFile = join(import.meta.dirname, '../renderer/index.html');
  appUrl = devServerUrl ?? pathToFileURL(rendererFile).href;

  const window = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: MIN_WIDTH_CSS_PX,
    minHeight: MIN_HEIGHT_CSS_PX,
    show: false,
    title: 'RDLC Report Designer',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const applyMinimumSize = (): void => {
    if (window.isDestroyed()) return;
    const factor = Math.max(1, window.webContents.getZoomFactor());
    const [currentW, currentH] = window.getMinimumSize();
    const width = Math.round(MIN_WIDTH_CSS_PX * factor);
    const height = Math.round(MIN_HEIGHT_CSS_PX * factor);
    if (currentW !== width || currentH !== height) window.setMinimumSize(width, height);
  };
  window.webContents.on('did-finish-load', applyMinimumSize);
  window.on('resize', applyMinimumSize);

  window.once('ready-to-show', () => {
    if (!E2E_MODE || process.env['RDLC_E2E_VISIBLE'] === '1') {
      window.show();
      return;
    }
    window.setSkipTaskbar(true);
    window.setFocusable(false);
    window.setPosition(-20000, -20000);
    window.showInactive();
  });
  window.on('closed', () => {
    mainWindow = null;
  });

  const isBench = bench !== undefined;
  const windowLifecycle = createWindowLifecycle({
    isBench,
    setTimer: (callback, ms) => setTimeout(callback, ms),
    clearTimer: (handle) => clearTimeout(handle as NodeJS.Timeout),
    showDialog: async (options) => (await dialog.showMessageBox(window, options)).response,
    closeWindow: () => window.close(),
    destroyWindow: () => window.destroy(),
    reload: () => window.webContents.reload(),
    isDestroyed: () => window.isDestroyed(),
    t: translate,
    log,
  });
  lifecycle = windowLifecycle;
  window.on('close', (event) => {
    if (windowLifecycle.allowClose || window.webContents.isLoading()) return;
    event.preventDefault();
    window.webContents.send(IPC_EVENTS.closeRequested);
    windowLifecycle.armCloseWatchdog();
  });

  window.webContents.on('render-process-gone', (_event, details) => {
    windowLifecycle.handleRenderProcessGone(details.reason);
  });

  if (!isBench) {
    window.on('unresponsive', () => windowLifecycle.handleUnresponsive());
    window.on('responsive', () => windowLifecycle.handleResponsive());
  }

  window.webContents.on('console-message', (event) => {
    log.info('[renderer]', event.message);
  });

  if (devServerUrl) {
    await window.loadURL(
      bench ? `${devServerUrl}/?bench=${encodeURIComponent(bench)}` : devServerUrl,
    );
  } else {
    await window.loadFile(rendererFile, bench ? { query: { bench } } : undefined);
  }

  return window;
}

async function bootstrap(): Promise<void> {
  Menu.setApplicationMenu(null);

  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(isPermissionAllowed(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission) =>
    isPermissionAllowed(permission),
  );

  const nest = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  const events = nest.get(ElectronEventBusAdapter);
  events.attach(() => mainWindow);

  const runtime = nest.get(LocaleRuntime);
  await runtime.init();
  localeRuntime = runtime;

  const ipc = nest.get(IpcController);
  ipcController = ipc;
  ipc.setPendingOpen(findInitialFile());
  ipc.register(() => mainWindow);
  if (queuedSecondInstanceFile) {
    ipc.requestOpen(queuedSecondInstanceFile);
    queuedSecondInstanceFile = null;
  }

  const updates = nest.get(UpdateService);
  updateService = updates;
  nest.get(UpdateController).register(() => mainWindow);

  ipcMain.handle(IPC_CHANNELS.acknowledgeCloseRequest, () => {
    lifecycle?.cancelCloseWatchdog();
  });

  ipcMain.handle(IPC_CHANNELS.confirmWindowClose, (_event, payload: unknown) => {
    lifecycle?.cancelCloseWatchdog();
    const parsed = windowCloseConfirmationSchema.safeParse(payload);
    if (parsed.success && !parsed.data.proceed) updates.cancelRestart();
    if (!parsed.success || !parsed.data.proceed) return;
    if (lifecycle) lifecycle.allowClose = true;
    mainWindow?.close();
  });

  mainWindow = await createWindow();
  log.info('RDLC Report Designer iniciado');

  if (app.isPackaged && !E2E_MODE && process.env['RDLC_BENCH'] === undefined) {
    setTimeout(() => {
      void updates.checkAutomatically().catch((error: unknown) => log.warn(error));
    }, STARTUP_UPDATE_CHECK_DELAY_MS);
  }

  await maybeCaptureScreenshot(mainWindow);
}

app.on('web-contents-created', (_event, contents) => hardenWebContents(contents));

const hasSingleInstanceLock = app.requestSingleInstanceLock();
app.on('second-instance', (_event, argv) => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
  const file = findRdlcArg(argv.slice(1));
  if (!file) return;
  if (!ipcController) {
    queuedSecondInstanceFile = file;
    return;
  }
  ipcController.requestOpen(file);
});

if (hasSingleInstanceLock) {
  void app.whenReady().then(bootstrap);
} else {
  app.quit();
}

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    void createWindow().then((window) => {
      mainWindow = window;
    });
  }
});

app.on('window-all-closed', () => {
  if (updateService?.takeRestartRequest()) {
    updateService.quitAndInstall();
    return;
  }
  if (process.platform !== 'darwin') app.quit();
});

process.on('uncaughtException', (error) => log.error(error));
process.on('unhandledRejection', (error) => log.error(error));

async function performDrag(
  window: BrowserWindow,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): Promise<void> {
  const steps = 12;
  window.webContents.sendInputEvent({
    type: 'mouseDown',
    x: x1,
    y: y1,
    button: 'left',
    clickCount: 1,
  });
  await new Promise((resolve) => setTimeout(resolve, 60));

  for (let step = 1; step <= steps; step += 1) {
    window.webContents.sendInputEvent({
      type: 'mouseMove',
      x: Math.round(x1 + ((x2 - x1) * step) / steps),
      y: Math.round(y1 + ((y2 - y1) * step) / steps),
      button: 'left',
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
  }

  window.webContents.sendInputEvent({
    type: 'mouseUp',
    x: x2,
    y: y2,
    button: 'left',
    clickCount: 1,
  });
  log.info(`[qa] drag ${x1},${y1} → ${x2},${y2}`);
  await new Promise((resolve) => setTimeout(resolve, 700));
}

async function maybeCaptureScreenshot(window: BrowserWindow): Promise<void> {
  const shotPath = process.env['RDLC_SHOT'];
  if (!shotPath) return;

  const delay = Number(process.env['RDLC_SHOT_DELAY'] ?? 5000);
  await new Promise((resolve) => setTimeout(resolve, delay));

  try {
    const drag = process.env['RDLC_SHOT_DRAG'];
    if (drag) {
      const [x1, y1, x2, y2] = drag.split(',').map(Number);
      await performDrag(window, x1 ?? 0, y1 ?? 0, x2 ?? 0, y2 ?? 0);
    }

    const script = process.env['RDLC_SHOT_SCRIPT'];
    if (script) {
      await window.webContents.executeJavaScript(script);
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }

    const image = await window.webContents.capturePage();
    await writeFile(shotPath, image.toPNG());
    log.info(`Captura guardada en ${shotPath}`);
  } catch (error) {
    log.error('No se pudo capturar la pantalla', error);
  }

  if (process.env['RDLC_SHOT_QUIT'] === '1') app.quit();
}
