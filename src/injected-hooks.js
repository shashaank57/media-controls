// Injected Main-World Page Script: Intercept W3C navigator.mediaSession Metadata & Action Handlers
(function () {
  if (window.__GMC_HOOKS_INSTALLED__) return;
  window.__GMC_HOOKS_INSTALLED__ = true;

  let activeMetadata = { title: '', artist: '', album: '', artwork: '' };
  const actionHandlers = new Map(); // action -> function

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
          if (meta) {
            let artSrc = '';
            if (meta.artwork && Array.isArray(meta.artwork) && meta.artwork.length > 0) {
              artSrc = meta.artwork[meta.artwork.length - 1].src || '';
            }
            activeMetadata = {
              title: meta.title || '',
              artist: meta.artist || '',
              album: meta.album || '',
              artwork: artSrc
            };
            window.dispatchEvent(new CustomEvent('gmc-metadata-update', { detail: activeMetadata }));
          }
        },
        configurable: true,
        enumerable: true
      });
    } catch (e) {
      // Property might be non-configurable on some specific browser versions
    }

    // Capture initial metadata if already present
    if (originalMediaSession.metadata) {
      const meta = originalMediaSession.metadata;
      let artSrc = '';
      if (meta.artwork && Array.isArray(meta.artwork) && meta.artwork.length > 0) {
        artSrc = meta.artwork[meta.artwork.length - 1].src || '';
      }
      activeMetadata = {
        title: meta.title || '',
        artist: meta.artist || '',
        album: meta.album || '',
        artwork: artSrc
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
    let activePosition = { duration: 0, position: 0, playbackRate: 1 };
    const origSetPositionState = originalMediaSession.setPositionState;
    if (typeof origSetPositionState === 'function') {
      originalMediaSession.setPositionState = function (state) {
        if (state) {
          activePosition = {
            duration: state.duration || 0,
            position: state.position || 0,
            playbackRate: state.playbackRate || 1
          };
          window.dispatchEvent(new CustomEvent('gmc-position-update', { detail: activePosition }));
        }
        return origSetPositionState.apply(this, arguments);
      };
    }
  }

  // 3. Listen for command execution requests from content.js
  window.addEventListener('gmc-execute-action', (e) => {
    const action = e.detail ? e.detail.action : null;
    const details = e.detail ? e.detail.details : {};
    if (action && actionHandlers.has(action)) {
      try {
        actionHandlers.get(action)(details);
      } catch (err) {
        console.warn('[GMC-HOOKS] Action handler error:', action, err);
      }
    }
  });

  // Notify content script of initial metadata status
  window.dispatchEvent(new CustomEvent('gmc-metadata-update', { detail: activeMetadata }));
})();
