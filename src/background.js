// Background Service Worker for Global Browser Media Controller

const recentlyPlayedMap = new Map(); // tabId -> TabMediaState
let inMemoryCachedTabs = []; // Fast 0ms in-memory cache for instant popup load
let activeScanPromise = null;
let pendingRescan = false;

// Shared dedicated media hostnames (must stay aligned with content.js)
const DEDICATED_MEDIA_HOSTS = [
  'youtube.com',
  'youtu.be',
  'spotify.com',
  'soundcloud.com',
  'twitch.tv',
  'vimeo.com',
  'netflix.com',
  'hulu.com',
  'disneyplus.com',
  'music.apple.com',
  'tv.apple.com',
  'deezer.com',
  'pandora.com',
  'bandcamp.com',
  'audible.com',
  'tidal.com',
  'kick.com',
  'dailymotion.com',
  'mixcloud.com'
];

function isDedicatedMediaSite(url) {
  if (!url) return false;
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return DEDICATED_MEDIA_HOSTS.some((d) => hostname === d || hostname.endsWith('.' + d));
  } catch (e) {
    return false;
  }
}

// Hydrate in-memory cache immediately from storage on Service Worker startup
chrome.storage.local.get(['cachedMediaTabs'], (data) => {
  if (data && Array.isArray(data.cachedMediaTabs) && data.cachedMediaTabs.length > 0) {
    inMemoryCachedTabs = data.cachedMediaTabs;
    data.cachedMediaTabs.forEach((t) => {
      if (t && typeof t.tabId === 'number') {
        recentlyPlayedMap.set(t.tabId, t);
      }
    });
  }
});

// Detect App Category / Platform Name from Tab URL
function getAppCategory(url) {
  if (!url) return { key: 'other', name: 'Web Player', icon: '../icons/icon16.png' };

  if (url.startsWith('file://')) {
    return { key: 'local', name: 'Local Media', icon: '../icons/icon16.png' };
  }

  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.toLowerCase();
    const domain = hostname.replace(/^www\./, '');

    if (hostname === 'music.youtube.com') {
      return { key: 'ytmusic', name: 'YouTube Music', icon: '../icons/icon16.png' };
    }
    if (hostname === 'spotify.com' || hostname.endsWith('.spotify.com')) {
      return { key: 'spotify', name: 'Spotify Web Player', icon: '../icons/icon16.png' };
    }
    if (hostname === 'youtube.com' || hostname.endsWith('.youtube.com') || hostname === 'youtu.be') {
      return { key: 'youtube', name: 'YouTube', icon: '../icons/icon16.png' };
    }
    if (hostname === 'soundcloud.com' || hostname.endsWith('.soundcloud.com')) {
      return { key: 'soundcloud', name: 'SoundCloud', icon: '../icons/icon16.png' };
    }
    if (hostname === 'photos.google.com') {
      return { key: 'googlephotos', name: 'Google Photos', icon: '../icons/icon16.png' };
    }

    return { key: domain, name: domain, icon: `https://${domain}/favicon.ico` };
  } catch (e) {
    return { key: 'other', name: 'Web Player', icon: '../icons/icon16.png' };
  }
}

function withTimeout(promise, timeoutMs = 800) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);

    Promise.resolve(promise)
      .then((res) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(res);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(null);
        }
      });
  });
}

function sendMessageToTab(tabId, message, frameId, timeoutMs = 800) {
  const options = typeof frameId === 'number' ? { frameId } : undefined;
  const p = options
    ? chrome.tabs.sendMessage(tabId, message, options)
    : chrome.tabs.sendMessage(tabId, message);
  return withTimeout(p, timeoutMs);
}

// Track tabs where we already attempted on-demand injection so we don't spam
const onDemandInjectedTabs = new Set();

async function ensureContentScriptInjected(tabId, url) {
  if (onDemandInjectedTabs.has(tabId)) return false;
  if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) return false;
  if (!chrome.scripting || typeof chrome.scripting.executeScript !== 'function') return false;

  onDemandInjectedTabs.add(tabId);
  try {
    await withTimeout(
      chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        files: ['injected-hooks.js'],
        world: 'MAIN'
      }),
      1000
    );
  } catch (e) {}
  try {
    await withTimeout(
      chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        files: ['content.js']
      }),
      1000
    );
    return true;
  } catch (e) {
    return false;
  }
}

function pickBestFrame(execResults) {
  let best = null;
  let anyFrameHadApi = false;
  for (const entry of execResults) {
    const res = entry && entry.result;
    if (res !== null && res !== undefined) anyFrameHadApi = true;
    if (!res || !res.hasMedia) continue;
    const score = typeof res.frameScore === 'number' ? res.frameScore : 0;
    if (!best || score > best.score) {
      best = { frameId: entry.frameId, response: res, score };
    }
  }
  return { best, anyFrameHadApi };
}

