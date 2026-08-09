// Injected Main-World Page Script: Intercept W3C navigator.mediaSession Metadata & Action Handlers
(function () {
  if (window.__GMC_HOOKS_INSTALLED__) return;
  window.__GMC_HOOKS_INSTALLED__ = true;

  let activeMetadata = { title: '', artist: '', album: '', artwork: '', hasRealMediaSession: false };
  let activePosition = { duration: 0, position: 0, playbackRate: 1 };
  const actionHandlers = new Map(); // action -> function

  // Dual W3C postMessage + CustomEvent cross-sandbox communication (Firefox Xray & Test Suite safe)
  function postToContentScript(type, payload) {
    if (typeof window.postMessage === 'function') {
      try {
        window.postMessage({ source: 'GMC_MAIN_WORLD', type, payload }, '*');
      } catch (e) {}
    }
    try {
      const eventName = type === 'GMC_METADATA_UPDATE' ? 'gmc-metadata-update' : 'gmc-position-update';
      window.dispatchEvent(new CustomEvent(eventName, { detail: payload }));
    } catch (e) {}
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
          if (meta && meta.title) {
            let artSrc = '';
            if (meta.artwork && Array.isArray(meta.artwork) && meta.artwork.length > 0) {
              artSrc = meta.artwork[meta.artwork.length - 1].src || '';
            }
            activeMetadata = {
              title: meta.title || '',
              artist: meta.artist || '',
              album: meta.album || '',
              artwork: artSrc,
              hasRealMediaSession: true
            };
            postToContentScript('GMC_METADATA_UPDATE', activeMetadata);
          }
        },
        configurable: true,
        enumerable: true
      });
    } catch (e) {
      // Property might be non-configurable on some specific browser versions
    }

    // Capture initial metadata if already present
    if (originalMediaSession.metadata && originalMediaSession.metadata.title) {
      const meta = originalMediaSession.metadata;
      let artSrc = '';
      if (meta.artwork && Array.isArray(meta.artwork) && meta.artwork.length > 0) {
        artSrc = meta.artwork[meta.artwork.length - 1].src || '';
      }
      activeMetadata = {
        title: meta.title || '',
        artist: meta.artist || '',
        album: meta.album || '',
        artwork: artSrc,
        hasRealMediaSession: true
      };
    }

    // 2. Intercept setActionHandler registrations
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

    // 3. Intercept setPositionState calls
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

  function handleExecuteAction(action, details) {
    if (action && actionHandlers.has(action)) {
      try {
        actionHandlers.get(action)(details || {});
      } catch (err) {}
    }
  }

  // 4. Listen via postMessage (Firefox Xray safe)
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
