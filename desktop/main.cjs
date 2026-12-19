// Kando desktop shell: owns the window, tray icon and embedded Go sidecar.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, nativeTheme, net, shell } = require('electron');
const {
  APP_NAME,
  CLOUD_PARTITION,
  CLOUD_URL,
  DEFAULT_UPDATE_FEED_URL,
  DESKTOP_MODES,
  DESKTOP_UPDATE_FIRST_DELAY_MS,
  DESKTOP_UPDATE_INTERVAL_MS,
  MODE_LABELS,
  Sidecar,
  UPDATE_DOWNLOAD_URL,
  UPDATE_USER_AGENT_PREFIX,
  WINDOW_DEFAULTS,
  buildDesktopAuthUrl,
  buildWindowsUpdateScript,
  checkForDesktopUpdate,
  downloadFile,
  isCloudUrl,
  loginItemOptions,
  parseDesktopModeArg,
  parseUpdateErrorArg,
  pickFreePort,
  readDesktopMode,
  readDismissedVersion,
  resolveDataDir,
  resolveDismissedFile,
  resolveModeFile,
  resolveSidecarPath,
  resolveUpdateTheme,
  shouldShowUpdate,
  updateThemeBackground,
  verifyFileSha256,
  windowCloseAction,
  writeDesktopMode,
  writeDismissedVersion,
} = require('./lib.cjs');

app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId('com.kando.desktop');

const SMOKE_TEST = process.argv.includes('--smoke-test');
const SMOKE_CLOUD_OFFLINE = SMOKE_TEST && process.argv.includes('--smoke-cloud-offline');
const SMOKE_UPDATE = SMOKE_TEST && process.argv.includes('--smoke-update');
if (SMOKE_CLOUD_OFFLINE || SMOKE_UPDATE) {
  // Test the offline screen and the update notice without touching the real network.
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
let updateWindow = null;
let updateInfo = null;
let dismissedFile = '';
let dismissedVersion = null;
let updateFirstTimer = null;
let updateIntervalTimer = null;
let updateCheckAbort = null;
let updateDownloadAbort = null;
let updateWindowTheme = 'light';
let updateThemeTimer = null;
let updateInProgress = false;
let updatesStarted = false;
let smokeUpdateFeedUrl = '';
let smokeUpdateServer = null;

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
  if (updateWindow && !updateWindow.isDestroyed() && !updateInProgress) {
    closeUpdateWindow();
    if (updateInfo && shouldShowUpdate(updateInfo, { currentVersion: app.getVersion(), dismissedVersion })) {
      setTimeout(() => {
        if (mainWindow === win && !quitting && !updateInProgress) void showUpdateNotice(updateInfo);
      }, 350);
    }
  }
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
  startUpdateChecks();
}

