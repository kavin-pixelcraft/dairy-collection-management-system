const DASHBOARD_INVALIDATED_EVENT = 'dairyflow:dashboard-invalidated';

export function notifyDashboardDataChanged(): void {
  window.dispatchEvent(new CustomEvent(DASHBOARD_INVALIDATED_EVENT));
}

export function subscribeDashboardDataChanged(listener: () => void): () => void {
  window.addEventListener(DASHBOARD_INVALIDATED_EVENT, listener);
  return () => {
    window.removeEventListener(DASHBOARD_INVALIDATED_EVENT, listener);
  };
}
