// Background Service Worker for Global Browser Media Controller

const recentlyPlayedMap = new Map(); // tabId -> TabMediaState
let inMemoryCachedTabs = []; // Fast 0ms in-memory cache for instant popup load

// Dedicated Media Hubs regex (sites whose main purpose is media playback)
const DEDICATED_MEDIA_DOMAINS = /youtube|spotify|soundcloud|twitch|vimeo|netflix|hulu|disney|apple|deezer|pandora|bandcamp|audible/i;

function isDedicatedMediaSite(url) {
  if (!url) return false;
  return DEDICATED_MEDIA_DOMAINS.test(url);
}

// Hydrate in-memory cache immediately from storage on Service Worker startup
chrome.storage.local.get(['cachedMediaTabs'], (data) => {
  if (data.cachedMediaTabs && data.cachedMediaTabs.length > 0) {
    inMemoryCachedTabs = data.cachedMediaTabs;
    data.cachedMediaTabs.forEach((t) => {
      if (isDedicatedMediaSite(t.url)) {
        recentlyPlayedMap.set(t.tabId, t);
      }
    });
  }
});

// Detect App Category / Platform Name from Tab URL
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

// Send message to tab with timeout guard so background tabs never block extension response
function sendMessageWithTimeout(tabId, message, timeoutMs = 300) {
  return new Promise((resolve) => {
    let timer = setTimeout(() => resolve(null), timeoutMs);
    chrome.tabs.sendMessage(tabId, message).then((res) => {
      clearTimeout(timer);
      resolve(res);
    }).catch(() => {
      clearTimeout(timer);
      resolve(null);
    });
  });
}

// Query all open tabs concurrently in parallel
async function getAllMediaTabs() {
  const tabs = await chrome.tabs.query({});
  const currentTabIds = new Set(tabs.map((t) => t.id));
  const now = Date.now();
  
  // Clean up closed tabs from memory
  for (const tabId of recentlyPlayedMap.keys()) {
    if (!currentTabIds.has(tabId)) {
      recentlyPlayedMap.delete(tabId);
    }
  }

  const validTabs = tabs.filter(t => t.url && !t.url.startsWith('chrome://') && !t.url.startsWith('about:'));

  const tabPromises = validTabs.map(async (tab) => {
    const isDedicated = isDedicatedMediaSite(tab.url);
    const existingRecord = recentlyPlayedMap.get(tab.id);

    try {
      const response = await sendMessageWithTimeout(tab.id, { action: 'getMediaInfo' }, 300);
      const now = Date.now();

      if (response && response.hasMedia) {
        const mediaList = response.mediaList || [];
        let isPlaying = mediaList.some((m) => m.isPlaying) || tab.audible;
        const hasMediaSession = !!(response.trackMeta && response.trackMeta.title && response.trackMeta.title !== tab.title);

        // Respect optimistic user toggle lock (2200ms) so slow React DOM updates don't flicker UI state
        if (existingRecord && existingRecord.isPlayingLockUntil && now < existingRecord.isPlayingLockUntil) {
          isPlaying = existingRecord.isPlaying;
        }

        // General Web Apps (zip.com, Google, eBay, MaintainX, news, etc.):
        // MUST be actively playing OR have active MediaSession metadata!
        if (!isDedicated && !isPlaying && !hasMediaSession) {
          recentlyPlayedMap.delete(tab.id);
          return null;
        }

        const trackMeta = (response.trackMeta && response.trackMeta.title) ? response.trackMeta : (existingRecord?.trackMeta || {});

        const tabData = {
          tabId: tab.id,
          tabTitle: tab.title,
          tabFavIconUrl: tab.favIconUrl,
          url: tab.url,
          audible: tab.audible,
          isPlaying: isPlaying,
          isPlayingLockUntil: existingRecord?.isPlayingLockUntil || 0,
          isDedicated: isDedicated,
          appCategory: getAppCategory(tab.url),
          trackMeta: trackMeta,
          media: mediaList.length > 0 ? mediaList : [{ isPlaying: false, currentTime: 0, duration: 0, volume: 1, muted: false, playbackRate: 1 }],
          lastPlayedTimestamp: isPlaying ? Date.now() : (existingRecord?.lastPlayedTimestamp || 0)
        };

        recentlyPlayedMap.set(tab.id, tabData);
        return tabData;
      } else {
        // Tab had no active media response on this poll: preserve dedicated sites if recently active
        if (isDedicated && existingRecord && (now - (existingRecord.lastPlayedTimestamp || 0)) < 8000) {
          return existingRecord;
        } else {
          recentlyPlayedMap.delete(tab.id);
        }
      }
    } catch (e) {
      if (isDedicated && existingRecord && (now - (existingRecord.lastPlayedTimestamp || 0)) < 8000) {
        return existingRecord;
      } else {
        recentlyPlayedMap.delete(tab.id);
      }
    }
    return null;
  });

  const results = await Promise.all(tabPromises);
  const mediaTabs = results.filter(Boolean);

  // STABLE Deterministic Sort by Tab ID (Matches natural tab bar order, zero position jumping!)
  mediaTabs.sort((a, b) => a.tabId - b.tabId);

  // Update in-memory & persistent storage cache
  inMemoryCachedTabs = mediaTabs;
  chrome.storage.local.set({ cachedMediaTabs: mediaTabs });

  return mediaTabs;
}

// Proactively populate cache on startup & tab updates
getAllMediaTabs();

// Handle messaging from popup UI or content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'getAllMedia' || message.action === 'getAllMediaTabs') {
    // If we have cached tabs in memory, respond INSTANTLY (0ms response)
    if (inMemoryCachedTabs.length > 0) {
      sendResponse({ mediaTabs: inMemoryCachedTabs });
      getAllMediaTabs(); // Asynchronously refresh for next poll
    } else {
      // First run: query live and respond
      getAllMediaTabs().then((mediaTabs) => {
        sendResponse({ mediaTabs });
      });
      return true; // Async channel
    }
    return false;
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
          const timeStr = `${new Date().toLocaleTimeString()}.${String(Date.now() % 1000).padStart(3, '0')}`;
          console.log(`[GMC-BG @ ${timeStr}] controlMedia executed -> command: "${command}" | tabId: ${targetTabId} | newIsPlaying: ${rec?.isPlaying}`);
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
        chrome.tabs.sendMessage(message.targetTabId, { action: 'scrollToMedia', targetIndex: message.targetIndex || 0 }).catch(() => {});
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