function openLocalWindow(oldWindow) {
  const win = createBrowserWindow();
  configureLocalLinks(win);
  win.webContents.on('did-fail-load', (_event, code, description) => {
    console.error(`Kando window failed to load (${code}): ${description}`);
  });
  replaceWindow(win, oldWindow);
  void win.loadURL(authUrl);
  startUpdateChecks();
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

function getUpdateFeedUrl() {
  if (SMOKE_UPDATE && smokeUpdateFeedUrl) return smokeUpdateFeedUrl;
  const override = String(process.env.KANDO_UPDATE_FEED || '').trim();
  return override || DEFAULT_UPDATE_FEED_URL;
}

function startUpdateChecks() {
  if (updatesStarted) return;
  if (SMOKE_TEST && !SMOKE_UPDATE) return;
  if (SMOKE_CLOUD_OFFLINE) return;
  updatesStarted = true;
  const delay = SMOKE_UPDATE ? 700 : DESKTOP_UPDATE_FIRST_DELAY_MS;
  updateFirstTimer = setTimeout(() => {
    updateFirstTimer = null;
    void checkForUpdates();
    updateIntervalTimer = setInterval(() => void checkForUpdates(), DESKTOP_UPDATE_INTERVAL_MS);
  }, delay);
}

function stopUpdateChecks() {
  if (updateFirstTimer) {
    clearTimeout(updateFirstTimer);
    updateFirstTimer = null;
  }
  if (updateIntervalTimer) {
    clearInterval(updateIntervalTimer);
    updateIntervalTimer = null;
  }
  if (updateCheckAbort) {
    updateCheckAbort.abort();
    updateCheckAbort = null;
  }
  if (updateDownloadAbort) {
    updateDownloadAbort.abort();
    updateDownloadAbort = null;
  }
}

function markUpdateDismissed(version) {
  try {
    dismissedVersion = writeDismissedVersion(dismissedFile, version);
  } catch (error) {
    console.error('Could not remember the dismissed Kando version:', error?.message || error);
  }
}

function stopUpdateThemeWatch() {
  if (updateThemeTimer) {
    clearInterval(updateThemeTimer);
    updateThemeTimer = null;
  }
}

function closeUpdateWindow() {
  stopUpdateThemeWatch();
  const win = updateWindow;
  updateWindow = null;
  if (win && !win.isDestroyed()) {
    win.removeAllListeners('close');
    win.destroy();
  }
}

async function readActiveTheme() {
  const fallback = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  const win = mainWindow;
  if (!win || win.isDestroyed()) return fallback;
  try {
    const value = await win.webContents.executeJavaScript(
      "(() => { const value = document.documentElement.dataset.theme; return value === 'dark' || value === 'light' ? value : ''; })()",
    );
    return resolveUpdateTheme(value, fallback);
  } catch {
    return fallback;
  }
}

function applyUpdateWindowTheme(value) {
  const theme = resolveUpdateTheme(value, nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
  updateWindowTheme = theme;
  const win = updateWindow;
  if (win && !win.isDestroyed()) {
    win.setBackgroundColor(updateThemeBackground(theme));
    if (!win.webContents.isLoading()) win.webContents.send('kando:theme-change', theme);
  }
  return theme;
}

function startUpdateThemeWatch(initialTheme) {
  stopUpdateThemeWatch();
  updateWindowTheme = initialTheme;
  updateThemeTimer = setInterval(() => {
    if (!updateWindow || updateWindow.isDestroyed()) {
      stopUpdateThemeWatch();
      return;
    }
    void readActiveTheme().then((theme) => {
      if (!updateWindow || updateWindow.isDestroyed()) return;
      if (theme !== updateWindowTheme) applyUpdateWindowTheme(theme);
    });
  }, 400);
}

function configureUpdateLinks(win) {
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

async function showUpdateNotice(info) {
  if (!info || quitting || updateInProgress) return;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (currentMode !== 'local' && currentMode !== 'cloud') return;
  if (updateWindow && !updateWindow.isDestroyed()) {
    applyUpdateWindowTheme(await readActiveTheme());
    updateWindow.show();
    updateWindow.focus();
    return;
  }
  showWindow();
  const theme = applyUpdateWindowTheme(await readActiveTheme());
  if (quitting || updateInProgress) return;
  syncUpdateWindow(createUpdateWindow(theme), theme);
}

function createUpdateWindow(theme) {
  const win = new BrowserWindow({
    width: 580,
    height: 560,
    minWidth: 480,
    minHeight: 420,
    resizable: true,
    parent: mainWindow,
    modal: false,
    show: false,
    title: 'Kando update',
    icon: iconPath('icon.png'),
    autoHideMenuBar: true,
    backgroundColor: updateThemeBackground(theme),
    webPreferences: {
      preload: pagePath('preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.setMenuBarVisibility(false);
  configureUpdateLinks(win);
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show();
      win.focus();
    }
  });
  win.on('close', () => {
    if (win === updateWindow && !quitting && !updateInProgress && updateInfo) {
      markUpdateDismissed(updateInfo.version);
    }
  });
  win.on('closed', () => {
    if (updateWindow === win) {
      updateWindow = null;
      stopUpdateThemeWatch();
    }
  });
  win.webContents.on('did-finish-load', () => {
    if (!win.isDestroyed()) win.webContents.send('kando:theme-change', updateWindowTheme);
  });
  return win;
}

function syncUpdateWindow(win, theme) {
  updateWindow = win;
  updateWindowTheme = theme;
  startUpdateThemeWatch(theme);
  void win.loadFile(pagePath('update.html'), { query: { theme } }).catch((error) => {
    console.error('Could not show the Kando update notice:', error);
  });
}

async function showUpdateFailedDialog(code) {
  if (SMOKE_TEST) return;
  const relaunchFailed = code === 'relaunch';
  const message = relaunchFailed
    ? 'Kando was updated, but it could not start again automatically.'
    : 'Kando could not install the update.';
  const detail = `${message}\n\nYour Kando app is still available. Download the latest installer from ${UPDATE_DOWNLOAD_URL} and run it to try again.`;
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'error',
    title: 'Kando update failed',
    message,
    detail,
    buttons: [`Download from ${UPDATE_DOWNLOAD_URL}`, 'Close'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (result.response === 0) void shell.openExternal(UPDATE_DOWNLOAD_URL);
}

async function checkForUpdates() {
  if (quitting || updateInProgress) return;
  const feedUrl = getUpdateFeedUrl();
  if (!feedUrl || feedUrl.toLowerCase() === 'off') return;
  const controller = new AbortController();
  updateCheckAbort = controller;
  const currentVersion = app.getVersion();
  try {
    const info = await checkForDesktopUpdate({
      currentVersion,
      feedUrl,
      userAgent: `${UPDATE_USER_AGENT_PREFIX}/${currentVersion}`,
      signal: controller.signal,
    });
    if (quitting || controller.signal.aborted || !info) return;
    if (!shouldShowUpdate(info, { currentVersion, dismissedVersion })) return;
    updateInfo = info;
    void showUpdateNotice(info);
  } catch (error) {
    if (!controller.signal.aborted) {
      console.error('Kando desktop update check failed:', error?.message || error);
    }
  } finally {
    if (updateCheckAbort === controller) updateCheckAbort = null;
  }
}

function sendUpdateState(payload) {
  if (updateWindow && !updateWindow.isDestroyed()) {
    updateWindow.webContents.send('kando:update-progress', payload);
  }
}

async function startDesktopUpdate() {
  if (updateInProgress || quitting || !updateInfo) return;
  const info = updateInfo;
  updateInProgress = true;
  const controller = new AbortController();
  updateDownloadAbort = controller;
  let destPath = '';
  let installerVerified = false;
  try {
    const userAgent = `${UPDATE_USER_AGENT_PREFIX}/${app.getVersion()}`;
    const tempDir = path.join(app.getPath('temp'), 'Kando-Update');
    fs.mkdirSync(tempDir, { recursive: true });
    destPath = path.join(tempDir, `Kando-Setup-${info.version}.exe`);
    try {
      fs.rmSync(destPath, { force: true });
    } catch {
      // No old download to remove.
    }
    sendUpdateState({ phase: 'downloading', received: 0, total: info.size || 0, percent: 0 });
    const result = await downloadFile({
      url: info.installerUrl,
      destPath,
      size: info.size || 0,
      userAgent,
      signal: controller.signal,
      onProgress: (progress) => sendUpdateState({ phase: 'downloading', ...progress }),
    });
    if (quitting) {
      try {
        fs.rmSync(destPath, { force: true });
      } catch {
        // The download is already gone.
      }
      return;
    }
    sendUpdateState({ phase: 'verifying', received: result.bytes, total: result.bytes, percent: 100 });
    const matches = await verifyFileSha256(destPath, info.sha256);
    if (!matches) {
      try {
        fs.rmSync(destPath, { force: true });
      } catch {
        // Already removed.
      }
      destPath = '';
      const message = `The downloaded installer did not match its SHA256 checksum. Kando deleted it and did not run it. Try again, or download the installer from ${UPDATE_DOWNLOAD_URL}.`;
      console.error(message);
      sendUpdateState({ phase: 'error', message });
      updateInProgress = false;
      return;
    }
    installerVerified = true;
    if (process.platform !== 'win32' || !app.isPackaged) {
      const message =
        process.platform === 'win32'
          ? `Automatic installation is only available in the installed Windows app. Download the latest installer from ${UPDATE_DOWNLOAD_URL}.`
          : `Automatic installation is only available in the Windows desktop app. Download the latest installer from ${UPDATE_DOWNLOAD_URL}.`;
      sendUpdateState({ phase: 'error', message });
      updateInProgress = false;
      return;
    }
    sendUpdateState({ phase: 'installing', received: result.bytes, total: result.bytes, percent: 100 });
    const script = buildWindowsUpdateScript({
      installerPath: destPath,
      appPath: process.execPath,
      appArgs: currentMode ? ['--mode', currentMode] : [],
      pid: process.pid,
      expectedVersion: info.version,
      downloadUrl: UPDATE_DOWNLOAD_URL,
    });
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const helper = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      { detached: true, stdio: 'ignore', windowsHide: true },
    );
    const started = await new Promise((resolve) => {
      helper.once('spawn', () => resolve(true));
      helper.once('error', (error) => {
        console.error('Could not start the Kando update helper:', error);
        resolve(false);
      });
    });
    if (!started) {
      const message = `The update could not start. Kando is still running. Download the latest installer from ${UPDATE_DOWNLOAD_URL} and run it to try again.`;
      sendUpdateState({ phase: 'error', message });
      updateInProgress = false;
      return;
    }
    helper.unref();
    updateDownloadAbort = null;
    // Let the installing message reach the notice window, then stop the sidecar and quit.
    setTimeout(() => {
      void quitApp();
    }, 350);
  } catch (error) {
    if (!installerVerified && destPath) {
      try {
        fs.rmSync(destPath, { force: true });
      } catch {
        // Already removed.
      }
    }
    if (quitting || controller.signal.aborted) return;
    const message = error?.message
      ? `The update could not be downloaded: ${error.message} Download the latest installer from ${UPDATE_DOWNLOAD_URL} and try again.`
      : `The update could not be downloaded. Check your internet connection and try again, or download the latest installer from ${UPDATE_DOWNLOAD_URL}.`;
    sendUpdateState({ phase: 'error', message });
    updateInProgress = false;
  } finally {
    if (updateDownloadAbort === controller) updateDownloadAbort = null;
  }
}

async function quitApp() {
  if (quitting) return;
  quitting = true;
  stopUpdateChecks();
  closeUpdateWindow();
  try {
    if (smokeUpdateServer) {
      smokeUpdateServer.close();
      smokeUpdateServer = null;
    }
  } catch {
    // Test server already closed.
  }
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

async function startSmokeUpdateServer() {
  const payload = Buffer.from('fake Kando desktop installer for smoke tests\n');
  const sha256 = crypto.createHash('sha256').update(payload).digest('hex');
  const feed = {
    schemaVersion: 1,
    releases: [
      {
        version: '9.9.9',
        date: '2026-12-19',
        title: 'Kando 9.9.9',
        summary: 'A test desktop update.',
        changes: [
          {
            heading: 'Desktop update',
            items: ['Update notice works over the cloud window.', 'Later remembers this version.'],
          },
        ],
        downloads: {
          'windows-desktop': { url: '', sha256, size: payload.length },
        },
      },
    ],
  };
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/updates.json') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(feed));
      return;
    }
    if (req.method === 'GET' && req.url === '/Kando-Setup-9.9.9.exe') {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': payload.length });
      res.end(payload);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  feed.releases[0].downloads['windows-desktop'].url = `http://127.0.0.1:${port}/Kando-Setup-9.9.9.exe`;
  smokeUpdateServer = server;
  return `http://127.0.0.1:${port}/updates.json`;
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
    if (SMOKE_UPDATE && updateWindow && !updateWindow.isDestroyed()) {
      try {
        const notice = await updateWindow.webContents.executeJavaScript(`(() => {
          const button = document.getElementById('update-now');
          return { text: document.body.innerText, ready: Boolean(document.querySelector('[data-screen="update"]') && button && !button.disabled) };
        })()`);
        if (
          notice.ready &&
          notice.text.includes('9.9.9') &&
          notice.text.includes('Update notice works over the cloud window.') &&
          notice.text.includes('Update now') &&
          notice.text.includes('Later')
        ) {
          await updateWindow.webContents.executeJavaScript("document.getElementById('later-update').click()");
          await new Promise((resolve) => setTimeout(resolve, 600));
          const saved = readDismissedVersion(dismissedFile);
          if (saved === '9.9.9' && (!updateWindow || updateWindow.isDestroyed())) {
            console.log('DESKTOP_SMOKE_UPDATE_OK');
            await quitApp();
            return;
          }
          console.error('Desktop update smoke: dismiss was not saved:', saved);
        }
      } catch {
        // The update notice is still loading.
      }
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

ipcMain.handle('kando:get-update-info', (event) => {
  if (!updateWindow || updateWindow.isDestroyed() || event.sender !== updateWindow.webContents) return null;
  if (!updateInfo) return null;
  return {
    currentVersion: app.getVersion(),
    version: updateInfo.version,
    notes: updateInfo.notes,
    theme: updateWindowTheme,
  };
});

ipcMain.on('kando:update-later', (event) => {
  if (!updateWindow || updateWindow.isDestroyed() || event.sender !== updateWindow.webContents) return;
  if (!updateInfo) return;
  markUpdateDismissed(updateInfo.version);
  closeUpdateWindow();
});

ipcMain.on('kando:update-now', (event) => {
  if (!updateWindow || updateWindow.isDestroyed() || event.sender !== updateWindow.webContents) return;
  void startDesktopUpdate();
});

async function boot() {
  const userData = app.getPath('userData');
  fs.mkdirSync(userData, { recursive: true });
  modeFile = resolveModeFile({ userData });
  dismissedFile = resolveDismissedFile({ userData });
  dismissedVersion = readDismissedVersion(dismissedFile);
  const modeArg = parseDesktopModeArg(process.argv);
  const updateError = parseUpdateErrorArg(process.argv);
  let saved = modeArg ?? readDesktopMode(modeFile);
  if (modeArg) writeDesktopMode(modeFile, modeArg);
  if (SMOKE_TEST) {
    try {
      fs.rmSync(dismissedFile, { force: true });
    } catch {
      // The smoke test always uses a fresh temporary folder.
    }
    dismissedVersion = null;
    if (SMOKE_CLOUD_OFFLINE || SMOKE_UPDATE) {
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
    if (SMOKE_UPDATE) smokeUpdateFeedUrl = await startSmokeUpdateServer();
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

  if (updateError && !SMOKE_TEST) {
    setTimeout(() => void showUpdateFailedDialog(updateError), 500);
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
