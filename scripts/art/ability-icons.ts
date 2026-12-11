/**
 * Cuts the eight ability icons out of the sheet (ability-icons.png, 1536 × 1024, black background)
 * and writes them as transparent 256 px WebP files to src/assets/abilities/.
 *
 *   npx tsx scripts/art/ability-icons.ts
 *
 * Inside the icon's frame the dark glass stays as it is; outside, the black background becomes
 * transparency and only the neon glow is left. The work is done by a canvas in the test browser (no
 * image library needed).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Page, launchBrowser } from '../../server/test/cdp.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '../../src/assets/abilities');

/** the frame of every icon in the sheet: x0, y0, x1, y1 */
const FRAMES: Record<string, [number, number, number, number]> = {
  mine: [78, 133, 391, 437],
  shunt: [441, 134, 751, 436],
  nitro: [798, 132, 1108, 437],
  shock: [1159, 131, 1468, 438],
  barge: [79, 562, 393, 863],
  bolt: [444, 563, 753, 864],
  shield: [801, 563, 1109, 864],
  repair: [1162, 563, 1466, 863],
};
/** how much of the glow around the frame is kept (px of the sheet) */
const MARGIN = 14;
const RADIUS = 62;
const SIZE = 256;

async function main() {
  const png = fs.readFileSync(path.join(HERE, 'ability-icons.png')).toString('base64');
  const browser = await launchBrowser(['localhost']);
  try {
    const page = await Page.open('icons', 'about:blank');
    await page.eval(`(async () => { const i = new Image(); i.src = 'data:image/png;base64,${png}'; await i.decode(); window.sheet = i; })()`);
    fs.mkdirSync(OUT, { recursive: true });
    for (const [id, [x0, y0, x1, y1]] of Object.entries(FRAMES)) {
      const data = await page.eval<string>(`(async () => {
        const side = Math.max(${x1 - x0}, ${y1 - y0}) + ${MARGIN * 2};
        const cx = ${(x0 + x1) / 2}, cy = ${(y0 + y1) / 2};
        const c = document.createElement('canvas');
        c.width = c.height = side;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(window.sheet, cx - side / 2, cy - side / 2, side, side, 0, 0, side, side);
        // the frame as a mask: opaque inside
        const m = document.createElement('canvas');
        m.width = m.height = side;
        const mx = m.getContext('2d', { willReadFrequently: true });
        mx.fillStyle = '#fff';
        mx.beginPath();
        mx.roundRect(side / 2 - ${(x1 - x0) / 2} + 3, side / 2 - ${(y1 - y0) / 2} + 3, ${x1 - x0} - 6, ${y1 - y0} - 6, ${RADIUS});
        mx.fill();
        const img = ctx.getImageData(0, 0, side, side);
        const mask = mx.getImageData(0, 0, side, side).data;
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          const inside = mask[i + 3] / 255;
          const v = Math.max(d[i], d[i + 1], d[i + 2]) / 255;
          // light over black = light with this much coverage
          const x = (i / 4) % side, y = Math.floor(i / 4 / side);
          const edge = Math.min(1, Math.min(x, y, side - 1 - x, side - 1 - y) / ${MARGIN});
          const a = inside + (1 - inside) * v * edge;
          const k = inside + (1 - inside) / Math.max(v, 1 / 255);
          d[i] = Math.min(255, d[i] * k);
          d[i + 1] = Math.min(255, d[i + 1] * k);
          d[i + 2] = Math.min(255, d[i + 2] * k);
          d[i + 3] = Math.round(a * 255);
        }
        ctx.putImageData(img, 0, 0);
        const o = document.createElement('canvas');
        o.width = o.height = ${SIZE};
        const ox = o.getContext('2d');
        ox.imageSmoothingQuality = 'high';
        ox.drawImage(c, 0, 0, ${SIZE}, ${SIZE});
        return o.toDataURL('image/webp', 0.9);
      })()`);
      const buf = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
      fs.writeFileSync(path.join(OUT, `${id}.webp`), buf);
      console.log(`${id}.webp ${(buf.length / 1024).toFixed(1)} KB`);
    }
  } finally {
    await browser.stop();
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
