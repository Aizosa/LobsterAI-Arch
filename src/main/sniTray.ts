import type { Menu } from 'electron';

/**
 * KDE Plasma 6 (and other modern shells) dropped XEmbed, which Electron's
 * built-in Linux tray still speaks, so the status icon silently never appears.
 * This module exports the StatusNotifierItem (SNI) DBus interface instead —
 * the protocol Plasma actually listens to — and drives it from the same
 * callbacks the Electron tray path uses.
 */

const SERVICE = 'org.lobsterai.StatusNotifierItem';
const PATH = '/StatusNotifierItem';
const WATCHER_SERVICE = 'org.kde.StatusNotifierWatcher';
const WATCHER_PATH = '/StatusNotifierWatcher';

export interface StatusNotifierOptions {
  iconName: string;
  title: string;
  onClick: () => void;
  onContextMenu: (x: number, y: number) => void;
}

export interface StatusNotifierHandle {
  setTitle: (title: string) => void;
  destroy: () => void;
}

// The bus object has to stay referenced: dbus-next registers the exported
// interface on it, and dropping the reference tears the registration down.
let activeBus: any = null;

export function startStatusNotifier(options: StatusNotifierOptions): StatusNotifierHandle {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const dbus = require('dbus-next');
  const { Interface, ACCESS_READ } = dbus.interface;

  let title = options.title;

  class StatusNotifierItem extends Interface {
    constructor() {
      super('org.kde.StatusNotifierItem');
    }
    get Id() { return 'lobsterai'; }
    get Title() { return title; }
    get Status() { return 'Active'; }
    get Category() { return 'ApplicationStatus'; }
    get IconName() { return options.iconName; }
    get IconThemePath() { return ''; }
    get IconPixmap(): any[] { return []; }
    get ToolTip(): [string, any[], string, string] { return ['', [], title, '']; }
    get ItemIsMenu() { return false; }
    get WindowId() { return 0; }
    Activate(_x: number, _y: number) { options.onClick(); }
    SecondaryActivate(_x: number, _y: number) { options.onClick(); }
    ContextMenu(x: number, y: number) { options.onContextMenu(x, y); }
    Scroll(_delta: number) { /* not used */ }
  }

  StatusNotifierItem.configureMembers({
    properties: {
      Id: { signature: 's', access: ACCESS_READ },
      Title: { signature: 's', access: ACCESS_READ },
      Status: { signature: 's', access: ACCESS_READ },
      Category: { signature: 's', access: ACCESS_READ },
      IconName: { signature: 's', access: ACCESS_READ },
      IconThemePath: { signature: 's', access: ACCESS_READ },
      IconPixmap: { signature: 'a(iiay)', access: ACCESS_READ },
      ToolTip: { signature: '(sa(iiay)ss)', access: ACCESS_READ },
      ItemIsMenu: { signature: 'b', access: ACCESS_READ },
      WindowId: { signature: 'i', access: ACCESS_READ },
    },
    methods: {
      Activate: { inSignature: 'ii', outSignature: '' },
      SecondaryActivate: { inSignature: 'ii', outSignature: '' },
      ContextMenu: { inSignature: 'ii', outSignature: '' },
      Scroll: { inSignature: 'i', outSignature: '' },
    },
  });

  const bus = dbus.sessionBus();
  activeBus = bus;
  bus.export(PATH, new StatusNotifierItem());
  bus
    .requestName(SERVICE, 0)
    .then(() => bus.getProxyObject(WATCHER_SERVICE, WATCHER_PATH))
    .then((watcher: any) =>
      watcher.getInterface('org.kde.StatusNotifierWatcher').RegisterStatusNotifierItem(SERVICE),
    )
    .catch((error: Error) => {
      console.warn('[SNI] status notifier registration failed:', error.message);
    });

  return {
    setTitle: (next: string) => {
      title = next;
    },
    destroy: () => {
      try {
        bus.disconnect();
      } catch {
        // Already disconnected.
      }
      if (activeBus === bus) activeBus = null;
    },
  };
}

/** Builds a context menu popup for SNI's ContextMenu call. */
export function popupSniContextMenu(menu: Menu | null, x: number, y: number): void {
  if (!menu) return;
  menu.popup({ x: Math.round(x), y: Math.round(y) });
}
