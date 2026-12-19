const puppeteer = require('C:/Users/Shashaank/Documents/reddit-nsfw-blocker/node_modules/puppeteer');
const fs = require('fs');
const path = require('path');

async function render4KMarketingGraphics() {
  console.log('🎨 Generating Native 4K Upscaled Graphics for Browser Media Controller...');

  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const page = await browser.newPage();
  
  // Set true 4K resolution (3840 x 2160)
  await page.setViewport({
    width: 3840,
    height: 2160,
    deviceScaleFactor: 1
  });

  // Read screenshots as base64
  const multiTrackPath = path.resolve(__dirname, '../screenshots/Screenshot 2026-08-17 121538.png');
  const singleTrackPath = path.resolve(__dirname, '../screenshots/Screenshot 2026-08-17 114529.png');

  const multiTrackBase64 = fs.readFileSync(multiTrackPath).toString('base64');
  const singleTrackBase64 = fs.readFileSync(singleTrackPath).toString('base64');

  const outDir = path.resolve(__dirname, '../screenshots/ai_screenshots');
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  // Helper to build HTML page
  function buildTemplate(headline, subhead, imageBase64, imageWidthPx = 1400) {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <link rel="preconnect" href="https://fonts.googleapis.com">
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
        <style>
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
          }
          body {
            width: 3840px;
            height: 2160px;
            background: #EAEBED;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: flex-start;
            padding-top: 180px;
            font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            overflow: hidden;
            -webkit-font-smoothing: antialiased;
          }
          .header-container {
            text-align: center;
            max-width: 3200px;
            margin-bottom: 90px;
          }
          h1 {
            font-size: 132px;
            font-weight: 900;
            color: #0F172A;
            letter-spacing: -3.5px;
            line-height: 1.15;
            margin-bottom: 32px;
          }
          p {
            font-size: 58px;
            font-weight: 500;
            color: #334155;
            letter-spacing: -1px;
            line-height: 1.3;
          }
          .card-wrapper {
            display: flex;
            justify-content: center;
            align-items: center;
            position: relative;
          }
          .ui-screenshot {
            width: ${imageWidthPx}px;
            height: auto;
            border-radius: 36px;
            box-shadow: 
              0 30px 60px -15px rgba(0, 0, 0, 0.18),
              0 50px 100px -20px rgba(15, 23, 42, 0.15),
              0 0 1px 1px rgba(0, 0, 0, 0.05);
            display: block;
          }
        </style>
      </head>
      <body>
        <div class="header-container">
          <h1>${headline}</h1>
          <p>${subhead}</p>
        </div>
        <div class="card-wrapper">
          <img class="ui-screenshot" src="data:image/png;base64,${imageBase64}" />
        </div>
      </body>
      </html>
    `;
  }

  // --- Graphic 1: Multi-Track Control (4K) ---
  console.log('Rendering 4K Graphic 1: Multi-Tab Media Controller...');
  const html1 = buildTemplate(
    'Control All Tab Audio From One Place',
    'Play, pause, seek, and adjust volume across YouTube Music, SoundCloud, and more',
    multiTrackBase64,
    1450
  );
  await page.setContent(html1, { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 1000));
  const outPath1 = path.join(outDir, 'flat_1_multi_tab_control_4k.jpg');
  await page.screenshot({ path: outPath1, type: 'jpeg', quality: 98 });
  console.log(`Saved: ${outPath1}`);

  // --- Graphic 2: Single Player UI (4K) ---
  console.log('Rendering 4K Graphic 2: Universal Media Playback...');
  const html2 = buildTemplate(
    'Universal Media Playback',
    'Playback rate, volume, scrub controls, and album art at a glance',
    singleTrackBase64,
    1450
  );
  await page.setContent(html2, { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 1000));
  const outPath2 = path.join(outDir, 'flat_2_playback_controls_4k.jpg');
  await page.screenshot({ path: outPath2, type: 'jpeg', quality: 98 });
  console.log(`Saved: ${outPath2}`);

  await browser.close();
  console.log('✅ All 4K Browser Media Controller graphics generated successfully!');
}

render4KMarketingGraphics().catch((err) => {
  console.error('Failed to render 4K graphics:', err);
  process.exit(1);
});
