// Constants sidebar state (Vitaliy, 09.12): open / closed and the selected tab survive a reload.
// Storage may be unavailable (private mode); then the defaults are used.

export type PanelTab = 'deck' | 'learner' | 'base' | 'other';
const TABS: readonly PanelTab[] = ['deck', 'learner', 'base', 'other'];
const OPEN_KEY = 'lexjab-sim/sidebar-open';
const TAB_KEY = 'lexjab-sim/sidebar-tab';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

export function loadSidebarOpen(): boolean {
  return read(OPEN_KEY) === '1';
}

export function saveSidebarOpen(open: boolean): void {
  write(OPEN_KEY, open ? '1' : '0');
}

export function loadPanelTab(): PanelTab {
  const t = read(TAB_KEY);
  return TABS.includes(t as PanelTab) ? (t as PanelTab) : 'deck';
}

export function savePanelTab(tab: PanelTab): void {
  write(TAB_KEY, tab);
}

// «Параметри моделі» block in «Шанси оцінок»: expanded unless the user collapsed it.
const PARAMS_KEY = 'lexjab-sim/model-params-open';

export function loadParamsOpen(): boolean {
  return read(PARAMS_KEY) !== '0';
}

export function saveParamsOpen(open: boolean): void {
  write(PARAMS_KEY, open ? '1' : '0');
}
