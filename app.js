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
      tileFetchTimeoutMs: 6500,
      storageKey: 'saha_harita_saved_v1'
    };

    const NOTE_MIN_FONT = 14;
    const NOTE_MAX_FONT = 72;
    const NOTE_DEFAULT_FONT = 28;

    // =========================================================================
    // DOM References
    // =========================================================================
    const els = {
      map: document.getElementById('map'),
      wmsLoader: document.getElementById('wmsLoader'),
      coordBtn: document.getElementById('coordBtn'),
      coordText: document.getElementById('coordText'),
      btnClearSaved: document.getElementById('btnClearSaved'),
      savedCountLabel: document.getElementById('savedCountLabel'),
      btnZoomIn: document.getElementById('btnZoomIn'),
      btnZoomOut: document.getElementById('btnZoomOut'),
      zoomReadout: document.getElementById('zoomReadout'),
      btnLayer: document.getElementById('btnLayer'),
      iconLayerSatellite: document.getElementById('iconLayerSatellite'),
      iconLayerStreet: document.getElementById('iconLayerStreet'),
      layerLabel: document.getElementById('layerLabel'),
      btnParcel: document.getElementById('btnParcel'),
      btnShot: document.getElementById('btnShot'),
      shotLabel: document.getElementById('shotLabel'),
      btnLocate: document.getElementById('btnLocate'),
      locateLabel: document.getElementById('locateLabel'),
      btnAddNote: document.getElementById('btnAddNote'),
      btnAddPoint: document.getElementById('btnAddPoint'),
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
    // Map, Native Panes & Layers Initialization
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

    // Native Leaflet panes inside .leaflet-map-pane so points & notes are
    // physically welded to the map transform on every pan, fling, and zoom
    const pointsPane = map.createPane('pointsPane');
    pointsPane.style.zIndex = '650';
    const notesPane = map.createPane('notesPane');
    notesPane.style.zIndex = '660';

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

    // TKGM WMS Parsel Katmanı:
    // Yakın zoomda (Z>=18) büyük/net dpi:160, uzaklaşırken (Z17->Z15) minNativeZoom:17 + dpi:100
    // ile GeoServer ölçek eşiğinin (1:5000) altında kalarak Ada/Parsel yazılarını korur.
    const TkgmAdaParselWms = L.TileLayer.WMS.extend({
      getTileUrl: function (coords) {
        const prevFormatOpts = this.wmsParams.format_options;
        this.wmsParams.format_options = coords.z >= 18 ? 'dpi:160' : 'dpi:100';
        const url = L.TileLayer.WMS.prototype.getTileUrl.call(this, coords);
        this.wmsParams.format_options = prevFormatOpts;
        return url;
      }
    });

    const tkgmWmsLayer = new TkgmAdaParselWms(CONFIG.tkgmWmsUrl, {
      layers: 'TKGM:parseller',
      format: 'image/png',
      transparent: true,
      version: '1.1.1',
      tileSize: 512,
      zoomOffset: -1,
      format_options: 'dpi:100',
      className: 'tkgm-belirgin',
      minNativeZoom: 17,
      minZoom: 15,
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
      notes: [], // { id, lat, lng, fontSize, text, marker, el, textEl, inputEl, editBtn }
      points: [], // { id, lat, lng, label, marker, badgeEl }
      selectedNoteId: null,
      nextNoteId: 1,
      nextPointId: 1
    };

    // =========================================================================
    // Utility Helpers
    // =========================================================================
    function clampNumber(val, min, max) {
      return Math.min(max, Math.max(min, val));
    }

    function pauseMapInteraction() {
      map.dragging.disable();
      if (map.touchZoom) map.touchZoom.disable();
      if (map.doubleClickZoom) map.doubleClickZoom.disable();
    }

    function resumeMapInteraction() {
      map.dragging.enable();
      if (map.touchZoom) map.touchZoom.enable();
      if (map.doubleClickZoom) map.doubleClickZoom.enable();
    }

    function showToast(message, variant = 'default', duration = 2600) {
      clearTimeout(state.toastTimer);
      els.toast.textContent = message;
      els.toast.className = 'toast glass-panel';
      if (variant === 'success') els.toast.classList.add('toast--success');
      if (variant === 'warn') els.toast.classList.add('toast--warn');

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

    async function copyText(text, successMsg) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          showToast(successMsg || `Kopyalandı: ${text}`, 'success', 2000);
        } else {
          showToast(text, 'default', 2200);
        }
      } catch {
        showToast(text, 'default', 2200);
      }
    }

    // =========================================================================
    // Persistent Local Storage (Notes & Points Saved on Device)
    // =========================================================================
    function updateSavedItemsHud() {
      const savedNotesCount = state.notes.filter((n) => (n.text || '').trim().length > 0).length;
      const savedPointsCount = state.points.length;
      const total = savedNotesCount + savedPointsCount;

      els.btnAddNote.classList.toggle('has-items', savedNotesCount > 0);
      els.btnAddPoint.classList.toggle('has-items', savedPointsCount > 0);

      if (total > 0) {
        els.savedCountLabel.textContent = `Temizle (${total})`;
        els.btnClearSaved.classList.remove('is-hidden');
      } else {
        els.btnClearSaved.classList.add('is-hidden');
      }
    }

    function saveDataToStorage() {
      try {
        const payload = {
          notes: state.notes
            .filter((n) => (n.text || '').trim().length > 0)
            .map((n) => ({
              id: n.id,
              lat: Number(n.lat),
              lng: Number(n.lng),
              fontSize: n.fontSize,
              baseZoom: Number(n.baseZoom),
              text: n.text.trim()
            })),
          points: state.points.map((p) => ({
            id: p.id,
            lat: Number(p.lat),
            lng: Number(p.lng),
            baseZoom: Number(p.baseZoom),
            label: p.label
          }))
        };
        localStorage.setItem(CONFIG.storageKey, JSON.stringify(payload));
      } catch {
        // Ignore storage quota or private-mode errors gracefully
      }
      updateSavedItemsHud();
    }

    function loadSavedDataFromStorage() {
      try {
        const raw = localStorage.getItem(CONFIG.storageKey);
        if (!raw) return;
        const data = JSON.parse(raw);
        if (!data || typeof data !== 'object') return;

        if (Array.isArray(data.points)) {
          data.points.forEach((p) => {
            if (typeof p.lat === 'number' && typeof p.lng === 'number') {
              createCustomPoint(p.lat, p.lng, {
                id: p.id,
                label: typeof p.label === 'string' && p.label.trim() ? p.label.trim() : undefined,
                baseZoom: typeof p.baseZoom === 'number' ? p.baseZoom : CONFIG.defaultZoom,
                skipSave: true
              });
            }
          });
        }

        if (Array.isArray(data.notes)) {
          data.notes.forEach((n) => {
            if (
              typeof n.lat === 'number' &&
              typeof n.lng === 'number' &&
              typeof n.text === 'string' &&
              n.text.trim()
            ) {
              createFloatingNote({
                id: n.id,
                lat: n.lat,
                lng: n.lng,
                fontSize: typeof n.fontSize === 'number' ? n.fontSize : NOTE_DEFAULT_FONT,
                baseZoom: typeof n.baseZoom === 'number' ? n.baseZoom : CONFIG.defaultZoom,
                text: n.text.trim(),
                startEditing: false,
                skipSave: true
              });
            }
          });
        }

        syncAllZoomScales();
        updateSavedItemsHud();
      } catch {
        // Ignore malformed storage entries
      }
    }

    // =========================================================================
    // Zoom-Proportional Scaling for Notes & Custom Points
    // =========================================================================
    const ZOOM_HIDE_SCALE = 0.10;
    const POINT_COMPACT_SCALE = 0.42;

    function getNoteZoomScale(baseZoom) {
      const z = map.getZoom();
      return clampNumber(Math.pow(2, z - baseZoom), 0, 4);
    }

    function getPointZoomScale(baseZoom) {
      const z = map.getZoom();
      return clampNumber(Math.pow(2, z - baseZoom), 0, 1.35);
    }

    function syncNoteZoomScale(note) {
      if (!note || !note.el) return;
      const isEditing = note.el.classList.contains('is-editing');
      const scale = isEditing ? 1 : getNoteZoomScale(note.baseZoom);
      const hidden = !isEditing && scale < ZOOM_HIDE_SCALE;

      note.el.classList.toggle('is-zoom-hidden', hidden);
      note.el.style.setProperty('--note-scale', String(scale));
      note.el.style.setProperty('--note-inv-scale', String(1 / Math.max(scale, 0.25)));
    }

    function syncPointZoomScale(point) {
      if (!point || !point.el) return;
      const scale = getPointZoomScale(point.baseZoom);
      const hidden = scale < ZOOM_HIDE_SCALE;

      point.el.classList.toggle('is-zoom-hidden', hidden);
      point.el.classList.toggle('is-compact', scale < POINT_COMPACT_SCALE);
      point.el.style.setProperty('--point-scale', String(scale));
      if (hidden && point.marker && point.marker.isPopupOpen()) {
        point.marker.closePopup();
      }
    }

    function syncAllZoomScales() {
      state.notes.forEach((n) => syncNoteZoomScale(n));
      state.points.forEach((p) => syncPointZoomScale(p));
    }

    els.btnClearSaved.addEventListener('click', () => {
      const total =
        state.notes.filter((n) => (n.text || '').trim().length > 0).length + state.points.length;
      if (total === 0) return;

      if (!window.confirm('Haritada kayıtlı tüm not ve noktalar silinsin mi?')) {
        return;
      }

      [...state.notes].forEach((n) => removeNote(n, { skipSave: true }));
      [...state.points].forEach((p) => removeCustomPoint(p, { skipSave: true }));
      saveDataToStorage();
      showToast('Tüm not ve noktalar temizlendi', 'default', 2200);
    });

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
    // Map Events & Primary Controls
    // =========================================================================
    map.on('zoom', () => {
      syncAllZoomScales();
    });

    map.on('zoomend', () => {
      updateZoomUi();
      updateCoordinateHud();
      syncAllZoomScales();
      updateSelectedNoteToolbarPlacement();
      if (state.isCleanMode) {
        els.cleanStampCoords.textContent = getStampCoordLine();
      }
    });

    map.on('moveend', () => {
      if (!state.userPosition) {
        updateCoordinateHud();
      }
      updateSelectedNoteToolbarPlacement();
      if (state.isCleanMode) {
        els.cleanStampCoords.textContent = getStampCoordLine();
      }
    });

    map.on('click', () => {
      if (state.isCleanMode && els.cleanBar.classList.contains('is-bar-hidden')) {
        els.cleanBar.classList.remove('is-bar-hidden');
      }
    });

    // 1. Zoom + / -
    els.btnZoomIn.addEventListener('click', () => map.zoomIn());
    els.btnZoomOut.addEventListener('click', () => map.zoomOut());

    // 2. Copy Coordinates
    els.coordBtn.addEventListener('click', () => {
      const coords = state.userPosition
        ? formatCoords(state.userPosition.lat, state.userPosition.lng)
        : formatCoords(map.getCenter().lat, map.getCenter().lng);
      copyText(coords, `Koordinat kopyalandı: ${coords}`);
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
        showToast('Yol haritasına geçildi', 'default', 1500);
      } else {
        map.removeLayer(streetLayer);
        satelliteLayer.addTo(map);
        map.setMaxZoom(CONFIG.maxSatelliteZoom);
        state.isSatellite = true;
        els.layerLabel.textContent = 'Uydu';
        els.iconLayerStreet.classList.add('is-hidden');
        els.iconLayerSatellite.classList.remove('is-hidden');
        showToast('Uydu görünümüne geçildi', 'default', 1500);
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
        els.btnParcel.classList.remove('is-parcel-active');
        els.btnParcel.setAttribute('aria-pressed', 'false');
        els.wmsLoader.classList.remove('is-loading');
        showToast('Parsel katmanı gizlendi', 'default', 1500);
      } else {
        tkgmWmsLayer.addTo(map);
        tkgmWmsLayer.bringToFront();
        state.isParcelVisible = true;
        els.btnParcel.classList.add('is-parcel-active');
        els.btnParcel.setAttribute('aria-pressed', 'true');
        showToast('Parsel katmanı açıldı', 'default', 1500);
      }
    });

    // 5. Geolocation (PWA & Mobile Bulletproof: watchPosition + Fallback + Watchdog)
    let locateReqId = 0;
    let locateStartedAt = 0;
    let geoWatchId = null;
    let geoFallbackTimer = null;
    let geoRefineTimer = null;
    let geoWatchdogTimer = null;

    function isStandalonePwa() {
      return (
        window.matchMedia('(display-mode: standalone)').matches ||
        window.navigator.standalone === true
      );
    }

    function clearLocateTimersAndWatch() {
      if (geoWatchId !== null && navigator.geolocation) {
        try {
          navigator.geolocation.clearWatch(geoWatchId);
        } catch {
          // Ignore clearWatch errors
        }
        geoWatchId = null;
      }
      clearTimeout(geoFallbackTimer);
      clearTimeout(geoRefineTimer);
      clearTimeout(geoWatchdogTimer);
      geoFallbackTimer = null;
      geoRefineTimer = null;
      geoWatchdogTimer = null;
    }

    function stopLocatingUi() {
      state.isLocating = false;
      els.btnLocate.classList.remove('is-locating');
      els.locateLabel.textContent = 'Konum';
    }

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

    function showPermissionDeniedMessage() {
      const msg = isStandalonePwa()
        ? 'Konum izni kapalı. Ayarlar → Konum Servisleri → Safari/Tarayıcı iznini açın.'
        : 'Konum izni reddedildi. Tarayıcı ayarlarından konum izni verin.';
      showToast(msg, 'warn', 4500);
    }

    function startLocateRequest() {
      if (!navigator.geolocation) {
        showToast('Tarayıcınız konum özelliğini desteklemiyor.', 'warn', 3200);
        return;
      }

      if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
        showToast('Konum için güvenli bağlantı (HTTPS) gereklidir.', 'warn', 3400);
        return;
      }

      // Allow user to retry cleanly if an earlier attempt is still pending (>1.5s)
      if (state.isLocating && Date.now() - locateStartedAt < 1500) {
        return;
      }

      clearLocateTimersAndWatch();
      const reqId = ++locateReqId;
      locateStartedAt = Date.now();
      state.isLocating = true;
      els.btnLocate.classList.add('is-locating');
      els.locateLabel.textContent = 'Arıyor...';

      let gotAnyFix = false;
      let didFly = false;
      let fallbackTriggered = false;

      const handleSuccess = (pos, { isFallback = false } = {}) => {
        if (reqId !== locateReqId) return;
        const { latitude: lat, longitude: lng, accuracy } = pos.coords;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        // If we already have a much better fix, ignore a worse late coarse fix
        if (
          gotAnyFix &&
          isFallback &&
          state.userPosition &&
          Number.isFinite(state.userPosition.accuracy) &&
          Number.isFinite(accuracy) &&
          accuracy > state.userPosition.accuracy
        ) {
          return;
        }

        gotAnyFix = true;
        clearTimeout(geoFallbackTimer);
        clearTimeout(geoWatchdogTimer);

        state.userPosition = { lat, lng, accuracy };
        renderUserPosition(lat, lng, accuracy);
        stopLocatingUi();
        els.btnLocate.classList.add('is-located');
        updateCoordinateHud();

        if (!didFly) {
          didFly = true;
          const targetZoom = Math.min(
            Math.max(map.getZoom(), 18),
            state.isSatellite ? CONFIG.maxSatelliteZoom : CONFIG.maxStreetZoom
          );
          map.flyTo([lat, lng], targetZoom, { duration: 0.9 });

          const accLabel = Number.isFinite(accuracy) ? ` (±${Math.round(accuracy)} m)` : '';
          showToast(`Konumunuz bulundu${accLabel}`, 'success', 2400);
        }

        // Stop watching once we have a crisp GPS lock (<= 35m) or finish background refinement after 5s
        if (!Number.isFinite(accuracy) || accuracy <= 35) {
          clearLocateTimersAndWatch();
        } else if (!geoRefineTimer) {
          geoRefineTimer = setTimeout(() => {
            if (reqId === locateReqId) {
              clearLocateTimersAndWatch();
            }
          }, 5000);
        }
      };

      const triggerCoarseFallback = () => {
        if (reqId !== locateReqId || gotAnyFix || fallbackTriggered) return;
        fallbackTriggered = true;

        try {
          navigator.geolocation.getCurrentPosition(
            (pos) => handleSuccess(pos, { isFallback: true }),
            (err) => {
              if (reqId !== locateReqId || gotAnyFix) return;
              if (err && err.code === err.PERMISSION_DENIED) {
                clearLocateTimersAndWatch();
                stopLocatingUi();
                showPermissionDeniedMessage();
              }
            },
            {
              enableHighAccuracy: false,
              maximumAge: 60000,
              timeout: 8500
            }
          );
        } catch {
          // Handled by hard watchdog
        }
      };

      // Stage 1: watchPosition wakes CoreLocation / FusedLocation reliably in standalone PWAs
      try {
        geoWatchId = navigator.geolocation.watchPosition(
          (pos) => handleSuccess(pos, { isFallback: false }),
          (err) => {
            if (reqId !== locateReqId || gotAnyFix) return;
            if (err && err.code === err.PERMISSION_DENIED) {
              clearLocateTimersAndWatch();
              stopLocatingUi();
              showPermissionDeniedMessage();
              return;
            }
            // On GPS unavailable or timeout, immediately try fast Wi-Fi/cell fallback
            triggerCoarseFallback();
          },
          {
            enableHighAccuracy: true,
            maximumAge: 15000,
            timeout: 10000
          }
        );
      } catch {
        triggerCoarseFallback();
      }

      // Stage 2: If high-accuracy GPS hasn't returned in 3.5s, launch fast network/Wi-Fi fallback
      geoFallbackTimer = setTimeout(() => {
        triggerCoarseFallback();
      }, 3500);

      // Stage 3: Hard JS Watchdog (prevents iOS/Android standalone PWA silent hang forever)
      geoWatchdogTimer = setTimeout(() => {
        if (reqId !== locateReqId || gotAnyFix) return;
        clearLocateTimersAndWatch();
        stopLocatingUi();

        const msg = isStandalonePwa()
          ? 'Uygulamada konum yanıt vermedi. Telefon Ayarları → Konum Servisleri iznini kontrol edip tekrar dokunun.'
          : 'Konum alınamadı. GPS açık olduğundan emin olup tekrar dokunun.';
        showToast(msg, 'warn', 4600);
      }, 13000);
    }

    els.btnLocate.addEventListener('click', () => {
      // MUST run synchronously inside the click gesture so iOS/Android standalone PWA
      // preserves user activation when triggering the native location permission prompt
      startLocateRequest();

      if (navigator.permissions && typeof navigator.permissions.query === 'function') {
        navigator.permissions
          .query({ name: 'geolocation' })
          .then((perm) => {
            if (perm.state === 'denied') {
              clearLocateTimersAndWatch();
              stopLocatingUi();
              showPermissionDeniedMessage();
            }
          })
          .catch(() => {});
      }
    });

    // Recover cleanly if user left the PWA (e.g., to open Location Settings) and returned
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.isLocating && Date.now() - locateStartedAt > 4000) {
        clearLocateTimersAndWatch();
        stopLocatingUi();
      }
    });

    // =========================================================================
    // Custom Points / Pins ("Nokta Ekle") — Direct Spawn + Smooth Touch Drag
    // =========================================================================
    function buildPointPopupElement(point) {
      const wrap = document.createElement('div');
      wrap.className = 'point-popup';

      const title = document.createElement('div');
      title.className = 'point-popup-title';
      title.textContent = point.label;

      const coords = document.createElement('div');
      coords.className = 'point-popup-coords';
      coords.textContent = formatCoords(point.lat, point.lng);

      const actions = document.createElement('div');
      actions.className = 'point-popup-actions';

      const btnRename = document.createElement('button');
      btnRename.type = 'button';
      btnRename.className = 'point-popup-btn';
      btnRename.textContent = 'Adlandır';
      btnRename.addEventListener('click', (e) => {
        e.stopPropagation();
        const nextName = window.prompt('Nokta adını girin:', point.label);
        if (nextName === null) return;
        const trimmed = nextName.trim();
        if (!trimmed) return;
        point.label = trimmed.slice(0, 32);
        if (point.badgeEl) point.badgeEl.textContent = point.label;
        point.marker.setPopupContent(buildPointPopupElement(point));
        saveDataToStorage();
      });

      const btnCopy = document.createElement('button');
      btnCopy.type = 'button';
      btnCopy.className = 'point-popup-btn';
      btnCopy.textContent = 'Kopyala';
      btnCopy.addEventListener('click', (e) => {
        e.stopPropagation();
        const text = formatCoords(point.lat, point.lng);
        copyText(text, `${point.label} kopyalandı: ${text}`);
      });

      const btnDelete = document.createElement('button');
      btnDelete.type = 'button';
      btnDelete.className = 'point-popup-btn point-popup-btn--danger';
      btnDelete.textContent = 'Sil';
      btnDelete.addEventListener('click', (e) => {
        e.stopPropagation();
        removeCustomPoint(point);
        showToast(`${point.label} silindi`, 'default', 1600);
      });

      actions.append(btnRename, btnCopy, btnDelete);
      wrap.append(title, coords, actions);
      return wrap;
    }

    function removeCustomPoint(point, { skipSave = false } = {}) {
      const idx = state.points.indexOf(point);
      if (idx !== -1) state.points.splice(idx, 1);
      if (point.marker) {
        map.removeLayer(point.marker);
      }
      if (!skipSave) saveDataToStorage();
    }

    function createCustomPoint(lat, lng, { id, label, baseZoom, skipSave = false } = {}) {
      const pointId = typeof id === 'number' ? id : state.nextPointId++;
      if (pointId >= state.nextPointId) {
        state.nextPointId = pointId + 1;
      }

      const pointLabel = label || `Nokta ${pointId}`;
      const point = {
        id: pointId,
        lat,
        lng,
        baseZoom: typeof baseZoom === 'number' ? baseZoom : map.getZoom(),
        label: pointLabel,
        marker: null,
        el: null,
        badgeEl: null
      };

      const markerEl = document.createElement('div');
      markerEl.className = 'custom-point-marker';
      markerEl.dataset.pointId = String(point.id);
      markerEl.innerHTML = `
        <svg class="custom-point-pin" width="32" height="38" viewBox="0 0 30 36" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M15 2C8.37 2 3 7.37 3 14C3 22.8 15 34 15 34C15 34 27 22.8 27 14C27 7.37 21.63 2 15 2Z" fill="#f43f5e" stroke="#ffffff" stroke-width="2.6" stroke-linejoin="round"/>
          <circle cx="15" cy="13.5" r="4.5" fill="#ffffff"/>
        </svg>
      `;
      const badgeEl = document.createElement('span');
      badgeEl.className = 'custom-point-badge';
      badgeEl.textContent = point.label;
      markerEl.appendChild(badgeEl);
      point.el = markerEl;
      point.badgeEl = badgeEl;

      const marker = L.marker([lat, lng], {
        pane: 'pointsPane',
        interactive: false,
        icon: L.divIcon({
          className: 'custom-point-wrapper',
          iconSize: [0, 0],
          iconAnchor: [0, 0],
          popupAnchor: [0, -36],
          html: ''
        })
      }).addTo(map);

      const containerEl = marker.getElement();
      containerEl.appendChild(markerEl);

      L.DomEvent.disableClickPropagation(markerEl);
      L.DomEvent.disableScrollPropagation(markerEl);

      marker.bindPopup(() => buildPointPopupElement(point), {
        closeButton: true,
        autoPanPadding: [24, 90]
      });

      // Unified touch & mouse drag directly updating Leaflet marker LatLng
      let dragCtx = null;

      markerEl.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.stopPropagation();
        e.preventDefault();
        deselectAllNotes();
        markerEl.setPointerCapture(e.pointerId);
        pauseMapInteraction();

        const mapRect = els.map.getBoundingClientRect();
        const startPt = map.latLngToContainerPoint([point.lat, point.lng]);
        dragCtx = {
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          offsetX: e.clientX - mapRect.left - startPt.x,
          offsetY: e.clientY - mapRect.top - startPt.y,
          moved: false
        };
      });

      markerEl.addEventListener('pointermove', (e) => {
        if (!dragCtx || dragCtx.pointerId !== e.pointerId) return;
        e.stopPropagation();

        const dist = Math.hypot(e.clientX - dragCtx.startClientX, e.clientY - dragCtx.startClientY);
        if (!dragCtx.moved && dist > 5) {
          dragCtx.moved = true;
          markerEl.classList.add('is-dragging');
          marker.closePopup();
          marker.setZIndexOffset(500);
        }

        if (dragCtx.moved) {
          const mapRect = els.map.getBoundingClientRect();
          const targetX = clampNumber(e.clientX - mapRect.left - dragCtx.offsetX, 16, mapRect.width - 16);
          const targetY = clampNumber(e.clientY - mapRect.top - dragCtx.offsetY, 16, mapRect.height - 16);
          const nextLatLng = map.containerPointToLatLng([targetX, targetY]);
          point.lat = nextLatLng.lat;
          point.lng = nextLatLng.lng;
          marker.setLatLng(nextLatLng);
        }
      });

      const finishPointPointer = (e) => {
        if (!dragCtx || dragCtx.pointerId !== e.pointerId) return;
        const wasMoved = dragCtx.moved;
        dragCtx = null;
        markerEl.classList.remove('is-dragging');
        marker.setZIndexOffset(0);
        resumeMapInteraction();

        if (wasMoved) {
          point.baseZoom = map.getZoom();
          syncPointZoomScale(point);
          saveDataToStorage();
        } else {
          marker.setPopupContent(buildPointPopupElement(point));
          marker.openPopup();
        }
      };

      markerEl.addEventListener('pointerup', finishPointPointer);
      markerEl.addEventListener('pointercancel', finishPointPointer);

      point.marker = marker;
      state.points.push(point);
      syncPointZoomScale(point);

      if (!skipSave) {
        saveDataToStorage();
      } else {
        updateSavedItemsHud();
      }

      return point;
    }

    els.btnAddPoint.addEventListener('click', (e) => {
      e.stopPropagation();
      deselectAllNotes();
      map.closePopup();

      // Drop new pin immediately in the center of the visible map (slight stagger if multiple)
      const mapRect = els.map.getBoundingClientRect();
      const offset = (state.points.length % 4) * 18;
      const spawnPt = L.point(
        Math.round(mapRect.width / 2) + offset,
        Math.round(mapRect.height * 0.45) + offset
      );
      const spawnLatLng = map.containerPointToLatLng(spawnPt);

      const point = createCustomPoint(spawnLatLng.lat, spawnLatLng.lng);
      showToast(`${point.label} eklendi — sürükleyip istediğiniz yere bırakın`, 'success', 2600);
    });

    // =========================================================================
    // Native Leaflet Geo-Locked Transparent Notes (Instagram-Style + Saved)
    // =========================================================================
    function updateNoteToolbarPlacement(note) {
      if (!note || !note.el) return;
      const pt = map.latLngToContainerPoint([note.lat, note.lng]);
      note.el.classList.toggle('toolbar-below', pt.y < 130);
    }

    function updateSelectedNoteToolbarPlacement() {
      if (state.selectedNoteId === null) return;
      const selected = state.notes.find((n) => n.id === state.selectedNoteId);
      if (selected) updateNoteToolbarPlacement(selected);
    }

    function applyNoteFontSize(note, nextSize, { skipSave = false } = {}) {
      note.fontSize = Math.round(clampNumber(nextSize, NOTE_MIN_FONT, NOTE_MAX_FONT));
      note.textEl.style.fontSize = `${note.fontSize}px`;
      note.inputEl.style.fontSize = `${note.fontSize}px`;
      const strokePx = Math.max(2.5, note.fontSize * 0.13);
      note.textEl.style.webkitTextStrokeWidth = `${strokePx}px`;
      note.inputEl.style.webkitTextStrokeWidth = `${strokePx}px`;
      autoSizeNoteInput(note);
      if (!skipSave && note.text.trim()) {
        saveDataToStorage();
      }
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

    function removeNote(note, { skipSave = false } = {}) {
      const idx = state.notes.indexOf(note);
      if (idx !== -1) state.notes.splice(idx, 1);
      if (state.selectedNoteId === note.id) {
        state.selectedNoteId = null;
      }
      if (note.marker) {
        map.removeLayer(note.marker);
      }
      if (!skipSave) {
        saveDataToStorage();
      } else {
        updateSavedItemsHud();
      }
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
        note.marker.setZIndexOffset(500);
        state.selectedNoteId = note.id;
      } else {
        note.el.classList.remove('is-selected');
        note.marker.setZIndexOffset(0);
        if (state.selectedNoteId === note.id) {
          state.selectedNoteId = null;
        }
      }
      syncNoteZoomScale(note);
      updateNoteToolbarPlacement(note);
      saveDataToStorage();
    }

    function deselectAllNotes() {
      [...state.notes].forEach((note) => {
        if (note.el.classList.contains('is-editing')) {
          finishEditingNote(note, { keepSelected: false });
        } else {
          note.el.classList.remove('is-selected');
          note.marker.setZIndexOffset(0);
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
            other.marker.setZIndexOffset(0);
          }
        }
      });
      state.selectedNoteId = note.id;
      note.el.classList.add('is-selected');
      note.marker.setZIndexOffset(500);
      updateNoteToolbarPlacement(note);
    }

    function normalizeNoteToCurrentZoom(note) {
      const currentZoom = map.getZoom();
      if (note.baseZoom === currentZoom) return;
      const scale = getNoteZoomScale(note.baseZoom);
      note.baseZoom = currentZoom;
      const visualSize = clampNumber(Math.round(note.fontSize * scale), NOTE_MIN_FONT, NOTE_MAX_FONT);
      applyNoteFontSize(note, visualSize, { skipSave: true });
      syncNoteZoomScale(note);
    }

    function startEditingNote(note) {
      selectNote(note);
      normalizeNoteToCurrentZoom(note);
      note.el.classList.add('is-editing');
      note.inputEl.value = note.text;
      note.editBtn.textContent = 'Tamam';
      note.editBtn.classList.add('note-tool-btn--done');
      autoSizeNoteInput(note);
      syncNoteZoomScale(note);
      updateNoteToolbarPlacement(note);

      requestAnimationFrame(() => {
        note.inputEl.focus();
        const len = note.inputEl.value.length;
        try {
          note.inputEl.setSelectionRange(len, len);
        } catch {
          // Ignore selection errors
        }
      });
    }

    function createFloatingNote({
      id,
      lat,
      lng,
      fontSize = NOTE_DEFAULT_FONT,
      baseZoom,
      text = '',
      startEditing = true,
      skipSave = false
    } = {}) {
      if (startEditing) {
        deselectAllNotes();
        map.closePopup();
      }

      let noteLat = lat;
      let noteLng = lng;
      if (typeof noteLat !== 'number' || typeof noteLng !== 'number') {
        const mapRect = els.map.getBoundingClientRect();
        const offset = (state.notes.length % 4) * 24;
        const anchorPt = L.point(
          Math.round(mapRect.width / 2),
          Math.round(mapRect.height * 0.38) + offset
        );
        const anchorLatLng = map.containerPointToLatLng(anchorPt);
        noteLat = anchorLatLng.lat;
        noteLng = anchorLatLng.lng;
      }

      const noteId = typeof id === 'number' ? id : state.nextNoteId++;
      if (noteId >= state.nextNoteId) {
        state.nextNoteId = noteId + 1;
      }

      const note = {
        id: noteId,
        lat: noteLat,
        lng: noteLng,
        fontSize,
        baseZoom: typeof baseZoom === 'number' ? baseZoom : map.getZoom(),
        text,
        marker: null,
        el: null,
        textEl: null,
        inputEl: null,
        editBtn: null
      };

      const el = document.createElement('div');
      el.className = 'map-note';
      el.dataset.noteId = String(note.id);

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
      btnEdit.className = 'note-tool-btn';
      btnEdit.textContent = startEditing ? 'Tamam' : 'Düzenle';
      if (startEditing) btnEdit.classList.add('note-tool-btn--done');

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
      textEl.textContent = note.text;

      const inputEl = document.createElement('textarea');
      inputEl.className = 'map-note-input';
      inputEl.rows = 1;
      inputEl.placeholder = 'Not yaz...';
      inputEl.spellcheck = false;
      inputEl.value = note.text;
      inputEl.setAttribute('aria-label', 'Harita not metni');

      const resizeHandle = document.createElement('button');
      resizeHandle.type = 'button';
      resizeHandle.className = 'note-resize-handle';
      resizeHandle.setAttribute('aria-label', 'Notu büyüt veya küçült');
      resizeHandle.title = 'Sürükleyerek büyüt / küçült';
      resizeHandle.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';

      el.append(toolbar, textEl, inputEl, resizeHandle);

      // Attach note directly as a native Leaflet marker inside notesPane
      const marker = L.marker([note.lat, note.lng], {
        pane: 'notesPane',
        interactive: false,
        icon: L.divIcon({
          className: 'map-note-marker-wrap',
          iconSize: [0, 0],
          iconAnchor: [0, 0],
          html: ''
        })
      }).addTo(map);

      marker.getElement().appendChild(el);
      L.DomEvent.disableClickPropagation(el);
      L.DomEvent.disableScrollPropagation(el);

      note.marker = marker;
      note.el = el;
      note.textEl = textEl;
      note.inputEl = inputEl;
      note.editBtn = btnEdit;

      toolbar.addEventListener('pointerdown', (e) => e.stopPropagation());
      btnSmaller.addEventListener('pointerdown', (e) => e.preventDefault());
      btnLarger.addEventListener('pointerdown', (e) => e.preventDefault());

      btnSmaller.addEventListener('click', (e) => {
        e.stopPropagation();
        normalizeNoteToCurrentZoom(note);
        applyNoteFontSize(note, note.fontSize - 4);
      });

      btnLarger.addEventListener('click', (e) => {
        e.stopPropagation();
        normalizeNoteToCurrentZoom(note);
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
      inputEl.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
      inputEl.addEventListener('input', () => {
        note.text = inputEl.value;
        autoSizeNoteInput(note);
      });

      // Corner handle drag-to-resize
      resizeHandle.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        normalizeNoteToCurrentZoom(note);
        resizeHandle.setPointerCapture(e.pointerId);
        pauseMapInteraction();

        const mapRect = els.map.getBoundingClientRect();
        const centerPt = map.latLngToContainerPoint([note.lat, note.lng]);
        const cx = mapRect.left + centerPt.x;
        const cy = mapRect.top + centerPt.y;
        const startDist = Math.max(24, Math.hypot(e.clientX - cx, e.clientY - cy));
        const startFont = note.fontSize;

        const onMove = (ev) => {
          const currDist = Math.max(12, Math.hypot(ev.clientX - cx, ev.clientY - cy));
          applyNoteFontSize(note, startFont * (currDist / startDist), { skipSave: true });
        };

        const onEnd = () => {
          resizeHandle.removeEventListener('pointermove', onMove);
          resizeHandle.removeEventListener('pointerup', onEnd);
          resizeHandle.removeEventListener('pointercancel', onEnd);
          resumeMapInteraction();
          saveDataToStorage();
        };

        resizeHandle.addEventListener('pointermove', onMove);
        resizeHandle.addEventListener('pointerup', onEnd);
        resizeHandle.addEventListener('pointercancel', onEnd);
      });

      // Unified touch & mouse drag (updates Leaflet marker LatLng directly) + 2-finger pinch resize
      const activePointers = new Map();
      let dragState = null;
      let pinchState = null;

      el.addEventListener('pointerdown', (e) => {
        if (el.classList.contains('is-editing')) return;
        if (e.target.closest('.note-toolbar') || e.target.closest('.note-resize-handle')) return;
        if (e.button !== 0 && e.pointerType === 'mouse') return;

        e.stopPropagation();
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        pauseMapInteraction();
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (activePointers.size === 1) {
          const wasAlreadySelected = state.selectedNoteId === note.id;
          selectNote(note);
          const mapRect = els.map.getBoundingClientRect();
          const originPt = map.latLngToContainerPoint([note.lat, note.lng]);
          dragState = {
            pointerId: e.pointerId,
            startClientX: e.clientX,
            startClientY: e.clientY,
            offsetX: e.clientX - mapRect.left - originPt.x,
            offsetY: e.clientY - mapRect.top - originPt.y,
            moved: false,
            wasAlreadySelected
          };
        } else if (activePointers.size === 2) {
          normalizeNoteToCurrentZoom(note);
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
        e.stopPropagation();
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (pinchState && activePointers.size === 2) {
          const pts = [...activePointers.values()];
          const currDist = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
          applyNoteFontSize(note, pinchState.startFont * (currDist / pinchState.startDist), { skipSave: true });
          return;
        }

        if (dragState && dragState.pointerId === e.pointerId) {
          const dist = Math.hypot(e.clientX - dragState.startClientX, e.clientY - dragState.startClientY);
          if (!dragState.moved && dist > 6) {
            dragState.moved = true;
            el.classList.add('is-dragging');
          }
          if (dragState.moved) {
            const mapRect = els.map.getBoundingClientRect();
            const targetX = clampNumber(e.clientX - mapRect.left - dragState.offsetX, 20, mapRect.width - 20);
            const targetY = clampNumber(e.clientY - mapRect.top - dragState.offsetY, 20, mapRect.height - 20);
            const nextLatLng = map.containerPointToLatLng([targetX, targetY]);
            note.lat = nextLatLng.lat;
            note.lng = nextLatLng.lng;
            marker.setLatLng(nextLatLng);
            updateNoteToolbarPlacement(note);
          }
        }
      });

      const handlePointerEnd = (e) => {
        if (!activePointers.has(e.pointerId)) return;
        activePointers.delete(e.pointerId);

        if (activePointers.size === 0) {
          resumeMapInteraction();
        }

        if (pinchState && activePointers.size < 2) {
          pinchState = null;
          saveDataToStorage();
        }

        if (dragState && dragState.pointerId === e.pointerId) {
          const wasMoved = dragState.moved;
          const shouldEdit = !wasMoved && dragState.wasAlreadySelected;
          dragState = null;
          el.classList.remove('is-dragging');
          if (wasMoved) {
            saveDataToStorage();
          } else if (shouldEdit) {
            startEditingNote(note);
          }
        }
      };

      el.addEventListener('pointerup', handlePointerEnd);
      el.addEventListener('pointercancel', handlePointerEnd);

      el.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        if (!el.classList.contains('is-editing')) {
          startEditingNote(note);
        }
      });

      state.notes.push(note);
      applyNoteFontSize(note, note.fontSize, { skipSave: true });
      syncNoteZoomScale(note);
      updateNoteToolbarPlacement(note);

      if (startEditing) {
        startEditingNote(note);
      } else if (!skipSave) {
        saveDataToStorage();
      } else {
        updateSavedItemsHud();
      }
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

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, 14 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(14, 165, 233, 0.28)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, 8 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = '#0ea5e9';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3 * dpr;
      ctx.stroke();
      ctx.restore();
    }

    function drawCustomPointsOnCanvas(ctx, mapRect, dpr) {
      if (!state.points.length) return;

      state.points.forEach((point) => {
        const scale = getPointZoomScale(point.baseZoom);
        if (scale < ZOOM_HIDE_SCALE) return;

        const pt = map.latLngToContainerPoint([point.lat, point.lng]);
        if (pt.x < -50 || pt.x > mapRect.width + 50 || pt.y < -60 || pt.y > mapRect.height + 60) {
          return;
        }

        const x = pt.x * dpr;
        const y = pt.y * dpr;
        const r = 11.5 * dpr;
        const pinH = 31 * dpr;
        const headY = -pinH + r;

        ctx.save();
        ctx.translate(x, y);
        ctx.scale(scale, scale);

        ctx.shadowColor = 'rgba(2, 6, 23, 0.65)';
        ctx.shadowBlur = 7 * dpr;
        ctx.shadowOffsetY = 2.5 * dpr;

        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(-r * 1.1, -pinH * 0.35, -r, headY + r * 0.2, -r, headY);
        ctx.arc(0, headY, r, Math.PI, 0, false);
        ctx.bezierCurveTo(r, headY + r * 0.2, r * 1.1, -pinH * 0.35, 0, 0);
        ctx.closePath();

        ctx.fillStyle = '#f43f5e';
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5 * dpr;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, headY, 4.3 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();

        if (point.label && scale >= POINT_COMPACT_SCALE) {
          const fontSize = Math.round(11 * dpr);
          ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
          const textW = ctx.measureText(point.label).width;
          const padX = 7 * dpr;
          const badgeW = textW + padX * 2;
          const badgeH = 20 * dpr;
          const bx = -badgeW / 2;
          const by = 4 * dpr;

          drawRoundedRect(ctx, bx, by, badgeW, badgeH, 6 * dpr);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(244, 63, 94, 0.75)';
          ctx.lineWidth = 1.2 * dpr;
          ctx.stroke();

          ctx.fillStyle = '#fff1f2';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(point.label, 0, by + badgeH / 2 + 0.5 * dpr);
        }

        ctx.restore();
      });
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

        const scale = getNoteZoomScale(note.baseZoom);
        if (scale < ZOOM_HIDE_SCALE) return;

        const textRect = note.textEl.getBoundingClientRect();
        if (textRect.width <= 0 || textRect.height <= 0) return;
        if (
          textRect.right < mapRect.left ||
          textRect.left > mapRect.right ||
          textRect.bottom < mapRect.top ||
          textRect.top > mapRect.bottom
        ) {
          return;
        }

        const computed = window.getComputedStyle(note.textEl);
        const baseFontSize = parseFloat(computed.fontSize) || note.fontSize;
        const baseLineHeight = parseFloat(computed.lineHeight) || baseFontSize * 1.18;
        const effFontSize = baseFontSize * scale;
        const effLineHeight = baseLineHeight * scale;

        const centerX = (textRect.left - mapRect.left + textRect.width / 2) * dpr;
        const startY = (textRect.top - mapRect.top) * dpr;
        const maxWidth = (textRect.width + 6) * dpr;
        const lineHeightPx = effLineHeight * dpr;

        ctx.save();
        ctx.font = `800 ${effFontSize * dpr}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;

        const lines = wrapCanvasTextLines(ctx, text, maxWidth);
        const strokeWidth = Math.max(1.2, Math.max(3.5, baseFontSize * 0.14) * scale) * dpr;

        lines.forEach((line, idx) => {
          const y = startY + idx * lineHeightPx;

          ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
          ctx.shadowBlur = Math.max(2, 8 * scale) * dpr;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = Math.max(0.5, 2 * scale) * dpr;
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.94)';
          ctx.lineWidth = strokeWidth;
          ctx.strokeText(line, centerX, y);

          ctx.shadowColor = 'transparent';
          ctx.fillStyle = '#ff8c1a';
          ctx.fillText(line, centerX, y);
        });

        ctx.restore();
      });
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

      // 2. Metric Scale Bar (Bottom-Left)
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

      // 1. Base layer tiles
      const activeBase = state.isSatellite ? satelliteLayer : streetLayer;
      const baseTiles = getVisibleTileDescriptors(activeBase, mapRect);

      for (const tile of baseTiles) {
        try {
          ctx.drawImage(tile.img, tile.dx * dpr, tile.dy * dpr, tile.dw * dpr, tile.dh * dpr);
        } catch {
          try {
            const cleanImg = await fetchTileAsImage(tile.src);
            ctx.drawImage(cleanImg, tile.dx * dpr, tile.dy * dpr, tile.dw * dpr, tile.dh * dpr);
          } catch {
            // Skip unavailable tile
          }
        }
      }

      // 2. TKGM WMS parcel tiles with contrast filter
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

      if (wmsCorsBlocked && wmsAttempted > 0 && !baseOnly) {
        return { status: 'cors_blocked' };
      }

      // 3. GPS location marker & accuracy circle
      drawUserMarkerOnCanvas(ctx, dpr);

      // 4. Custom marked points (coral-red pins + labels)
      drawCustomPointsOnCanvas(ctx, mapRect, dpr);

      // 5. Geo-locked floating orange notes
      drawNotesOnCanvas(ctx, mapRect, dpr);

      // 6. North arrow, Scale bar, Date/Time & Coordinate Stamp
      const dt = getFormattedDateTime();
      drawMapOverlaysOnCanvas(ctx, canvas.width, canvas.height, dpr, dt);

      // 7. Export PNG Blob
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
        els.previewNote.textContent =
          'Not: TKGM sunucusu nedeniyle yalnızca altlık harita, not/nokta ve konum dışa aktarıldı.';
        els.previewNote.classList.remove('is-hidden');
      } else {
        els.previewNote.classList.add('is-hidden');
      }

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
      map.closePopup();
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

    // =========================================================================
    // Screenshot Action Handler
    // =========================================================================
    async function handleCapture({ baseOnly = false } = {}) {
      if (state.isCapturing) return;
      deselectAllNotes();
      map.closePopup();
      await new Promise((resolve) => requestAnimationFrame(resolve));

      state.isCapturing = true;
      els.btnShot.disabled = true;
      els.shotLabel.textContent = '...';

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
        els.shotLabel.textContent = 'Kaydet';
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

    // Initial HUD sync & restore saved notes/points from device storage
    updateZoomUi();
    updateCoordinateHud();
    loadSavedDataFromStorage();
  }

  window.initSahaHarita = initSahaHarita;
  initSahaHarita();
})();
