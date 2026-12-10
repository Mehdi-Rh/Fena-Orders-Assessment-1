// A21 (handoff 6b fix 2): the bank opens in a NEW tab, so the shop stays open and updates by itself.
//
// Browsers block a new tab that is not opened during the click itself. We only get the bank link
// after the server answers, so we open an EMPTY tab during the click and send it to the bank later.
// If the browser still blocks it, we go to the bank in this tab, like before (nothing gets stuck).

// Called inside the click handler. Returns null when the browser blocked the tab.
export function openEmptyTab(): Window | null {
  const tab = window.open("", "_blank");
  // The bank page must not be able to control our page (same idea as rel="noopener").
  if (tab) tab.opener = null;
  return tab;
}

// The old way: leave the shop and go to the bank in this tab.
export function goToBankInThisTab(url: string): void {
  window.location.assign(url);
}
