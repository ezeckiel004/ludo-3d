import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';

const colors = [
  ['#ff6b6d', '#b81d22'],
  ['#5fe38a', '#137a38'],
  ['#ffd968', '#c58a00'],
  ['#6ca6ff', '#1548a8'],
];

function iconSvg(maskable = false) {
  const pad = maskable ? 68 : 0;
  const scale = maskable ? 0.82 : 1;
  const pawn = (x, y, i) => {
    const [light, dark] = colors[i];
    return `
      <g transform="translate(${x} ${y})">
        <ellipse cx="0" cy="74" rx="60" ry="15" fill="#060816" opacity="0.4"/>
        <ellipse cx="0" cy="56" rx="60" ry="20" fill="url(#pawn${i})"/>
        <path d="M-44 52 C-45 16 -26 -12 -22 -40 C-36 -52 -36 -74 -20 -86 C-28 -102 28 -102 20 -86 C36 -74 36 -52 22 -40 C26 -12 45 16 44 52 C26 66 -26 66 -44 52 Z" fill="url(#pawn${i})"/>
        <ellipse cx="-17" cy="-68" rx="10" ry="15" fill="#ffffff" opacity="0.42" transform="rotate(-18 -17 -68)"/>
        <ellipse cx="-21" cy="35" rx="9" ry="20" fill="#ffffff" opacity="0.22" transform="rotate(12 -21 35)"/>
      </g>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#0F1530"/><stop offset="0.55" stop-color="#1D1A40"/><stop offset="1" stop-color="#2A1746"/>
      </linearGradient>
      <radialGradient id="glow" cx="0.5" cy="0.36" r="0.58">
        <stop offset="0" stop-color="#F5C451" stop-opacity="0.32"/><stop offset="1" stop-color="#F5C451" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#FFF1BD"/><stop offset="0.5" stop-color="#F5C451"/><stop offset="1" stop-color="#B8892B"/>
      </linearGradient>
      ${colors
        .map(
          ([light, dark], i) => `<radialGradient id="pawn${i}" cx="0.34" cy="0.24" r="0.85">
            <stop offset="0" stop-color="${light}"/><stop offset="0.62" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/>
          </radialGradient>`,
        )
        .join('')}
      <linearGradient id="ivory" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#FFFDF6"/><stop offset="1" stop-color="#E9D7B4"/>
      </linearGradient>
      <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="26"/></filter>
    </defs>
    <rect width="512" height="512" rx="${maskable ? 0 : 112}" fill="url(#bg)"/>
    <rect width="512" height="512" rx="${maskable ? 0 : 112}" fill="url(#glow)"/>
    <circle cx="256" cy="256" r="190" fill="#F5C451" opacity="0.18" filter="url(#blur)"/>
    <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
      <rect x="${34 + pad * 0}" y="34" width="444" height="444" rx="92" fill="none" stroke="url(#gold)" stroke-width="9" opacity="0.9"/>
      <g transform="translate(128 256)">
        <rect x="-60" y="-60" width="120" height="120" rx="28" fill="url(#ivory)" stroke="#F5C451" stroke-width="7"/>
        <g fill="#1B1E40">
          <circle cx="-28" cy="-28" r="12"/><circle cx="28" cy="28" r="12"/><circle cx="0" cy="0" r="12"/>
        </g>
      </g>
      ${pawn(168, 166, 0)}
      ${pawn(344, 166, 1)}
      ${pawn(168, 342, 2)}
      ${pawn(344, 342, 3)}
    </g>
  </svg>`;
}

await mkdir('public/icons', { recursive: true });
await sharp(Buffer.from(iconSvg(false))).resize(192, 192).png().toFile('public/icons/icon-192.png');
await sharp(Buffer.from(iconSvg(false))).resize(512, 512).png().toFile('public/icons/icon-512.png');
await sharp(Buffer.from(iconSvg(true))).resize(512, 512).png().toFile('public/icons/icon-maskable-512.png');
console.log('Icons generated in public/icons');
