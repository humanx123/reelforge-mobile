// Reads a QR code with the camera: the native BarcodeDetector when the WebView has it, jsQR otherwise.
import jsQR from 'jsqr';

export async function scanQr(container, { onText, onError }) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
  } catch {
    onError?.('Permite el uso de la cámara para escanear el código QR.');
    return () => {};
  }
  const video = document.createElement('video');
  video.setAttribute('playsinline', ''); video.muted = true; video.srcObject = stream;
  video.className = 'qrvideo';
  container.replaceChildren(video, Object.assign(document.createElement('div'), { className: 'qrframe' }));
  await video.play().catch(() => {});
  const detector = 'BarcodeDetector' in window ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let alive = true;
  const stop = () => { alive = false; stream.getTracks().forEach((t) => t.stop()); container.replaceChildren(); };
  const tick = async () => {
    if (!alive || !container.isConnected) return stop();
    if (video.readyState >= 2) {
      let text = '';
      try {
        if (detector) text = (await detector.detect(video))[0]?.rawValue || '';
        else {
          const w = 640, h = Math.round((video.videoHeight / video.videoWidth) * 640) || 480;
          canvas.width = w; canvas.height = h;
          ctx.drawImage(video, 0, 0, w, h);
          text = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })?.data || '';
        }
      } catch { /* keep trying */ }
      if (text) { stop(); onText(text); return; }
    }
    setTimeout(tick, 180);
  };
  tick();
  return stop;
}
