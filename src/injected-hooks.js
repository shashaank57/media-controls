// Injected Main-World Page Script: Intercept W3C navigator.mediaSession Metadata & Action Handlers
(function () {
  if (window.__GMC_HOOKS_INSTALLED__) return;
  window.__GMC_HOOKS_INSTALLED__ = true;

  let activeMetadata = { title: '', artist: '', album: '', artwork: '', hasRealMediaSession: false };
  let activePosition = { duration: 0, position: 0, playbackRate: 1 };
  let activePlaybackState = '';
  const actionHandlers = new Map(); // action -> function

  // Prefer postMessage (Firefox Xray safe). Only fall back to CustomEvent if postMessage is unavailable.
  function postToContentScript(type, payload) {
    if (typeof window.postMessage === 'function') {
      try {
        window.postMessage({ source: 'GMC_MAIN_WORLD', type, payload }, '*');
        return;
      } catch (e) {}
    }
    try {
      let eventName = 'gmc-metadata-update';
      if (type === 'GMC_POSITION_UPDATE') eventName = 'gmc-position-update';
      else if (type === 'GMC_PLAYBACK_STATE_UPDATE') eventName = 'gmc-playback-state-update';
      window.dispatchEvent(new CustomEvent(eventName, { detail: payload }));
    } catch (e) {}
  }

  function extractMetadataPayload(meta) {
    if (!meta || !meta.title) {
      return { title: '', artist: '', album: '', artwork: '', hasRealMediaSession: false };
    }
    let artSrc = '';
    if (meta.artwork && Array.isArray(meta.artwork) && meta.artwork.length > 0) {
      const lastArt = meta.artwork[meta.artwork.length - 1];
      artSrc = (lastArt && lastArt.src) ? lastArt.src : '';
    }
    return {
      title: meta.title || '',
      artist: meta.artist || '',
      album: meta.album || '',
      artwork: artSrc,
      hasRealMediaSession: true
    };
  }

  if (typeof navigator !== 'undefined' && navigator.mediaSession) {
    const originalMediaSession = navigator.mediaSession;

    // 1. Intercept metadata property updates
    let currentMetadata = originalMediaSession.metadata || null;
    try {
      Object.defineProperty(originalMediaSession, 'metadata', {
        get() {
          return currentMetadata;
        },
        set(meta) {
          currentMetadata = meta;
          activeMetadata = extractMetadataPayload(meta);
          postToContentScript('GMC_METADATA_UPDATE', activeMetadata);
        },
        configurable: true,
        enumerable: true
      });
    } catch (e) {
      // Property might be non-configurable on some specific browser versions
    }

    // Capture initial metadata if already present
    if (originalMediaSession.metadata && originalMediaSession.metadata.title) {
      activeMetadata = extractMetadataPayload(originalMediaSession.metadata);
    }

    // 2. Intercept playbackState property updates
    let currentPlaybackState = originalMediaSession.playbackState || 'none';
    activePlaybackState = currentPlaybackState;
    try {
      Object.defineProperty(originalMediaSession, 'playbackState', {
        get() {
          return currentPlaybackState;
        },
        set(state) {
          currentPlaybackState = state;
          activePlaybackState = state || 'none';
          postToContentScript('GMC_PLAYBACK_STATE_UPDATE', {
            playbackState: activePlaybackState,
            actions: Array.from(actionHandlers.keys())
          });
        },
        configurable: true,
        enumerable: true
      });
    } catch (e) {
      // Property might be non-configurable
    }

    // 3. Intercept setActionHandler registrations
    const origSetActionHandler = originalMediaSession.setActionHandler;
    if (typeof origSetActionHandler === 'function') {
      originalMediaSession.setActionHandler = function (action, handler) {
        if (typeof handler === 'function') {
          actionHandlers.set(action, handler);
        } else {
          actionHandlers.delete(action);
        }
        return origSetActionHandler.apply(this, arguments);
      };
    }

    // 4. Intercept setPositionState calls
    const origSetPositionState = originalMediaSession.setPositionState;
    if (typeof origSetPositionState === 'function') {
      originalMediaSession.setPositionState = function (state) {
        if (state) {
          activePosition = {
            duration: state.duration || 0,
            position: state.position || 0,
            playbackRate: state.playbackRate || 1
          };
          postToContentScript('GMC_POSITION_UPDATE', activePosition);
        }
        return origSetPositionState.apply(this, arguments);
      };
    }
  }

  // Deduplicate execution in case both channels ever fire for the same command
  let lastActionKey = '';
  let lastActionTime = 0;

  function handleExecuteAction(action, details) {
    if (!action) return;
    const now = Date.now();
    const key = `${action}:${details && details.seekTime !== undefined ? details.seekTime : ''}`;
    if (key === lastActionKey && (now - lastActionTime) < 80) {
      return;
    }
    lastActionKey = key;
    lastActionTime = now;

    if (actionHandlers.has(action)) {
      try {
        actionHandlers.get(action)(details || {});
      } catch (err) {}
    }
  }

  // 5. Listen via postMessage (Firefox Xray safe)
  window.addEventListener('message', (e) => {
    try {
      if (e.data && e.data.source === 'GMC_CONTENT_SCRIPT' && e.data.type === 'GMC_EXECUTE_ACTION') {
        handleExecuteAction(e.data.action, e.data.details || {});
      }
    } catch (err) {}
  });

  // Listen via CustomEvent with Xray Vision try/catch guard (Test Runner & legacy fallback safe)
  window.addEventListener('gmc-execute-action', (e) => {
    try {
      let detailObj = null;
      try {
        detailObj = (e && e.wrappedJSObject && e.wrappedJSObject.detail) ? e.wrappedJSObject.detail : (e ? e.detail : null);
      } catch (xrayErr) {
        try {
          if (e && e.wrappedJSObject) detailObj = e.wrappedJSObject.detail;
        } catch (innerErr) {}
      }
      if (detailObj) {
        handleExecuteAction(detailObj.action, detailObj.details || {});
      }
    } catch (err) {}
  });

  // Notify content script of initial metadata status
  postToContentScript('GMC_METADATA_UPDATE', activeMetadata);
})();