// Query every frame in a tab via scripting.executeScript so empty iframes never mask real media frames
async function queryBestMediaFrame(tabId, url) {
  if (chrome.scripting && typeof chrome.scripting.executeScript === 'function') {
    const execResults = await withTimeout(
      chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: () => (typeof window.__GMC_GET_MEDIA_INFO__ === 'function' ? window.__GMC_GET_MEDIA_INFO__() : null)
      }),
      1500
    );

    if (Array.isArray(execResults) && execResults.length > 0) {
      let { best, anyFrameHadApi } = pickBestFrame(execResults);
      if (best) return best;

      // Tab was likely open before extension install/reload — inject on demand and re-query
      if (!anyFrameHadApi) {
        const injected = await ensureContentScriptInjected(tabId, url);
        if (injected) {
          const retryResults = await withTimeout(
            chrome.scripting.executeScript({
              target: { tabId, allFrames: true },
              func: () => (typeof window.__GMC_GET_MEDIA_INFO__ === 'function' ? window.__GMC_GET_MEDIA_INFO__() : null)
            }),
            1500
          );
          if (Array.isArray(retryResults) && retryResults.length > 0) {
            const retried = pickBestFrame(retryResults);
            if (retried.best) return retried.best;
            if (retried.anyFrameHadApi) {
              return { frameId: 0, response: { hasMedia: false }, score: 0 };
            }
          }
        }
        return null;
      }

      // At least one frame ran content.js and none reported media
      return { frameId: 0, response: { hasMedia: false }, score: 0 };
    }
  }

  // Fallback for environments where scripting.executeScript is unavailable
  const fallback = await sendMessageToTab(tabId, { action: 'getMediaInfo' }, undefined, 1000);
  if (fallback && fallback.hasMedia) {
    return { frameId: 0, response: fallback, score: fallback.frameScore || 100 };
  }
  return null;
}

