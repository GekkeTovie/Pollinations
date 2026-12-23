/* Mira's Fitting Room — service worker.
   Opens the side panel when a product photo is clicked, and copies the product
   photo into a data URL so the panel can send it to Pollinations. */

const PICKED_KEY = 'mira_picked';

chrome.runtime.onInstalled.addListener(() => {
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
});

async function toDataUrl(url) {
  const response = await fetch(url, { credentials: 'omit' });
  if (!response.ok) throw new Error(`Image request failed with ${response.status}`);
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) throw new Error('That link is not an image.');
  if (blob.size > 12 * 1024 * 1024) throw new Error('That image is too large to copy.');
  const buffer = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < buffer.length; i += chunk) {
    binary += String.fromCharCode.apply(null, buffer.subarray(i, i + chunk));
  }
  return `data:${blob.type || 'image/jpeg'};base64,${btoa(binary)}`;
}

async function setPicked(picked) {
  await chrome.storage.session.set({ [PICKED_KEY]: picked });
}

async function openRoom(tabId) {
  try {
    if (chrome.sidePanel && chrome.sidePanel.open) {
      await chrome.sidePanel.open({ tabId });
      return true;
    }
  } catch {
    // Fall through to a normal tab.
  }
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL('panel.html') });
  } catch {
    // Nothing else we can open.
  }
  return false;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'mira:open' || typeof message.imageUrl !== 'string') return false;
  const tab = sender.tab;
  const tabId = tab && typeof tab.id === 'number' ? tab.id : null;

  (async () => {
    // Open the panel first, while the click still counts as a user gesture.
    const openedPanel = tabId !== null ? await openRoom(tabId) : false;
    const base = {
      imageUrl: message.imageUrl,
      pageUrl: tab ? tab.url || '' : '',
      title: tab ? tab.title || '' : '',
      at: Date.now(),
    };
    await setPicked({ ...base, dataUrl: null, error: null, loading: true });
    try {
      if (!/^https?:\/\//i.test(message.imageUrl)) throw new Error('Only web images can be copied.');
      const dataUrl = await toDataUrl(message.imageUrl);
      await setPicked({ ...base, dataUrl, error: null, loading: false });
    } catch (error) {
      await setPicked({
        ...base,
        dataUrl: null,
        error: error instanceof Error ? error.message : 'The product photo could not be copied.',
        loading: false,
      });
    }
  })();

  sendResponse({ ok: true, openedPanel });
  return true;
});

chrome.action.onClicked.addListener((tab) => {
  if (tab && typeof tab.id === 'number') void openRoom(tab.id);
});
