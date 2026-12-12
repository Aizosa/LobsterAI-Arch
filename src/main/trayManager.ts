import { app, BrowserWindow, Menu, nativeImage, Tray } from 'electron';
import { startStatusNotifier } from './sniTray';
import path from 'path';

import { AppIpcChannel } from '../shared/app/constants';
import { APP_NAME } from './appConstants';
import { t } from './i18n';

let tray: Tray | null = null;
let contextMenu: Menu | null = null;
let clickHandler: (() => void) | null = null;
let rightClickHandler: (() => void) | null = null;
let trayReminder: TrayReminderState = { count: 0 };
let companionActions: TrayCompanionActions | undefined;

interface TrayCompanionActions {
  isEnabled(): boolean;
  toggleEnabled(): void;
  openPanel(): void;
  isAuthGateBlocked?: () => boolean;
}

export interface TrayReminderState {
  count: number;
  onClick?: () => void;
}

function getTrayIconPath(): string {
  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';

  const basePath = app.isPackaged
    ? path.join(process.resourcesPath, 'tray')
    : path.join(__dirname, '..', 'resources', 'tray');

  if (isMac) {
    return path.join(basePath, 'tray-icon-mac.png');
  }
  if (isWin) {
    return path.join(basePath, 'tray-icon.ico');
  }
  // Linux
  return path.join(basePath, 'tray-icon.png');
}

function getLabels(): {
  showWindow: string;
  newTask: string;
  viewCompletedTask: string;
  settings: string;
  quit: string;
} {
  return {
    showWindow: t('trayShowWindow'),
    newTask: t('trayNewTask'),
    viewCompletedTask: t('trayViewCompletedTask'),
    settings: t('traySettings'),
    quit: t('trayQuit'),
  };
}

function buildContextMenu(getWindow: () => BrowserWindow | null): Menu {
  const labels = getLabels();
  const authGateBlocked = companionActions?.isAuthGateBlocked?.() === true;

  if (authGateBlocked) {
    return Menu.buildFromTemplate([
      {
        label: labels.showWindow,
        click: () => {
          const win = getWindow();
          if (win && !win.isDestroyed()) {
            if (!win.isVisible()) win.show();
            if (!win.isFocused()) win.focus();
          }
        },
      },
      { type: 'separator' },
      {
        label: labels.quit,
        click: () => {
          app.quit();
        },
      },
    ]);
  }

  return Menu.buildFromTemplate([
    ...(trayReminder.count > 0
      ? [
          {
            label: labels.viewCompletedTask,
            click: () => trayReminder.onClick?.(),
          },
          { type: 'separator' as const },
        ]
      : []),
    {
      label: labels.showWindow,
      click: () => {
        const win = getWindow();
        if (win && !win.isDestroyed()) {
          if (!win.isVisible()) win.show();
          if (!win.isFocused()) win.focus();
        }
      },
    },
    {
      label: labels.newTask,
      click: () => {
        const win = getWindow();
        if (win && !win.isDestroyed()) {
          if (!win.isVisible()) win.show();
          if (!win.isFocused()) win.focus();
          win.webContents.send('app:newTask');
        }
      },
    },
    { type: 'separator' },
    ...(companionActions ? [
      { label: t('desktopCompanionOpenPanel'), click: () => companionActions?.openPanel() },
      {
        label: t('desktopCompanionEnable'),
        type: 'checkbox' as const,
        checked: companionActions.isEnabled(),
        click: () => companionActions?.toggleEnabled(),
      },
      { type: 'separator' as const },
    ] : []),
    {
      label: labels.settings,
      click: () => {
        const win = getWindow();
        if (win && !win.isDestroyed()) {
          if (!win.isVisible()) win.show();
          if (!win.isFocused()) win.focus();
          win.webContents.send(AppIpcChannel.OpenSettings);
        }
      },
    },
    { type: 'separator' },
    {
      label: labels.quit,
      click: () => {
        app.quit();
      },
    },
  ]);
}

