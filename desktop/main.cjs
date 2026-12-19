// Kando desktop shell: owns the window, tray icon and embedded Go sidecar.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, Menu, Tray, dialog, nativeImage, shell } = require('electron');
const {
  APP_NAME,
  Sidecar,
  WINDOW_DEFAULTS,
  buildDesktopAuthUrl,
  loginItemOptions,
  pickFreePort,
  resolveDataDir,
  resolveSidecarPath,
  windowCloseAction,
} = require('./lib.cjs');

app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId('com.kando.desktop');

const SMOKE_TEST = process.argv.includes('--smoke-test');
if (SMOKE_TEST) app.disableHardwareAcceleration();
const gotLock = SMOKE_TEST ? true : app.requestSingleInstanceLock();
let mainWindow = null;
let tray = null;
let sidecar = null;
let authUrl = '';
let quitting = false;
let closeHintShown = false;

function iconPath(file) {
  return path.join(__dirname, 'build', file);
}

function trayImage() {
  const file = process.platform === 'win32' ? 'icon.ico' : 'tray.png';
  return nativeImage.createFromPath(iconPath(file));
}

function showWindow() {
  if (!mainWindow) return;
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

function createWindow() {
  mainWindow = new BrowserWindow({
    ...WINDOW_DEFAULTS,
    title: APP_NAME,
    icon: iconPath('icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.setTitle(APP_NAME);

  mainWindow.once('ready-to-show', () => {
    if (!SMOKE_TEST) mainWindow.show();
  });

  mainWindow.on('close', (event) => {
    const action = windowCloseAction({ trayAvailable: Boolean(tray), isQuitting: quitting });
    if (action === 'hide') {
      event.preventDefault();
      mainWindow.hide();
      if (!closeHintShown && process.platform === 'win32' && tray?.displayBalloon) {
        closeHintShown = true;
        tray.displayBalloon({
          title: APP_NAME,
          content: 'Kando is still running in the tray. Choose Quit from the tray icon to close it.',
        });
      }
    }
  });

  // Keep local Kando links in the app and send real external links to the browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1:')) return { action: 'allow' };
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  void mainWindow.loadURL(authUrl);
}

async function quitApp() {
  if (quitting) return;
  quitting = true;
  try {
    if (sidecar) await sidecar.stop();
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
  while (Date.now() < deadline) {
    try {
      const ready = await mainWindow.webContents.executeJavaScript(
        "Boolean(document.querySelector('[data-shell=\"kando\"]'))",
      );
      if (ready) {
        console.log('DESKTOP_SMOKE_OK');
        await quitApp();
        return;
      }
    } catch {
      // Page still loading.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  console.error('DESKTOP_SMOKE_FAIL');
  quitting = true;
  await sidecar?.stop().catch(() => {});
  app.exit(1);
}

async function boot() {
  const dataDir = resolveDataDir();
  fs.mkdirSync(dataDir, { recursive: true });
  const port = await pickFreePort();
  const token = crypto.randomBytes(24).toString('base64url');
  authUrl = buildDesktopAuthUrl({ port, token });

  sidecar = new Sidecar({
    binaryPath: resolveSidecarPath({ app }),
    dataDir,
    port,
    token,
  });

  try {
    const health = await sidecar.start();
    console.log(`Kando server ready on 127.0.0.1:${port} (version ${health.version})`);
  } catch (error) {
    console.error(error);
    if (!SMOKE_TEST) {
      dialog.showErrorBox(
        'Kando could not start',
        `The local Kando server did not start.\n\n${error.message}\n\nData folder: ${dataDir}`,
      );
    }
    quitting = true;
    app.quit();
    return;
  }

  createWindow();
  if (!SMOKE_TEST) createTray();

  mainWindow.webContents.once('did-finish-load', () => {
    if (SMOKE_TEST) void runSmokeTest();
  });
  mainWindow.webContents.once('did-fail-load', (_event, code, description) => {
    console.error(`Kando window failed to load (${code}): ${description}`);
    if (SMOKE_TEST) void quitApp();
  });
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
    if (process.platform !== 'darwin') void quitApp();
  });
  app.whenReady().then(boot).catch((error) => {
    console.error(error);
    quitting = true;
    app.quit();
  });
}
