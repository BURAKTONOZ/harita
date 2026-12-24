(() => {
  'use strict';

  function initSahaHarita() {
    if (window.__sahaHaritaReady || typeof window.L === 'undefined') return;
    window.__sahaHaritaReady = true;

  // =========================================================================
  // Configuration
  // =========================================================================
  const CONFIG = {
    defaultCenter: [39.9334, 32.8597], // Ankara
    defaultZoom: 17,
    minZoom: 5,
    maxSatelliteZoom: 21,
    maxStreetZoom: 20,
    tkgmWmsUrl:
      'https://3dsurectakipservis.tkgm.gov.tr/GeoService/GetPublicServiceResult/c8660427-b7dd-4de1-b871-73626c914179',
    tkgmFilterCss: 'contrast(1.45) brightness(1.1) drop-shadow(0px 0px 1.8px rgba(0, 0, 0, 0.95))',
    tileFetchTimeoutMs: 6500
  };

  // =========================================================================
  // DOM References
  // =========================================================================
  const els = {
    map: document.getElementById('map'),
    notesLayer: document.getElementById('notesLayer'),
    wmsLoader: document.getElementById('wmsLoader'),
    coordBtn: document.getElementById('coordBtn'),
    coordText: document.getElementById('coordText'),
    btnZoomIn: document.getElementById('btnZoomIn'),
    btnZoomOut: document.getElementById('btnZoomOut'),
    zoomReadout: document.getElementById('zoomReadout'),
    btnAddNote: document.getElementById('btnAddNote'),
    btnParcel: document.getElementById('btnParcel'),
    btnLayer: document.getElementById('btnLayer'),
    iconLayerSatellite: document.getElementById('iconLayerSatellite'),
    iconLayerStreet: document.getElementById('iconLayerStreet'),
    layerLabel: document.getElementById('layerLabel'),
    btnShot: document.getElementById('btnShot'),
    shotLabel: document.getElementById('shotLabel'),
    btnLocate: document.getElementById('btnLocate'),
    locateLabel: document.getElementById('locateLabel'),
    toast: document.getElementById('toast'),
    shutterFlash: document.getElementById('shutterFlash'),
    cleanStampTime: document.getElementById('cleanStampTime'),
    cleanStampCoords: document.getElementById('cleanStampCoords'),
    cleanBar: document.getElementById('cleanBar'),
    btnHideCleanBar: document.getElementById('btnHideCleanBar'),
    btnDownloadBaseOnly: document.getElementById('btnDownloadBaseOnly'),
    btnExitCleanMode: document.getElementById('btnExitCleanMode'),
    previewModal: document.getElementById('previewModal'),
    previewImage: document.getElementById('previewImage'),
    previewSubtitle: document.getElementById('previewSubtitle'),
    previewNote: document.getElementById('previewNote'),
    btnShareShot: document.getElementById('btnShareShot'),
    btnDownloadShot: document.getElementById('btnDownloadShot'),
    btnClosePreview: document.getElementById('btnClosePreview')
  };

  // =========================================================================
  // Map & Layers Initialization
  // =========================================================================
  const map = L.map('map', {
    center: CONFIG.defaultCenter,
    zoom: CONFIG.defaultZoom,
    minZoom: CONFIG.minZoom,
    maxZoom: CONFIG.maxSatelliteZoom,
    zoomControl: false,
    preferCanvas: true,
    tapTolerance: 15
  });

  L.control
    .scale({
      imperial: false,
      metric: true,
      position: 'bottomleft',
      maxWidth: 115
    })
    .addTo(map);

  const satelliteLayer = L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
    maxZoom: CONFIG.maxSatelliteZoom,
    crossOrigin: true,
    attribution: 'Google Hybrid'
  });

  const streetLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: CONFIG.maxStreetZoom,
    crossOrigin: true,
    attribution: '&copy; OpenStreetMap'
  });

  // TKGM WMS Parsel Katmanı (2x büyük yazılar + yüksek DPI + kontrast filtresi)
  const tkgmWmsLayer = L.tileLayer.wms(CONFIG.tkgmWmsUrl, {
    layers: 'TKGM:parseller',
    format: 'image/png',
    transparent: true,
    version: '1.1.1',
    tileSize: 512,
    zoomOffset: -1,
    format_options: 'dpi:180',
    className: 'tkgm-belirgin',
    maxZoom: CONFIG.maxSatelliteZoom,
    zIndex: 500
  });

  satelliteLayer.addTo(map);
  tkgmWmsLayer.addTo(map);

  // =========================================================================
  // Application State
  // =========================================================================
  const state = {
    isSatellite: true,
    isParcelVisible: true,
    isLocating: false,
    isCapturing: false,
    isCleanMode: false,
    userPosition: null, // { lat, lng, accuracy }
    userMarker: null,
    userPulse: null,
    accuracyCircle: null,
    lastShotBlob: null,
    lastShotUrl: null,
    lastShotFileName: null,
    toastTimer: null,
    wmsLoaderTimer: null,
    notes: [],
    selectedNoteId: null,
    nextNoteId: 1
  };

  // =========================================================================
  // Utility Helpers
  // =========================================================================
  function showToast(message, variant = 'default', duration = 2600) {
    clearTimeout(state.toastTimer);
    els.toast.textContent = message;
    els.toast.className = 'toast glass-panel';
    if (variant === 'success') els.toast.classList.add('toast--success');
    if (variant === 'warn') els.toast.classList.add('toast--warn');

    // Force reflow so rapid toasts animate cleanly
    void els.toast.offsetWidth;
    els.toast.classList.add('is-visible');

    state.toastTimer = setTimeout(() => {
      els.toast.classList.remove('is-visible');
    }, duration);
  }

  function triggerShutterFlash() {
    els.shutterFlash.classList.add('is-flashing');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        els.shutterFlash.classList.remove('is-flashing');
      });
    });
  }

  function formatCoords(lat, lng) {
    return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }

  function getFormattedDateTime() {
    const now = new Date();
    const gun = String(now.getDate()).padStart(2, '0');
    const ay = String(now.getMonth() + 1).padStart(2, '0');
    const yil = now.getFullYear();
    const saat = String(now.getHours()).padStart(2, '0');
    const dk = String(now.getMinutes()).padStart(2, '0');
    const sn = String(now.getSeconds()).padStart(2, '0');
    return {
      label: `${gun}.${ay}.${yil}  ${saat}:${dk}:${sn}`,
      fileName: `saha-harita-${yil}${ay}${gun}-${saat}${dk}${sn}.png`
    };
  }

  function getStampCoordLine() {
    if (state.userPosition) {
      const { lat, lng, accuracy } = state.userPosition;
      const accText = Number.isFinite(accuracy) ? ` (±${Math.round(accuracy)} m)` : '';
      return `GPS: ${formatCoords(lat, lng)}${accText}`;
    }
    const center = map.getCenter();
    return `Merkez: ${formatCoords(center.lat, center.lng)} • Z${map.getZoom()}`;
  }

  function updateCoordinateHud() {
    if (state.userPosition) {
      const { lat, lng, accuracy } = state.userPosition;
      const accText = Number.isFinite(accuracy) ? ` • ±${Math.round(accuracy)}m` : '';
      els.coordText.textContent = `${formatCoords(lat, lng)}${accText}`;
      els.coordBtn.classList.add('has-gps');
    } else {
      const center = map.getCenter();
      els.coordText.textContent = formatCoords(center.lat, center.lng);
      els.coordBtn.classList.remove('has-gps');
    }
  }

  function updateZoomUi() {
    const z = map.getZoom();
    const activeMax = state.isSatellite ? CONFIG.maxSatelliteZoom : CONFIG.maxStreetZoom;
    els.zoomReadout.textContent = String(z);
    els.btnZoomIn.disabled = z >= activeMax;
    els.btnZoomOut.disabled = z <= CONFIG.minZoom;
  }

  function isTouchMobile() {
    return window.matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  }

  // =========================================================================
  // WMS Loading Indicator
  // =========================================================================
  tkgmWmsLayer.on('loading', () => {
    if (!state.isParcelVisible) return;
    els.wmsLoader.classList.add('is-loading');
    clearTimeout(state.wmsLoaderTimer);
    state.wmsLoaderTimer = setTimeout(() => {
      els.wmsLoader.classList.remove('is-loading');
    }, 9000);
  });

  tkgmWmsLayer.on('load', () => {
    clearTimeout(state.wmsLoaderTimer);
    els.wmsLoader.classList.remove('is-loading');
  });

  // =========================================================================
  // Map Events & Controls
  // =========================================================================
  map.on('zoomend', () => {
    updateZoomUi();
    updateCoordinateHud();
    if (state.isCleanMode) {
      els.cleanStampCoords.textContent = getStampCoordLine();
    }
  });

  map.on('moveend', () => {
    if (!state.userPosition) {
      updateCoordinateHud();
    }
    if (state.isCleanMode) {
      els.cleanStampCoords.textContent = getStampCoordLine();
    }
  });

  // 1. Zoom + / -
  els.btnZoomIn.addEventListener('click', () => map.zoomIn());
  els.btnZoomOut.addEventListener('click', () => map.zoomOut());

  // 2. Copy Coordinates
  els.coordBtn.addEventListener('click', async () => {
    const coords = state.userPosition
      ? formatCoords(state.userPosition.lat, state.userPosition.lng)
      : formatCoords(map.getCenter().lat, map.getCenter().lng);

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(coords);
        showToast(`Koordinat kopyalandı: ${coords}`, 'success', 2000);
      } else {
        showToast(coords, 'default', 2200);
      }
    } catch {
      showToast(coords, 'default', 2200);
    }
  });

  // 3. Base Layer Toggle (Uydu / Yol)
  els.btnLayer.addEventListener('click', () => {
    if (state.isSatellite) {
      map.removeLayer(satelliteLayer);
      streetLayer.addTo(map);
      map.setMaxZoom(CONFIG.maxStreetZoom);
      if (map.getZoom() > CONFIG.maxStreetZoom) {
        map.setZoom(CONFIG.maxStreetZoom);
      }
      state.isSatellite = false;
      els.layerLabel.textContent = 'Yol';
      els.iconLayerSatellite.classList.add('is-hidden');
      els.iconLayerStreet.classList.remove('is-hidden');
      showToast('Yol haritasına geçildi', 'default', 1600);
    } else {
      map.removeLayer(streetLayer);
      satelliteLayer.addTo(map);
      map.setMaxZoom(CONFIG.maxSatelliteZoom);
      state.isSatellite = true;
      els.layerLabel.textContent = 'Uydu';
      els.iconLayerStreet.classList.add('is-hidden');
      els.iconLayerSatellite.classList.remove('is-hidden');
      showToast('Uydu görünümüne geçildi', 'default', 1600);
    }

    if (state.isParcelVisible) {
      tkgmWmsLayer.bringToFront();
    }
    updateZoomUi();
  });

  // 4. TKGM Parcel Overlay Toggle
  els.btnParcel.addEventListener('click', () => {
    if (state.isParcelVisible) {
      map.removeLayer(tkgmWmsLayer);
      state.isParcelVisible = false;
      els.btnParcel.classList.remove('is-active');
      els.btnParcel.setAttribute('aria-pressed', 'false');
      els.wmsLoader.classList.remove('is-loading');
      showToast('TKGM parsel katmanı gizlendi', 'default', 1600);
    } else {
      tkgmWmsLayer.addTo(map);
      tkgmWmsLayer.bringToFront();
      state.isParcelVisible = true;
      els.btnParcel.classList.add('is-active');
      els.btnParcel.setAttribute('aria-pressed', 'true');
      showToast('TKGM parsel katmanı açıldı', 'default', 1600);
    }
  });

  // 5. Geolocation (Mevcut Konumu Bul)
  function renderUserPosition(lat, lng, accuracy) {
    if (state.userMarker) map.removeLayer(state.userMarker);
    if (state.userPulse) map.removeLayer(state.userPulse);
    if (state.accuracyCircle) map.removeLayer(state.accuracyCircle);

    state.accuracyCircle = L.circle([lat, lng], {
      radius: accuracy,
      color: '#38bdf8',
      weight: 1.5,
      opacity: 0.75,
      fillColor: '#0ea5e9',
      fillOpacity: 0.14
    }).addTo(map);

    state.userPulse = L.circleMarker([lat, lng], {
      radius: 13,
      color: '#38bdf8',
      weight: 2,
      fillOpacity: 0,
      className: 'gps-pulse-ring',
      interactive: false
    }).addTo(map);

    state.userMarker = L.circleMarker([lat, lng], {
      radius: 7.5,
      color: '#ffffff',
      weight: 3,
      fillColor: '#0ea5e9',
      fillOpacity: 1
    }).addTo(map);
  }

  els.btnLocate.addEventListener('click', () => {
    if (state.isLocating) return;

    if (!navigator.geolocation) {
      showToast('Tarayıcınız konum özelliğini desteklemiyor.', 'warn', 3200);
      return;
    }

    if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      showToast('Konum için güvenli bağlantı (HTTPS) gereklidir.', 'warn', 3400);
      return;
    }

    state.isLocating = true;
    els.btnLocate.classList.add('is-locating');
    els.locateLabel.textContent = 'Aranıyor...';

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lng, accuracy } = pos.coords;
        state.userPosition = { lat, lng, accuracy };
        renderUserPosition(lat, lng, accuracy);

        const targetZoom = Math.min(
          Math.max(map.getZoom(), 18),
          state.isSatellite ? CONFIG.maxSatelliteZoom : CONFIG.maxStreetZoom
        );
        map.flyTo([lat, lng], targetZoom, { duration: 0.9 });

        state.isLocating = false;
        els.btnLocate.classList.remove('is-locating');
        els.btnLocate.classList.add('is-located');
        els.locateLabel.textContent = 'Konumum';
        updateCoordinateHud();

        const accLabel = Number.isFinite(accuracy) ? ` (±${Math.round(accuracy)} m)` : '';
        showToast(`Konumunuz bulundu${accLabel}`, 'success', 2400);
      },
      (err) => {
        state.isLocating = false;
        els.btnLocate.classList.remove('is-locating');
        els.locateLabel.textContent = 'Konumum';

        let msg = 'Konum alınamadı.';
        if (err.code === err.PERMISSION_DENIED) {
          msg = 'Konum izni reddedildi. Tarayıcı ayarlarından izin verin.';
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          msg = 'GPS sinyali alınamıyor. Açık alanda tekrar deneyin.';
        } else if (err.code === err.TIMEOUT) {
          msg = 'Konum isteği zaman aşımına uğradı. Tekrar dokunun.';
        }
        showToast(msg, 'warn', 3600);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 5000
      }
    );
  });

  // =========================================================================
  // Direct High-DPI Canvas Map Composer & Screenshot Export
  // =========================================================================
  async function fetchTileAsImage(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CONFIG.tileFetchTimeoutMs);

    try {
      const response = await fetch(url, { mode: 'cors', cache: 'no-store', signal: controller.signal });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);

      return await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(objectUrl);
          resolve(img);
        };
        img.onerror = (e) => {
          URL.revokeObjectURL(objectUrl);
          reject(e);
        };
        img.src = objectUrl;
      });
    } finally {
      clearTimeout(timer);
    }
  }

  function getVisibleTileDescriptors(layer, mapRect) {
    const container = layer.getContainer();
    if (!container) return [];
    const imgs = container.querySelectorAll('img.leaflet-tile');
    const items = [];

    imgs.forEach((img) => {
      if (!img.complete || img.naturalWidth === 0) return;
      const rect = img.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      if (
        rect.right < mapRect.left ||
        rect.left > mapRect.right ||
        rect.bottom < mapRect.top ||
        rect.top > mapRect.bottom
      ) {
        return;
      }
      items.push({
        img,
        src: img.currentSrc || img.src,
        dx: rect.left - mapRect.left,
        dy: rect.top - mapRect.top,
        dw: rect.width,
        dh: rect.height
      });
    });

    return items;
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
    } else {
      const radius = Math.min(r, w / 2, h / 2);
      ctx.moveTo(x + radius, y);
      ctx.arcTo(x + w, y, x + w, y + h, radius);
      ctx.arcTo(x + w, y + h, x, y + h, radius);
      ctx.arcTo(x, y + h, x, y, radius);
      ctx.arcTo(x, y, x + w, y, radius);
      ctx.closePath();
    }
  }

  function drawUserMarkerOnCanvas(ctx, dpr) {
    if (!state.userPosition) return;
    const { lat, lng } = state.userPosition;
    const centerPt = map.latLngToContainerPoint([lat, lng]);
    const cx = centerPt.x * dpr;
    const cy = centerPt.y * dpr;

    // Accuracy circle at exact projected radius
    if (state.accuracyCircle) {
      const bounds = state.accuracyCircle.getBounds();
      const eastPt = map.latLngToContainerPoint([lat, bounds.getEast()]);
      const radiusPx = Math.max(12 * dpr, Math.abs(eastPt.x - centerPt.x) * dpr);

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(14, 165, 233, 0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();
      ctx.restore();
    }

    // Soft outer halo
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 14 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(14, 165, 233, 0.28)';
    ctx.fill();

    // Main GPS dot with crisp white border
    ctx.beginPath();
    ctx.arc(cx, cy, 8 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = '#0ea5e9';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3 * dpr;
    ctx.stroke();
    ctx.restore();
  }

  function drawMapOverlaysOnCanvas(ctx, width, height, dpr, dt) {
    const pad = Math.round(16 * dpr);

    // 1. Subtle North Compass Badge (Top-Right)
    const compassR = Math.round(18 * dpr);
    const compassX = width - pad - compassR;
    const compassY = pad + compassR;

    ctx.save();
    ctx.beginPath();
    ctx.arc(compassX, compassY, compassR, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1.2 * dpr;
    ctx.stroke();

    // Red-tipped north triangle
    ctx.beginPath();
    ctx.moveTo(compassX, compassY - compassR * 0.62);
    ctx.lineTo(compassX - compassR * 0.24, compassY - compassR * 0.1);
    ctx.lineTo(compassX + compassR * 0.24, compassY - compassR * 0.1);
    ctx.closePath();
    ctx.fillStyle = '#38bdf8';
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = `700 ${Math.round(10 * dpr)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('K', compassX, compassY + compassR * 0.34);
    ctx.restore();

    // 2. Metric Scale Bar (Bottom-Left) matching live Leaflet scale
    const scaleLineEl = document.querySelector('.leaflet-control-scale-line');
    if (scaleLineEl) {
      const scaleText = scaleLineEl.textContent.trim();
      const scaleWidth = Math.max(54, scaleLineEl.getBoundingClientRect().width) * dpr;
      const scaleH = Math.round(22 * dpr);
      const sx = pad;
      const sy = height - pad - scaleH;

      ctx.save();
      drawRoundedRect(ctx, sx, sy, scaleWidth, scaleH, 6 * dpr);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = `600 ${Math.round(11 * dpr)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(scaleText, sx + scaleWidth / 2, sy + scaleH / 2 + 0.5 * dpr);
      ctx.restore();
    }

    // 3. Field Timestamp & Coordinate Stamp (Bottom-Right)
    const coordLine = getStampCoordLine();
    const timeFontPx = Math.round(Math.max(13, Math.min(16, (width / dpr) * 0.032)) * dpr);
    const subFontPx = Math.round(timeFontPx * 0.8);

    ctx.save();
    ctx.font = `700 ${timeFontPx}px "JetBrains Mono", monospace`;
    const timeW = ctx.measureText(dt.label).width;
    ctx.font = `500 ${subFontPx}px "JetBrains Mono", monospace`;
    const coordW = ctx.measureText(coordLine).width;

    const innerPadX = Math.round(13 * dpr);
    const innerPadY = Math.round(9 * dpr);
    const lineGap = Math.round(4 * dpr);
    const boxW = Math.max(timeW, coordW) + innerPadX * 2;
    const boxH = timeFontPx + subFontPx + lineGap + innerPadY * 2;
    const bx = width - boxW - pad;
    const by = height - boxH - pad;

    drawRoundedRect(ctx, bx, by, boxW, boxH, 10 * dpr);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.62)';
    ctx.lineWidth = 1.5 * dpr;
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';

    ctx.fillStyle = '#f8fafc';
    ctx.font = `700 ${timeFontPx}px "JetBrains Mono", monospace`;
    ctx.fillText(dt.label, bx + boxW - innerPadX, by + innerPadY);

    ctx.fillStyle = '#bae6fd';
    ctx.font = `500 ${subFontPx}px "JetBrains Mono", monospace`;
    ctx.fillText(coordLine, bx + boxW - innerPadX, by + innerPadY + timeFontPx + lineGap);
    ctx.restore();
  }

  async function composeMapScreenshot({ baseOnly = false } = {}) {
    const mapRect = els.map.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(mapRect.width * dpr);
    canvas.height = Math.round(mapRect.height * dpr);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#0b1120';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // 1. Draw active base layer tiles
    const activeBase = state.isSatellite ? satelliteLayer : streetLayer;
    const baseTiles = getVisibleTileDescriptors(activeBase, mapRect);

    for (const tile of baseTiles) {
      try {
        ctx.drawImage(tile.img, tile.dx * dpr, tile.dy * dpr, tile.dw * dpr, tile.dh * dpr);
      } catch {
        // Fallback: fetch tile cleanly via CORS if direct drawImage failed
        try {
          const cleanImg = await fetchTileAsImage(tile.src);
          ctx.drawImage(cleanImg, tile.dx * dpr, tile.dy * dpr, tile.dw * dpr, tile.dh * dpr);
        } catch {
          // Skip unavailable tile
        }
      }
    }

    // 2. Fetch and draw visible TKGM WMS parcel tiles with contrast filter
    let wmsCorsBlocked = false;
    let wmsAttempted = 0;

    if (state.isParcelVisible && !baseOnly) {
      const wmsTiles = getVisibleTileDescriptors(tkgmWmsLayer, mapRect);
      wmsAttempted = wmsTiles.length;

      if (wmsTiles.length > 0) {
        const fetched = await Promise.allSettled(
          wmsTiles.map(async (tile) => {
            const cleanImg = await fetchTileAsImage(tile.src);
            return { tile, cleanImg };
          })
        );

        let drawnCount = 0;
        ctx.save();
        if ('filter' in ctx) {
          ctx.filter = CONFIG.tkgmFilterCss;
        }
        for (const result of fetched) {
          if (result.status === 'fulfilled') {
            const { tile, cleanImg } = result.value;
            ctx.drawImage(cleanImg, tile.dx * dpr, tile.dy * dpr, tile.dw * dpr, tile.dh * dpr);
            drawnCount += 1;
          }
        }
        ctx.restore();

        if (drawnCount === 0) {
          wmsCorsBlocked = true;
        }
      }
    }

    // If TKGM WMS blocked CORS reads, activate Clean Capture Mode instead of saving without parcels
    if (wmsCorsBlocked && wmsAttempted > 0 && !baseOnly) {
      return { status: 'cors_blocked' };
    }

    // 3. Draw GPS location marker & accuracy circle
    drawUserMarkerOnCanvas(ctx, dpr);

    // 4. Draw user's floating transparent orange notes
    drawNotesOnCanvas(ctx, mapRect, dpr);

    // 5. Draw North arrow, Scale bar, Date/Time & Coordinate Stamp
    const dt = getFormattedDateTime();
    drawMapOverlaysOnCanvas(ctx, canvas.width, canvas.height, dpr, dt);

    // 6. Export PNG Blob
    const blob = await new Promise((resolve, reject) => {
      try {
        canvas.toBlob((b) => {
          if (b) resolve(b);
          else reject(new Error('PNG oluşturulamadı.'));
        }, 'image/png');
      } catch (err) {
        reject(err);
      }
    });

    return {
      status: 'ok',
      blob,
      dt,
      baseOnly
    };
  }

  // =========================================================================
  // Floating Transparent Map Notes (Instagram-Style)
  // =========================================================================
  const NOTE_MIN_FONT = 14;
  const NOTE_MAX_FONT = 72;
  const NOTE_DEFAULT_FONT = 28;

  function clampNumber(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function updateNotesIndicator() {
    els.btnAddNote.classList.toggle('has-notes', state.notes.length > 0);
  }

  function positionNoteElement(note) {
    const padX = 36;
    const padY = 36;
    note.x = clampNumber(note.x, padX, Math.max(padX, window.innerWidth - padX));
    note.y = clampNumber(note.y, padY, Math.max(padY, window.innerHeight - padY));
    note.el.style.left = `${note.x}px`;
    note.el.style.top = `${note.y}px`;
    note.el.classList.toggle('toolbar-below', note.y < 120);
  }

  function applyNoteFontSize(note, nextSize) {
    note.fontSize = Math.round(clampNumber(nextSize, NOTE_MIN_FONT, NOTE_MAX_FONT));
    note.textEl.style.fontSize = `${note.fontSize}px`;
    note.inputEl.style.fontSize = `${note.fontSize}px`;
    const strokePx = Math.max(2.5, note.fontSize * 0.13);
    note.textEl.style.webkitTextStrokeWidth = `${strokePx}px`;
    note.inputEl.style.webkitTextStrokeWidth = `${strokePx}px`;
    autoSizeNoteInput(note);
  }

  function autoSizeNoteInput(note) {
    const input = note.inputEl;
    const raw = input.value || input.placeholder || 'Not yaz...';
    const longestLine = raw.split('\n').reduce((m, line) => Math.max(m, line.length), 6);
    const maxW = Math.min(window.innerWidth * 0.82, 490);
    const estW = clampNumber(longestLine * note.fontSize * 0.64 + 28, 150, maxW);
    input.style.width = `${Math.round(estW)}px`;
    input.style.height = 'auto';
    input.style.height = `${Math.max(Math.ceil(note.fontSize * 1.25), input.scrollHeight)}px`;
  }

  function removeNote(note) {
    const idx = state.notes.indexOf(note);
    if (idx !== -1) state.notes.splice(idx, 1);
    if (state.selectedNoteId === note.id) {
      state.selectedNoteId = null;
    }
    note.el.remove();
    updateNotesIndicator();
  }

  function finishEditingNote(note, { keepSelected = false } = {}) {
    if (!note) return;
    note.text = note.inputEl.value.trim();
    note.el.classList.remove('is-editing');
    note.editBtn.textContent = 'Düzenle';
    note.editBtn.classList.remove('note-tool-btn--done');

    if (!note.text) {
      removeNote(note);
      return;
    }

    note.textEl.textContent = note.text;
    if (keepSelected) {
      note.el.classList.add('is-selected');
      state.selectedNoteId = note.id;
    } else {
      note.el.classList.remove('is-selected');
      if (state.selectedNoteId === note.id) {
        state.selectedNoteId = null;
      }
    }
    positionNoteElement(note);
  }

  function deselectAllNotes() {
    // Copy array because empty notes get removed during finishEditingNote
    [...state.notes].forEach((note) => {
      if (note.el.classList.contains('is-editing')) {
        finishEditingNote(note, { keepSelected: false });
      } else {
        note.el.classList.remove('is-selected');
      }
    });
    state.selectedNoteId = null;
  }

  function selectNote(note) {
    [...state.notes].forEach((other) => {
      if (other !== note) {
        if (other.el.classList.contains('is-editing')) {
          finishEditingNote(other, { keepSelected: false });
        } else {
          other.el.classList.remove('is-selected');
        }
      }
    });
    state.selectedNoteId = note.id;
    note.el.classList.add('is-selected');
    positionNoteElement(note);
  }

  function startEditingNote(note) {
    selectNote(note);
    note.el.classList.add('is-editing');
    note.inputEl.value = note.text;
    note.editBtn.textContent = 'Tamam';
    note.editBtn.classList.add('note-tool-btn--done');
    autoSizeNoteInput(note);
    positionNoteElement(note);

    requestAnimationFrame(() => {
      note.inputEl.focus();
      const len = note.inputEl.value.length;
      try {
        note.inputEl.setSelectionRange(len, len);
      } catch {
        // Ignore selection range errors on unsupported inputs
      }
    });
  }

  function createFloatingNote() {
    deselectAllNotes();

    const offset = (state.notes.length % 4) * 26;
    const note = {
      id: state.nextNoteId++,
      x: Math.round(window.innerWidth / 2),
      y: Math.round(window.innerHeight * 0.38) + offset,
      fontSize: NOTE_DEFAULT_FONT,
      text: '',
      el: null,
      textEl: null,
      inputEl: null,
      editBtn: null
    };

    const el = document.createElement('div');
    el.className = 'map-note';
    el.dataset.noteId = String(note.id);

    // Compact floating mini-toolbar: A-, A+, Edit/Done, Delete
    const toolbar = document.createElement('div');
    toolbar.className = 'note-toolbar';

    const btnSmaller = document.createElement('button');
    btnSmaller.type = 'button';
    btnSmaller.className = 'note-tool-btn';
    btnSmaller.textContent = 'A−';
    btnSmaller.title = 'Yazıyı küçült';

    const btnLarger = document.createElement('button');
    btnLarger.type = 'button';
    btnLarger.className = 'note-tool-btn';
    btnLarger.textContent = 'A+';
    btnLarger.title = 'Yazıyı büyüt';

    const btnEdit = document.createElement('button');
    btnEdit.type = 'button';
    btnEdit.className = 'note-tool-btn note-tool-btn--done';
    btnEdit.textContent = 'Tamam';

    const btnDelete = document.createElement('button');
    btnDelete.type = 'button';
    btnDelete.className = 'note-tool-btn note-tool-btn--delete';
    btnDelete.setAttribute('aria-label', 'Notu sil');
    btnDelete.title = 'Notu sil';
    btnDelete.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';

    toolbar.append(btnSmaller, btnLarger, btnEdit, btnDelete);

    const textEl = document.createElement('div');
    textEl.className = 'map-note-text';

    const inputEl = document.createElement('textarea');
    inputEl.className = 'map-note-input';
    inputEl.rows = 1;
    inputEl.placeholder = 'Not yaz...';
    inputEl.spellcheck = false;
    inputEl.setAttribute('aria-label', 'Harita not metni');

    const resizeHandle = document.createElement('button');
    resizeHandle.type = 'button';
    resizeHandle.className = 'note-resize-handle';
    resizeHandle.setAttribute('aria-label', 'Notu büyüt veya küçült');
    resizeHandle.title = 'Sürükleyerek büyüt / küçült';
    resizeHandle.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';

    el.append(toolbar, textEl, inputEl, resizeHandle);

    note.el = el;
    note.textEl = textEl;
    note.inputEl = inputEl;
    note.editBtn = btnEdit;

    // Prevent toolbar clicks from triggering drag, map pan, or losing textarea focus on resize
    toolbar.addEventListener('pointerdown', (e) => e.stopPropagation());
    btnSmaller.addEventListener('pointerdown', (e) => e.preventDefault());
    btnLarger.addEventListener('pointerdown', (e) => e.preventDefault());

    btnSmaller.addEventListener('click', (e) => {
      e.stopPropagation();
      applyNoteFontSize(note, note.fontSize - 4);
    });

    btnLarger.addEventListener('click', (e) => {
      e.stopPropagation();
      applyNoteFontSize(note, note.fontSize + 4);
    });

    btnEdit.addEventListener('click', (e) => {
      e.stopPropagation();
      if (el.classList.contains('is-editing')) {
        finishEditingNote(note, { keepSelected: false });
      } else {
        startEditingNote(note);
      }
    });

    btnDelete.addEventListener('click', (e) => {
      e.stopPropagation();
      removeNote(note);
    });

    inputEl.addEventListener('pointerdown', (e) => e.stopPropagation());
    inputEl.addEventListener('input', () => {
      note.text = inputEl.value;
      autoSizeNoteInput(note);
    });

    // Corner handle drag-to-resize
    resizeHandle.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      resizeHandle.setPointerCapture(e.pointerId);

      const startDist = Math.max(24, Math.hypot(e.clientX - note.x, e.clientY - note.y));
      const startFont = note.fontSize;

      const onMove = (ev) => {
        const currDist = Math.max(12, Math.hypot(ev.clientX - note.x, ev.clientY - note.y));
        applyNoteFontSize(note, startFont * (currDist / startDist));
      };

      const onEnd = () => {
        resizeHandle.removeEventListener('pointermove', onMove);
        resizeHandle.removeEventListener('pointerup', onEnd);
        resizeHandle.removeEventListener('pointercancel', onEnd);
      };

      resizeHandle.addEventListener('pointermove', onMove);
      resizeHandle.addEventListener('pointerup', onEnd);
      resizeHandle.addEventListener('pointercancel', onEnd);
    });

    // Drag to move + 2-finger pinch to resize + tap again to edit
    const activePointers = new Map();
    let dragState = null;
    let pinchState = null;

    el.addEventListener('pointerdown', (e) => {
      if (el.classList.contains('is-editing')) return;
      if (e.target.closest('.note-toolbar') || e.target.closest('.note-resize-handle')) return;

      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 1) {
        const wasAlreadySelected = state.selectedNoteId === note.id;
        selectNote(note);
        dragState = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          originX: note.x,
          originY: note.y,
          moved: false,
          wasAlreadySelected
        };
      } else if (activePointers.size === 2) {
        // Two-finger pinch resize (Instagram style)
        const pts = [...activePointers.values()];
        pinchState = {
          startDist: Math.max(16, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)),
          startFont: note.fontSize
        };
        dragState = null;
        el.classList.remove('is-dragging');
      }
    });

    el.addEventListener('pointermove', (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pinchState && activePointers.size === 2) {
        const pts = [...activePointers.values()];
        const currDist = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
        applyNoteFontSize(note, pinchState.startFont * (currDist / pinchState.startDist));
        return;
      }

      if (dragState && dragState.pointerId === e.pointerId) {
        const dx = e.clientX - dragState.startX;
        const dy = e.clientY - dragState.startY;
        if (!dragState.moved && Math.hypot(dx, dy) > 6) {
          dragState.moved = true;
          el.classList.add('is-dragging');
        }
        if (dragState.moved) {
          note.x = dragState.originX + dx;
          note.y = dragState.originY + dy;
          positionNoteElement(note);
        }
      }
    });

    const handlePointerEnd = (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.delete(e.pointerId);

      if (pinchState && activePointers.size < 2) {
        pinchState = null;
      }

      if (dragState && dragState.pointerId === e.pointerId) {
        const shouldEdit = !dragState.moved && dragState.wasAlreadySelected;
        dragState = null;
        el.classList.remove('is-dragging');
        if (shouldEdit) {
          startEditingNote(note);
        }
      }
    };

    el.addEventListener('pointerup', handlePointerEnd);
    el.addEventListener('pointercancel', handlePointerEnd);

    // Double-click desktop shortcut to jump straight into editing
    el.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      if (!el.classList.contains('is-editing')) {
        startEditingNote(note);
      }
    });

    els.notesLayer.appendChild(el);
    state.notes.push(note);
    applyNoteFontSize(note, note.fontSize);
    positionNoteElement(note);
    updateNotesIndicator();
    startEditingNote(note);
  }

  function wrapCanvasTextLines(ctx, text, maxWidth) {
    const paragraphs = text.split('\n');
    const lines = [];

    paragraphs.forEach((paragraph) => {
      if (!paragraph) {
        lines.push('');
        return;
      }
      const words = paragraph.split(/(\s+)/);
      let current = '';

      words.forEach((word) => {
        const candidate = current + word;
        if (ctx.measureText(candidate).width <= maxWidth || !current) {
          if (ctx.measureText(candidate).width <= maxWidth) {
            current = candidate;
          } else {
            // Break extra-long single word cleanly
            for (const ch of word) {
              if (ctx.measureText(current + ch).width > maxWidth && current) {
                lines.push(current);
                current = ch;
              } else {
                current += ch;
              }
            }
          }
        } else {
          lines.push(current.trimEnd());
          current = word.trimStart();
        }
      });

      if (current !== '') {
        lines.push(current.trimEnd());
      }
    });

    return lines;
  }

  function drawNotesOnCanvas(ctx, mapRect, dpr) {
    if (!state.notes.length) return;

    state.notes.forEach((note) => {
      const text = (note.text || '').trim();
      if (!text) return;

      const textRect = note.textEl.getBoundingClientRect();
      if (textRect.width <= 0 || textRect.height <= 0) return;

      const computed = window.getComputedStyle(note.textEl);
      const fontSize = parseFloat(computed.fontSize) || note.fontSize;
      const lineHeight = parseFloat(computed.lineHeight) || fontSize * 1.18;

      const centerX = (textRect.left - mapRect.left + textRect.width / 2) * dpr;
      const startY = (textRect.top - mapRect.top) * dpr;
      const maxWidth = (textRect.width + 6) * dpr;
      const lineHeightPx = lineHeight * dpr;

      ctx.save();
      ctx.font = `800 ${fontSize * dpr}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;

      const lines = wrapCanvasTextLines(ctx, text, maxWidth);
      const strokeWidth = Math.max(3.5, fontSize * 0.14) * dpr;

      lines.forEach((line, idx) => {
        const y = startY + idx * lineHeightPx;

        // Crisp dark outline + drop shadow for maximum outdoor contrast
        ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
        ctx.shadowBlur = 8 * dpr;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 2 * dpr;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.94)';
        ctx.lineWidth = strokeWidth;
        ctx.strokeText(line, centerX, y);

        // Bold vibrant bright-orange fill
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = '#ff8c1a';
        ctx.fillText(line, centerX, y);
      });

      ctx.restore();
    });
  }

  els.btnAddNote.addEventListener('click', (e) => {
    e.stopPropagation();
    createFloatingNote();
  });

  // Tap outside notes to finish editing & deselect cleanly
  document.addEventListener('pointerdown', (e) => {
    if (!state.notes.length) return;
    if (e.target.closest('.map-note') || e.target.closest('#btnAddNote')) return;
    deselectAllNotes();
  });

  window.addEventListener('resize', () => {
    state.notes.forEach((note) => positionNoteElement(note));
  });

  // =========================================================================
  // Preview Modal, Download & Web Share API
  // =========================================================================
  function triggerPngDownload(url, fileName) {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function closePreviewModal() {
    els.previewModal.classList.remove('is-open');
  }

  function openPreviewModal(blob, dt, { baseOnly = false } = {}) {
    if (state.lastShotUrl) {
      URL.revokeObjectURL(state.lastShotUrl);
    }
    const url = URL.createObjectURL(blob);
    state.lastShotBlob = blob;
    state.lastShotUrl = url;
    state.lastShotFileName = dt.fileName;

    els.previewImage.src = url;
    els.previewSubtitle.textContent = `${dt.label} • ${getStampCoordLine()}`;

    if (baseOnly) {
      els.previewNote.textContent = 'Not: TKGM sunucusu nedeniyle yalnızca altlık harita ve konum dışa aktarıldı.';
      els.previewNote.classList.remove('is-hidden');
    } else {
      els.previewNote.classList.add('is-hidden');
    }

    // Check if device supports sharing PNG files (WhatsApp, Galeri, Mail etc.)
    let canShareFiles = false;
    try {
      const testFile = new File([blob], dt.fileName, { type: 'image/png' });
      canShareFiles = Boolean(navigator.canShare && navigator.canShare({ files: [testFile] }));
    } catch {
      canShareFiles = false;
    }

    if (canShareFiles) {
      els.btnShareShot.classList.remove('is-hidden');
      els.btnDownloadShot.classList.remove('sheet-btn--primary');
    } else {
      els.btnShareShot.classList.add('is-hidden');
      els.btnDownloadShot.classList.add('sheet-btn--primary');
    }

    els.previewModal.classList.add('is-open');

    // On desktop, auto-download immediately for true 1-click workflow
    if (!isTouchMobile()) {
      triggerPngDownload(url, dt.fileName);
      showToast('Ekran görüntüsü indirildi', 'success', 2200);
    }
  }

  els.btnDownloadShot.addEventListener('click', () => {
    if (!state.lastShotUrl || !state.lastShotFileName) return;
    triggerPngDownload(state.lastShotUrl, state.lastShotFileName);
    showToast('PNG kaydedildi', 'success', 2000);
  });

  els.btnShareShot.addEventListener('click', async () => {
    if (!state.lastShotBlob || !state.lastShotFileName) return;
    try {
      const file = new File([state.lastShotBlob], state.lastShotFileName, { type: 'image/png' });
      await navigator.share({
        title: 'Saha Harita Ekran Görüntüsü',
        text: getStampCoordLine(),
        files: [file]
      });
    } catch (err) {
      if (err && err.name !== 'AbortError') {
        showToast('Paylaşım açılamadı, PNG İndir kullanabilirsiniz.', 'warn', 2600);
      }
    }
  });

  els.btnClosePreview.addEventListener('click', closePreviewModal);
  els.previewModal.addEventListener('click', (e) => {
    if (e.target === els.previewModal) closePreviewModal();
  });

  // =========================================================================
  // Clean Capture Mode (Seamless Fallback When TKGM Blocks CORS)
  // =========================================================================
  function enterCleanCaptureMode() {
    deselectAllNotes();
    const dt = getFormattedDateTime();
    els.cleanStampTime.textContent = dt.label;
    els.cleanStampCoords.textContent = getStampCoordLine();
    els.cleanBar.classList.remove('is-bar-hidden');
    state.isCleanMode = true;
    document.body.classList.add('clean-capture-mode');
  }

  function exitCleanCaptureMode() {
    state.isCleanMode = false;
    document.body.classList.remove('clean-capture-mode');
    els.cleanBar.classList.remove('is-bar-hidden');
  }

  els.btnHideCleanBar.addEventListener('click', (e) => {
    e.stopPropagation();
    els.cleanBar.classList.add('is-bar-hidden');
    showToast('Kontrolleri geri getirmek için haritaya dokunun', 'default', 2000);
  });

  els.btnExitCleanMode.addEventListener('click', (e) => {
    e.stopPropagation();
    exitCleanCaptureMode();
  });

  els.btnDownloadBaseOnly.addEventListener('click', async (e) => {
    e.stopPropagation();
    exitCleanCaptureMode();
    await handleCapture({ baseOnly: true });
  });

  // Tap map while clean bar is hidden to bring the bar back
  map.on('click', () => {
    if (state.isCleanMode && els.cleanBar.classList.contains('is-bar-hidden')) {
      els.cleanBar.classList.remove('is-bar-hidden');
    }
  });

  // =========================================================================
  // Screenshot Action Handler
  // =========================================================================
  async function handleCapture({ baseOnly = false } = {}) {
    if (state.isCapturing) return;
    deselectAllNotes();
    await new Promise((resolve) => requestAnimationFrame(resolve));

    state.isCapturing = true;
    els.btnShot.disabled = true;
    els.shotLabel.textContent = 'Hazırlanıyor...';

    try {
      const result = await composeMapScreenshot({ baseOnly });
      if (result.status === 'cors_blocked') {
        enterCleanCaptureMode();
      } else {
        triggerShutterFlash();
        openPreviewModal(result.blob, result.dt, { baseOnly: result.baseOnly });
      }
    } catch (err) {
      console.error('Ekran görüntüsü hatası:', err);
      enterCleanCaptureMode();
    } finally {
      state.isCapturing = false;
      els.btnShot.disabled = false;
      els.shotLabel.textContent = 'Ekran Fotosu';
    }
  }

  els.btnShot.addEventListener('click', () => handleCapture());

  // =========================================================================
  // Keyboard Shortcuts (Desktop Convenience)
  // =========================================================================
  document.addEventListener('keydown', (e) => {
    const activeTag = document.activeElement && document.activeElement.tagName;
    const isTypingInInput = activeTag === 'TEXTAREA' || activeTag === 'INPUT';

    if (e.key === 'Escape') {
      if (isTypingInInput || state.selectedNoteId !== null) {
        deselectAllNotes();
      } else if (els.previewModal.classList.contains('is-open')) {
        closePreviewModal();
      } else if (state.isCleanMode) {
        exitCleanCaptureMode();
      }
      return;
    }

    if (isTypingInInput) return;

    if (e.key === '+' || e.key === '=') {
      map.zoomIn();
    } else if (e.key === '-') {
      map.zoomOut();
    }
  });

  // Initial HUD sync
  updateZoomUi();
  updateCoordinateHud();
  }

  window.initSahaHarita = initSahaHarita;
  initSahaHarita();
})();