// KDE Plasma 6 and other modern shells only accept the SNI protocol; Electron's
// built-in Linux tray speaks XEmbed and never shows an icon there. On Linux we
// drive a DBus StatusNotifierItem instead and hand the rest of this module a
// Tray-shaped facade, so setContextMenu/on()/destroy keep working.
function createSniTray(getWindow: () => BrowserWindow | null): Tray {
  const handle = startStatusNotifier({
    iconName: 'lobsterai-bin',
    title: resolveTrayTooltip(),
    onClick: () => {
      if (trayReminder.count > 0) {
        trayReminder.onClick?.();
        return;
      }
      const win = getWindow();
      if (!win || win.isDestroyed()) return;
      if (!win.isVisible()) win.show();
      if (!win.isFocused()) win.focus();
    },
    onContextMenu: (x, y) => {
      if (contextMenu) contextMenu.popup({ x: Math.round(x), y: Math.round(y) });
    },
  });

  const facade = {
    setToolTip: (text: string) => handle.setTitle(text),
    setContextMenu: (menu: Menu) => { contextMenu = menu; },
    popUpContextMenu: (menu: Menu) => menu.popup(),
    on: () => {},
    removeListener: () => {},
    destroy: () => handle.destroy(),
  };
  tray = facade as unknown as Tray;
  return tray;
}

export function createTray(getWindow: () => BrowserWindow | null, actions?: TrayCompanionActions): Tray {
  companionActions = actions ?? companionActions;
  if (process.platform === 'linux') {
    return createSniTray(getWindow);
  }
  if (tray) {
    updateTrayMenu(getWindow);
    return tray;
  }

  const iconPath = getTrayIconPath();
  let icon = nativeImage.createFromPath(iconPath);

  if (process.platform === 'darwin') {
    icon.setTemplateImage(false);
    // Keep the tray icon within macOS menu bar bounds.
    if (icon.getSize().height > 18) {
      icon = icon.resize({ height: 18 });
      icon.setTemplateImage(false);
    }
  }

  tray = new Tray(icon);
  tray.setToolTip(resolveTrayTooltip());

  contextMenu = buildContextMenu(getWindow);
  // On Linux the StatusNotifierItem host (e.g. KDE plasmashell) opens the menu over D-Bus,
  // which only sees the menu assigned through setContextMenu; 'right-click' + popUpContextMenu
  // alone leaves the icon with a dead right-click. Assign it once here and refresh it in
  // updateTrayMenu whenever the template is rebuilt.
  tray.setContextMenu(contextMenu);

  clickHandler = () => {
    if (trayReminder.count > 0) {
      trayReminder.onClick?.();
      return;
    }
    const win = getWindow();
    if (!win || win.isDestroyed()) return;
    if (!win.isVisible()) win.show();
    if (!win.isFocused()) win.focus();
  };

  rightClickHandler = () => {
    if (contextMenu) {
      tray?.popUpContextMenu(contextMenu);
    }
  };

  tray.on('click', clickHandler);
  tray.on('right-click', rightClickHandler);

  return tray;
}

export function updateTrayMenu(getWindow: () => BrowserWindow | null): void {
  if (!tray) return;
  contextMenu = buildContextMenu(getWindow);
  tray.setContextMenu(contextMenu);
  tray.setToolTip(resolveTrayTooltip());
}

export function updateTrayReminder(
  getWindow: () => BrowserWindow | null,
  reminder: TrayReminderState,
): void {
  trayReminder = reminder;
  updateTrayMenu(getWindow);
}

export function destroyTray(): void {
  if (tray) {
    if (clickHandler) tray.removeListener('click', clickHandler);
    if (rightClickHandler) tray.removeListener('right-click', rightClickHandler);
    tray.destroy();
    tray = null;
    contextMenu = null;
    clickHandler = null;
    rightClickHandler = null;
    trayReminder = { count: 0 };
    companionActions = undefined;
  }
}

function resolveTrayTooltip(): string {
  if (trayReminder.count > 0) {
    return t('trayCompletedTaskTooltip', { count: trayReminder.count });
  }
  return APP_NAME;
}
