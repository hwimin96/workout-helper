// Deprecated standalone InBody tab: merged into unified js/body/body-records.js (v1.11.0).
// Kept as a compatibility shim so any cached/legacy imports never fail.
import { renderBodyTabView } from './body-records.js';

export function renderInbodyView() {
  return renderBodyTabView();
}

export function openInbodyModal() {}
