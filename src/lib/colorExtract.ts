export type AmbientPalette = [string, string, string];

const DEFAULT_PALETTE: AmbientPalette = ['#262c3d', '#1c202e', '#332828'];

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function hslToHex(h: number, s: number, l: number): string {
  const sn = s / 100;
  const ln = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sn * Math.min(ln, 1 - ln);
  const f = (n: number) =>
    ln - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = (x: number) =>
    Math.round(x * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

export function derivePaletteFromSeed(seed: string): AmbientPalette {
  if (!seed) return DEFAULT_PALETTE;
  const h = hashString(seed) % 360;
  return [
    hslToHex(h, 42, 28),
    hslToHex((h + 44) % 360, 38, 21),
    hslToHex((h + 310) % 360, 34, 24),
  ];
}

function clampDarkColor(r: number, g: number, b: number): string {
  // Keep mesh rich yet dark enough for WCAG AA white text
  const factor = 0.58;
  const cr = Math.max(18, Math.min(165, Math.round(r * factor)));
  const cg = Math.max(18, Math.min(165, Math.round(g * factor)));
  const cb = Math.max(22, Math.min(175, Math.round(b * factor)));
  return `#${cr.toString(16).padStart(2, '0')}${cg.toString(16).padStart(2, '0')}${cb.toString(16).padStart(2, '0')}`;
}

export async function extractAmbientColors(imageUrl: string, seed = ''): Promise<AmbientPalette> {
  if (!imageUrl) return derivePaletteFromSeed(seed);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeout = setTimeout(() => resolve(derivePaletteFromSeed(seed || imageUrl)), 2500);

    img.onload = () => {
      clearTimeout(timeout);
      try {
        const canvas = document.createElement('canvas');
        const size = 16;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(derivePaletteFromSeed(seed || imageUrl));
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        const regions = [
          { r: 0, g: 0, b: 0, n: 0 },
          { r: 0, g: 0, b: 0, n: 0 },
          { r: 0, g: 0, b: 0, n: 0 },
        ];

        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const idx = (y * size + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const regionIdx = y < size / 3 ? 0 : y < (2 * size) / 3 ? 1 : 2;
            regions[regionIdx].r += r;
            regions[regionIdx].g += g;
            regions[regionIdx].b += b;
            regions[regionIdx].n += 1;
          }
        }

        const palette: AmbientPalette = [
          clampDarkColor(regions[0].r / regions[0].n, regions[0].g / regions[0].n, regions[0].b / regions[0].n),
          clampDarkColor(regions[1].r / regions[1].n, regions[1].g / regions[1].n, regions[1].b / regions[1].n),
          clampDarkColor(regions[2].r / regions[2].n, regions[2].g / regions[2].n, regions[2].b / regions[2].n),
        ];
        resolve(palette);
      } catch {
        resolve(derivePaletteFromSeed(seed || imageUrl));
      }
    };

    img.onerror = () => {
      clearTimeout(timeout);
      resolve(derivePaletteFromSeed(seed || imageUrl));
    };

    img.src = imageUrl;
  });
}
