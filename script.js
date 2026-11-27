const dropZone = document.getElementById('dropZone');
const fileInput = document.getElementById('fileInput');
const selectFilesBtn = document.getElementById('selectFilesBtn');
const stickersGrid = document.getElementById('stickersGrid');
const stickerCountEl = document.getElementById('stickerCount');
const downloadPackBtn = document.getElementById('downloadPackBtn');
const clearAllBtn = document.getElementById('clearAllBtn');
const logBox = document.getElementById('logBox');

let stickerList = [];

function pushLog(text, isError = false) {
  if (logBox.children.length === 1 && logBox.children[0].textContent === 'Esperando archivos...') {
    logBox.innerHTML = '';
  }
  const line = document.createElement('div');
  line.textContent = text;
  line.style.color = isError ? '#f87171' : '#cbd5e1';
  logBox.prepend(line);
}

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
    if (item.webpUrl) URL.revokeObjectURL(item.webpUrl);
    if (item.audioUrl) URL.revokeObjectURL(item.audioUrl);
  });
  stickerList = [];
  pushLog('Se limpiaron todos los stickers del pack.');
  renderGrid();
});

async function handleFiles(files) {
  if (!files || files.length === 0) return;

  const maxDur = Math.min(10, Math.max(1, Number(document.getElementById('maxDuration').value) || 5));
  const fitMode = document.getElementById('fitMode').value;

  for (const file of files) {
    if (stickerList.length >= 30) {
      pushLog('Límite alcanzado: WhatsApp permite máximo 30 stickers por pack.', true);
      break;
    }

    pushLog(`Procesando archivo: "${file.name}" (${(file.size / 1024).toFixed(1)} KB)...`);

    if (file.type === 'image/gif' || file.name.toLowerCase().endsWith('.gif')) {
      await processGif(file, fitMode);
    } else if (file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|3gp)$/i.test(file.name)) {
      await processVideo(file, maxDur, fitMode);
    } else {
      pushLog(`Omitido "${file.name}": formato no compatible (usa MP4, WebM, MOV o GIF).`, true);
    }
  }
  renderGrid();
}

function drawFrame(ctx, source, srcW, srcH, fitMode) {
  if (!srcW || !srcH) return false;
  ctx.clearRect(0, 0, 512, 512);

  const scale = fitMode === 'cover'
    ? Math.max(512 / srcW, 512 / srcH)
    : Math.min(512 / srcW, 512 / srcH);

  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const offsetX = (512 - drawW) / 2;
  const offsetY = (512 - drawH) / 2;

  ctx.drawImage(source, offsetX, offsetY, drawW, drawH);
  return true;
}

