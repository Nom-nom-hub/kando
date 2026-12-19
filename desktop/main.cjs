// Kando desktop shell: owns the window, tray icon and embedded Go sidecar.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, net, shell } = require('electron');
const {
  APP_NAME,
  CLOUD_PARTITION,
  CLOUD_URL,
  DESKTOP_MODES,
  MODE_LABELS,
  Sidecar,
  WINDOW_DEFAULTS,
  buildDesktopAuthUrl,
  isCloudUrl,
  loginItemOptions,
  pickFreePort,
  readDesktopMode,
  resolveDataDir,
  resolveModeFile,
  resolveSidecarPath,
  windowCloseAction,
  writeDesktopMode,
} = require('./lib.cjs');

app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId('com.kando.desktop');

const SMOKE_TEST = process.argv.includes('--smoke-test');
const SMOKE_CLOUD_OFFLINE = SMOKE_TEST && process.argv.includes('--smoke-cloud-offline');
if (SMOKE_CLOUD_OFFLINE) {
  // Test the offline screen without touching the real network.
  app.commandLine.appendSwitch('host-resolver-rules', 'MAP app.kando.here 127.0.0.1');
}
if (SMOKE_TEST) {
  app.disableHardwareAcceleration();
  app.setPath('userData', path.join(os.tmpdir(), `kando-desktop-smoke-${process.pid}`));
}
const gotLock = SMOKE_TEST ? true : app.requestSingleInstanceLock();
let mainWindow = null;
let tray = null;
let sidecar = null;
let authUrl = '';
let currentMode = null;
let modeFile = '';
let quitting = false;
let closeHintShown = false;
let switching = false;

function iconPath(file) {
  return path.join(__dirname, 'build', file);
}

function pagePath(file) {
  return path.join(__dirname, file);
}

function trayImage() {
  const file = process.platform === 'win32' ? 'icon.ico' : 'tray.png';
  return nativeImage.createFromPath(iconPath(file));
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function readAutoStart() {
  try {
    return Boolean(app.getLoginItemSettings().openAtLogin);
  } catch {
    return false;
  }
}

function setAutoStart(enabled) {
  try {
    const options = loginItemOptions({
      enabled,
      platform: process.platform,
      execPath: process.execPath,
      appPath: app.getAppPath(),
      isPackaged: app.isPackaged,
    });
    app.setLoginItemSettings(options);
  } catch (error) {
    console.error('Could not change the sign-in setting:', error);
  }
  refreshTrayMenu();
}

function refreshTrayMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: 'Open Kando', click: showWindow },
    { type: 'separator' },
    {
      label: MODE_LABELS.local,
      type: 'radio',
      checked: currentMode === 'local',
      click: () => {
        if (currentMode === 'local') showWindow();
        else void switchMode('local');
      },
    },
    {
      label: MODE_LABELS.cloud,
      type: 'radio',
      checked: currentMode === 'cloud',
      click: () => {
        if (currentMode === 'cloud') showWindow();
        else void switchMode('cloud');
      },
    },
    { type: 'separator' },
    {
      label: 'Start Kando when I sign in',
      type: 'checkbox',
      checked: readAutoStart(),
      click: (item) => setAutoStart(item.checked),
    },
    { type: 'separator' },
    { label: 'Quit', click: () => void quitApp() },
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(APP_NAME);
}

function createTray() {
  try {
    const image = trayImage();
    tray = new Tray(image.isEmpty() ? nativeImage.createFromPath(iconPath('tray.png')) : image);
  } catch (error) {
    console.error('Could not create the tray icon:', error);
    return;
  }
  refreshTrayMenu();
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
}

function createBrowserWindow(options = {}) {
  const webPreferences = {
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    spellcheck: true,
  };
  if (options.partition) webPreferences.partition = options.partition;
  if (options.preload) webPreferences.preload = options.preload;

  const win = new BrowserWindow({
    ...WINDOW_DEFAULTS,
    title: APP_NAME,
    icon: iconPath('icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences,
  });
  win.setMenuBarVisibility(false);
  win.setTitle(APP_NAME);

  win.once('ready-to-show', () => {
    if (!SMOKE_TEST && !win.isDestroyed()) win.show();
  });

  win.on('close', (event) => {
    const action = windowCloseAction({ trayAvailable: Boolean(tray), isQuitting: quitting });
    if (action === 'hide') {
      event.preventDefault();
      win.hide();
      if (!closeHintShown && process.platform === 'win32' && tray?.displayBalloon) {
        closeHintShown = true;
        tray.displayBalloon({
          title: APP_NAME,
          content: 'Kando is still running in the tray. Choose Quit from the tray icon to close it.',
        });
      }
    }
  });

  return win;
}

// Put the new window in place before closing the old one, so window-all-closed
// never fires during a local/cloud switch.
function replaceWindow(win, oldWindow) {
  const previous = oldWindow ?? mainWindow;
  mainWindow = win;
  if (previous && previous !== win && !previous.isDestroyed()) {
    previous.removeAllListeners('close');
    previous.destroy();
  }
  refreshTrayMenu();
}

function configureStartLinks(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file://')) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
}

function configureLocalLinks(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1:')) return { action: 'allow' };
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('file://')) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
}

