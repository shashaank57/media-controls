// Content Script for Global Browser Media Controller
(function () {
  let audioCtxMap = new WeakMap();

  // Find all video and audio elements on page
  function getMediaElements() {
    const mediaNodes = Array.from(document.querySelectorAll('video, audio'));
    
    // Also scan shadow DOM if present
    document.querySelectorAll('*').forEach((el) => {
      if (el.shadowRoot) {
        mediaNodes.push(...Array.from(el.shadowRoot.querySelectorAll('video, audio')));
      }
    });

    return mediaNodes.filter((m) => m.readyState >= 1 || m.src || m.currentSrc || m.duration > 0);
  }

  // Setup Web Audio API Gain Node for Volume Boosting (up to 400%)
  function getOrCreateAudioBoost(media) {
    if (audioCtxMap.has(media)) {
      return audioCtxMap.get(media);
    }

    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return null;

      const ctx = new AudioContext();
      const source = ctx.createMediaElementSource(media);
      const gainNode = ctx.createGain();

      source.connect(gainNode);
      gainNode.connect(ctx.destination);

      const boostObj = { ctx, source, gainNode, boostLevel: 1.0 };
      audioCtxMap.set(media, boostObj);
      return boostObj;
    } catch (e) {
      // AudioContext already attached or CORS restrictions
      return null;
    }
  }

  // Show On-Screen HUD feedback toast (e.g., "Speed: 1.50x", "Volume: 150%")
  let hudTimer = null;
  function showHUD(text, icon = '🎵') {
    let hud = document.getElementById('gmc-hud-toast');
    if (!hud) {
      hud = document.createElement('div');
      hud.id = 'gmc-hud-toast';
      document.body.appendChild(hud);
    }

    hud.textContent = `${icon} ${text}`;
    hud.classList.add('gmc-show');

    if (hudTimer) clearTimeout(hudTimer);
    hudTimer = setTimeout(() => {
      hud.classList.remove('gmc-show');
    }, 1500);
  }

  // Handle incoming command execution
  function executeCommand(command, value, targetIndex = 0) {
    const elements = getMediaElements();
    if (elements.length === 0) return { success: false, reason: 'No media elements found' };

    const media = elements[targetIndex] || elements[0];

    switch (command) {
      case 'togglePlay':
        if (media.paused) {
          media.play();
          showHUD('Playing', '▶️');
        } else {
          media.pause();
          showHUD('Paused', '⏸️');
        }
        break;

      case 'play':
        media.play();
        showHUD('Playing', '▶️');
        break;

      case 'pause':
        media.pause();
        showHUD('Paused', '⏸️');
        break;

      case 'setSpeed':
        const newSpeed = Math.max(0.1, Math.min(16.0, parseFloat(value) || 1.0));
        media.playbackRate = newSpeed;
        showHUD(`Speed: ${newSpeed.toFixed(2)}x`, '⚡');
        break;

      case 'adjustSpeed':
        const currentSpeed = media.playbackRate || 1.0;
        const speedDelta = parseFloat(value) || 0.25;
        const adjustedSpeed = Math.max(0.1, Math.min(16.0, currentSpeed + speedDelta));
        media.playbackRate = adjustedSpeed;
        showHUD(`Speed: ${adjustedSpeed.toFixed(2)}x`, '⚡');
        break;

      case 'setVolume':
        const vol = Math.max(0, Math.min(1, parseFloat(value)));
        media.volume = vol;
        media.muted = vol === 0;
        showHUD(`Volume: ${Math.round(vol * 100)}%`, vol === 0 ? '🔇' : '🔊');
        break;

      case 'setAudioBoost':
        const boostVal = Math.max(1.0, Math.min(4.0, parseFloat(value) || 1.0));
        const boostObj = getOrCreateAudioBoost(media);
        if (boostObj) {
          boostObj.gainNode.gain.value = boostVal;
          boostObj.boostLevel = boostVal;
          showHUD(`Audio Boost: ${Math.round(boostVal * 100)}%`, '🚀');
        } else {
          showHUD('Boost unavailable on this media', '⚠️');
        }
        break;

      case 'toggleMute':
        media.muted = !media.muted;
        showHUD(media.muted ? 'Muted' : 'Unmuted', media.muted ? '🔇' : '🔊');
        break;

      case 'seek':
        if (media.duration) {
          media.currentTime = Math.max(0, Math.min(media.duration, parseFloat(value)));
        }
        break;

      case 'togglePiP':
        if (document.pictureInPictureElement === media) {
          document.exitPictureInPicture().catch(() => {});
          showHUD('Picture-in-Picture Closed', '🖼️');
        } else if (document.pictureInPictureEnabled && media.requestPictureInPicture) {
          media.requestPictureInPicture().catch(() => {});
          showHUD('Picture-in-Picture Active', '🖼️');
        }
        break;
    }

    return { success: true };
  }

  // Respond to background messages
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'getMediaInfo') {
      const elements = getMediaElements();
      const hasMedia = elements.length > 0;

      const mediaList = elements.map((m, index) => {
        const boostObj = audioCtxMap.get(m);
        return {
          index,
          type: m.tagName.toLowerCase(),
          src: m.currentSrc || m.src || '',
          isPlaying: !m.paused && !m.ended && m.readyState > 2,
          currentTime: m.currentTime || 0,
          duration: m.duration || 0,
          volume: m.volume,
          muted: m.muted,
          playbackRate: m.playbackRate || 1.0,
          boostLevel: boostObj ? boostObj.boostLevel : 1.0,
          isPiP: document.pictureInPictureElement === m
        };
      });

      sendResponse({ hasMedia, mediaList });
      return true;
    }

    if (msg.action === 'executeMediaCommand') {
      const result = executeCommand(msg.command, msg.value, msg.targetIndex || 0);
      sendResponse(result);
      return true;
    }
  });
})();
