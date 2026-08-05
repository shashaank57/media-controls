// Background Service Worker for Global Browser Media Controller

const recentlyPlayedMap = new Map(); // tabId -> mediaInfo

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

// Detect App Category / Platform Name
function getAppCategory(url) {
  if (!url) return { key: 'other', name: 'Web Player', icon: '../icons/icon16.png' };
  
  if (url.includes('music.youtube.com')) {
    return { key: 'ytmusic', name: 'YouTube Music', icon: '../icons/icon16.png' };
  }
  if (url.includes('spotify.com')) {
    return { key: 'spotify', name: 'Spotify Web Player', icon: '../icons/icon16.png' };
  }
  if (url.includes('youtube.com')) {
    return { key: 'youtube', name: 'YouTube', icon: '../icons/icon16.png' };
  }
  if (url.includes('soundcloud.com')) {
    return { key: 'soundcloud', name: 'SoundCloud', icon: '../icons/icon16.png' };
  }
  if (url.includes('photos.google.com')) {
    return { key: 'googlephotos', name: 'Google Photos', icon: '../icons/icon16.png' };
  }
  if (url.startsWith('file://')) {
    return { key: 'local', name: 'Local Media', icon: '../icons/icon16.png' };
  }

  try {
    const parsed = new URL(url);
    const domain = parsed.hostname.replace(/^www\./, '');
    return { key: domain, name: domain, icon: `https://${domain}/favicon.ico` };
  } catch (e) {
    return { key: 'other', name: 'Web Player', icon: '../icons/icon16.png' };
  }
}

// Query all tabs and retrieve active/recently played media status
async function getAllMediaTabs() {
  const tabs = await chrome.tabs.query({});
  const currentTabIds = new Set(tabs.map((t) => t.id));
  
  // Clean up closed tabs from recentlyPlayedMap
  for (const tabId of recentlyPlayedMap.keys()) {
    if (!currentTabIds.has(tabId)) {
      recentlyPlayedMap.delete(tabId);
    }
  }

  const mediaTabs = [];

  for (const tab of tabs) {
    if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('about:')) {
      continue;
    }

    try {
      const response = await chrome.tabs.sendMessage(tab.id, { action: 'getMediaInfo' }).catch(() => null);
      
      const appInfo = getAppCategory(tab.url);
      const isKnownMusicSite = tab.url.includes('music.youtube.com') || tab.url.includes('spotify.com') || tab.url.includes('soundcloud.com');

      if (response && (response.hasMedia || isKnownMusicSite || recentlyPlayedMap.has(tab.id))) {
        const mediaList = response.mediaList || [];
        const isPlaying = mediaList.some((m) => m.isPlaying);

        const existingRecord = recentlyPlayedMap.get(tab.id) || {};
        const trackMeta = (response.trackMeta && response.trackMeta.title) ? response.trackMeta : (existingRecord.trackMeta || {});

        const tabData = {
          tabId: tab.id,
          tabTitle: tab.title,
          tabFavIconUrl: tab.favIconUrl,
          url: tab.url,
          audible: tab.audible,
          isPlaying: isPlaying,
          appCategory: appInfo,
          trackMeta: trackMeta,
          media: mediaList.length > 0 ? mediaList : [{ isPlaying: false, currentTime: 0, duration: 0, volume: 1, muted: false, playbackRate: 1 }],
          lastPlayedTimestamp: isPlaying ? Date.now() : (existingRecord.lastPlayedTimestamp || 0)
        };

        if (isPlaying || tabData.lastPlayedTimestamp > 0) {
          recentlyPlayedMap.set(tab.id, tabData);
        }

        mediaTabs.push(tabData);
      }
    } catch (e) {
      // Content script not ready
    }
  }

  // STABLE Deterministic Sort: Never swap spots on open!
  mediaTabs.sort((a, b) => {
    if (a.isPlaying !== b.isPlaying) return a.isPlaying ? -1 : 1;
    if (a.lastPlayedTimestamp !== b.lastPlayedTimestamp) return b.lastPlayedTimestamp - a.lastPlayedTimestamp;
    return a.tabId - b.tabId; // Stable tie-breaker by tab ID!
  });

  // Store in local storage for instant 0ms popup load
  chrome.storage.local.set({ cachedMediaTabs: mediaTabs });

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
        .then((res) => {
          const rec = recentlyPlayedMap.get(targetTabId);
          if (rec && command === 'togglePlay') {
            rec.isPlaying = !rec.isPlaying;
            rec.lastPlayedTimestamp = Date.now();
          }
          sendResponse(res || { success: true });
        })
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

  const activePlayingTab = mediaTabs.find((t) => t.isPlaying) || mediaTabs[0];
  if (!activePlayingTab) return;

  if (command === 'toggle-play-pause') {
    chrome.tabs.sendMessage(activePlayingTab.tabId, { action: 'executeMediaCommand', command: 'togglePlay' });
  } else if (command === 'speed-up') {
    chrome.tabs.sendMessage(activePlayingTab.tabId, { action: 'executeMediaCommand', command: 'adjustSpeed', value: 0.25 });
  } else if (command === 'speed-down') {
    chrome.tabs.sendMessage(activePlayingTab.tabId, { action: 'executeMediaCommand', command: 'adjustSpeed', value: -0.25 });
  }
});