function configureCloudLinks(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isCloudUrl(url)) {
      if (!win.isDestroyed()) void win.loadURL(url);
      return { action: 'deny' };
    }
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (isCloudUrl(url)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
}

function openStartWindow(oldWindow) {
  const win = createBrowserWindow({ preload: pagePath('preload.cjs') });
  configureStartLinks(win);
  replaceWindow(win, oldWindow);
  void win.loadFile(pagePath('start.html'));
}

function openCloudWindow(oldWindow) {
  // Cloud mode loads https://app.kando.here in the persistent "persist:kando-cloud" session.
  const win = createBrowserWindow({ partition: CLOUD_PARTITION });
  configureCloudLinks(win);
  let showingOffline = false;

  const showOffline = () => {
    if (showingOffline || win.isDestroyed()) return;
    showingOffline = true;
    void win.loadFile(pagePath('offline.html')).catch((error) => {
      console.error('Could not show the Kando offline screen:', error);
    });
  };

  win.kandoRetryCloud = () => {
    if (win.isDestroyed()) return;
    showingOffline = false;
    void win.loadURL(CLOUD_URL).catch(() => {});
  };

  win.webContents.on('did-fail-load', (_event, errorCode, description, validatedURL, isMainFrame) => {
    if (isMainFrame === false) return;
    if (errorCode === -3) return; // Navigation was replaced or cancelled.
    console.error(`Kando cloud window failed to load (${errorCode}): ${description} (${validatedURL})`);
    showOffline();
  });
  win.webContents.on('did-finish-load', () => {
    if (!win.isDestroyed() && isCloudUrl(win.webContents.getURL())) showingOffline = false;
  });

  // Also notice when the PC loses its network while the cloud page is open.
  const offlineWatch = setInterval(() => {
    if (win.isDestroyed() || currentMode !== 'cloud' || mainWindow !== win) {
      clearInterval(offlineWatch);
      return;
    }
    if (!showingOffline && net.isOnline() === false) showOffline();
  }, 4000);
  win.once('closed', () => clearInterval(offlineWatch));

  replaceWindow(win, oldWindow);
  console.log(`Loading Kando cloud at ${CLOUD_URL}`);
  void win.loadURL(CLOUD_URL).catch(() => {});
}

function openLocalWindow(oldWindow) {
  const win = createBrowserWindow();
  configureLocalLinks(win);
  win.webContents.on('did-fail-load', (_event, code, description) => {
    console.error(`Kando window failed to load (${code}): ${description}`);
  });
  replaceWindow(win, oldWindow);
  void win.loadURL(authUrl);
}

async function ensureSidecar() {
  if (sidecar) return;
  const dataDir = resolveDataDir();
  fs.mkdirSync(dataDir, { recursive: true });
  const port = await pickFreePort();
  const token = crypto.randomBytes(24).toString('base64url');
  authUrl = buildDesktopAuthUrl({ port, token });
  const nextSidecar = new Sidecar({
    binaryPath: resolveSidecarPath({ app }),
    dataDir,
    port,
    token,
  });
  sidecar = nextSidecar;
  try {
    const health = await nextSidecar.start();
    console.log(`Kando server ready on 127.0.0.1:${port} (version ${health.version})`);
  } catch (error) {
    sidecar = null;
    console.error(error);
    if (!SMOKE_TEST) {
      dialog.showErrorBox(
        'Kando could not start',
        `The local Kando server did not start.\n\n${error.message}\n\nData folder: ${dataDir}`,
      );
    }
    quitting = true;
    app.quit();
    throw error;
  }
}

async function showLocal(oldWindow) {
  try {
    await ensureSidecar();
  } catch {
    return;
  }
  if (quitting) return;
  openLocalWindow(oldWindow);
}

