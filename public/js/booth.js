(() => {
  "use strict";

  const TOTAL_SHOTS = 3;
  const DEFAULT_COUNTDOWN = 3;

  const FILTER_CSS = {
    none: "none",
    bw: "grayscale(1) contrast(1.1)",
    sepia: "sepia(0.8) saturate(1.2) contrast(1.05)",
    vintage: "sepia(0.4) saturate(1.3) contrast(1.15) brightness(1.05) hue-rotate(-10deg)",
    cool: "saturate(1.1) contrast(1.05) hue-rotate(140deg) brightness(1.02)",
  };

  const FILTER_CLASS = {
    none: "",
    bw: "f-bw",
    sepia: "f-sepia",
    vintage: "f-vintage",
    cool: "f-cool",
  };

  // Nama filter yang dikirim ke API analytics (harus sama dengan allowedFilters di server).
  const FILTER_LABEL = {
    none: "Normal",
    bw: "B&W",
    sepia: "Sepia",
    vintage: "Vintage",
    cool: "Cool Blue",
  };

  const landingView = document.getElementById("landingView");
  const boothView = document.getElementById("boothView");
  const curtainOverlay = document.getElementById("curtainOverlay");

  const enterBoothBtn = document.getElementById("landingStartBtn")
    || document.getElementById("enterBoothBtn");
  const exitBoothBtn = document.getElementById("exitBoothBtn");

  const video = document.getElementById("video");
  const captureCanvas = document.getElementById("captureCanvas");
  const stripCanvas = document.getElementById("stripCanvas");
  const stripEmpty = document.getElementById("stripEmpty");
  const stripPaper = document.getElementById("stripPaper");

  const startBtn = document.getElementById("startBtn");
  const cameraMessage = document.getElementById("cameraMessage");
  const cameraMessageText = document.getElementById("cameraMessageText");
  const shutterBtn = document.getElementById("shutterBtn");
  const downloadBtn = document.getElementById("downloadBtn");
  const retakeBtn = document.getElementById("retakeBtn");
  const continueEditBtn = document.getElementById("continueEditBtn");
  const captureStep = document.getElementById("captureStep");
  const editingStep = document.getElementById("editingStep");
  const stripResult = document.getElementById("stripResult");
  const editingPreview = document.getElementById("editingPreview");
  const backToCaptureBtn = document.getElementById("backToCaptureBtn");

  const countdownEl = document.getElementById("countdown");
  const countdownSelect = document.getElementById("countdownSelect");
  const captionInput = document.getElementById("stripCaption");
  const showDateInput = document.getElementById("showDate");
  const customFrameColor = document.getElementById("customFrameColor");
  const flashEl = document.getElementById("flash");
  const hintEl = document.getElementById("hint");

  const filterButtons = Array.from(document.querySelectorAll(".filter"));
  const colorButtons = Array.from(document.querySelectorAll(".color-btn"));
  const shotSlots = Array.from(document.querySelectorAll(".shot-slot"));
  const removeButtons = Array.from(document.querySelectorAll(".remove-shot-btn"));
  const viewButtons = Array.from(document.querySelectorAll(".view-shot-btn"));

  const photoModal = document.getElementById("photoModal");
  const modalImage = document.getElementById("modalImage");
  const closeModalBtn = document.getElementById("closeModalBtn");

  const uploadBtn = document.getElementById("uploadBtn");
  const uploadInput = document.getElementById("uploadInput");

  let currentStream = null;
  let currentStripBg = "#fdf6ec";
  let currentFilter = "none";
  let activeSlot = 0;
  let isCapturing = false;

  let shots = Array(TOTAL_SHOTS).fill(null);
  let originalShots = Array(TOTAL_SHOTS).fill(null);
  let slotFilters = Array(TOTAL_SHOTS).fill("none");

  let captureDate = null;
  let captureSession = 0;
  let cameraRequestId = 0;
  let audioCtx = null;

  let editing = false;
  let sessionRecorded = false;
  let transitioning = false;
  let cameraPending = false;
  // Sticker coordinates are normalized to the full strip, not screen pixels.
  const STICKER_ASSETS = [
    ["Star 1", "bintang 1.png"], ["Star 2", "bintang 2.png"],
    ["Flower", "bunga.png"], ["Dice", "dadu.png"],
    ["Disco ball", "disco ball.png"], ["Orange burst", "dor oren.png"],
    ["Gummy", "gummy.png"], ["Button", "kancing.png"],
    ["Vintage camera", "kamera 1.png"], ["Film camera", "kamera 2.png"],
    ["Clapperboard", "papan film.png"], ["Golden key", "kunci.png"],
    ["Retro phone", "phone.png"], ["Paper boat", "perahu.png"],
    ["Megaphone", "toak.png"], ["Pink beads", "manik.png"],
    ["Heart", "stickers/heart.svg"], ["Sparkles", "stickers/sparkles.svg"],
    ["Bow", "stickers/bow.svg"], ["Smiley", "stickers/smiley.svg"]
  ];
  let stickers = [];
  let selectedSticker = null;
  let stickerGeneration = 0;
  let pendingSticker = false;
  let drag = null;
  let stickerUI = null;
  let sharedBusy = false;
  let sharedUploadBusy = false;
  let sharedSignature = null;
  let sharedTimer = null;
  const STICKER_API = "/api/stickers";

  // GET: retrieve the same server-side collection for every user.
  async function loadSharedStickers() {
    if (!stickerUI || sharedBusy) return;
    sharedBusy = true;
    stickerUI.reload.disabled = true;
    try {
      const response = await fetch(STICKER_API, {cache: "no-store"});
      if (!response.ok) throw new Error(`GET failed (${response.status})`);
      const {stickers: list} = await response.json();
      if (!Array.isArray(list)) throw new Error("Invalid API response");
      const signature = JSON.stringify(list);
      if (signature !== sharedSignature) {
        stickerUI.shared.replaceChildren();
        list.forEach(({name, imageUrl}) => {
          // Only use our server's image endpoint (same-origin canvas export).
          if (!/^\/api\/stickers\/[a-f0-9-]{36}\/image$/.test(imageUrl)) return;
          makeStickerButton(stickerUI.shared, name, imageUrl);
        });
        sharedSignature = signature;
      }
      stickerUI.sharedStatus.textContent = `${list.length} shared stickers`;
    } catch (error) {
      stickerUI.sharedStatus.textContent = "Shared library unavailable. Start the API server and retry.";
      console.warn(error);
    } finally {
      sharedBusy = false;
      stickerUI.reload.disabled = false;
      syncStickerUI();
    }
  }

  // POST: send the selected file to the shared SQLite database.
  async function uploadSharedSticker() {
    if (sharedUploadBusy || !stickerUI) return;
    const file = stickerUI.file.files[0];
    const status = stickerUI.uploadStatus;
    if (!file) { status.textContent = "Choose an image first."; return; }
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      status.textContent = "Use PNG, JPG or WEBP (maximum 2 MB)."; return;
    }
    if (!stickerUI.consent.checked) { status.textContent = "Confirm public sharing first."; return; }
    sharedUploadBusy = true;
    stickerUI.upload.disabled = true;
    status.textContent = "Uploading…";
    try {
      const name = file.name.replace(/\.[^.]+$/, "").slice(0, 60);
      const response = await fetch(`${STICKER_API}?name=${encodeURIComponent(name)}`, {
        method: "POST",
        headers: {"Content-Type": file.type, "X-Share-Consent": "yes"},
        body: file
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Upload failed");
      status.textContent = data.duplicate ? "Already in the shared library." : "Published! Other users can now load this sticker.";
      stickerUI.file.value = "";
      stickerUI.consent.checked = false;
      await loadSharedStickers();
    } catch (error) {
      status.textContent = error.message || "Upload failed. Try again.";
    } finally {
      sharedUploadBusy = false;
      stickerUI.upload.disabled = false;
    }
  }

  function makeStickerButton(palette, name, src) {
    const b = document.createElement("button");
    b.type = "button";
    b.title = name;
    b.setAttribute("aria-label", "Add " + name);
    const img = document.createElement("img");
    img.src = src; img.alt = name; img.loading = "lazy";
    b.append(img);
    b.addEventListener("click", () => { stickerUI.error.textContent = ""; addSticker(name, src); });
    palette.append(b);
  }

  function clearStickers() {
    stickerGeneration++;
    pendingSticker = false;
    stickers = [];
    selectedSticker = null;
    drag = null;
    syncStickerUI();
  }

  function stickerBounds(s) {
    const w = s.size * stripCanvas.width;
    const h = w * s.image.naturalHeight / s.image.naturalWidth;
    return { w, h };
  }

  function drawStickers(ctx) {
    stickers.forEach(s => {
      const { w, h } = stickerBounds(s);
      ctx.save();
      ctx.translate(s.x * stripCanvas.width, s.y * stripCanvas.height);
      ctx.rotate(s.angle * Math.PI / 180);
      ctx.drawImage(s.image, -w / 2, -h / 2, w, h);
      ctx.restore();
    });
  }

  function syncStickerUI() {
    if (!stickerUI) return;
    const ready = editing && isStripReady() && isStripVisible();
    const s = stickers.find(item => item === selectedSticker);
    const wasHidden = stickerUI.panel.hidden;
    stickerUI.panel.hidden = !ready;
    if (wasHidden && ready) loadSharedStickers();
    stickerUI.panel.querySelectorAll(".sticker-palette button").forEach(btn => {
      btn.disabled = !ready || pendingSticker || stickers.length >= 30;
    });
    downloadBtn.disabled = !ready || pendingSticker;
    stickerUI.size.disabled = stickerUI.angle.disabled = stickerUI.remove.disabled = !ready || !s;
    stickerUI.clear.disabled = !ready || (!stickers.length && !pendingSticker);
    stickerUI.choose.replaceChildren(new Option("Select a sticker", ""));
    stickers.forEach((item, i) => stickerUI.choose.add(new Option(`${i + 1}. ${item.name}`, String(i))));
    stickerUI.choose.value = s ? String(stickers.indexOf(s)) : "";
    stickerUI.choose.disabled = !ready || !stickers.length;
    stickerUI.status.textContent = pendingSticker ? "Loading sticker…" : s
      ? `${s.name} selected — drag on the strip or adjust below.`
      : `${stickers.length}/30 stickers — choose one to decorate.`;
    if (s) {
      stickerUI.size.value = Math.round(s.size * 100);
      stickerUI.angle.value = s.angle;
    }
  }

  async function addSticker(name, src) {
    if (!editing || !isStripReady() || !isStripVisible() || pendingSticker || stickers.length >= 30) return;
    const generation = stickerGeneration;
    pendingSticker = true;
    syncStickerUI();
    try {
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = src;
      });
      if (generation !== stickerGeneration || !editing || !isStripReady() || !isStripVisible()) return;
      const offset = (stickers.length % 5) * 0.04;
      selectedSticker = { name, image, x: 0.5 + offset, y: 0.5 + offset, size: 0.22, angle: 0 };
      stickers.push(selectedSticker);
      refreshStrip();
    } catch (error) {
      if (generation === stickerGeneration) {
        console.warn("Sticker unavailable:", src, error);
        if (stickerUI) stickerUI.error.textContent = `Cannot load ${name}. Please try again.`;
      }
    } finally {
      if (generation === stickerGeneration) {
        pendingSticker = false;
        syncStickerUI();
      }
    }
  }

  function stripPoint(event) {
    const rect = stripCanvas.getBoundingClientRect();
    const x = (event.clientX - rect.left - stripCanvas.clientLeft) / stripCanvas.clientWidth;
    const y = (event.clientY - rect.top - stripCanvas.clientTop) / stripCanvas.clientHeight;
    return { x, y };
  }

  function hitSticker(p) {
    for (let i = stickers.length - 1; i >= 0; i--) {
      const s = stickers[i];
      const dx = (p.x - s.x) * stripCanvas.width;
      const dy = (p.y - s.y) * stripCanvas.height;
      const a = -s.angle * Math.PI / 180;
      const x = dx * Math.cos(a) - dy * Math.sin(a);
      const y = dx * Math.sin(a) + dy * Math.cos(a);
      const { w, h } = stickerBounds(s);
      if (Math.abs(x) <= w / 2 && Math.abs(y) <= h / 2) return s;
    }
    return null;
  }

  function initStickerEditor() {
    if (!stripCanvas || !stripCanvas.parentElement) return;
    const panel = document.createElement("section");
    panel.className = "sticker-editor";
    panel.hidden = true;
    panel.innerHTML = `
      <h3>Decorate your strip</h3>
      <p class="sticker-note">Choose a sticker, then drag it anywhere on the strip.</p>
      <h4>Built-in stickers</h4>
      <div class="sticker-palette" aria-label="Sticker collection"></div>
      <p class="sticker-status" role="status"></p>
      <p class="sticker-error" role="alert"></p>
      <label>Selected sticker <select class="control-select sticker-select"></select></label>
      <label>Zoom / Size <input class="sticker-size" type="range" min="8" max="65" value="22"></label>
      <label>Tilt / Rotation <input class="sticker-angle" type="range" min="-180" max="180" value="0"></label>
      <div class="sticker-buttons"><button type="button" class="btn sticker-remove">Delete</button>
      <button type="button" class="btn sticker-clear">Clear stickers</button></div>
      <div class="shared-head"><h4>Community stickers</h4><button type="button" class="btn shared-reload">Refresh</button></div>
      <div class="sticker-palette shared-palette" aria-label="Shared sticker collection"></div>
      <p class="sticker-note shared-status" role="status">Loading shared stickers…</p>
      <div class="shared-upload-box">
        <label>Upload a sticker <input type="file" class="shared-file" accept="image/png,image/jpeg,image/webp"></label>
        <label class="shared-consent-label"><input type="checkbox" class="shared-consent"> I have permission to publish this image for everyone. Do not upload private or sensitive images.</label>
        <button type="button" class="btn shared-upload">Publish sticker</button>
        <p class="sticker-note shared-upload-status" role="status"></p>
      </div>
`;
    document.getElementById("stickerMount").append(panel);
    const q = selector => panel.querySelector(selector);
    stickerUI = { panel, palette: q(".sticker-palette"), status: q(".sticker-status"),
      error: q(".sticker-error"), choose: q(".sticker-select"), size: q(".sticker-size"),
      angle: q(".sticker-angle"), remove: q(".sticker-remove"), clear: q(".sticker-clear") };
    Object.assign(stickerUI, {shared: q(".shared-palette"), reload: q(".shared-reload"),
      sharedStatus: q(".shared-status"), file: q(".shared-file"), consent: q(".shared-consent"),
      upload: q(".shared-upload"), uploadStatus: q(".shared-upload-status")});
    STICKER_ASSETS.forEach(([name, file]) => makeStickerButton(stickerUI.palette, name, "Aset/" + file.split("/").map(encodeURIComponent).join("/")));
    stickerUI.reload.addEventListener("click", loadSharedStickers);
    stickerUI.upload.addEventListener("click", uploadSharedSticker);
    sharedTimer = setInterval(() => {
      if (!document.hidden && !stickerUI.panel.hidden && !boothView?.classList.contains("is-hidden")) loadSharedStickers();
    }, 10000);
    window.addEventListener("focus", () => { if (!stickerUI.panel.hidden) loadSharedStickers(); });
    stickerUI.choose.addEventListener("change", () => {
      selectedSticker = stickerUI.choose.value === "" ? null : stickers[Number(stickerUI.choose.value)];
      syncStickerUI();
    });
    stickerUI.size.addEventListener("input", () => {
      if (selectedSticker) { selectedSticker.size = Number(stickerUI.size.value) / 100; refreshStrip(); }
    });
    stickerUI.angle.addEventListener("input", () => {
      if (selectedSticker) { selectedSticker.angle = Number(stickerUI.angle.value); refreshStrip(); }
    });
    stickerUI.remove.addEventListener("click", () => {
      stickers = stickers.filter(s => s !== selectedSticker);
      selectedSticker = null; refreshStrip(); syncStickerUI();
    });
    stickerUI.clear.addEventListener("click", () => { clearStickers(); refreshStrip(); });
    stripCanvas.addEventListener("pointerdown", event => {
      if (!editing || !isStripReady() || !isStripVisible() || (event.pointerType === "mouse" && event.button !== 0)) return;
      const p = stripPoint(event);
      selectedSticker = hitSticker(p);
      syncStickerUI();
      if (!selectedSticker) return;
      drag = { pointerId: event.pointerId, dx: p.x - selectedSticker.x, dy: p.y - selectedSticker.y };
      stripCanvas.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    stripCanvas.addEventListener("pointermove", event => {
      if (!drag || drag.pointerId !== event.pointerId || !selectedSticker) return;
      const p = stripPoint(event);
      selectedSticker.x = Math.max(0, Math.min(1, p.x - drag.dx));
      selectedSticker.y = Math.max(0, Math.min(1, p.y - drag.dy));
      refreshStrip();
    });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(type => {
      stripCanvas.addEventListener(type, event => { if (drag?.pointerId === event.pointerId) drag = null; });
    });
    syncStickerUI();
  }


  function showEditing(next, activateCamera = true) {
    if (next && (!isStripReady() || isCapturing)) return;
    if (next === editing) return;
    editing = next;
    if (editing) {
      stopCamera();
      editingPreview.append(stripResult);
    } else {
      stickerGeneration++; pendingSticker = false; drag = null;
      captureStep.append(stripResult);
    }
    captureStep.classList.toggle("is-hidden", editing);
    editingStep.classList.toggle("is-hidden", !editing);
    continueEditBtn.classList.toggle("is-hidden", editing);
    downloadBtn.classList.toggle("is-hidden", !editing);
    stripCanvas.classList.toggle("sticker-editable", editing);
    if (isStripReady()) buildStrip();
    checkCameraState();
    syncStickerUI();
    window.scrollTo({ top: 0, behavior: "instant" });
    if (!editing && activateCamera) startCamera();
  }
  continueEditBtn.addEventListener("click", () => showEditing(true));
  backToCaptureBtn.addEventListener("click", () => showEditing(false));

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isStripReady() {
    return shots.every((shot) => shot !== null);
  }

  function isStripVisible() {
    return !stripCanvas.classList.contains("is-hidden");
  }

  function getCountdownSeconds() {
    const n = Number(countdownSelect?.value);

    return Number.isFinite(n) && n >= 1
      ? Math.min(n, 30)
      : DEFAULT_COUNTDOWN;
  }

  function initAudio() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;

    if (!audioCtx && AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }

  function playBeep(frequency = 440, duration = 0.1) {
    try {
      initAudio();

      if (!audioCtx) return;

      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(frequency, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(
        0.01,
        audioCtx.currentTime + duration
      );

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);

    } catch (err) {
      console.warn("Beep unavailable:", err);
    }
  }

  function playShutterSound() {
    try {
      initAudio();

      if (!audioCtx) return;

      const buffer = audioCtx.createBuffer(
        1,
        Math.ceil(audioCtx.sampleRate * 0.08),
        audioCtx.sampleRate
      );

      const data = buffer.getChannelData(0);

      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const source = audioCtx.createBufferSource();
      const gain = audioCtx.createGain();

      source.buffer = buffer;
      gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(
        0.01,
        audioCtx.currentTime + 0.08
      );

      source.connect(gain);
      gain.connect(audioCtx.destination);
      source.start();

    } catch (err) {
      console.warn("Shutter audio unavailable:", err);
    }
  }

  async function enterBooth() {
    if (transitioning) return;
    transitioning = true;
    initAudio();

    curtainOverlay?.classList.add("is-closing");
    await wait(900);

    landingView?.classList.add("is-hidden");
    boothView?.classList.remove("is-hidden");

    document.body.classList.remove("on-landing");
    window.scrollTo({ top: 0, behavior: "instant" });

    curtainOverlay?.classList.remove("is-closing");
    document.dispatchEvent(new CustomEvent("booth:enter"));
    transitioning = false;
    startCamera();
  }

  async function exitBooth() {
    if (transitioning) return;
    transitioning = true;
    stopCamera();
    photoModal?.classList.add("is-hidden");
    showEditing(false, false);
    resetSlots();

    curtainOverlay?.classList.add("is-closing");
    await wait(900);

    boothView?.classList.add("is-hidden");
    landingView?.classList.remove("is-hidden");

    document.body.classList.add("on-landing");
    window.scrollTo({ top: 0, behavior: "instant" });
    window.dispatchEvent(new Event("scroll"));
    curtainOverlay?.classList.remove("is-closing");
    transitioning = false;
  }

  enterBoothBtn?.addEventListener("click", enterBooth);
  exitBoothBtn?.addEventListener("click", exitBooth);

  async function startCamera() {
    if (currentStream || cameraPending || editing || boothView.classList.contains("is-hidden")) return;
    cameraPending = true;

    const id = ++cameraRequestId;

    startBtn.disabled = true;
    startBtn.textContent = "Opening Camera…";

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("getUserMedia not supported");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 960 }
        },
        audio: false,
      });

      if (id !== cameraRequestId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      currentStream = stream;
      video.srcObject = stream;
      await video.play();

      if (id !== cameraRequestId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      cameraMessage?.classList.add("is-hidden");
      checkCameraState();

    } catch (err) {
      if (id !== cameraRequestId) return;
      if (currentStream) { currentStream.getTracks().forEach(track => track.stop()); currentStream = null; video.srcObject = null; }

      console.error("Failed to open camera:", err);

      startBtn.disabled = false;
      startBtn.textContent = "Try Again";

      if (cameraMessageText) {
        cameraMessageText.textContent = err?.name === "NotAllowedError"
          ? "Camera permission denied. Please grant permission in your browser settings."
          : "Camera unavailable. Use localhost/HTTPS and check camera permissions.";
      }

      cameraMessage?.classList.remove("is-hidden");
    } finally {
      if (id === cameraRequestId) cameraPending = false;
    }
  }

  function stopCamera() {
    cameraRequestId++;
    cameraPending = false;
    captureSession++;
    isCapturing = false;

    if (currentStream) {
      currentStream.getTracks().forEach((track) => track.stop());
      currentStream = null;
    }

    video.srcObject = null;

    if (countdownEl) {
      countdownEl.textContent = "";
      countdownEl.classList.remove("is-active");
    }

    if (countdownSelect) {
      countdownSelect.disabled = false;
    }

    cameraMessage?.classList.remove("is-hidden");

    if (cameraMessageText) {
      cameraMessageText.textContent =
        "Camera is not active. Click below to activate it.";
    }

    startBtn.disabled = false;
    startBtn.textContent = "Activate Camera";
    shutterBtn.disabled = true;
    checkCameraState();
  }

  startBtn?.addEventListener("click", startCamera);
  document.addEventListener("panel:change", event => {
    if (event.detail.panel === "analytics") stopCamera();
    else if (!editing && !transitioning) startCamera();
  });

  function updateActiveSlotUI() {
    shotSlots.forEach((slot, index) => {
      slot.classList.toggle("is-active", index === activeSlot);
    });

    filterButtons.forEach((btn) => {
      btn.setAttribute(
        "aria-pressed",
        String(btn.dataset.filter === currentFilter)
      );
    });

    Object.values(FILTER_CLASS).forEach((cls) => {
      if (cls) video.classList.remove(cls);
    });

    if (FILTER_CLASS[currentFilter]) {
      video.classList.add(FILTER_CLASS[currentFilter]);
    }
  }

  function setFilter(name) {
    if (isCapturing || !(name in FILTER_CSS)) return;

    currentFilter = name;
    slotFilters[activeSlot] = name;

    updateActiveSlotUI();

    if (originalShots[activeSlot]) {
      reapplyFilterToShot(activeSlot);
    }
  }

  filterButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      setFilter(btn.dataset.filter);
    });
  });

  function setFrameColor(color, presetButton = null) {
    if (!/^#[0-9a-f]{6}$/i.test(color)) return;

    currentStripBg = color;

    colorButtons.forEach((button) => {
      const active = button === presetButton;

      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });

    if (customFrameColor) {
      customFrameColor.value = color;
      customFrameColor.parentElement?.classList.toggle(
        "is-active",
        !presetButton
      );
    }

    if (stripPaper) {
      stripPaper.style.borderColor = color;
    }

    refreshStrip();
  }

  colorButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      setFrameColor(btn.dataset.color, btn);
    });
  });

  customFrameColor?.addEventListener("input", () => {
    setFrameColor(customFrameColor.value);
  });

  function refreshStrip() {
    if (isStripReady() && isStripVisible()) {
      buildStrip();
    }
  }

  captionInput?.addEventListener("input", refreshStrip);
  showDateInput?.addEventListener("change", refreshStrip);
  countdownSelect?.addEventListener("change", checkCameraState);

  function checkCameraState() {
    const count = shots.filter(Boolean).length;
    const ready = isStripReady();
    if (ready && (!isStripVisible() || (!sessionRecorded && !isCapturing))) buildStrip();
    continueEditBtn.disabled = !ready || isCapturing;
    shutterBtn.disabled = isCapturing || !currentStream || editing;
    retakeBtn.disabled = count === 0 || isCapturing;
    uploadBtn.disabled = isCapturing;
    filterButtons.forEach(btn => btn.disabled = isCapturing);
    if (!isCapturing && hintEl) {
      hintEl.textContent = ready
        ? `All 3 photos ready. Select a slot to retake, or continue to editing.`
        : `Photo ${count + 1} of ${TOTAL_SHOTS} — countdown ${getCountdownSeconds()}s.`;
    }
    syncStickerUI();
  }
  function clearStrip() {
    stripCanvas.classList.add("is-hidden");
    stripEmpty?.classList.remove("is-hidden");
    downloadBtn.disabled = true;
    syncStickerUI();
  }

  function updateSlotThumbnail(index) {
    const slot = shotSlots[index];

    if (!slot) return;

    const canvas = shots[index];

    slot.style.backgroundImage = canvas
      ? `url(${canvas.toDataURL("image/jpeg", 0.8)})`
      : "none";

    slot.classList.toggle("has-image", Boolean(canvas));
  }

  function resetSlots() {
    captureSession++;
    sessionRecorded = false;
    clearStickers();

    shots = Array(TOTAL_SHOTS).fill(null);
    originalShots = Array(TOTAL_SHOTS).fill(null);
    slotFilters = Array(TOTAL_SHOTS).fill("none");

    activeSlot = 0;
    currentFilter = "none";
    captureDate = null;

    shotSlots.forEach((_, index) => {
      updateSlotThumbnail(index);
    });

    clearStrip();
    updateActiveSlotUI();
    checkCameraState();
  }

  function getNextAvailableSlot() {
    return shots.findIndex((shot) => shot === null);
  }

  function advanceSlot() {
    const next = getNextAvailableSlot();

    if (next !== -1) {
      const previousFilter = currentFilter;
      activeSlot = next;

      if (slotFilters[next] === "none") {
        slotFilters[next] = previousFilter;
      }
    }

    currentFilter = slotFilters[activeSlot];
    updateActiveSlotUI();
  }

  shotSlots.forEach((slot, index) => {
    slot.addEventListener("click", () => {
      if (isCapturing) return;

      activeSlot = index;
      currentFilter = slotFilters[index] || "none";

      updateActiveSlotUI();
      checkCameraState();
    });
  });

  function applyFilterToCanvas(originalCanvas, filterName) {
    if (!originalCanvas) return null;

    const result = document.createElement("canvas");

    result.width = originalCanvas.width;
    result.height = originalCanvas.height;

    const ctx = result.getContext("2d");

    ctx.save();
    ctx.filter = FILTER_CSS[filterName] || "none";
    ctx.drawImage(originalCanvas, 0, 0);
    ctx.restore();

    return result;
  }

  function grabFrame() {
    const w = video.videoWidth || 640, h = video.videoHeight || 480;
    const cropW = Math.min(w, h * 4 / 3), cropH = cropW * 3 / 4;
    captureCanvas.width = 960; captureCanvas.height = 720;
    const ctx = captureCanvas.getContext("2d");
    ctx.save(); ctx.translate(960, 0); ctx.scale(-1, 1);
    ctx.drawImage(video, (w-cropW)/2, (h-cropH)/2, cropW, cropH, 0, 0, 960, 720);
    ctx.restore();
    const original = document.createElement("canvas");
    original.width = 960; original.height = 720;
    original.getContext("2d").drawImage(captureCanvas, 0, 0);
    return original;
  }

  function reapplyFilterToShot(index) {
    if (!originalShots[index]) return;

    shots[index] = applyFilterToCanvas(
      originalShots[index],
      slotFilters[index]
    );

    updateSlotThumbnail(index);
    refreshStrip();
  }

  async function runCountdown(seconds, token) {
    for (let n = seconds; n >= 1; n--) {
      if (captureSession !== token) return false;

      if (countdownEl) {
        countdownEl.textContent = String(n);
        countdownEl.classList.remove("is-active");

        void countdownEl.offsetWidth;

        countdownEl.classList.add("is-active");
      }

      playBeep(520, 0.08);
      await wait(1000);
    }

    if (captureSession !== token) return false;
    if (countdownEl) {
      countdownEl.textContent = "";
      countdownEl.classList.remove("is-active");
    }

    return true;
  }

  function flash() {
    playShutterSound();

    if (!flashEl) return;

    flashEl.classList.remove("is-flashing");

    void flashEl.offsetWidth;

    flashEl.classList.add("is-flashing");
  }

  function saveShot(index, original) {
    if (!captureDate) {
      captureDate = new Date();
    }

    originalShots[index] = original;

    shots[index] = applyFilterToCanvas(
      original,
      slotFilters[index]
    );

    updateSlotThumbnail(index);
    refreshStrip();
  }

  async function takeSingleShot() {
    if (isCapturing || !currentStream || video.readyState < 2) {
      return;
    }

    isCapturing = true;
    checkCameraState();

    const token = ++captureSession;
    const index = activeSlot;

    shutterBtn.disabled = true;

    if (countdownSelect) {
      countdownSelect.disabled = true;
    }

    if (hintEl) {
      hintEl.textContent = `Capturing slot ${index + 1}...`;
    }

    try {
      const completed = await runCountdown(
        getCountdownSeconds(),
        token
      );

      if (!completed || !currentStream) return;

      flash();
      saveShot(index, grabFrame());
      advanceSlot();

      if (!isStripReady()) {
        clearStrip();
      }

    } finally {
      if (captureSession === token) {
        isCapturing = false;

        if (countdownSelect) {
          countdownSelect.disabled = false;
        }

        checkCameraState();
      }
    }
  }

  shutterBtn.addEventListener("click", takeSingleShot);

  removeButtons.forEach((btn, index) => {
    btn.addEventListener("click", (event) => {
      event.stopPropagation();

      if (isCapturing) return;

      shots[index] = null;
      originalShots[index] = null;
      slotFilters[index] = "none";

      activeSlot = index;
      currentFilter = "none";

      if (shots.every((shot) => shot === null)) {
        captureDate = null;
      }

      updateSlotThumbnail(index);
      updateActiveSlotUI();
      clearStrip();
      checkCameraState();
    });
  });

  viewButtons.forEach((btn, index) => {
    btn.addEventListener("click", (event) => {
      event.stopPropagation();

      if (!shots[index] || !photoModal || !modalImage) {
        return;
      }

      modalImage.src = shots[index].toDataURL(
        "image/jpeg",
        0.9
      );

      photoModal.classList.remove("is-hidden");
    });
  });

  closeModalBtn?.addEventListener("click", () => {
    photoModal?.classList.add("is-hidden");
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") photoModal?.classList.add("is-hidden");
  });

  photoModal?.addEventListener("click", (event) => {
    if (event.target === photoModal) {
      photoModal.classList.add("is-hidden");
    }
  });

  function buildStrip() {
    if (!isStripReady()) return;

    const PADDING = 28;
    const GAP = 20;
    const CAPTION_HEIGHT = 80;
    const PHOTO_W = 500;

    const PHOTO_H = Math.round(
      PHOTO_W * shots[0].height / shots[0].width
    );

    const width = PHOTO_W + PADDING * 2;

    const height =
      PADDING * 2 +
      PHOTO_H * TOTAL_SHOTS +
      GAP * (TOTAL_SHOTS - 1) +
      CAPTION_HEIGHT;

    stripCanvas.width = width;
    stripCanvas.height = height;

    const ctx = stripCanvas.getContext("2d");

    // Warna frame
    ctx.fillStyle = currentStripBg;
    ctx.fillRect(0, 0, width, height);

    // Menentukan warna teks berdasarkan kecerahan frame
    const rgb = currentStripBg.slice(1)
      .match(/.{2}/g)
      .map((part) => parseInt(part, 16));

    const dark =
      (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 < 140;

    const textColor = dark
      ? "#fdf6ec"
      : "#1f1b24";

    const secondaryColor = dark
      ? "rgba(253, 246, 236, 0.75)"
      : "rgba(31, 27, 36, 0.7)";

    // Menggambar semua foto
    shots.forEach((canvas, index) => {
      const y = PADDING + index * (PHOTO_H + GAP);

      ctx.shadowColor = "rgba(0,0,0,0.08)";
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;

      ctx.drawImage(
        canvas,
        PADDING,
        y,
        PHOTO_W,
        PHOTO_H
      );

      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      ctx.strokeStyle = dark
        ? "rgba(255,255,255,0.15)"
        : "rgba(0,0,0,0.1)";

      ctx.lineWidth = 2;

      ctx.strokeRect(
        PADDING,
        y,
        PHOTO_W,
        PHOTO_H
      );
    });

    // Lubang pada sisi frame
    ctx.fillStyle = dark
      ? "#120f16"
      : "#2a2431";

    for (let y = 18; y < height - CAPTION_HEIGHT; y += 28) {
      ctx.beginPath();
      ctx.arc(12, y, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(width - 12, y, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Caption
    const caption = captionInput?.value.trim()
      || "PHOTOBOOTH STUDIO";

    const showDate = showDateInput
      ? showDateInput.checked
      : true;

    ctx.textAlign = "center";
    ctx.fillStyle = textColor;
    ctx.font = "700 26px 'Fraunces', Georgia, serif";

    ctx.fillText(
      caption,
      width / 2,
      height - CAPTION_HEIGHT + (showDate ? 36 : 48),
      width - 64
    );

    // Tanggal
    if (showDate) {
      const dateStr = (captureDate || new Date())
        .toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        });

      ctx.fillStyle = secondaryColor;
      ctx.font = "500 15px 'Space Grotesk', sans-serif";

      ctx.fillText(
        `• ${dateStr} •`,
        width / 2,
        height - CAPTION_HEIGHT + 60
      );
    }

    drawStickers(ctx);

    stripEmpty?.classList.add("is-hidden");
    stripCanvas.classList.remove("is-hidden");

    syncStickerUI();

    // Hanya metadata (jumlah foto + nama filter) yang dibagikan; tidak ada gambar.
    // Dikirim sekali per strip baru, bukan setiap caption/warna frame diubah.
    if (!sessionRecorded && !isCapturing) {
      sessionRecorded = true;
      document.dispatchEvent(new CustomEvent("photostrip:built", {
        detail: {
          photoCount: TOTAL_SHOTS,
          filters: slotFilters.map((name) => FILTER_LABEL[name] || "Normal"),
        },
      }));
    }
  }

  downloadBtn.addEventListener("click", () => {
    if (!editing || !isStripReady() || pendingSticker) return;

    if (!isStripVisible()) {
      buildStrip();
    }

    const link = document.createElement("a");

    link.download = `paper-snap-${new Date()
      .toISOString()
      .slice(0, 19)
      .replace(/[:T]/g, "-")}.png`;

    link.href = stripCanvas.toDataURL("image/png");
    link.click();
  });

  retakeBtn.addEventListener("click", () => {
    if (isCapturing) return;

    resetSlots();
    if (editing) showEditing(false);
  });

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onerror = reject;

      reader.onload = () => {
        const img = new Image();

        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = reader.result;
      };

      reader.readAsDataURL(file);
    });
  }

  function createOriginalUploadCanvas(img) {
    const width = 640;
    const height = 480;

    const canvas = document.createElement("canvas");

    canvas.width = width;
    canvas.height = height;

    const scale = Math.max(
      width / img.width,
      height / img.height
    );

    const drawWidth = img.width * scale;
    const drawHeight = img.height * scale;

    const drawX = (width - drawWidth) / 2;
    const drawY = (height - drawHeight) / 2;

    canvas.getContext("2d").drawImage(
      img,
      drawX,
      drawY,
      drawWidth,
      drawHeight
    );

    return canvas;
  }

  uploadBtn?.addEventListener("click", () => {
    uploadInput?.click();
  });

  uploadInput?.addEventListener("change", async (event) => {
    if (isCapturing) return;

    const available = shots.filter(
      (shot) => shot === null
    ).length;

    let uploadError = false;
    const files = Array.from(
      event.target.files || []
    ).slice(0, available || 1);

    if (files.length === 0) return;

    isCapturing = true;
    checkCameraState();

    const token = ++captureSession;

    shutterBtn.disabled = true;

    if (hintEl) {
      hintEl.textContent = "Processing uploaded photos...";
    }

    try {
      for (const file of files) {
        if (captureSession !== token) return;

        const index = files.length === 1 ? activeSlot : shots[activeSlot] === null
          ? activeSlot
          : (
              getNextAvailableSlot() !== -1
                ? getNextAvailableSlot()
                : activeSlot
            );

        const image = await loadImage(file);

        if (captureSession !== token) return;

        saveShot(
          index,
          createOriginalUploadCanvas(image)
        );

        advanceSlot();
      }

    } catch (err) {
      console.error("Upload failed:", err);

      uploadError = true;

    } finally {
      uploadInput.value = "";

      if (captureSession === token) {
        isCapturing = false;
        checkCameraState();
        if (uploadError && hintEl) hintEl.textContent = "Could not upload one of the photos. Try another image.";
      }
    }
  });

  window.addEventListener("beforeunload", stopCamera);

  initStickerEditor();
  updateActiveSlotUI();
  clearStrip();

  const initialColorButton = colorButtons.find(
    (btn) => btn.classList.contains("is-active")
  ) || colorButtons[0] || null;

  setFrameColor(
    initialColorButton?.dataset.color || currentStripBg,
    initialColorButton
  );

  checkCameraState();
})();
