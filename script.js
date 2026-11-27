const dropZone = document.getElementById('dropZone');
const fileInput = document.getElementById('fileInput');
const selectFilesBtn = document.getElementById('selectFilesBtn');
const stickersGrid = document.getElementById('stickersGrid');
const stickerCountEl = document.getElementById('stickerCount');
const downloadPackBtn = document.getElementById('downloadPackBtn');
const clearAllBtn = document.getElementById('clearAllBtn');

let stickerList = [];

// Eventos de subida
selectFilesBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  fileInput.click();
});

dropZone.addEventListener('click', () => fileInput.click());

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('dragover');
});

dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));

dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('dragover');
  handleFiles(e.dataTransfer.files);
});

fileInput.addEventListener('change', (e) => {
  handleFiles(e.target.files);
  fileInput.value = '';
});

clearAllBtn.addEventListener('click', () => {
  stickerList.forEach(item => {
    URL.revokeObjectURL(item.previewUrl);
    if (item.audioUrl) URL.revokeObjectURL(item.audioUrl);
  });
  stickerList = [];
  renderGrid();
});

async function handleFiles(files) {
  const maxDur = Math.min(10, Math.max(1, Number(document.getElementById('maxDuration').value) || 5));
  const fitMode = document.getElementById('fitMode').value;

  for (const file of files) {
    if (stickerList.length >= 30) {
      alert('WhatsApp permite un máximo de 30 stickers por pack.');
      break;
    }

    if (file.type === 'image/gif') {
      await processGif(file, fitMode);
    } else if (file.type.startsWith('video/')) {
      await processVideo(file, maxDur, fitMode);
    }
  }
  renderGrid();
}

// Dibuja el cuadro en un canvas 512x512 respetando el modo de ajuste
function drawFrame(ctx, source, srcW, srcH, fitMode) {
  ctx.clearRect(0, 0, 512, 512);
  let drawW = 512;
  let drawH = 512;
  let offsetX = 0;
  let offsetY = 0;

  const scale = fitMode === 'cover'
    ? Math.max(512 / srcW, 512 / srcH)
    : Math.min(512 / srcW, 512 / srcH);

  drawW = srcW * scale;
  drawH = srcH * scale;
  offsetX = (512 - drawW) / 2;
  offsetY = (512 - drawH) / 2;

  ctx.drawImage(source, offsetX, offsetY, drawW, drawH);
}

// Procesa GIFs convirtiendo el primer frame / animación a WebP 512x512
async function processGif(file, fitMode) {
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.src = url;
  await img.decode();

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  drawFrame(ctx, img, img.naturalWidth, img.naturalHeight, fitMode);

  const webpBlob = await new Promise(res => canvas.toBlob(res, 'image/webp', 0.85));
  const previewUrl = URL.createObjectURL(webpBlob);
  URL.revokeObjectURL(url);

  stickerList.push({
    id: crypto.randomUUID(),
    name: file.name.replace(/\.[^/.]+$/, ''),
    webpBlob,
    previewUrl,
    hasAudio: false,
    audioBlob: null,
    audioUrl: null,
    sizeKB: (webpBlob.size / 1024).toFixed(1)
  });
}

// Procesa Video: genera WebP 512x512 + extrae pista de audio WAV si el video tiene sonido
async function processVideo(file, maxDur, fitMode) {
  const videoUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = videoUrl;
  video.muted = true;
  video.playsInline = true;

  await new Promise(resolve => {
    video.onloadedmetadata = resolve;
  });

  const duration = Math.min(video.duration, maxDur);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Capturar frame representativo en WebP 512x512
  video.currentTime = Math.min(0.2, duration / 2);
  await new Promise(resolve => {
    video.onseeked = resolve;
  });
  drawFrame(ctx, video, video.videoWidth, video.videoHeight, fitMode);
  const webpBlob = await new Promise(res => canvas.toBlob(res, 'image/webp', 0.85));

  // Intentar extraer audio real del archivo de video usando Web Audio API
  let audioBlob = null;
  let audioUrl = null;
  try {
    const arrayBuffer = await file.arrayBuffer();
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);

    if (audioBuffer && audioBuffer.numberOfChannels > 0) {
      audioBlob = audioBufferToWav(audioBuffer, maxDur);
      audioUrl = URL.createObjectURL(audioBlob);
    }
    await audioCtx.close();
  } catch (err) {
    // El video no tiene pista de audio o el códec no tiene sonido
    audioBlob = null;
  }

  URL.revokeObjectURL(videoUrl);

  stickerList.push({
    id: crypto.randomUUID(),
    name: file.name.replace(/\.[^/.]+$/, ''),
    webpBlob,
    previewUrl: URL.createObjectURL(webpBlob),
    hasAudio: Boolean(audioBlob),
    audioBlob,
    audioUrl,
    sizeKB: (webpBlob.size / 1024).toFixed(1)
  });
}