async function switchMode(mode) {
  if (!DESKTOP_MODES.includes(mode)) return;
  if (switching) return;
  if (mode === currentMode) {
    showWindow();
    return;
  }
  switching = true;
  try {
    const oldWindow = mainWindow;
    writeDesktopMode(modeFile, mode);
    currentMode = mode;
    refreshTrayMenu();

    if (mode === 'cloud') {
      if (sidecar) {
        const oldSidecar = sidecar;
        sidecar = null;
        await oldSidecar.stop().catch((error) => {
          console.error('Could not stop the Kando server cleanly:', error);
        });
      }
      if (quitting) return;
      openCloudWindow(oldWindow);
    } else {
      await showLocal(oldWindow);
    }
  } catch (error) {
    console.error('Could not switch Kando mode:', error);
  } finally {
    switching = false;
  }
}

async function quitApp() {
  if (quitting) return;
  quitting = true;
  try {
    if (sidecar) {
      const current = sidecar;
      sidecar = null;
      await current.stop();
    }
  } catch (error) {
    console.error('Could not stop the Kando server cleanly:', error);
  }
  try {
    if (tray) {
      tray.destroy();
      tray = null;
    }
  } catch {
    // Tray already gone.
  }
  app.quit();
}

async function runSmokeTest() {
  const deadline = Date.now() + 45_000;
  let choseLocal = false;
  let lastState = null;
  let loggedError = false;
  while (Date.now() < deadline) {
    const win = mainWindow;
    if (!win || win.isDestroyed()) {
      if (!loggedError) {
        loggedError = true;
        console.error('Desktop smoke: no live window yet');
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
      continue;
    }
    try {
      const state = await win.webContents.executeJavaScript(`(() => {
        if (document.querySelector('[data-screen="start"]')) return 'start';
        if (document.querySelector('[data-screen="offline"]')) return 'offline';
        if (document.querySelector('[data-shell="kando"]')) return 'app';
        return '';
      })()`);
      if (state !== lastState) {
        lastState = state;
        console.log(`Desktop smoke screen: ${state || '(loading)'} ${win.webContents.getURL()}`);
      }
      if (SMOKE_CLOUD_OFFLINE) {
        if (state === 'offline') {
          console.log('DESKTOP_SMOKE_CLOUD_OFFLINE_OK');
          await quitApp();
          return;
        }
      } else {
        if (state === 'start' && !choseLocal) {
          choseLocal = true;
          await win.webContents.executeJavaScript("document.getElementById('choose-local')?.click()");
        } else if (state === 'app') {
          console.log('DESKTOP_SMOKE_OK');
          await quitApp();
          return;
        }
      }
    } catch (error) {
      // Page still loading or the window is being replaced.
      if (!loggedError) {
        loggedError = true;
        console.error('Desktop smoke inspect error:', error?.message || error);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  console.error('DESKTOP_SMOKE_FAIL');
  quitting = true;
  await sidecar?.stop().catch(() => {});
  app.exit(1);
}

ipcMain.on('kando:choose-mode', (event, mode) => {
  if (currentMode !== null) return;
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return;
  if (mode !== 'local' && mode !== 'cloud') return;
  void switchMode(mode);
});

ipcMain.on('kando:retry-cloud', (event) => {
  if (currentMode !== 'cloud' || !mainWindow || mainWindow.isDestroyed()) return;
  if (event.sender !== mainWindow.webContents) return;
  if (typeof mainWindow.kandoRetryCloud === 'function') mainWindow.kandoRetryCloud();
});

async function boot() {
  const userData = app.getPath('userData');
  fs.mkdirSync(userData, { recursive: true });
  modeFile = resolveModeFile({ userData });
  let saved = readDesktopMode(modeFile);
  if (SMOKE_TEST) {
    if (SMOKE_CLOUD_OFFLINE) {
      writeDesktopMode(modeFile, 'cloud');
      saved = 'cloud';
    } else {
      try {
        fs.rmSync(modeFile, { force: true });
      } catch {
        // The smoke test always uses a fresh temporary folder.
      }
      saved = null;
    }
  }
  currentMode = saved;

  if (!saved) {
    openStartWindow(null);
    if (!SMOKE_TEST) createTray();
  } else if (saved === 'cloud') {
    if (SMOKE_TEST) console.log('Desktop smoke: booting cloud mode');
    openCloudWindow(null);
    if (!SMOKE_TEST) createTray();
  } else {
    try {
      await ensureSidecar();
    } catch {
      return;
    }
    if (quitting) return;
    openLocalWindow(null);
    if (!SMOKE_TEST) createTray();
  }

  if (SMOKE_TEST) void runSmokeTest();
}

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.on('before-quit', (event) => {
    if (!quitting) {
      event.preventDefault();
      void quitApp();
    }
  });
  app.on('window-all-closed', () => {
    if (switching) return;
    if (process.platform !== 'darwin') void quitApp();
  });
  app.whenReady().then(boot).catch((error) => {
    console.error(error);
    quitting = true;
    app.quit();
  });
}