function isRestrictedUrl(url) {
  if (!url) return true;
  return (
    url.startsWith('chrome://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('moz-extension://') ||
    url.startsWith('devtools://') ||
    url.startsWith('view-source:')
  );
}

function isGenericTitle(t) {
  if (!t) return true;
  const lower = t.toLowerCase().trim();
  return ['youtube', 'spotify', 'youtube music', 'soundcloud', 'web player', 'unknown media', 'audio', 'video', 'media player'].includes(lower);
}

// Single-flight deduplicated scan of all open tabs
function getAllMediaTabs() {
  if (activeScanPromise) {
    pendingRescan = true;
    return activeScanPromise;
  }

  activeScanPromise = performMediaTabScan()
    .finally(() => {
      activeScanPromise = null;
      if (pendingRescan) {
        pendingRescan = false;
        getAllMediaTabs();
      }
    });

  return activeScanPromise;
}

async function performMediaTabScan() {
  const tabs = await chrome.tabs.query({});
  const currentTabIds = new Set(tabs.map((t) => t.id));
  const now = Date.now();

  // Clean up closed tabs from memory
  for (const tabId of recentlyPlayedMap.keys()) {
    if (!currentTabIds.has(tabId)) {
      recentlyPlayedMap.delete(tabId);
    }
  }

  const validTabs = tabs.filter((t) => t.url && !isRestrictedUrl(t.url));

  const tabPromises = validTabs.map(async (tab) => {
    const isDedicated = isDedicatedMediaSite(tab.url);
    const existingRecord = recentlyPlayedMap.get(tab.id);

    try {
      const best = await queryBestMediaFrame(tab.id, tab.url);
      const response = best ? best.response : null;
      const frameId = best && typeof best.frameId === 'number' ? best.frameId : (existingRecord ? existingRecord.frameId : 0);
      const checkTime = Date.now();

      if (response && response.hasMedia) {
        const mediaList = response.mediaList || [];
        let isPlaying = mediaList.some((m) => m.isPlaying) || !!tab.audible;
        const hasRealMediaSession = !!response.hasRealMediaSession;

        // Short optimistic toggle lock (1200ms); release immediately once tab reports desired state
        let lockUntil = existingRecord?.isPlayingLockUntil || 0;
        if (existingRecord && lockUntil && checkTime < lockUntil) {
          if (isPlaying === existingRecord.isPlaying) {
            lockUntil = 0;
          } else {
            isPlaying = existingRecord.isPlaying;
          }
        } else {
          lockUntil = 0;
        }

        // General web apps: require active playback or real MediaSession
        if (!isDedicated && !isPlaying && !hasRealMediaSession) {
          recentlyPlayedMap.delete(tab.id);
          return null;
        }

        let trackMeta = response.trackMeta || {};
        if (
          isGenericTitle(trackMeta.title) &&
          existingRecord &&
          existingRecord.url === tab.url &&
          existingRecord.trackMeta &&
          !isGenericTitle(existingRecord.trackMeta.title)
        ) {
          trackMeta = existingRecord.trackMeta;
        }

        const primaryMedia = mediaList.length > 0
          ? mediaList[0]
          : { index: 0, isPlaying, currentTime: 0, duration: 0, volume: 1, muted: false, playbackRate: 1 };

        const tabData = {
          tabId: tab.id,
          frameId,
          tabTitle: tab.title,
          tabFavIconUrl: tab.favIconUrl,
          url: tab.url,
          audible: !!tab.audible,
          isPlaying,
          isPlayingLockUntil: lockUntil,
          isDedicated,
          appCategory: getAppCategory(tab.url),
          trackMeta,
          media: [primaryMedia],
          lastSeenTimestamp: checkTime,
          lastPlayedTimestamp: isPlaying ? checkTime : (existingRecord?.lastPlayedTimestamp || 0)
        };

        recentlyPlayedMap.set(tab.id, tabData);
        return tabData;
      }

      // Ground truth fallback: if the browser itself says the tab is audible, always surface it
      if (tab.audible) {
        const audibleFallback = {
          tabId: tab.id,
          frameId: existingRecord ? existingRecord.frameId : 0,
          tabTitle: tab.title,
          tabFavIconUrl: tab.favIconUrl,
          url: tab.url,
          audible: true,
          isPlaying: true,
          isPlayingLockUntil: 0,
          isDedicated,
          appCategory: getAppCategory(tab.url),
          trackMeta: (existingRecord && existingRecord.url === tab.url && existingRecord.trackMeta)
            ? existingRecord.trackMeta
            : { title: tab.title || 'Playing Audio', artist: '', artwork: '' },
          media: (existingRecord && existingRecord.media && existingRecord.media.length > 0)
            ? [{ ...existingRecord.media[0], isPlaying: true }]
            : [{ index: 0, isPlaying: true, currentTime: 0, duration: 0, volume: 1, muted: false, playbackRate: 1 }],
          lastSeenTimestamp: checkTime,
          lastPlayedTimestamp: checkTime
        };
        recentlyPlayedMap.set(tab.id, audibleFallback);
        return audibleFallback;
      }

      // Preserve tab only briefly if the frame query timed out (null) rather than explicitly reporting no media
      if (!response && existingRecord && (isDedicated || existingRecord.isPlaying) && (checkTime - (existingRecord.lastSeenTimestamp || 0)) < 4000) {
        return existingRecord;
      }

      recentlyPlayedMap.delete(tab.id);
      return null;
    } catch (e) {
      if (existingRecord && (isDedicated || existingRecord.isPlaying) && (now - (existingRecord.lastSeenTimestamp || 0)) < 4000) {
        return existingRecord;
      }
      recentlyPlayedMap.delete(tab.id);
      return null;
    }
  });

  const results = await Promise.all(tabPromises);
  const mediaTabs = results.filter(Boolean);

  // Stable deterministic sort by tab ID (zero position jumping)
  mediaTabs.sort((a, b) => a.tabId - b.tabId);

  inMemoryCachedTabs = mediaTabs;
  chrome.storage.local.set({ cachedMediaTabs: mediaTabs });

  return mediaTabs;
}

// Proactively populate cache on startup
getAllMediaTabs();

// Handle messaging from popup UI or content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.action) return false;

  if (message.action === 'getAllMedia' || message.action === 'getAllMediaTabs') {
    if (inMemoryCachedTabs.length > 0 && !message.forceRefresh) {
      sendResponse({ mediaTabs: inMemoryCachedTabs });
      getAllMediaTabs();
      return false;
    }
    getAllMediaTabs().then((mediaTabs) => {
      sendResponse({ mediaTabs });
    });
    return true;
  }

  if (message.action === 'controlMedia') {
    const { targetTabId, command, value, desiredIsPlaying, targetIndex } = message;
    if (!targetTabId) {
      sendResponse({ success: false, error: 'Missing targetTabId' });
      return false;
    }

    const rec = recentlyPlayedMap.get(targetTabId);
    const frameId = (typeof message.frameId === 'number')
      ? message.frameId
      : (rec && typeof rec.frameId === 'number' ? rec.frameId : undefined);
    const cmdValue = (command === 'togglePlay' && typeof desiredIsPlaying === 'boolean') ? { desiredIsPlaying } : value;

    const payload = {
      action: 'executeMediaCommand',
      command,
      value: cmdValue,
      targetIndex: typeof targetIndex === 'number' ? targetIndex : 0,
      targeted: typeof frameId === 'number'
    };

    sendMessageToTab(targetTabId, payload, frameId, 1200)
      .then(async (res) => {
        // If targeted frame failed (e.g., iframe navigated/reloaded), fall back to broadcasting to the tab
        if (!res && typeof frameId === 'number') {
          res = await sendMessageToTab(targetTabId, { ...payload, targeted: false }, undefined, 1200);
        }

        if (rec && command === 'togglePlay') {
          const nextState = (res && typeof res.isPlaying === 'boolean')
            ? res.isPlaying
            : (typeof desiredIsPlaying === 'boolean' ? desiredIsPlaying : !rec.isPlaying);
          rec.isPlaying = nextState;
          if (rec.media && rec.media[0]) rec.media[0].isPlaying = nextState;
          rec.isPlayingLockUntil = Date.now() + 1200;
          rec.lastPlayedTimestamp = Date.now();
        }

        sendResponse(res || { success: false, error: 'No response from media frame' });
      })
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === 'focusTab') {
    if (message.targetTabId) {
      const rec = recentlyPlayedMap.get(message.targetTabId);
      const frameId = rec && typeof rec.frameId === 'number' ? rec.frameId : undefined;
      chrome.tabs.update(message.targetTabId, { active: true }).then((tab) => {
        if (tab && tab.windowId) {
          chrome.windows.update(tab.windowId, { focused: true });
        }
        sendMessageToTab(
          message.targetTabId,
          { action: 'scrollToMedia', targetIndex: message.targetIndex || 0 },
          frameId,
          800
        );
        sendResponse({ success: true });
      }).catch((err) => {
        sendResponse({ success: false, error: err.message });
      });
      return true;
    }
  }

  if (message.action === 'mediaStatusChanged') {
    getAllMediaTabs();
    sendResponse({ success: true });
    return false;
  }

  if (message.action === 'closeTab') {
    if (message.targetTabId) {
      recentlyPlayedMap.delete(message.targetTabId);
      inMemoryCachedTabs = inMemoryCachedTabs.filter((t) => t.tabId !== message.targetTabId);
      chrome.tabs.remove(message.targetTabId).then(() => {
        sendResponse({ success: true });
      }).catch((err) => {
        sendResponse({ success: false, error: err.message });
      });
      return true;
    }
  }

  return false;
});