// Convierte AudioBuffer recortado a archivo WAV descargable
function audioBufferToWav(buffer, maxSeconds) {
  const sampleRate = buffer.sampleRate;
  const maxSamples = Math.min(buffer.length, Math.floor(sampleRate * maxSeconds));
  const numChannels = 1; // Mono para reducir peso
  const dataLength = maxSamples * 2;
  const arrayBuffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(arrayBuffer);

  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataLength, true);

  const channelData = buffer.getChannelData(0);
  let offset = 44;
  for (let i = 0; i < maxSamples; i++) {
    const sample = Math.max(-1, Math.min(1, channelData[i]));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7FFF, true);
    offset += 2;
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

function renderGrid() {
  stickerCountEl.textContent = stickerList.length;
  clearAllBtn.disabled = stickerList.length === 0;
  downloadPackBtn.disabled = stickerList.length < 3;

  if (stickerList.length === 0) {
    stickersGrid.innerHTML = '<p class="empty-msg">Aún no has agregado archivos.</p>';
    return;
  }

  stickersGrid.innerHTML = '';
  stickerList.forEach((item, index) => {
    const card = document.createElement('div');
    card.className = 'sticker-item';

    card.innerHTML = `
      <div class="preview-box">
        <img src="${item.previewUrl}" alt="${item.name}" />
        ${item.hasAudio ? '<span class="audio-tag">Con sonido</span>' : ''}
      </div>
      <div class="sticker-meta">
        <span>#${index + 1} · ${item.sizeKB} KB</span>
        <span>512×512</span>
      </div>
      <div class="sticker-controls">
        <a href="${item.previewUrl}" download="sticker_${index + 1}.webp">WebP</a>
        ${item.hasAudio ? `<a href="${item.audioUrl}" download="audio_${index + 1}.wav">Audio</a>` : ''}
        <button type="button" class="del" title="Eliminar">✕</button>
      </div>
    `;

    card.querySelector('.del').addEventListener('click', () => {
      URL.revokeObjectURL(item.previewUrl);
      if (item.audioUrl) URL.revokeObjectURL(item.audioUrl);
      stickerList.splice(index, 1);
      renderGrid();
    });

    stickersGrid.appendChild(card);
  });
}

// Genera el paquete .wastickers (formato ZIP compatible con Sticker Maker / apps de WhatsApp)
downloadPackBtn.addEventListener('click', async () => {
  if (stickerList.length < 3) {
    alert('WhatsApp exige un mínimo de 3 stickers por paquete.');
    return;
  }

  const zip = new JSZip();
  const packName = document.getElementById('packName').value.trim() || 'StickerPack';
  const packAuthor = document.getElementById('packAuthor').value.trim() || 'Creator';

  zip.file('title.txt', packName);
  zip.file('author.txt', packAuthor);

  // Icono de bandeja 96x96 requerido por WhatsApp
  const trayBlob = await createTrayIcon(stickerList[0].previewUrl);
  zip.file('tray.png', trayBlob);

  // Stickers WebP + carpeta separada de audios extraídos
  const audioFolder = zip.folder('audios_para_whatsapp_beta');
  stickerList.forEach((item, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    zip.file(`${num}_${item.name}.webp`, item.webpBlob);
    if (item.hasAudio && item.audioBlob) {
      audioFolder.file(`${num}_${item.name}.wav`, item.audioBlob);
    }
  });

  const content = await zip.generateAsync({ type: 'blob' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(content);
  link.download = `${packName.replace(/\s+/g, '_')}.wastickers`;
  link.click();
});

async function createTrayIcon(firstStickerUrl) {
  const img = new Image();
  img.src = firstStickerUrl;
  await img.decode();

  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, 96, 96);

  return new Promise(res => canvas.toBlob(res, 'image/png'));
}
