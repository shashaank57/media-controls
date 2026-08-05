// Content Script for Global Browser Media Controller
(function () {
  let audioCtxMap = new WeakMap();
  let cachedMetadata = { title: '', artist: '', artwork: '' };

  // Helper to identify and ignore Captchas, tracking pixels, hover preview clips, voice search & UI sound effects
  function isCaptchaOrTrackingMedia(el) {
    if (!el) return true;

    const src = (el.currentSrc || el.src || '').toLowerCase();
    const className = (el.className || '').toString().toLowerCase();
    const id = (el.id || '').toLowerCase();

    // 1. Check URL patterns (reCAPTCHA, hCaptcha, Google Captcha, analytics, doubleclick, voice/tts clips)
    if (src.includes('recaptcha') || src.includes('hcaptcha') || src.includes('captcha') || src.includes('doubleclick') || src.includes('analytics') || src.includes('google.com/speech') || src.includes('tts')) {
      return true;
    }

    // 2. Check DOM Class & ID patterns
    if (className.includes('recaptcha') || className.includes('captcha') || className.includes('rc-audio') || id.includes('recaptcha') || id.includes('captcha') || className.includes('ad-slot') || className.includes('banner-ad') || id.includes('voice') || className.includes('voice-search')) {
      return true;
    }

    // 3. Ignore YouTube / Reddit / Twitter / eBay inline thumbnail hover preview clips
    if (className.includes('inline-preview') || className.includes('inline-player') || className.includes('preview-video') || id.includes('inline-preview')) {
      return true;
    }

    // 4. Check ancestor elements for captcha, voice search, or hover preview containers
    let parent = el.parentElement;
    let depth = 0;
    while (parent && depth < 6) {
      const pClass = (parent.className || '').toString().toLowerCase();
      const pId = (parent.id || '').toLowerCase();
      const pTag = (parent.tagName || '').toLowerCase();

      if (pClass.includes('recaptcha') || pClass.includes('g-recaptcha') || pClass.includes('captcha') || pId.includes('recaptcha') || pId.includes('captcha')) {
        return true;
      }
      if (pClass.includes('inline-preview') || pClass.includes('inline-unreelt') || pTag.includes('ytd-inline-preview-renderer') || pId.includes('inline-preview-player')) {
        return true;
      }
      if (pClass.includes('searchbyvoice') || pId.includes('spch') || pClass.includes('spch')) {
        return true;
      }
      parent = parent.parentElement;
      depth++;
    }

    // 5. Ignore short audio clips & UI sound effects (<= 5.0 seconds duration without MediaSession metadata)
    const hasMediaSession = !!(navigator.mediaSession && navigator.mediaSession.metadata && navigator.mediaSession.metadata.title);
    if (el.duration > 0 && el.duration <= 5.0 && !hasMediaSession) {
      return true;
    }

    return false;
  }

  // Extract real-time track metadata (MediaSession API + DOM selectors)
  function getTrackMetadata() {
    let title = document.title || '';
    let artist = '';
    let artwork = '';

    // Check MediaSession API metadata first
    if (navigator.mediaSession && navigator.mediaSession.metadata) {
      const meta = navigator.mediaSession.metadata;
      if (meta.title) title = meta.title;
      if (meta.artist) artist = meta.artist;
      if (meta.artwork && meta.artwork.length > 0) {
        artwork = meta.artwork[meta.artwork.length - 1].src;
      }
    }

    const host = window.location.hostname;

    // Spotify Web Player
    if (host.includes('spotify.com')) {
      const titleEl = document.querySelector('[data-testid="context-item-link"], [data-testid="now-playing-widget"] a');
      const artistEl = document.querySelector('[data-testid="context-item-info-artist"], [data-testid="now-playing-widget"] span');
      const artEl = document.querySelector('[data-testid="cover-art-image"]');
      if (titleEl && titleEl.textContent) title = titleEl.textContent.trim();
      if (artistEl && artistEl.textContent) artist = artistEl.textContent.trim();
      if (artEl && artEl.src) artwork = artEl.src;
    } 
    // YouTube Music
    else if (host.includes('music.youtube.com')) {
      const titleEl = document.querySelector('ytmusic-player-bar .title, .ytmusic-player-bar.title');
      const artistEl = document.querySelector('ytmusic-player-bar .byline, .ytmusic-player-bar.byline');
      const artEl = document.querySelector('ytmusic-player-bar .image, img.ytmusic-player-bar');
      if (titleEl && titleEl.textContent) title = titleEl.textContent.trim();
      if (artistEl && artistEl.textContent) artist = artistEl.textContent.trim();
      if (artEl && artEl.src) artwork = artEl.src;
    }
    // YouTube
    else if (host.includes('youtube.com')) {
      const titleEl = document.querySelector('h1.ytd-watch-metadata yt-formatted-string, h1.title');
      if (titleEl && titleEl.textContent) title = titleEl.textContent.trim();
    }
    // SoundCloud (Precise Bottom Player Bar Primary Extraction)
    else if (host.includes('soundcloud.com')) {
      const scBar = document.querySelector('.playControls');
      if (scBar) {
        const titleEl = scBar.querySelector('.playbackSoundBadge__titleLink');
        const artistEl = scBar.querySelector('.playbackSoundBadge__lightLink');
        const artEl = scBar.querySelector('.playbackSoundBadge__avatar span.sc-artwork, .playbackSoundBadge__avatar img');

        if (titleEl) {
          const t = titleEl.getAttribute('title') || (titleEl.querySelector('span[aria-hidden="true"]')?.textContent) || titleEl.textContent;
          if (t) title = t.trim();
        }
        if (artistEl) {
          const a = artistEl.getAttribute('title') || artistEl.textContent;
          if (a) artist = a.trim();
        }
        if (artEl) {
          let rawArt = artEl.src || '';
          if (!rawArt) {
            const bgStyle = artEl.style.backgroundImage || window.getComputedStyle(artEl).backgroundImage;
            const match = bgStyle ? bgStyle.match(/url\(['"]?(.*?)['"]?\)/) : null;
            if (match && match[1]) rawArt = match[1];
          }
          if (rawArt) {
            artwork = rawArt.replace(/-t\d+x\d+\./, '-t500x500.');
          }
        }
      }

      // Fallback to Page Hero Section if bottom bar is unpopulated
      if (!title || title === document.title) {
        const heroTitleEl = document.querySelector('.soundTitle__titleHeroContainer h1 span, .fullHero__title .soundTitle__title span');
        const heroArtistEl = document.querySelector('.soundTitle__usernameHero a, .fullHero__title .soundTitle__username a');
        const heroArtEl = document.querySelector('.fullHero__artwork span.sc-artwork, .listenArtworkWrapper span.sc-artwork');

        if (heroTitleEl && heroTitleEl.textContent) title = heroTitleEl.textContent.trim();
        if (heroArtistEl && heroArtistEl.textContent) artist = heroArtistEl.textContent.trim();
        if (heroArtEl && !artwork) {
          const bgStyle = heroArtEl.style.backgroundImage || window.getComputedStyle(heroArtEl).backgroundImage;
          const match = bgStyle ? bgStyle.match(/url\(['"]?(.*?)['"]?\)/) : null;
          if (match && match[1]) {
            artwork = match[1].replace(/-t\d+x\d+\./, '-t500x500.');
          }
        }
      }
    }

    // Clean up title (strip site suffixes)
    title = title.replace(/\s*-\s*YouTube Music$/i, '').replace(/\s*-\s*YouTube$/i, '').replace(/\s*-\s*Spotify$/i, '').replace(/^Stream\s+/i, '');

    // Reset artwork and metadata cache when track title changes
    if (title && title !== cachedMetadata.title && title !== 'YouTube' && title !== 'Spotify' && title !== 'YouTube Music' && title !== 'SoundCloud') {
      cachedMetadata.title = title;
      cachedMetadata.artist = artist || '';
      cachedMetadata.artwork = artwork || '';
    } else {
      if (artist) cachedMetadata.artist = artist;
      if (artwork) cachedMetadata.artwork = artwork;
    }

    return {
      title: title || cachedMetadata.title || document.title,
      artist: artist || cachedMetadata.artist || '',
      artwork: artwork || cachedMetadata.artwork || ''
    };
  }

  // Find all real video and audio elements (Strict filtering for general web apps like Google, eBay, MaintainX)
  function getMediaElements() {
    const mediaNodes = Array.from(document.querySelectorAll('video, audio'));
    
    // Also scan shadow DOM if present
    document.querySelectorAll('*').forEach((el) => {
      if (el.shadowRoot) {
        mediaNodes.push(...Array.from(el.shadowRoot.querySelectorAll('video, audio')));
      }
    });

    const host = window.location.hostname;
    const isMediaSite = /youtube|spotify|soundcloud|twitch|vimeo|netflix|hulu|disney|apple|deezer|pandora|bandcamp|drive\.google|photos\.google/i.test(host);
    const hasSCPlayerBar = host.includes('soundcloud.com') && !!document.querySelector('.playControls, .playbackSoundBadge');

    return mediaNodes.filter((m) => {
      if (isCaptchaOrTrackingMedia(m)) return false;

      const isPlaying = !m.paused && !m.ended;
      const isMediaSessionActive = !!(navigator.mediaSession && navigator.mediaSession.metadata && navigator.mediaSession.metadata.title);

      // Dedicated media platforms (YouTube, Spotify, SoundCloud, Twitch, Netflix, etc.)
      if (isMediaSite || hasSCPlayerBar) {
        return !!(m.src || m.currentSrc || m.duration > 0 || isPlaying || isMediaSessionActive);
      }

      // General web apps & non-media sites (Google Search, eBay, MaintainX, Amazon, etc.):
      // Media MUST be actively playing AND have duration > 5s or controls or MediaSession metadata.
      // Strictly ignores all 0-4s clips, voice search prompts, and dormant background audio elements.
      const hasValidDuration = (m.duration > 5.0) || (m.currentTime > 5.0) || isNaN(m.duration) || m.controls;
      return (isPlaying && hasValidDuration) || isMediaSessionActive;
    });
  }

  // Setup Web Audio API Gain Node for Volume Boosting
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
      return null;
    }
  }

  // Site-specific track skipper for Spotify, YouTube Music, SoundCloud, YouTube
  function triggerSiteTrackSkip(direction) {
    const host = window.location.hostname;

    if (host.includes('spotify.com')) {
      const selector = direction === 'next'
        ? 'button[data-testid="control-button-skip-forward"]'
        : 'button[data-testid="control-button-skip-back"]';
      const btn = document.querySelector(selector);
      if (btn) { btn.click(); return true; }
    }

    if (host.includes('music.youtube.com')) {
      const selector = direction === 'next'
        ? '.next-button, button.next-button, ytd-player-bar .next-button'
        : '.previous-button, button.previous-button, ytd-player-bar .previous-button';
      const btn = document.querySelector(selector);
      if (btn) { btn.click(); return true; }
    }

    if (host.includes('youtube.com')) {
      const btn = document.querySelector(direction === 'next' ? '.ytp-next-button' : '.ytp-prev-button');
      if (btn) { btn.click(); return true; }
    }

    // SoundCloud Track Skip Controls
    if (host.includes('soundcloud.com')) {
      const selector = direction === 'next'
        ? 'button.playControls__next, .skipControl__next, button.skipControl__next'
        : 'button.playControls__prev, .skipControl__previous, button.skipControl__previous';
      const btn = document.querySelector(selector);
      if (btn) { btn.click(); return true; }
    }

    return false;
  }

  // Handle incoming command execution
  function executeCommand(command, value, targetIndex = 0) {
    const elements = getMediaElements();
    const media = elements[targetIndex] || elements[0];
    const host = window.location.hostname;

    switch (command) {
      case 'nextTrack':
        if (!triggerSiteTrackSkip('next')) {
          if (media && Number.isFinite(media.duration) && media.duration > 0) {
            media.currentTime = Math.min(media.duration, media.currentTime + 10);
          }
        }
        break;

      case 'prevTrack':
        if (!triggerSiteTrackSkip('prev')) {
          if (media) {
            media.currentTime = Math.max(0, media.currentTime - 10);
          }
        }
        break;

      case 'togglePlay':
        // Try SoundCloud UI Play Control first
        if (host.includes('soundcloud.com')) {
          const scPlayBtn = document.querySelector('.soundTitle__playButton a, a.sc-button-play, button.playControl, .playControl');
          if (scPlayBtn) {
            scPlayBtn.click();
            break;
          }
        }
        if (media) {
          if (media.paused) {
            media.play();
          } else {
            media.pause();
          }
        }
        break;

      case 'setSpeed':
        if (media) {
          const newSpeed = Math.max(0.1, Math.min(16.0, parseFloat(value) || 1.0));
          media.playbackRate = newSpeed;
        }
        break;

      case 'adjustSpeed':
        if (media) {
          const currentSpeed = media.playbackRate || 1.0;
          const speedDelta = parseFloat(value) || 0.25;
          const adjustedSpeed = Math.max(0.1, Math.min(16.0, currentSpeed + speedDelta));
          media.playbackRate = adjustedSpeed;
        }
        break;

      case 'setVolume':
        if (media) {
          const vol = Math.max(0, Math.min(1, parseFloat(value)));
          media.volume = vol;
          media.muted = vol === 0;
        }
        break;

      case 'setAudioBoost':
        if (media) {
          const boostVal = Math.max(1.0, Math.min(4.0, parseFloat(value) || 1.0));
          const boostObj = getOrCreateAudioBoost(media);
          if (boostObj) {
            boostObj.gainNode.gain.value = boostVal;
            boostObj.boostLevel = boostVal;
          }
        }
        break;

      case 'toggleMute':
        if (media) {
          media.muted = !media.muted;
        }
        break;

      case 'seek':
        if (media) {
          const targetTime = parseFloat(value);
          if (Number.isFinite(targetTime)) {
            media.currentTime = targetTime;
          }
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
      const trackMeta = getTrackMetadata();

      // Check SoundCloud DOM progressbar & play button state
      const isSoundCloud = window.location.hostname.includes('soundcloud.com');
      let scMax = 0, scNow = 0, scPlaying = false;

      if (isSoundCloud) {
        const scProgress = document.querySelector('.playbackTimeline__progressWrapper, [role="progressbar"]');
        if (scProgress) {
          scMax = parseFloat(scProgress.getAttribute('aria-valuemax')) || 0;
          scNow = parseFloat(scProgress.getAttribute('aria-valuenow')) || 0;
        }
        const scPlayBtn = document.querySelector('.playControl.playing, button.playControls__play.playing, .soundTitle__playButtonHero .sc-button-pause');
        if (scPlayBtn) {
          scPlaying = true;
        }
      }

      const mediaList = elements.map((m, index) => {
        const boostObj = audioCtxMap.get(m);
        const dur = (Number.isFinite(m.duration) && m.duration > 0) ? m.duration : scMax;
        const curTime = (m.currentTime && m.currentTime > 0) ? m.currentTime : scNow;
        const playingState = isSoundCloud ? (scPlaying || (!m.paused && !m.ended)) : (!m.paused && !m.ended);

        return {
          index,
          type: m.tagName.toLowerCase(),
          src: m.currentSrc || m.src || '',
          isPlaying: playingState,
          currentTime: curTime,
          duration: dur,
          volume: m.volume,
          muted: m.muted,
          playbackRate: m.playbackRate || 1.0,
          boostLevel: boostObj ? boostObj.boostLevel : 1.0,
          isPiP: document.pictureInPictureElement === m,
          trackTitle: trackMeta.title,
          trackArtist: trackMeta.artist,
          trackArtwork: trackMeta.artwork
        };
      });

      sendResponse({ hasMedia, trackMeta, mediaList });
      return true;
    }

    if (msg.action === 'executeMediaCommand') {
      const result = executeCommand(msg.command, msg.value, msg.targetIndex || 0);
      sendResponse(result);
      return true;
    }
  });
})();