function waitEvent(target, eventName, timeoutMs = 7000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Tiempo agotado esperando ${eventName}`));
    }, timeoutMs);

    const handler = () => {
      cleanup();
      resolve();
    };

    const cleanup = () => {
      clearTimeout(timer);
      target.removeEventListener(eventName, handler);
    };

    target.addEventListener(eventName, handler, { once: true });
  });
}

async function processGif(file, fitMode) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;

  try {
    if (img.decode) {
      await img.decode();
    } else {
      await waitEvent(img, 'load');
    }

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const ok = drawFrame(ctx, img, img.naturalWidth, img.naturalHeight, fitMode);

    let stickerBlob = ok ? await new Promise(res => canvas.toBlob(res, 'image/webp', 0.85)) : null;
    if (!stickerBlob || stickerBlob.size < 1000) {
      stickerBlob = await new Promise(res => canvas.toBlob(res, 'image/png', 0.9));
    }

    if (!stickerBlob || stickerBlob.size < 500) {
      URL.revokeObjectURL(url);
      pushLog(`Error en "${file.name}": no se pudo generar imagen válida (0 KB).`, true);
      return;
    }

    stickerList.push({
      id: crypto.randomUUID(),
      sourceName: file.name,
      mediaType: 'GIF',
      name: file.name.replace(/\.[^/.]+$/, ''),
      webpBlob: stickerBlob,
      webpUrl: URL.createObjectURL(stickerBlob),
      previewUrl: url,
      isVideoPreview: false,
      hasAudio: false,
      audioBlob: null,
      audioUrl: null,
      sizeKB: (stickerBlob.size / 1024).toFixed(1)
    });

    pushLog(`Listo GIF: "${file.name}" agregado al pack.`);
  } catch (err) {
    URL.revokeObjectURL(url);
    pushLog(`Error al leer GIF "${file.name}": ${err.message}`, true);
  }
}

async function processVideo(file, maxDur, fitMode) {
  const videoUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = videoUrl;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  try {
    if (video.readyState < 1) {
      await waitEvent(video, 'loadedmetadata');
    }
    if (video.readyState < 2) {
      await waitEvent(video, 'loadeddata');
    }

    const safeDuration = Number.isFinite(video.duration) && video.duration > 0
      ? Math.min(video.duration, maxDur)
      : maxDur;

    const targetTime = Math.min(0.3, Math.max(0.05, safeDuration / 3));
    video.currentTime = targetTime;
    await waitEvent(video, 'seeked');
    await new Promise(r => setTimeout(r, 100));

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const ok = drawFrame(ctx, video, video.videoWidth, video.videoHeight, fitMode);

    let stickerBlob = ok ? await new Promise(res => canvas.toBlob(res, 'image/webp', 0.85)) : null;
    if (!stickerBlob || stickerBlob.size < 1000) {
      stickerBlob = await new Promise(res => canvas.toBlob(res, 'image/png', 0.9));
    }

    if (!stickerBlob || stickerBlob.size < 500) {
      URL.revokeObjectURL(videoUrl);
      pushLog(`Error en "${file.name}": el cuadro salió vacío o el códec no es compatible.`, true);
      return;
    }

    let audioBlob = null;
    let audioUrl = null;
    try {
      const arrayBuffer = await file.arrayBuffer();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const audioCtx = new AudioCtx();
      const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);

      if (audioBuffer && audioBuffer.numberOfChannels > 0 && audioBuffer.length > 0) {
        audioBlob = audioBufferToWav(audioBuffer, safeDuration);
        if (audioBlob && audioBlob.size > 44) {
          audioUrl = URL.createObjectURL(audioBlob);
        } else {
          audioBlob = null;
        }
      }
      if (audioCtx.state !== 'closed') {
        await audioCtx.close();
      }
    } catch (audioErr) {
      audioBlob = null;
      audioUrl = null;
    }

    stickerList.push({
      id: crypto.randomUUID(),
      sourceName: file.name,
      mediaType: 'VIDEO',
      name: file.name.replace(/\.[^/.]+$/, ''),
      webpBlob: stickerBlob,
      webpUrl: URL.createObjectURL(stickerBlob),
      previewUrl: videoUrl,
      isVideoPreview: true,
      hasAudio: Boolean(audioBlob),
      audioBlob,
      audioUrl,
      sizeKB: (stickerBlob.size / 1024).toFixed(1)
    });

    pushLog(
      `Listo VIDEO: "${file.name}" (${audioBlob ? 'con audio extraído' : 'sin audio o códec no soportado'}).`
    );
  } catch (err) {
    URL.revokeObjectURL(videoUrl);
    pushLog(`No se guardó "${file.name}": no se pudo reproducir o leer en este navegador.`, true);
  }
}

function audioBufferToWav(buffer, maxSeconds) {
  const sampleRate = buffer.sampleRate || 44100;
  const maxSamples = Math.min(buffer.length, Math.floor(sampleRate * maxSeconds));
  const numChannels = 1;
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

    const mediaHtml = item.isVideoPreview
      ? `<video src="${item.previewUrl}" autoplay loop muted playsinline></video>`
      : `<img src="${item.previewUrl}" alt="${item.name}" />`;

    const audioPlayerHtml = item.hasAudio && item.audioUrl
      ? `<audio controls preload="metadata" src="${item.audioUrl}" style="width:100%; height:32px;"></audio>`
      : `<span style="font-size:0.75rem; color:#94a3b8;">Sin audio detectado</span>`;

    card.innerHTML = `
      <div class="preview-box">
        ${mediaHtml}
        ${item.hasAudio ? '<span class="audio-tag">Con sonido</span>' : ''}
      </div>
      <div style="font-size:0.78rem; color:#e2e8f0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${item.sourceName}">
        <strong>[${item.mediaType}]</strong> ${item.sourceName}
      </div>
      <div class="sticker-meta">
        <span>#${index + 1} · ${item.sizeKB} KB</span>
        <span>512×512</span>
      </div>
      ${audioPlayerHtml}
      <div class="sticker-controls">
        <a href="${item.webpUrl}" download="sticker_${index + 1}.webp">WebP</a>
        ${item.hasAudio ? `<a href="${item.audioUrl}" download="audio_${index + 1}.wav">Audio</a>` : ''}
        <button type="button" class="del" title="Eliminar">✕</button>
      </div>
    `;

    card.querySelector('.del').addEventListener('click', () => {
      pushLog(`Eliminado del pack: "${item.sourceName}".`);
      URL.revokeObjectURL(item.previewUrl);
      if (item.webpUrl) URL.revokeObjectURL(item.webpUrl);
      if (item.audioUrl) URL.revokeObjectURL(item.audioUrl);
      stickerList.splice(index, 1);
      renderGrid();
    });

    stickersGrid.appendChild(card);
  });
}

downloadPackBtn.addEventListener('click', async () => {
  if (stickerList.length < 3) {
    alert('WhatsApp exige un mínimo de 3 stickers por paquete.');
    return;
  }

  const zip = new JSZip();
  const packName = document.getElementById('packName').value.trim() || 'StickerPack';
  const packAuthor = document.getElementById('packAuthor').value.trim() || 'Creator';
  const safeFileName = `${packName.replace(/\s+/g, '_')}.wastickers`;

  zip.file('title.txt', packName);
  zip.file('author.txt', packAuthor);

  const trayBlob = await createTrayIcon(stickerList[0].webpBlob);
  zip.file('tray.png', trayBlob);

  const audioFolder = zip.folder('audios_para_whatsapp_beta');
  stickerList.forEach((item, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    zip.file(`${num}_${item.name}.webp`, item.webpBlob);
    if (item.hasAudio && item.audioBlob) {
      audioFolder.file(`${num}_${item.name}.wav`, item.audioBlob);
    }
  });

  const content = await zip.generateAsync({ type: 'blob' });
  const blobUrl = URL.createObjectURL(content);

  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = safeFileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  pushLog(`Pack "${safeFileName}" descargado. Abriendo WhatsApp...`);

  // Intentar lanzar WhatsApp tras iniciar la descarga
  const msg = encodeURIComponent(`Pack de stickers generado: ${safeFileName} (búscalo en Descargas para compartirlo o importarlo).`);
  setTimeout(() => {
    window.location.href = `whatsapp://send?text=${msg}`;
  }, 600);
});

async function createTrayIcon(blob) {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  if (img.decode) {
    await img.decode();
  } else {
    await waitEvent(img, 'load');
  }

  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, 96, 96);
  URL.revokeObjectURL(url);

  return new Promise(res => canvas.toBlob(res, 'image/png'));
}
