import QRCodeCore from 'qrcode/lib/core/qrcode.js';

export function renderQrSvg(text, dark = '#151921', light = '#fffdf8') {
  const qr = QRCodeCore.create(text, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const data = qr.modules.data;
  const margin = 2;
  const total = size + margin * 2;

  const paths = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[y * size + x]) {
        paths.push(`M${x + margin},${y + margin}h1v1h-1z`);
      }
    }
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">` +
    `<rect width="${total}" height="${total}" fill="${light}"/>` +
    `<path fill="${dark}" d="${paths.join('')}"/>` +
    `</svg>`
  );
}
