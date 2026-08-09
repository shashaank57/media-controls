# Browser Media Player DOM References

This document contains exact HTML DOM structure snapshots of player bars for major web media platforms (Spotify, SoundCloud, YouTube Music). Use these as authoritative references when adding or updating DOM query selectors in `src/content.js`.

---

## 1. Spotify (`spotify.com`)

```html
<aside aria-label="Now playing bar" class="iSRS94_cCqyXK6cTi_X0 r39TmFLkxDfNX5Pvz8ai" data-testid="now-playing-bar" data-testadtype="ad-type-none">
  <div class="ouYyNOTVNjB7U4QTWD1G">
    <div class="iAGZQR0R6RZq3LNmtQaQ">
      <div data-testid="now-playing-widget" class="LKeZSkjuHZ24rWntc9KF" role="region" aria-label="Now playing: Congratulations by Post Malone, Quavo">
        <div data-testid="CoverSlotCollapsed__container" class="dcKp2zS_PorNJhI84N9O AQxGpl1iLm1aNNziqSnG">
          <div draggable="true">
            <button type="button" data-testid="cover-art-button" class="JYpscJv61gVyxuchsNu1" aria-label="Now playing view">
              <div class="juCqgHeBZkAuaFifkKtx">
                <div class="MCkayUaVAuxznWlcW6sh" style="width: 56px; height: 56px;" aria-hidden="true">
                  <div class="Qk5wu1qfxB2prnkGwiPg">
                    <svg data-encore-id="icon" role="img" aria-hidden="true" class="e-10451-icon" data-testid="track" viewBox="0 0 24 24"><path d="M6 3h15v15.167a3.5 3.5 0 1 1-3.5-3.5H19V5H8v13.167a3.5 3.5 0 1 1-3.5-3.5H6zm0 13.667H4.5a1.5 1.5 0 1 0 1.5 1.5zm13 0h-1.5a1.5 1.5 0 1 0 1.5 1.5z"></path></svg>
                  </div>
                  <img aria-hidden="false" draggable="false" loading="eager" src="https://i.scdn.co/image/ab67616d0000485155404f712deb84d0650a4b41" data-image-status="loaded" data-testid="cover-art-image" alt="" class="FwkSRC8nZx0oFeY2HJi2 L4C6eOnG5aASLCzg_aFY xMLEqLC2MvHjIHuD0xxf">
                </div>
              </div>
            </button>
          </div>
        </div>
        <div class="QW0tViZZ0JR8quGTZapU poDiVnpu_1C6JS5V2dqW">
          <div class="PvwqB_9gRNsEMZQCMaiL">
            <div class="Db0nZgxiZgw1o0mqNyK7">
              <span class="jZMF6ttfsj_PFGn2bQSd">
                <span class="aWdjNLFXZ9O6sOmYZP_X">
                  <div class="e-10451-text encore-text-body-small Wav7VpTM84N1u68MDOru" data-encore-id="text" data-testid="context-item-info-title" dir="auto">
                    <span draggable="true"><a draggable="false" data-testid="context-item-link" href="/album/5s0rmjP8XOPhP6HhqOhuyC">Congratulations</a></span>
                  </div>
                </span>
              </span>
            </div>
          </div>
          <div class="Zlf3okKK4SwP1Ob3wYGQ">
            <div class="Db0nZgxiZgw1o0mqNyK7">
              <span class="jZMF6ttfsj_PFGn2bQSd">
                <span class="aWdjNLFXZ9O6sOmYZP_X">
                  <div class="e-10451-text encore-text-marginal encore-internal-color-text-subdued Zlf3okKK4SwP1Ob3wYGQ" data-encore-id="text" data-testid="context-item-info-subtitles">
                    <span><a draggable="true" data-testid="context-item-info-artist" dir="auto" href="/artist/246dkjvS1zLTtiykXe5h60">Post Malone</a></span>
                    <span>, <a draggable="true" data-testid="context-item-info-artist" dir="auto" href="/artist/0VRj0yCOv2FXJNP47XQnx5">Quavo</a></span>
                  </div>
                </span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</aside>
```

### Key Selectors:
- **Title:** `[data-testid="context-item-info-title"]` / `[data-testid="now-playing-widget"] [data-testid="context-item-link"]`
- **Artist:** `[data-testid="context-item-info-subtitles"] [data-testid="context-item-info-artist"]`
- **Artwork:** `[data-testid="cover-art-image"]`
- **Controls:** `[data-testid="control-button-playpause"]`, `[data-testid="control-button-skip-forward"]`, `[data-testid="control-button-skip-back"]`

---

## 2. SoundCloud (`soundcloud.com`)