async function injectHooksScript(tabId) {
  try {
    if (chrome.scripting && typeof chrome.scripting.executeScript === 'function') {
      await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        files: ['injected-hooks.js'],
        world: 'MAIN'
      });
    }
  } catch (e) {}
}

if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.onUpdated) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'loading') {
      onDemandInjectedTabs.delete(tabId);
    }
    if (changeInfo.status === 'loading' || changeInfo.status === 'complete') {
      if (tab && tab.url && (tab.url.startsWith('http://') || tab.url.startsWith('https://'))) {
        injectHooksScript(tabId);
      }
    }
    if (changeInfo.audible !== undefined || changeInfo.title !== undefined || changeInfo.status === 'complete') {
      if (tab && tab.url && !isRestrictedUrl(tab.url)) {
        getAllMediaTabs();
      }
    }
  });
}

if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.onActivated) {
  chrome.tabs.onActivated.addListener(() => {
    getAllMediaTabs();
  });
}

if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    recentlyPlayedMap.delete(tabId);
    onDemandInjectedTabs.delete(tabId);
    inMemoryCachedTabs = inMemoryCachedTabs.filter((t) => t.tabId !== tabId);
  });
}

// Handle Keyboard Command Shortcuts
if (typeof chrome !== 'undefined' && chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(async (command) => {
    const mediaTabs = await getAllMediaTabs();
    if (mediaTabs.length === 0) return;

    const activePlayingTab = mediaTabs.find((t) => t.isPlaying) || mediaTabs[0];
    if (!activePlayingTab) return;

    const frameId = typeof activePlayingTab.frameId === 'number' ? activePlayingTab.frameId : undefined;
    if (command === 'toggle-play-pause') {
      sendMessageToTab(activePlayingTab.tabId, { action: 'executeMediaCommand', command: 'togglePlay', targeted: typeof frameId === 'number' }, frameId, 1000);
    } else if (command === 'speed-up') {
      sendMessageToTab(activePlayingTab.tabId, { action: 'executeMediaCommand', command: 'adjustSpeed', value: 0.25, targeted: typeof frameId === 'number' }, frameId, 1000);
    } else if (command === 'speed-down') {
      sendMessageToTab(activePlayingTab.tabId, { action: 'executeMediaCommand', command: 'adjustSpeed', value: -0.25, targeted: typeof frameId === 'number' }, frameId, 1000);
    }
  });
}
