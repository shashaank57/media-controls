// Background Service Worker for Global Browser Media Controller

// Handle extension installation
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['globalSpeed', 'globalVolume', 'hotkeysEnabled'], (data) => {
    const defaults = {
      globalSpeed: data.globalSpeed || 1.0,
      globalVolume: data.globalVolume || 1.0,
      hotkeysEnabled: data.hotkeysEnabled !== undefined ? data.hotkeysEnabled : true
    };
    chrome.storage.local.set(defaults);
  });
});

// Helper: Query all tabs and retrieve active media status across the browser
async function getAllMediaTabs() {
  const tabs = await chrome.tabs.query({});
  const mediaTabs = [];

  for (const tab of tabs) {
    if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('about:')) {
      continue;
    }

    try {
      const response = await chrome.tabs.sendMessage(tab.id, { action: 'getMediaInfo' }).catch(() => null);
      if (response && response.hasMedia) {
        mediaTabs.push({
          tabId: tab.id,
          tabTitle: tab.title,
          tabFavIconUrl: tab.favIconUrl,
          url: tab.url,
          audible: tab.audible,
          media: response.mediaList || []
        });
      }
    } catch (e) {
      // Tab may not have content script injected yet
    }
  }

  return mediaTabs;
}

// Handle messaging from popup UI or content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'getAllMediaTabs') {
    getAllMediaTabs().then((mediaTabs) => {
      sendResponse({ mediaTabs });
    });
    return true; // Async channel
  }

  if (message.action === 'controlMedia') {
    const { targetTabId, command, value } = message;
    if (targetTabId) {
      chrome.tabs.sendMessage(targetTabId, { action: 'executeMediaCommand', command, value })
        .then((res) => sendResponse(res || { success: true }))
        .catch((err) => sendResponse({ success: false, error: err.message }));
      return true;
    }
  }

  if (message.action === 'focusTab') {
    if (message.targetTabId) {
      chrome.tabs.update(message.targetTabId, { active: true }).then((tab) => {
        if (tab && tab.windowId) {
          chrome.windows.update(tab.windowId, { focused: true });
        }
        sendResponse({ success: true });
      });
      return true;
    }
  }
});

// Handle Keyboard Command Shortcuts
chrome.commands.onCommand.addListener(async (command) => {
  const mediaTabs = await getAllMediaTabs();
  if (mediaTabs.length === 0) return;

  // Find playing tab or first tab with media
  const activePlayingTab = mediaTabs.find((t) => t.media.some((m) => m.isPlaying)) || mediaTabs[0];
  if (!activePlayingTab) return;

  if (command === 'toggle-play-pause') {
    chrome.tabs.sendMessage(activePlayingTab.tabId, { action: 'executeMediaCommand', command: 'togglePlay' });
  } else if (command === 'speed-up') {
    chrome.tabs.sendMessage(activePlayingTab.tabId, { action: 'executeMediaCommand', command: 'adjustSpeed', value: 0.25 });
  } else if (command === 'speed-down') {
    chrome.tabs.sendMessage(activePlayingTab.tabId, { action: 'executeMediaCommand', command: 'adjustSpeed', value: -0.25 });
  }
});