```html
<div class="playControls g-z-index-control-bar m-visible">
  <section role="contentinfo" aria-label="miniplayer" class="playControls__inner">
    <div class="playControls__elements">
      <button class="skipControl sc-ir playControls__control playControls__prev">Skip to previous</button>
      <button type="button" class="playControl sc-ir playControls__control playControls__play">Play current</button>
      <button class="skipControl sc-ir playControls__control playControls__next">Skip to next</button>

      <div class="playControls__timeline sc-ml-3x">
        <div class="playbackTimeline is-scrubbable has-sound">
          <div class="playbackTimeline__timePassed"><span aria-hidden="true">0:01</span></div>
          <div class="playbackTimeline__progressWrapper" role="progressbar" aria-valuemax="320" aria-valuenow="1" aria-valuetext="1 second"></div>
          <div class="playbackTimeline__duration"><span aria-hidden="true">5:20</span></div>
        </div>
      </div>

      <div class="playControls__soundBadge sc-ml-3x">
        <div class="playbackSoundBadge paused">
          <a href="/esamau-666259043/baby-bad-boujee-justine-beiber-vs-migos-ethan-samau-mashup" class="playbackSoundBadge__avatar sc-media-image sc-mr-2x" tabindex="-1">
            <div class="image image__lightOutline sc-artwork-4x sc-artwork sc-artwork-placeholder-2 m-loaded">
              <span style="background-image: url(&quot;https://i1.sndcdn.com/artworks-F3wkqO6vsf7XrJNL-dSuDgQ-t50x50.jpg&quot;);" class="sc-artwork sc-artwork-4x image__full g-opacity-transition" aria-label="Baby, Bad &amp; Boujee (Justin Beiber Vs. Migos) (Ethan Samau Mashup)" aria-role="img"></span>
            </div>
          </a>
          <div class="playbackSoundBadge__titleContextContainer sc-mr-3x">
            <a href="/esamau-666259043" class="playbackSoundBadge__lightLink sc-link-light sc-link-secondary sc-truncate sc-text-h5" title="ethans.mp3">ethans.mp3</a>
            <div class="playbackSoundBadge__title">
              <a href="/esamau-666259043/baby-bad-boujee-justine-beiber-vs-migos-ethan-samau-mashup" class="playbackSoundBadge__titleLink sc-truncate sc-text-h5 sc-link-primary" title="Baby, Bad &amp; Boujee (Justin Beiber Vs. Migos) (Ethan Samau Mashup)">
                <span class="sc-visuallyhidden">Current track: Baby, Bad &amp; Boujee (Justin Beiber Vs. Migos) (Ethan Samau Mashup)</span>
                <span aria-hidden="true">Baby, Bad &amp; Boujee (Justin Beiber Vs. Migos) (Ethan Samau Mashup)</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</div>
```

### Key Selectors:
- **Title:** `.playbackSoundBadge__titleLink` (`title` attribute or inner span)
- **Artist/Uploader:** `.playbackSoundBadge__lightLink` (`title` attribute or inner text)
- **Artwork:** `.playbackSoundBadge__avatar span` (CSS `background-image: url(...)`) or `.playbackSoundBadge__avatar img`
- **Controls:** `.playControl`, `.skipControl__next`, `.skipControl__previous`

---

## 3. YouTube Music (`music.youtube.com`)

```html
<ytmusic-player-bar slot="player-bar" class="style-scope ytmusic-app" role="toolbar" aria-label="Player bar">
  <div id="left-controls" class="left-controls style-scope ytmusic-player-bar">
    <div class="left-controls-buttons style-scope ytmusic-player-bar" dir="ltr">
      <yt-icon-button class="previous-button style-scope ytmusic-player-bar" title="Previous"><button id="button" aria-label="Previous"></button></yt-icon-button>
      <yt-icon-button id="play-pause-button" class="play-pause-button style-scope ytmusic-player-bar" title="Play"><button id="button" aria-label="Play"></button></yt-icon-button>
      <yt-icon-button class="next-button style-scope ytmusic-player-bar" title="Next"><button id="button" aria-label="Next"></button></yt-icon-button>
    </div>
    <span class="time-info style-scope ytmusic-player-bar" dir="ltr" translate="no">0:12 / 4:08</span>
  </div>
  <div class="middle-controls style-scope ytmusic-player-bar">
    <div class="thumbnail-image-wrapper style-scope ytmusic-player-bar">
      <img class="image style-scope ytmusic-player-bar" alt="" draggable="false" src="https://yt3.googleusercontent.com/aanxUbD0SH2FO0vpDuAUcdI90DDhQb3wM_aPdyB6kf7Yd8zWPeZzEyvpDKop9NBBfU5EZwUHycgJlCNH=w60-h60-l90-rj">
    </div>
    <div class="content-info-wrapper style-scope ytmusic-player-bar">
      <yt-formatted-string class="title style-scope ytmusic-player-bar" title="I Need Love (feat. Hoody Baby &amp; Young Blacc)">I Need Love (feat. Hoody Baby &amp; Young Blacc)</yt-formatted-string>
      <span class="byline-wrapper style-scope ytmusic-player-bar">
        <div class="subtitle style-scope ytmusic-player-bar">
          <yt-formatted-string class="byline style-scope ytmusic-player-bar complex-string" title="Chris Brown • Before the Trap: Nights In Tarzana • 2018">
            <a class="yt-simple-endpoint style-scope yt-formatted-string" href="channel/UCMXDyVR2tclKWhbqNforSyA">Chris Brown</a>
            <span> • </span>
            <a class="yt-simple-endpoint style-scope yt-formatted-string" href="browse/MPREb_Lp1MrAzjJnV">Before the Trap: Nights In Tarzana</a>
            <span> • </span>
            <span>2018</span>
          </yt-formatted-string>
        </div>
      </span>
    </div>
  </div>
</ytmusic-player-bar>
```

### Key Selectors:
- **Title:** `.ytmusic-player-bar .title, ytmusic-player-bar .title`
- **Artist:** `.ytmusic-player-bar .byline a, ytmusic-player-bar .byline a` (or `.byline`)
- **Artwork:** `.ytmusic-player-bar img.image, ytmusic-player-bar img`
- **Controls:** `#play-pause-button`, `.next-button`, `.previous-button`
