(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const CATEGORY_TEMPLATES = {
    "short sleeve top": {
      "front length": 66.0,
      "back width": 42.0,
      "chest": 48.0,
      "sleeve width": 17.0,
      "sleeve length": 21.0,
    },
    trousers: {
      waist: 39.0,
      "full length": 100.0,
      "front rise": 28.0,
      hips: 48.0,
    },
  };

  const state = {
    stream: null,
    selectedFile: null,
    objectUrl: null,
    imageWidth: 0,
    imageHeight: 0,
    rulerPoints: [],
    activeDragIndex: -1,
    latestResult: null,
    rawMaskDataUrl: null,
    maskRendered: false,
    highlightedMeasurement: null,
    highlightedLandmark: null,
    isMeasuring: false,
  };

  const els = {
    apiStatusPill: $("apiStatusPill"),
    apiStatusText: $("apiStatusText"),
    modelStatusPill: $("modelStatusPill"),
    modelStatusText: $("modelStatusText"),
    historyCountBadge: $("historyCountBadge"),
    navWorkspace: $("navWorkspace"),
    navHistory: $("navHistory"),
    globalAlert: $("globalAlert"),

    dropZone: $("dropZone"),
    uploadInput: $("uploadInput"),
    startCameraBtn: $("startCameraBtn"),
    cameraPanel: $("cameraPanel"),
    video: $("video"),
    captureCanvas: $("captureCanvas"),
    captureBtn: $("captureBtn"),
    stopCameraBtn: $("stopCameraBtn"),

    referenceCm: $("referenceCm"),
    calibrationMode: $("calibrationMode"),
    calibrationModeHint: $("calibrationModeHint"),
    rulerCalibrationFields: $("rulerCalibrationFields"),
    checkerboardCalibrationFields: $("checkerboardCalibrationFields"),
    checkerboardSquareMm: $("checkerboardSquareMm"),
    calibrationBadge: $("calibrationBadge"),
    calibrationScaleReadout: $("calibrationScaleReadout"),
    calibrationHint: $("calibrationHint"),
    undoRulerBtn: $("undoRulerBtn"),
    resetRulerBtn: $("resetRulerBtn"),
    notesInput: $("notesInput"),
    prefillTruthBtn: $("prefillTruthBtn"),
    manualTruthInput: $("manualTruthInput"),
    runMeasureBtn: $("runMeasureBtn"),
    measureSpinner: $("measureSpinner"),
    measureBtnText: $("measureBtnText"),
    runStatusMsg: $("runStatusMsg"),

    imageMetaText: $("imageMetaText"),
    toggleRulerLayer: $("toggleRulerLayer"),
    toggleLandmarksLayer: $("toggleLandmarksLayer"),
    toggleLinesLayer: $("toggleLinesLayer"),
    toggleMaskLayer: $("toggleMaskLayer"),
    maskSubbar: $("maskSubbar"),
    maskOpacitySlider: $("maskOpacitySlider"),
    maskOpacityValue: $("maskOpacityValue"),
    toggleMaskOnly: $("toggleMaskOnly"),

    previewStage: $("previewStage"),
    emptyStageState: $("emptyStageState"),
    canvasFrame: $("canvasFrame"),
    previewImage: $("previewImage"),
    maskOverlayCanvas: $("maskOverlayCanvas"),
    rawMaskImage: $("rawMaskImage"),
    cvOverlay: $("cvOverlay"),
    cursorReadout: $("cursorReadout"),
    inferenceLoadingOverlay: $("inferenceLoadingOverlay"),

    resultSummaryText: $("resultSummaryText"),
    resultRecordBadge: $("resultRecordBadge"),
    resultErrorBanner: $("resultErrorBanner"),
    metricsEmpty: $("metricsEmpty"),
    metricsGrid: $("metricsGrid"),
    calibrationSummaryBar: $("calibrationSummaryBar"),
    validationBanner: $("validationBanner"),
    landmarksDrawer: $("landmarksDrawer"),
    landmarkCountPill: $("landmarkCountPill"),
    landmarkTableBody: $("landmarkTableBody"),

    refreshHistoryBtn: $("refreshHistoryBtn"),
    historyError: $("historyError"),
    historyTableBody: $("historyTableBody"),
    historyMobileList: $("historyMobileList"),
  };

  function getSelectedCategory() {
    const checked = document.querySelector('input[name="garmentCategory"]:checked');
    return checked ? checked.value : "short sleeve top";
  }

  function showGlobalError(message) {
    if (!message) {
      els.globalAlert.hidden = true;
      els.globalAlert.textContent = "";
      return;
    }
    els.globalAlert.textContent = message;
    els.globalAlert.hidden = false;
  }

  function setRunStatus(message, isError = false) {
    els.runStatusMsg.textContent = message;
    els.runStatusMsg.classList.toggle("is-error", isError);
  }

  function computeRulerMetrics() {
    if (state.rulerPoints.length !== 2) return null;
    const [p1, p2] = state.rulerPoints;
    const pixels = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const refCm = Number(els.referenceCm.value);
    const validRef = Number.isFinite(refCm) && refCm >= 0.5 && refCm <= 100;
    return {
      pixels,
      validPixels: pixels >= 15,
      refCm,
      validRef,
      cmPerPixel: validRef && pixels >= 15 ? refCm / pixels : null,
    };
  }

  function updateCalibrationUI() {
    const mode = els.calibrationMode.value;
    const count = state.rulerPoints.length;
    const metrics = computeRulerMetrics();

    const checkerboardMode = mode === "checkerboard";

    els.rulerCalibrationFields.hidden = checkerboardMode;
    els.checkerboardCalibrationFields.hidden = !checkerboardMode;

    els.calibrationModeHint.textContent = checkerboardMode
      ? "The application will automatically detect the 9 × 6 checkerboard corners."
      : "Select two endpoints on your known ruler segment.";

    els.undoRulerBtn.disabled =
      checkerboardMode || count === 0 || state.isMeasuring;

    els.resetRulerBtn.disabled =
      checkerboardMode || count === 0 || state.isMeasuring;

    let canRun = false;

    if (!state.selectedFile) {
      els.calibrationBadge.className = "badge badge-neutral";
      els.calibrationBadge.textContent = "Awaiting Image";
      els.calibrationScaleReadout.textContent = "—";
      els.calibrationHint.textContent = "Upload or capture an image first.";

    } else if (checkerboardMode) {
      const squareMm = Number(els.checkerboardSquareMm.value);
      const validSquare = Number.isFinite(squareMm) &&
        squareMm >= 10 && squareMm <= 100;

      els.calibrationBadge.className = validSquare
        ? "badge badge-blue"
        : "badge badge-warn";

      els.calibrationBadge.textContent = validSquare
        ? "Automatic Detection"
        : "Invalid Square Size";

      els.calibrationScaleReadout.textContent =
        `${squareMm || "—"} mm · 9 × 6 corners`;

      els.calibrationHint.textContent =
        "Keep all 54 internal checkerboard corners visible. Detection will be performed automatically.";

      canRun = validSquare;

    } else if (count === 0) {
      els.calibrationBadge.className = "badge badge-warn";
      els.calibrationBadge.textContent = "0 / 2 Points";
      els.calibrationScaleReadout.textContent = "—";
      els.calibrationHint.textContent =
        "Click the first endpoint of the reference ruler.";

    } else if (count === 1) {
      els.calibrationBadge.className = "badge badge-warn";
      els.calibrationBadge.textContent = "1 / 2 Points";
      els.calibrationScaleReadout.textContent = "Start set";
      els.calibrationHint.textContent =
        "Click the second ruler endpoint.";

    } else if (metrics && !metrics.validPixels) {
      els.calibrationBadge.className = "badge badge-warn";
      els.calibrationBadge.textContent = "Points Too Close";
      els.calibrationScaleReadout.textContent =
        `${metrics.pixels.toFixed(1)} px`;
      els.calibrationHint.textContent =
        "Ruler endpoints must be at least 15 pixels apart.";

    } else if (metrics && !metrics.validRef) {
      els.calibrationBadge.className = "badge badge-warn";
      els.calibrationBadge.textContent = "Invalid Length";
      els.calibrationScaleReadout.textContent =
        `${metrics.pixels.toFixed(1)} px`;
      els.calibrationHint.textContent =
        "Enter a valid ruler length.";

    } else if (metrics) {
      els.calibrationBadge.className = "badge badge-ok";
      els.calibrationBadge.textContent = "Calibrated (2 / 2)";
      els.calibrationScaleReadout.textContent =
        `${metrics.pixels.toFixed(1)} px · ${metrics.cmPerPixel.toFixed(5)} cm/px`;
      els.calibrationHint.textContent =
        "Calibration ready.";

      canRun = true;
    }

    els.runMeasureBtn.disabled = !canRun || state.isMeasuring;

    if (!state.isMeasuring) {
      if (!state.selectedFile) {
        setRunStatus("Waiting for an image.");
      } else if (!canRun) {
        setRunStatus("Complete the selected calibration requirements.");
      } else if (!state.latestResult) {
        setRunStatus("Ready to run automatic garment measurement.");
      }
    }
  }

  function clearResult(reasonText = "Run inference to inspect calibrated garment dimensions.") {
    state.latestResult = null;
    state.rawMaskDataUrl = null;
    state.maskRendered = false;
    state.highlightedMeasurement = null;
    state.highlightedLandmark = null;

    els.resultErrorBanner.hidden = true;
    els.resultErrorBanner.textContent = "";
    els.resultSummaryText.textContent = reasonText;
    els.resultRecordBadge.hidden = true;
    els.resultRecordBadge.textContent = "";

    els.metricsGrid.replaceChildren();
    els.metricsGrid.hidden = true;
    els.metricsEmpty.hidden = false;

    els.calibrationSummaryBar.replaceChildren();
    els.calibrationSummaryBar.hidden = true;

    els.validationBanner.replaceChildren();
    els.validationBanner.hidden = true;
    els.validationBanner.className = "validation-banner";

    els.landmarkTableBody.replaceChildren();
    els.landmarkCountPill.textContent = "0 points";
    els.landmarksDrawer.hidden = true;
    els.landmarksDrawer.open = false;

    els.toggleMaskLayer.checked = false;
    els.toggleMaskLayer.disabled = true;
    els.toggleMaskOnly.checked = false;
    els.maskSubbar.hidden = true;
    els.maskOverlayCanvas.hidden = true;
    els.rawMaskImage.hidden = true;
    els.rawMaskImage.removeAttribute("src");
  }

  function createSvgEl(tag, attrs = {}) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    return node;
  }

  function drawOverlay() {
    const svg = els.cvOverlay;
    svg.replaceChildren();

    if (!state.selectedFile || !state.imageWidth || !state.imageHeight) {
      return;
    }

    const w = state.imageWidth;
    const h = state.imageHeight;
    const refDim = Math.max(w, h);
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.setAttribute("preserveAspectRatio", "none");

    // 1. Measurement Lines & Labels
    if (state.latestResult && els.toggleLinesLayer.checked) {
      const lines = Object.entries(state.latestResult.measurement_lines || {});
      lines.forEach(([name, line]) => {
        const isHighlighted = state.highlightedMeasurement === name;
        const isDimmed = state.highlightedMeasurement && !isHighlighted;
        const strokeW = Math.max(2.5, refDim / 320) * (isHighlighted ? 1.55 : 1);
        const opacity = isDimmed ? 0.32 : 1;

        const g = createSvgEl("g", { opacity });
        // White halo for contrast on dark or light fabric
        g.appendChild(
          createSvgEl("line", {
            x1: line.start.x,
            y1: line.start.y,
            x2: line.end.x,
            y2: line.end.y,
            stroke: "#ffffff",
            "stroke-width": strokeW + Math.max(2, refDim / 550),
            "stroke-linecap": "round",
            "stroke-opacity": 0.85,
          })
        );
        g.appendChild(
          createSvgEl("line", {
            x1: line.start.x,
            y1: line.start.y,
            x2: line.end.x,
            y2: line.end.y,
            stroke: isHighlighted ? "#2563eb" : "#ef4444",
            "stroke-width": strokeW,
            "stroke-linecap": "round",
          })
        );

        // Midpoint measurement pill label
        const val = state.latestResult.measurements_cm?.[name];
        const labelText = val !== undefined ? `${name}: ${Number(val).toFixed(1)} cm` : name;
        const midX = (line.start.x + line.end.x) / 2;
        const midY = (line.start.y + line.end.y) / 2;
        const fontSize = Math.max(12, Math.round(refDim / 65));
        const padX = fontSize * 0.65;
        const pillH = fontSize * 1.65;
        const estTextW = labelText.length * fontSize * 0.58;
        const pillW = estTextW + padX * 2;
        const clampedX = Math.max(pillW / 2 + 6, Math.min(w - pillW / 2 - 6, midX));
        const clampedY = Math.max(pillH / 2 + 6, Math.min(h - pillH / 2 - 6, midY));

        g.appendChild(
          createSvgEl("rect", {
            x: clampedX - pillW / 2,
            y: clampedY - pillH / 2,
            width: pillW,
            height: pillH,
            rx: pillH / 2,
            fill: isHighlighted ? "#1e3a5f" : "rgba(15, 23, 42, 0.84)",
            stroke: "#ffffff",
            "stroke-width": Math.max(1, refDim / 900),
          })
        );
        const textEl = createSvgEl("text", {
          x: clampedX,
          y: clampedY,
          fill: "#ffffff",
          "font-size": fontSize,
          "font-family": "Inter, system-ui, sans-serif",
          "font-weight": "600",
          "text-anchor": "middle",
          "dominant-baseline": "central",
        });
        textEl.textContent = labelText;
        g.appendChild(textEl);

        svg.appendChild(g);
      });
    }

    // 2. Automatically Detected & Derived Landmarks
    if (state.latestResult && els.toggleLandmarksLayer.checked) {
      const activeLine =
        state.highlightedMeasurement &&
        state.latestResult.measurement_lines?.[state.highlightedMeasurement];
      const activeIds = activeLine ? new Set([activeLine.start_id, activeLine.end_id]) : null;

      Object.entries(state.latestResult.landmarks || {}).forEach(([id, p]) => {
        const isFocus =
          state.highlightedLandmark === id || (activeIds && activeIds.has(id));
        const isDimmed =
          (state.highlightedLandmark && state.highlightedLandmark !== id) ||
          (activeIds && !activeIds.has(id));

        const r = Math.max(5, refDim / 180) * (isFocus ? 1.45 : 1);
        const strokeW = Math.max(2, refDim / 550);
        const fill = p.derived ? "#f59e0b" : "#10b981";
        const g = createSvgEl("g", { opacity: isDimmed ? 0.35 : 1 });

        if (p.derived) {
          // Diamond shape for geometrically derived landmarks
          const pts = `${p.x},${p.y - r * 1.2} ${p.x + r * 1.2},${p.y} ${p.x},${p.y + r * 1.2} ${p.x - r * 1.2},${p.y}`;
          g.appendChild(
            createSvgEl("polygon", {
              points: pts,
              fill,
              stroke: "#ffffff",
              "stroke-width": strokeW,
            })
          );
        } else {
          g.appendChild(
            createSvgEl("circle", {
              cx: p.x,
              cy: p.y,
              r,
              fill,
              stroke: "#ffffff",
              "stroke-width": strokeW,
            })
          );
        }
        svg.appendChild(g);
      });
    }

    // 3. Ruler Calibration Overlay
    if (els.toggleRulerLayer.checked && state.rulerPoints.length > 0) {
      const pts = state.rulerPoints;
      const lineW = Math.max(3, refDim / 280);
      const radius = Math.max(7, refDim / 145);
      const strokeW = Math.max(2.5, refDim / 480);

      if (pts.length === 2) {
        svg.appendChild(
          createSvgEl("line", {
            x1: pts[0].x,
            y1: pts[0].y,
            x2: pts[1].x,
            y2: pts[1].y,
            stroke: "#ffffff",
            "stroke-width": lineW + strokeW,
            "stroke-linecap": "round",
            "stroke-opacity": 0.9,
          })
        );
        svg.appendChild(
          createSvgEl("line", {
            x1: pts[0].x,
            y1: pts[0].y,
            x2: pts[1].x,
            y2: pts[1].y,
            stroke: "#2563eb",
            "stroke-width": lineW,
            "stroke-linecap": "round",
          })
        );
      }

      pts.forEach((pt, idx) => {
        // Outer target ring
        svg.appendChild(
          createSvgEl("circle", {
            cx: pt.x,
            cy: pt.y,
            r: radius * 1.45,
            fill: "rgba(37, 99, 235, 0.22)",
            stroke: "#2563eb",
            "stroke-width": strokeW * 0.75,
          })
        );
        svg.appendChild(
          createSvgEl("circle", {
            cx: pt.x,
            cy: pt.y,
            r: radius,
            fill: "#2563eb",
            stroke: "#ffffff",
            "stroke-width": strokeW,
          })
        );
        const tag = createSvgEl("text", {
          x: pt.x,
          y: pt.y,
          fill: "#ffffff",
          "font-size": Math.max(10, radius * 1.05),
          "font-family": "Inter, system-ui, sans-serif",
          "font-weight": "700",
          "text-anchor": "middle",
          "dominant-baseline": "central",
        });
        tag.textContent = String(idx + 1);
        svg.appendChild(tag);
      });
    }
  }

  function renderTintedMask(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = els.maskOverlayCanvas;
        canvas.width = img.naturalWidth || state.imageWidth;
        canvas.height = img.naturalHeight || state.imageHeight;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = frame.data;
        for (let i = 0; i < d.length; i += 4) {
          const lum = d[i];
          if (lum < 12) {
            d[i + 3] = 0;
          } else {
            d[i] = 37;
            d[i + 1] = 99;
            d[i + 2] = 235;
            d[i + 3] = lum;
          }
        }
        ctx.putImageData(frame, 0, 0);
        state.maskRendered = true;
        resolve();
      };
      img.onerror = () => resolve();
      img.src = dataUrl;
    });
  }

  function updateMaskVisibility() {
    const hasMask = Boolean(state.rawMaskDataUrl);
    const enabled = els.toggleMaskLayer.checked && hasMask;
    els.maskSubbar.hidden = !enabled;

    if (!enabled) {
      els.maskOverlayCanvas.hidden = true;
      els.rawMaskImage.hidden = true;
      return;
    }

    const opacity = Number(els.maskOpacitySlider.value) / 100;
    els.maskOpacityValue.textContent = `${els.maskOpacitySlider.value}%`;

    if (els.toggleMaskOnly.checked) {
      els.maskOverlayCanvas.hidden = true;
      els.rawMaskImage.hidden = false;
    } else {
      els.rawMaskImage.hidden = true;
      els.maskOverlayCanvas.style.opacity = String(opacity);
      els.maskOverlayCanvas.hidden = !state.maskRendered;
    }
  }

  function isAcceptedImage(file) {
    const allowedMime = ["image/jpeg", "image/png", "image/webp"];
    if (file.type && allowedMime.includes(file.type.toLowerCase())) {
      return true;
    }
    const name = (file.name || "").toLowerCase();
    return /\.(jpe?g|png|webp)$/.test(name);
  }

  function loadPhoto(file) {
    if (!file) return;
    showGlobalError(null);

    if (!isAcceptedImage(file)) {
      setRunStatus("Please select a JPEG, PNG, or WebP photograph.", true);
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setRunStatus("Selected image exceeds the 12 MB upload limit.", true);
      return;
    }

    state.selectedFile = file;
    state.rulerPoints = [];
    clearResult("Image loaded. Complete ruler calibration and run measurement.");

    if (state.objectUrl) {
      URL.revokeObjectURL(state.objectUrl);
    }
    state.objectUrl = URL.createObjectURL(file);

    els.previewImage.onload = () => {
      state.imageWidth = els.previewImage.naturalWidth;
      state.imageHeight = els.previewImage.naturalHeight;
      els.previewStage.classList.remove("is-empty");
      els.emptyStageState.hidden = true;
      els.canvasFrame.hidden = false;
      els.imageMetaText.textContent = `${file.name} · ${state.imageWidth} × ${state.imageHeight} px`;
      drawOverlay();
      updateCalibrationUI();
    };
    els.previewImage.src = state.objectUrl;
  }

  // Drag & Drop + File Input
  els.dropZone.addEventListener("click", () => els.uploadInput.click());
  els.dropZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      els.uploadInput.click();
    }
  });
  els.uploadInput.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) loadPhoto(file);
    e.target.value = "";
  });
  els.dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    els.dropZone.classList.add("is-dragover");
  });
  els.dropZone.addEventListener("dragleave", () => {
    els.dropZone.classList.remove("is-dragover");
  });
  els.dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    els.dropZone.classList.remove("is-dragover");
    const file = e.dataTransfer?.files?.[0];
    if (file) loadPhoto(file);
  });

  // Camera Capture
  function stopCameraStream() {
    if (state.stream) {
      state.stream.getTracks().forEach((track) => track.stop());
      state.stream = null;
    }
    els.video.srcObject = null;
    els.captureBtn.disabled = true;
    els.stopCameraBtn.disabled = true;
    els.cameraPanel.hidden = true;
    els.startCameraBtn.hidden = false;
  }

  els.startCameraBtn.addEventListener("click", async () => {
    showGlobalError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setRunStatus("Camera capture is not supported in this browser.", true);
      return;
    }
    try {
      state.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      els.video.srcObject = state.stream;
      await els.video.play();
      els.cameraPanel.hidden = false;
      els.startCameraBtn.hidden = true;
      els.captureBtn.disabled = false;
      els.stopCameraBtn.disabled = false;
      setRunStatus("Camera active. Align the flat garment and ruler inside the frame, then capture.");
    } catch (err) {
      setRunStatus(`Camera error: ${err.message}`, true);
    }
  });

  els.stopCameraBtn.addEventListener("click", () => {
    stopCameraStream();
    updateCalibrationUI();
  });

  els.captureBtn.addEventListener("click", () => {
    if (!els.video.videoWidth || !els.video.videoHeight) return;
    els.captureCanvas.width = els.video.videoWidth;
    els.captureCanvas.height = els.video.videoHeight;
    els.captureCanvas.getContext("2d").drawImage(els.video, 0, 0);
    els.captureCanvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `camera-capture-${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        stopCameraStream();
        loadPhoto(file);
      },
      "image/jpeg",
      0.94
    );
  });

  // Interactive Pointer Placement & Dragging for Ruler Calibration
  function clientToImageCoords(clientX, clientY) {
    const rect = els.previewImage.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = Math.max(0, Math.min(state.imageWidth, ((clientX - rect.left) * state.imageWidth) / rect.width));
    const y = Math.max(0, Math.min(state.imageHeight, ((clientY - rect.top) * state.imageHeight) / rect.height));
    return { x, y, rect };
  }

  function findNearbyRulerPoint(clientX, clientY, rect) {
    const thresholdSq = 20 * 20;
    for (let i = 0; i < state.rulerPoints.length; i++) {
      const pt = state.rulerPoints[i];
      const screenX = rect.left + (pt.x * rect.width) / state.imageWidth;
      const screenY = rect.top + (pt.y * rect.height) / state.imageHeight;
      const dx = clientX - screenX;
      const dy = clientY - screenY;
      if (dx * dx + dy * dy <= thresholdSq) {
        return i;
      }
    }
    return -1;
  }

  els.canvasFrame.addEventListener("pointerdown", (e) => {
    if (!state.selectedFile || state.isMeasuring || e.button > 0) return;
    if (els.calibrationMode.value === "checkerboard") return;
    const mapped = clientToImageCoords(e.clientX, e.clientY);
    if (!mapped) return;

    const nearbyIdx = findNearbyRulerPoint(e.clientX, e.clientY, mapped.rect);
    if (nearbyIdx !== -1) {
      state.activeDragIndex = nearbyIdx;
      els.canvasFrame.classList.add("is-dragging");
      els.canvasFrame.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }

    if (state.rulerPoints.length < 2) {
      state.rulerPoints.push({ x: mapped.x, y: mapped.y });
      state.activeDragIndex = state.rulerPoints.length - 1;
      els.canvasFrame.classList.add("is-dragging");
      els.canvasFrame.setPointerCapture(e.pointerId);
      drawOverlay();
      updateCalibrationUI();
    }
  });

  els.canvasFrame.addEventListener("pointermove", (e) => {
    if (!state.selectedFile) return;
    const mapped = clientToImageCoords(e.clientX, e.clientY);
    if (!mapped) return;

    els.cursorReadout.hidden = false;
    els.cursorReadout.textContent = `x: ${Math.round(mapped.x)} px · y: ${Math.round(mapped.y)} px`;

    if (state.activeDragIndex !== -1 && state.rulerPoints[state.activeDragIndex]) {
      state.rulerPoints[state.activeDragIndex] = { x: mapped.x, y: mapped.y };
      drawOverlay();
      updateCalibrationUI();
    }
  });

  function endRulerDrag(e) {
    if (state.activeDragIndex !== -1) {
      state.activeDragIndex = -1;
      els.canvasFrame.classList.remove("is-dragging");
      if (els.canvasFrame.hasPointerCapture(e.pointerId)) {
        els.canvasFrame.releasePointerCapture(e.pointerId);
      }
    }
  }

  els.canvasFrame.addEventListener("pointerup", endRulerDrag);
  els.canvasFrame.addEventListener("pointercancel", endRulerDrag);
  els.canvasFrame.addEventListener("pointerleave", () => {
    els.cursorReadout.hidden = true;
  });

  els.undoRulerBtn.addEventListener("click", () => {
    state.rulerPoints.pop();
    drawOverlay();
    updateCalibrationUI();
  });

  els.resetRulerBtn.addEventListener("click", () => {
    state.rulerPoints = [];
    drawOverlay();
    updateCalibrationUI();
  });

  els.referenceCm.addEventListener("input", () => {
    updateCalibrationUI();
  });

  // Category Change
  document.querySelectorAll('input[name="garmentCategory"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      if (state.latestResult) {
        clearResult("Garment category changed. Run automatic measurement again.");
        drawOverlay();
      }
      const cat = getSelectedCategory();
      els.manualTruthInput.placeholder = `e.g. ${JSON.stringify(CATEGORY_TEMPLATES[cat])}`;
    });
  });

  els.prefillTruthBtn.addEventListener("click", () => {
    const cat = getSelectedCategory();
    els.manualTruthInput.value = JSON.stringify(CATEGORY_TEMPLATES[cat], null, 2);
  });

  // Layer Controls
  [els.toggleRulerLayer, els.toggleLandmarksLayer, els.toggleLinesLayer].forEach((checkbox) => {
    checkbox.addEventListener("change", drawOverlay);
  });
  els.toggleMaskLayer.addEventListener("change", updateMaskVisibility);
  els.maskOpacitySlider.addEventListener("input", updateMaskVisibility);
  els.toggleMaskOnly.addEventListener("change", updateMaskVisibility);

  // Render Measurement Results
  function renderResults(data) {
    state.latestResult = data;
    els.resultErrorBanner.hidden = true;
    els.metricsEmpty.hidden = true;

    els.resultSummaryText.textContent = `${data.garment_type} · GarmentIQ Automatic Pipeline`;
    if (data.record_id !== undefined) {
      els.resultRecordBadge.hidden = false;
      els.resultRecordBadge.className = "badge badge-ok";
      els.resultRecordBadge.textContent = `Saved #${data.record_id}`;
    }

    // Measurement Cards
    els.metricsGrid.replaceChildren();
    Object.entries(data.measurements_cm || {}).forEach(([name, value]) => {
      const line = data.measurement_lines?.[name];
      const card = document.createElement("div");
      card.className = "metric-card";
      card.tabIndex = 0;

      const labelEl = document.createElement("div");
      labelEl.className = "metric-name";
      labelEl.textContent = name;

      const valEl = document.createElement("div");
      valEl.className = "metric-value";
      valEl.textContent = Number(value).toFixed(2);
      const unitEl = document.createElement("span");
      unitEl.className = "metric-unit";
      unitEl.textContent = "cm";
      valEl.appendChild(unitEl);

      const metaEl = document.createElement("div");
      metaEl.className = "metric-meta";
      metaEl.textContent = line
        ? `${Number(line.distance_pixels).toFixed(1)} px · #${line.start_id} → #${line.end_id}`
        : "Automatic measurement";

      card.append(labelEl, valEl, metaEl);

      const highlight = () => {
        state.highlightedMeasurement = name;
        card.classList.add("is-highlighted");
        drawOverlay();
      };
      const unhighlight = () => {
        if (state.highlightedMeasurement === name) {
          state.highlightedMeasurement = null;
          drawOverlay();
        }
        card.classList.remove("is-highlighted");
      };

      card.addEventListener("mouseenter", highlight);
      card.addEventListener("mouseleave", unhighlight);
      card.addEventListener("focus", highlight);
      card.addEventListener("blur", unhighlight);

      els.metricsGrid.appendChild(card);
    });
    els.metricsGrid.hidden = false;

    // Calibration Summary
    const cal = data.calibration || {};
    els.calibrationSummaryBar.replaceChildren();
    const calibrationDetails =
      cal.method === "checkerboard_homography"
        ? [
            `Checkerboard: ${cal.detected_corners}/54 corners`,
            `Square size: ${cal.square_size_mm} mm`,
            `Reprojection error: ${cal.reprojection_error_cm} cm`,
            "Method: Perspective-corrected checkerboard",
          ]
        : [
            `Reference: ${cal.reference_cm} cm`,
            `Ruler Span: ${cal.ruler_pixels} px`,
            `Scale: ${cal.cm_per_pixel} cm/px`,
            `Method: ${cal.method}`,
          ];

    calibrationDetails.forEach((text) => {
      const span = document.createElement("span");
      span.textContent = text;
      els.calibrationSummaryBar.appendChild(span);
    });
    els.calibrationSummaryBar.hidden = false;

    // Validation Report
    els.validationBanner.replaceChildren();
    if (data.validation) {
      const v = data.validation;
      els.validationBanner.className = `validation-banner ${v.target_met ? "is-pass" : "is-fail"}`;
      const summary = document.createElement("div");
      summary.textContent = `Ground-Truth Validation: MAE ${v.mae_cm} cm across ${v.n} measurements (${v.target_met ? "Within 1.0 cm target" : "Above 1.0 cm target"})`;
      els.validationBanner.appendChild(summary);

      if (v.absolute_errors_cm) {
        const errs = document.createElement("div");
        errs.className = "validation-errors";
        Object.entries(v.absolute_errors_cm).forEach(([k, errVal]) => {
          const item = document.createElement("span");
          item.textContent = `${k}: ±${Number(errVal).toFixed(2)} cm`;
          errs.appendChild(item);
        });
        els.validationBanner.appendChild(errs);
      }
    } else {
      els.validationBanner.className = "validation-banner";
      els.validationBanner.textContent =
        "No manual physical ground truth supplied; accuracy has not been evaluated for this run.";
    }
    els.validationBanner.hidden = false;

    // Landmark Table
    const landmarks = Object.entries(data.landmarks || {});
    els.landmarkTableBody.replaceChildren();
    landmarks.forEach(([id, pt]) => {
      const tr = document.createElement("tr");

      const idTd = document.createElement("td");
      idTd.className = "mono-readout";
      idTd.textContent = `#${id}`;

      const descTd = document.createElement("td");
      descTd.textContent = pt.description || `landmark_${id}`;

      const typeTd = document.createElement("td");
      const typeBadge = document.createElement("span");
      typeBadge.className = `badge ${pt.derived ? "badge-warn" : "badge-ok"}`;
      typeBadge.textContent = pt.derived ? "Derived (Mask)" : "Detected (Refined)";
      typeTd.appendChild(typeBadge);

      const coordTd = document.createElement("td");
      coordTd.className = "mono-readout";
      coordTd.textContent = `(${Number(pt.x).toFixed(1)}, ${Number(pt.y).toFixed(1)})`;

      const confTd = document.createElement("td");
      confTd.className = "mono-readout";
      confTd.textContent =
        pt.confidence === null || pt.confidence === undefined
          ? "—"
          : Number(pt.confidence).toFixed(3);

      tr.append(idTd, descTd, typeTd, coordTd, confTd);

      tr.addEventListener("mouseenter", () => {
        state.highlightedLandmark = id;
        drawOverlay();
      });
      tr.addEventListener("mouseleave", () => {
        if (state.highlightedLandmark === id) {
          state.highlightedLandmark = null;
          drawOverlay();
        }
      });

      els.landmarkTableBody.appendChild(tr);
    });
    els.landmarkCountPill.textContent = `${landmarks.length} points`;
    els.landmarksDrawer.hidden = landmarks.length === 0;

    // Segmentation Mask
    if (data.segmentation_mask_png_base64) {
      const dataUrl = `data:image/png;base64,${data.segmentation_mask_png_base64}`;
      state.rawMaskDataUrl = dataUrl;
      els.rawMaskImage.src = dataUrl;
      els.toggleMaskLayer.disabled = false;
      renderTintedMask(dataUrl).then(updateMaskVisibility);
    }

    drawOverlay();
  }

  async function parseResponseSafe(response) {
    const raw = await response.text();
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      return { detail: `Server returned HTTP ${response.status}: ${raw.slice(0, 180)}` };
    }
  }

  // Execute Measurement
  els.runMeasureBtn.addEventListener("click", async () => {
    const mode = els.calibrationMode.value;
    const cal = computeRulerMetrics();

    if (!state.selectedFile) return;

    if (mode === "ruler" &&
        (!cal || !cal.validPixels || !cal.validRef)) {
      return;
    }

    if (mode === "checkerboard") {
      const squareMm = Number(els.checkerboardSquareMm.value);
      if (!Number.isFinite(squareMm) || squareMm < 10 || squareMm > 100) {
        return;
      }
    }

    state.isMeasuring = true;
    els.runMeasureBtn.disabled = true;
    els.undoRulerBtn.disabled = true;
    els.resetRulerBtn.disabled = true;
    els.measureSpinner.hidden = false;
    els.measureBtnText.textContent = "Running Inference…";
    els.inferenceLoadingOverlay.hidden = false;
    els.resultErrorBanner.hidden = true;

    setRunStatus(
      mode === "checkerboard"
        ? "Detecting checkerboard and measuring garment…"
        : "Measuring garment using ruler calibration…"
    );

    const fd = new FormData();

    fd.append("garment_type", getSelectedCategory());
    fd.append("image", state.selectedFile, state.selectedFile.name);
    fd.append("calibration_mode", mode);
    fd.append("notes", els.notesInput.value);

    if (mode === "ruler") {
      fd.append("reference_cm", els.referenceCm.value);
      fd.append("ruler_x1", state.rulerPoints[0].x);
      fd.append("ruler_y1", state.rulerPoints[0].y);
      fd.append("ruler_x2", state.rulerPoints[1].x);
      fd.append("ruler_y2", state.rulerPoints[1].y);
    } else {
      fd.append("checkerboard_square_mm", els.checkerboardSquareMm.value);
    }

    const truthText = els.manualTruthInput.value.trim();
    if (truthText) {
      fd.append("manual_truth_json", truthText);
    }

    try {
      const response = await fetch("/api/automatic/measure", {
        method: "POST",
        body: fd,
      });

      const data = await parseResponseSafe(response);

      if (!response.ok) {
        throw new Error(
          data.detail || `Inference failed (HTTP ${response.status}).`
        );
      }

      renderResults(data);

      if (data.calibration?.method === "checkerboard_homography") {
        setRunStatus(
          `Measurement complete. ${data.calibration.detected_corners}/54 checkerboard corners detected.`
        );
      } else {
        setRunStatus("Measurement complete and saved to database.");
      }

      fetchHealth();
      loadHistory();

    } catch (err) {
      els.resultErrorBanner.textContent = err.message;
      els.resultErrorBanner.hidden = false;
      setRunStatus(err.message, true);

    } finally {
      state.isMeasuring = false;
      els.measureSpinner.hidden = true;
      els.measureBtnText.textContent = "Run Automatic Measurement";
      els.inferenceLoadingOverlay.hidden = true;
      updateCalibrationUI();
    }
  });

  // Format ISO timestamps safely
  function formatTimestamp(iso) {
    if (!iso) return "—";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function buildMeasurementChips(measurements) {
    const wrap = document.createElement("div");
    wrap.className = "measurement-chips";
    Object.entries(measurements || {}).forEach(([k, v]) => {
      const chip = document.createElement("span");
      chip.className = "m-chip";
      const keySpan = document.createElement("span");
      keySpan.textContent = `${k}:`;
      const valStrong = document.createElement("strong");
      valStrong.textContent = `${Number(v).toFixed(2)} cm`;
      chip.append(keySpan, valStrong);
      wrap.appendChild(chip);
    });
    return wrap;
  }

  function buildMaeBadge(validation) {
    const span = document.createElement("span");
    if (!validation) {
      span.className = "badge badge-neutral";
      span.textContent = "Not evaluated";
      return span;
    }
    span.className = `badge ${validation.target_met ? "badge-ok" : "badge-warn"}`;
    span.textContent = `${validation.mae_cm} cm (n=${validation.n})`;
    return span;
  }

  async function loadHistory() {
    els.historyError.hidden = true;
    try {
      const response = await fetch("/api/automatic/history?limit=30");
      const data = await parseResponseSafe(response);
      if (!response.ok) {
        throw new Error(data.detail || "Could not load measurement history.");
      }

      const items = data.items || [];
      els.historyCountBadge.textContent = String(items.length);
      els.historyTableBody.replaceChildren();
      els.historyMobileList.replaceChildren();

      if (items.length === 0) {
        const emptyRow = document.createElement("tr");
        const emptyTd = document.createElement("td");
        emptyTd.colSpan = 6;
        emptyTd.className = "table-empty";
        emptyTd.textContent = "No automatic measurements saved yet.";
        emptyRow.appendChild(emptyTd);
        els.historyTableBody.appendChild(emptyRow);

        const emptyCard = document.createElement("div");
        emptyCard.className = "empty-inline";
        emptyCard.textContent = "No automatic measurements saved yet.";
        els.historyMobileList.appendChild(emptyCard);
        return;
      }

      items.forEach((item) => {
        // Desktop table row
        const tr = document.createElement("tr");

        const idTd = document.createElement("td");
        idTd.className = "mono-readout";
        idTd.textContent = `#${item.id}`;

        const timeTd = document.createElement("td");
        timeTd.textContent = formatTimestamp(item.created_at);

        const catTd = document.createElement("td");
        const catBadge = document.createElement("span");
        catBadge.className = "badge badge-blue";
        catBadge.textContent = item.garment_type;
        catTd.appendChild(catBadge);

        const noteTd = document.createElement("td");
        const fileLine = document.createElement("div");
        fileLine.textContent = item.image_filename || "camera/upload";
        noteTd.appendChild(fileLine);
        if (item.notes) {
          const noteLine = document.createElement("div");
          noteLine.className = "muted-xs";
          noteLine.textContent = item.notes;
          noteTd.appendChild(noteLine);
        }

        const measTd = document.createElement("td");
        measTd.appendChild(buildMeasurementChips(item.measurements_cm));

        const maeTd = document.createElement("td");
        maeTd.appendChild(buildMaeBadge(item.validation));

        tr.append(idTd, timeTd, catTd, noteTd, measTd, maeTd);
        els.historyTableBody.appendChild(tr);

        // Mobile card
        const card = document.createElement("article");
        card.className = "history-mobile-card";

        const head = document.createElement("div");
        head.className = "history-mobile-head";
        const headLeft = document.createElement("span");
        headLeft.className = "mono-readout";
        headLeft.textContent = `#${item.id} · ${formatTimestamp(item.created_at)}`;
        const headCat = document.createElement("span");
        headCat.className = "badge badge-blue";
        headCat.textContent = item.garment_type;
        head.append(headLeft, headCat);

        card.appendChild(head);

        if (item.image_filename || item.notes) {
          const sub = document.createElement("div");
          sub.className = "muted-xs";
          sub.style.marginBottom = "8px";
          sub.textContent = [item.image_filename, item.notes].filter(Boolean).join(" · ");
          card.appendChild(sub);
        }

        card.appendChild(buildMeasurementChips(item.measurements_cm));

        const foot = document.createElement("div");
        foot.style.marginTop = "8px";
        foot.appendChild(buildMaeBadge(item.validation));
        card.appendChild(foot);

        els.historyMobileList.appendChild(card);
      });
    } catch (err) {
      els.historyError.textContent = err.message;
      els.historyError.hidden = false;
    }
  }

  async function fetchHealth() {
    try {
      const response = await fetch("/api/health");
      const data = await parseResponseSafe(response);
      if (!response.ok) {
        throw new Error(data.detail || "Health check failed");
      }

      els.apiStatusPill.className = "status-pill status-ok";
      els.apiStatusText.textContent = "API Online";

      const giq = data.garmentiq || {};
      const device = (giq.device || "cpu").toUpperCase();
      if (!giq.enabled) {
        els.modelStatusPill.className = "status-pill status-warn";
        els.modelStatusText.textContent = "GarmentIQ Disabled";
      } else if (giq.load_error) {
        els.modelStatusPill.className = "status-pill status-error";
        els.modelStatusText.textContent = "Model Load Error";
        els.modelStatusPill.title = giq.load_error;
      } else if (giq.loaded) {
        els.modelStatusPill.className = "status-pill status-ok";
        els.modelStatusText.textContent = `Models Loaded · ${device}`;
      } else {
        els.modelStatusPill.className = "status-pill status-info";
        els.modelStatusText.textContent = `Models Ready · ${device}`;
      }
    } catch {
      els.apiStatusPill.className = "status-pill status-error";
      els.apiStatusText.textContent = "API Unavailable";
      els.modelStatusPill.className = "status-pill status-neutral";
      els.modelStatusText.textContent = "Status Unknown";
    }
  }

  // Nav active state highlight on hash/click
  els.navWorkspace.addEventListener("click", () => {
    els.navWorkspace.classList.add("is-active");
    els.navHistory.classList.remove("is-active");
  });
  els.navHistory.addEventListener("click", () => {
    els.navHistory.classList.add("is-active");
    els.navWorkspace.classList.remove("is-active");
  });

  els.refreshHistoryBtn.addEventListener("click", loadHistory);

  window.addEventListener("beforeunload", () => {
    stopCameraStream();
    if (state.objectUrl) {
      URL.revokeObjectURL(state.objectUrl);
    }
  });

  els.calibrationMode.addEventListener("change", () => {
    state.rulerPoints = [];
    state.activeDragIndex = -1;
    clearResult("Calibration method changed. Run measurement again.");
    drawOverlay();
    updateCalibrationUI();
  });

  els.checkerboardSquareMm.addEventListener("input", () => {
    updateCalibrationUI();
  });


  /* ==========================================
    SYNCHRONIZE CALIBRATION METHOD DISPLAY
    Section 1 dropdown controls Section 2 cards
  ========================================== */

  const calibrationModeSelect =
    document.getElementById("calibrationMode");

  const rulerMethodCard =
    document.getElementById("rulerMethodCard");

  const checkerboardMethodCard =
    document.getElementById("checkerboardMethodCard");

  const rulerMethodBadge =
    document.getElementById("rulerMethodBadge");

  const checkerboardMethodBadge =
    document.getElementById("checkerboardMethodBadge");

  function syncCalibrationMethodDisplay() {
    if (
      !calibrationModeSelect ||
      !rulerMethodCard ||
      !checkerboardMethodCard
    ) {
      return;
    }

    const selectedMethod = calibrationModeSelect.value;

    const isRuler = selectedMethod === "ruler";
    const isCheckerboard = selectedMethod === "checkerboard";

    // Update ruler card
    rulerMethodCard.classList.toggle("is-active", isRuler);
    rulerMethodCard.classList.toggle("is-disabled", !isRuler);

    rulerMethodBadge.className = isRuler
      ? "badge badge-blue"
      : "badge badge-muted";

    rulerMethodBadge.textContent = isRuler
      ? "Active"
      : "Inactive";

    // Update checkerboard card
    checkerboardMethodCard.classList.toggle(
      "is-active",
      isCheckerboard
    );

    checkerboardMethodCard.classList.toggle(
      "is-disabled",
      !isCheckerboard
    );

    checkerboardMethodBadge.className = isCheckerboard
      ? "badge badge-blue"
      : "badge badge-muted";

    checkerboardMethodBadge.textContent = isCheckerboard
      ? "Active"
      : "Inactive";
  }

  // Synchronize immediately when the page loads
  syncCalibrationMethodDisplay();

  // Synchronize whenever Section 1 selection changes
  calibrationModeSelect?.addEventListener(
    "change",
    syncCalibrationMethodDisplay
  );


  updateCalibrationUI();
  fetchHealth();
  loadHistory();
})();
