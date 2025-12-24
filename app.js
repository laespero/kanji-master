const KANJIVG_BASE = "https://raw.githubusercontent.com/KanjiVG/kanjivg/master/kanji/";
const HANZI_WRITER_BASE = "https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0.1/";

const $ = (sel) => document.querySelector(sel);

function normalizeInput(str) {
  return (str ?? "")
    .normalize("NFC")
    .replace(/\s+/g, "")
    .slice(0, 40);
}

function uniqChars(str) {
  const out = [];
  const seen = new Set();
  for (const ch of str) {
    if (!seen.has(ch)) {
      seen.add(ch);
      out.push(ch);
    }
  }
  return out;
}

function codePointHex5(ch) {
  const cp = ch.codePointAt(0);
  return cp.toString(16).padStart(5, "0");
}

async function fetchKanjiVGSvgText(ch) {
  const hex = codePointHex5(ch);
  const url = `${KANJIVG_BASE}${hex}.svg`;
  const res = await fetch(url, { cache: "force-cache" });
  if (!res.ok) {
    const msg = res.status === 404 ? "해당 문자의 획 데이터가 없습니다." : `가져오기 실패 (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.url = url;
    throw err;
  }
  return await res.text();
}

async function fetchHanziWriterCharData(ch) {
  // hanzi-writer-data는 문자 자체를 파일명으로 씁니다 (URL-encode 필요)
  const url = `${HANZI_WRITER_BASE}${encodeURIComponent(ch)}.json`;
  const res = await fetch(url, { cache: "force-cache" });
  if (!res.ok) {
    const msg = res.status === 404 ? "해당 문자의(중국어) 획 데이터가 없습니다." : `가져오기 실패 (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.url = url;
    throw err;
  }
  const data = await res.json();
  if (!data) throw new Error("중국어 획 데이터를 파싱하지 못했습니다.");
  if (!Array.isArray(data?.strokes) || data.strokes.length === 0) throw new Error("중국어 획 데이터를 파싱하지 못했습니다.");
  return data;
}

function mediansToDs(medians) {
  /** @type {string[]} */
  const out = [];
  for (const stroke of medians) {
    if (!Array.isArray(stroke) || stroke.length < 2) continue;
    const parts = [];
    for (let i = 0; i < stroke.length; i += 1) {
      const pt = stroke[i];
      if (!Array.isArray(pt) || pt.length < 2) continue;
      const x = Number(pt[0]);
      const y = Number(pt[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      parts.push(`${i === 0 ? "M" : "L"} ${x} ${y}`);
    }
    if (parts.length >= 2) out.push(parts.join(" "));
  }
  return out;
}

function parseStrokePathsFromSvg(svgText) {
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const svg = doc.querySelector("svg");
  if (!svg) throw new Error("SVG 파싱 실패");

  const viewBox = svg.getAttribute("viewBox") || "0 0 109 109";

  // KanjiVG: <g id="kvg:StrokePaths_XXXXX"> ... <path ... />
  let strokeGroup = svg.querySelector('g[id^="kvg:StrokePaths_"]');
  if (!strokeGroup) {
    // fallback: first <g> under <svg>
    strokeGroup = svg.querySelector("g");
  }
  const paths = strokeGroup ? Array.from(strokeGroup.querySelectorAll("path")) : [];
  const ds = paths.map((p) => p.getAttribute("d")).filter(Boolean);
  if (ds.length === 0) throw new Error("획 path를 찾지 못했습니다.");
  return { viewBox, ds };
}

function createSvgEl(tag) {
  return document.createElementNS("http://www.w3.org/2000/svg", tag);
}

function computeMaskStrokeWidthFromViewBox(viewBox) {
  // Hanzi Writer 스타일(획 외곽선 도형을 충분히 덮는 reveal 마스크)을 위해 두께를 넉넉히.
  // 1024 기준으로 140~160px 정도가 더 자연스럽게 "획 전체"가 채워지는 느낌을 줌.
  const vb = viewBox.split(/\s+/).map(Number);
  const w = vb.length === 4 && vb.every((n) => Number.isFinite(n)) ? vb[2] : 1024;
  return Math.max(40, w / 7);
}

function computeStrokeWidthFromViewBox(viewBox) {
  // KanjiVG(109)에서 stroke-width=3을 기준으로 비율 유지
  const vb = viewBox.split(/\s+/).map(Number);
  const w = vb.length === 4 && vb.every((n) => Number.isFinite(n)) ? vb[2] : 109;
  return Math.max(2.4, w / 36.33); // 109/3 ≈ 36.33
}

function buildStrokeSvg({ viewBox, ds, transform }) {
  const svg = createSvgEl("svg");
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("aria-hidden", "true");

  const bgRect = createSvgEl("rect");
  bgRect.setAttribute("x", "0");
  bgRect.setAttribute("y", "0");
  // viewBox 파싱해서 전체 영역 크기 적용
  const vb = viewBox.split(/\s+/).map(Number);
  if (vb.length === 4 && vb.every((n) => Number.isFinite(n))) {
    bgRect.setAttribute("x", String(vb[0]));
    bgRect.setAttribute("y", String(vb[1]));
    bgRect.setAttribute("width", String(vb[2]));
    bgRect.setAttribute("height", String(vb[3]));
  } else {
    bgRect.setAttribute("width", "109");
    bgRect.setAttribute("height", "109");
  }
  bgRect.setAttribute("fill", "#ffffff");

  const strokeWidth = computeStrokeWidthFromViewBox(viewBox);

  const bg = createSvgEl("g");
  bg.setAttribute("fill", "none");
  bg.setAttribute("stroke", "rgba(0,0,0,0.18)");
  bg.setAttribute("stroke-width", String(strokeWidth));
  bg.setAttribute("stroke-linecap", "round");
  bg.setAttribute("stroke-linejoin", "round");

  const fg = createSvgEl("g");
  fg.setAttribute("fill", "none");
  fg.setAttribute("stroke", "rgba(0,0,0,0.92)");
  fg.setAttribute("stroke-width", String(strokeWidth));
  fg.setAttribute("stroke-linecap", "round");
  fg.setAttribute("stroke-linejoin", "round");

  if (transform) {
    bg.setAttribute("transform", transform);
    fg.setAttribute("transform", transform);
  }

  const strokePaths = [];
  for (const d of ds) {
    const pBg = createSvgEl("path");
    pBg.setAttribute("d", d);
    bg.appendChild(pBg);

    const p = createSvgEl("path");
    p.setAttribute("d", d);
    p.dataset.role = "anim";
    fg.appendChild(p);
    strokePaths.push(p);
  }

  svg.appendChild(bgRect);
  svg.appendChild(bg);
  svg.appendChild(fg);
  return { svg, strokePaths };
}

let __cnSvgIdSeq = 0;

function buildHanziMaskedSvg({ strokes, medians, idPrefix }) {
  // CN 모드 요청사항:
  // - 상하 반전(flip) 적용
  // - y축 방향으로 약간 위로 이동 (NudgeUp)
  // - 짤림 방지를 위해 viewBox를 조정하고 넉넉한 마스크 영역 사용
  const yNudgeUp = 200;
  const viewBox = "-64 -140 1152 1152"; // 전체 크기를 키우고 상단 시작점을 올려서 글자를 위로 배치
  const cnTransform = `translate(0 ${1024 - yNudgeUp}) scale(1 -1)`;

  const svg = createSvgEl("svg");
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("aria-hidden", "true");
  svg.dataset.mode = "cn";

  const bgRect = createSvgEl("rect");
  // 배경 사각형이 확장된 viewBox를 충분히 덮도록 설정
  bgRect.setAttribute("x", "-512");
  bgRect.setAttribute("y", "-512");
  bgRect.setAttribute("width", "2048");
  bgRect.setAttribute("height", "2048");
  bgRect.setAttribute("fill", "#ffffff");

  const defs = createSvgEl("defs");

  const bg = createSvgEl("g");
  // 연한 회색 외곽선(실제로는 채움)
  bg.setAttribute("fill", "rgba(0,0,0,0.18)");
  bg.setAttribute("transform", cnTransform);

  const fg = createSvgEl("g");
  fg.setAttribute("fill", "rgba(0,0,0,0.92)");
  fg.setAttribute("transform", cnTransform);

  const medianDs = Array.isArray(medians) ? mediansToDs(medians) : [];
  const maskStrokeWidth = computeMaskStrokeWidthFromViewBox(viewBox);

  /** @type {SVGPathElement[]} */
  const animTargets = [];

  const prefix = `${idPrefix || "cn"}-${__cnSvgIdSeq++}`;

  for (let i = 0; i < strokes.length; i += 1) {
    const outlineD = strokes[i];
    const outlineBg = createSvgEl("path");
    outlineBg.setAttribute("d", outlineD);
    bg.appendChild(outlineBg);

    const mask = createSvgEl("mask");
    // IMPORTANT: 여러 SVG가 한 페이지에 있을 때 id 충돌을 피하기 위해 전역 유니크 id 사용
    const maskId = `${prefix}-mask-${i}`;
    mask.setAttribute("id", maskId);
    // 기본값(objectBoundingBox) 쓰면 좌표가 0~1로 스케일되어 reveal이 "일부만" 보이는 문제가 생김
    mask.setAttribute("maskUnits", "userSpaceOnUse");
    mask.setAttribute("maskContentUnits", "userSpaceOnUse");
    // 마스크 영역을 넉넉하게 잡아 nudge 등으로 인한 좌표 이탈 시에도 짤리지 않게 함
    mask.setAttribute("x", "-512");
    mask.setAttribute("y", "-512");
    mask.setAttribute("width", "2048");
    mask.setAttribute("height", "2048");

    // 기본은 숨김(검정). 마스크에서 흰색이 보이게 함.
    const hideRect = createSvgEl("rect");
    hideRect.setAttribute("x", "-512");
    hideRect.setAttribute("y", "-512");
    hideRect.setAttribute("width", "2048");
    hideRect.setAttribute("height", "2048");
    hideRect.setAttribute("fill", "black");
    mask.appendChild(hideRect);

    const reveal = createSvgEl("path");
    // medians가 없는 경우: 전체를 즉시 보이게(기능 유지)
    reveal.setAttribute("d", medianDs[i] || "M 0 0 L 1024 1024");
    reveal.setAttribute("fill", "none");
    reveal.setAttribute("stroke", "white");
    reveal.setAttribute("stroke-width", String(maskStrokeWidth));
    // 애니메이션을 위해 목표 두께 저장
    reveal.dataset.width = String(maskStrokeWidth);
    reveal.setAttribute("stroke-linecap", "round");
    reveal.setAttribute("stroke-linejoin", "round");
    // IMPORTANT:
    // CN 모드에서는 "렌더 결과만" 뒤집어야 함.
    // 마스크(reveal 경로)는 원본 좌표계에 그대로 두고,
    // 마스크가 적용된 결과물(bg/fg)만 cnTransform으로 뒤집는다.
    reveal.dataset.role = "anim";
    mask.appendChild(reveal);
    defs.appendChild(mask);

    const outlineFg = createSvgEl("path");
    outlineFg.setAttribute("d", outlineD);
    outlineFg.setAttribute("mask", `url(#${maskId})`);
    fg.appendChild(outlineFg);
    animTargets.push(reveal);
  }

  svg.appendChild(defs);
  svg.appendChild(bgRect);
  svg.appendChild(bg);
  svg.appendChild(fg);

  return { svg, strokePaths: animTargets };
}

const EASING_FUNCTIONS = {
  linear: (t) => t,
  cubicOut: (t) => 1 - Math.pow(1 - t, 3),
  quadIn: (t) => t * t,
  expoOut: (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
};

class StrokeAnimator {
  constructor(strokePaths, { speed = 1, gapMs = 60, easing = "linear", loop = true } = {}) {
    this.paths = strokePaths;
    this.speed = speed;
    this.gapMs = gapMs;
    this.easing = easing;
    this.loop = loop;
    this._abort = null;
    this._isPlaying = false;
  }

  setSpeed(speed) {
    this.speed = Math.max(0.1, Number(speed) || 1);
  }

  setGapMs(gapMs) {
    this.gapMs = Math.max(0, Number(gapMs) || 0);
  }

  setEasing(easing) {
    this.easing = easing in EASING_FUNCTIONS ? easing : "linear";
  }

  setLoop(loop) {
    this.loop = !!loop;
  }

  stop() {
    this._isPlaying = false;
    if (this._abort) this._abort.aborted = true;
  }

  reset() {
    for (const p of this.paths) {
      if (typeof p._cachedLen === "undefined") p._cachedLen = p.getTotalLength();
      const len = p._cachedLen;
      p.style.strokeDasharray = `${len} ${len}`;
      p.style.strokeDashoffset = `${len}`;
      p.style.opacity = "1";
      // CN 모드 두께 초기화
      const targetWidth = p.dataset.width;
      if (targetWidth) {
        p.style.strokeWidth = "0";
      }
    }
  }

  estimateTotalMs() {
    let total = 0;
    for (const p of this.paths) {
      if (typeof p._cachedLen === "undefined") p._cachedLen = p.getTotalLength();
      const len = p._cachedLen;
      const svg = p.closest("svg") || p.ownerSVGElement;
      const isCn = svg?.dataset.mode === "cn";
      
      const baseMs = isCn ? 120 : 180;
      const scale = isCn ? 0.8 : 7;
      const duration = Math.round((baseMs + Math.min(1000, len * scale)) / this.speed);
      
      total += duration + this.gapMs;
    }
    return total;
  }

  async play() {
    this.stop();
    this._isPlaying = true;
    this._abort = { aborted: false };
    const abortRef = this._abort;

    while (!abortRef.aborted) {
      this.reset();
      await this._playOnce(abortRef);
      if (abortRef.aborted) return;
      if (!this.loop) break;
      await waitMs(450);
    }
  }

  async _playOnce(abortRef) {
    for (const p of this.paths) {
      if (abortRef.aborted) return;
      if (typeof p._cachedLen === "undefined") p._cachedLen = p.getTotalLength();
      const len = p._cachedLen;

      p.style.strokeDasharray = `${len} ${len}`;
      p.style.strokeDashoffset = `${len}`;

      const svg = p.closest("svg") || p.ownerSVGElement;
      const isCn = svg?.dataset.mode === "cn";
      const baseMs = isCn ? 120 : 180;
      const scale = isCn ? 0.8 : 7;
      const duration = Math.round((baseMs + Math.min(1000, len * scale)) / this.speed);

      await animateStrokeDashoffset(p, len, duration, abortRef, this.easing);
      if (this.gapMs > 0) {
        await waitMs(this.gapMs);
      }
    }
  }
}

function waitMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function animateStrokeDashoffset(pathEl, len, durationMs, abortRef, easingKey = "linear") {
  const svg = pathEl.closest("svg") || pathEl.ownerSVGElement;
  const isCn = svg?.dataset.mode === "cn";
  const targetWidth = parseFloat(pathEl.dataset.width || pathEl.getAttribute("stroke-width")) || 0;
  const easingFn = EASING_FUNCTIONS[easingKey] || EASING_FUNCTIONS.linear;

  return new Promise((resolve) => {
    const start = performance.now();
    const step = (now) => {
      if (abortRef.aborted) return resolve();
      const rawT = Math.min(1, (now - start) / durationMs);

      const t = easingFn(rawT);

      pathEl.style.strokeDashoffset = `${len * (1 - t)}`;

      // 중국어 모드: 붓 촉이 닿아 퍼지는 효과 (시작 25% 구간 동안 두께 확장)
      if (isCn && targetWidth > 0) {
        const widthT = Math.min(1, rawT / 0.25);
        const widthFactor = 1 - Math.pow(1 - widthT, 1); // 더 빠르게 퍼지는 느낌
        pathEl.style.strokeWidth = String(targetWidth * widthFactor);
      }

      if (rawT >= 1) {
        pathEl.style.strokeDashoffset = "0";
        if (isCn) pathEl.style.strokeWidth = String(targetWidth);
        return resolve();
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

function createCard({ ch, svgEl, animator, onPlay, onStop, onReset }) {
  const card = document.createElement("div");
  card.className = "card";
  card.dataset.char = ch;
  svgEl.dataset.char = ch;

  const header = document.createElement("div");
  header.className = "cardHeader";

  const label = document.createElement("div");
  label.className = "charLabel";
  label.textContent = ch;

  const btns = document.createElement("div");
  btns.className = "cardButtons";

  const playBtn = document.createElement("button");
  playBtn.className = "smallButton";
  playBtn.type = "button";
  playBtn.textContent = "재생";

  const stopBtn = document.createElement("button");
  stopBtn.className = "smallButton";
  stopBtn.type = "button";
  stopBtn.textContent = "정지";

  const resetBtn = document.createElement("button");
  resetBtn.className = "smallButton";
  resetBtn.type = "button";
  resetBtn.textContent = "리셋";

  const gifBtn = document.createElement("button");
  gifBtn.className = "smallButton";
  gifBtn.type = "button";
  gifBtn.textContent = "GIF 저장";

  playBtn.addEventListener("click", () => (onPlay ? onPlay() : animator.play()));
  stopBtn.addEventListener("click", () => (onStop ? onStop() : animator.stop()));
  resetBtn.addEventListener("click", () => (onReset ? onReset() : animator.reset()));
  gifBtn.addEventListener("click", async () => {
    await exportGifFromSvgCard({ ch, svgEl, animator, buttonEl: gifBtn });
  });

  btns.appendChild(playBtn);
  btns.appendChild(stopBtn);
  btns.appendChild(resetBtn);
  btns.appendChild(gifBtn);

  header.appendChild(label);
  header.appendChild(btns);

  const stage = document.createElement("div");
  stage.className = "stage";

  const grid = document.createElement("div");
  grid.className = "grid";
  stage.appendChild(grid);

  const wrap = document.createElement("div");
  wrap.className = "svgWrap";
  wrap.appendChild(svgEl);
  stage.appendChild(wrap);

  card.appendChild(header);
  card.appendChild(stage);

  return { card, gridEl: grid };
}

function setStatus(text, kind = "info") {
  const el = $("#status");
  el.textContent = text;
  el.classList.toggle("error", kind === "error");
}

async function loadGifJs() {
  if (window.GIF) return window.GIF;
  await new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "./vendor/gif.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("gif.js 로드 실패"));
    document.head.appendChild(s);
  });
  return window.GIF;
}

function computeStrokeSchedule(paths, speed, gapMs = 60) {
  let t = 0;
  const segs = [];
  for (const p of paths) {
    if (typeof p._cachedLen === "undefined") p._cachedLen = p.getTotalLength();
    const len = p._cachedLen;
    const svg = p.closest("svg") || p.ownerSVGElement;
    const isCn = svg?.dataset.mode === "cn";
    const baseMs = isCn ? 120 : 180;
    const scale = isCn ? 0.8 : 7;
    const duration = Math.round((baseMs + Math.min(1000, len * scale)) / speed);
    
    segs.push({ len, start: t, end: t + duration });
    t += duration + gapMs;
  }
  return { segs, totalMs: t };
}

function applyStrokeStateAtTime(paths, schedule, t, easingKey = "linear") {
  const { segs } = schedule;
  const easingFn = EASING_FUNCTIONS[easingKey] || EASING_FUNCTIONS.linear;
  for (let i = 0; i < paths.length; i += 1) {
    const p = paths[i];
    const { len, start, end } = segs[i];
    const svg = p.closest("svg") || p.ownerSVGElement;
    const isCn = svg?.dataset.mode === "cn";
    const targetWidth = parseFloat(p.dataset.width || p.getAttribute("stroke-width")) || 0;

    p.style.strokeDasharray = `${len} ${len}`;
    if (t < start) {
      p.style.strokeDashoffset = `${len}`;
      if (isCn && targetWidth > 0) p.style.strokeWidth = "0";
    } else if (t >= end) {
      p.style.strokeDashoffset = "0";
      if (isCn && targetWidth > 0) p.style.strokeWidth = String(targetWidth);
    } else {
      const rawT = (t - start) / (end - start);
      // Easing 적용
      const easedT = easingFn(rawT);
      p.style.strokeDashoffset = `${len * (1 - easedT)}`;

      if (isCn && targetWidth > 0) {
        const widthT = Math.min(1, rawT / 0.25);
        const widthFactor = 1 - Math.pow(1 - widthT, 4);
        p.style.strokeWidth = String(targetWidth * widthFactor);
      }
    }
  }
}

async function svgToCanvas(svgEl, sizePx = 320) {
  // 직렬화용 깨끗한 복제본 생성 (오프스크린용 스타일 제거)
  const exportClone = svgEl.cloneNode(true);
  exportClone.removeAttribute("style"); 
  exportClone.setAttribute("width", String(sizePx));
  exportClone.setAttribute("height", String(sizePx));

  const svgText = new XMLSerializer().serializeToString(exportClone);
  const blob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = (err) => reject(new Error("SVG->Image 변환 실패: " + err.message));
      im.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = sizePx;
    canvas.height = sizePx;
    const ctx = canvas.getContext("2d");
    
    // 1. 배경을 먼저 흰색으로 채움 (투명도 문제로 인한 검은색 현상 방지)
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, sizePx, sizePx);
    
    // 2. 그 위에 SVG 이미지 그림
    ctx.drawImage(img, 0, 0, sizePx, sizePx);
    return { canvas };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function exportGifFromSvgCard({ ch, svgEl, animator, buttonEl }) {
  const originalText = buttonEl.textContent;
  buttonEl.disabled = true;
  buttonEl.textContent = "GIF 생성…";

  try {
    const GIF = await loadGifJs();
    const workerScript = "./vendor/gif.worker.js";

    // 화면용 SVG를 건드리지 않기 위해 clone 사용
    const clone = svgEl.cloneNode(true);
    // xmlns 명시 (직렬화 시 필수)
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    
    // measurement를 위해 문서에 임시로 추가 (일부 브라우저에서 getTotalLength()가 0이 되는 문제 방지)
    clone.style.position = "absolute";
    clone.style.top = "-9999px";
    clone.style.left = "-9999px";
    clone.style.width = "1024px";
    clone.style.height = "1024px";
    clone.style.opacity = "0.01";
    clone.style.pointerEvents = "none";
    document.body.appendChild(clone);

    // 애니메이션 대상은 data-role="anim"로 마킹해둠(JP: fg path, CN: mask reveal path)
    const fgPaths = Array.from(clone.querySelectorAll('path[data-role="anim"]'));
    if (fgPaths.length === 0) {
      if (clone.parentNode) clone.remove();
      throw new Error("GIF 생성용 애니메이션 path를 찾지 못했습니다.");
    }

    // 기존 애니메이션 스타일 및 클래스 제거하여 깨끗한 상태로 시작
    for (const p of clone.querySelectorAll("path")) {
      p.style.strokeDasharray = "";
      p.style.strokeDashoffset = "";
      p.style.transition = "none";
      p.style.animation = "none";
    }
    if (fgPaths.length === 0) throw new Error("GIF 생성용 애니메이션 path를 찾지 못했습니다.");

    const speed = animator?.speed || 1;
    const gapMs = animator?.gapMs || 60;
    const easing = animator?.easing || "linear";
    const schedule = computeStrokeSchedule(fgPaths, speed, gapMs);

    const fps = 18;
    const frameDelay = Math.round(1000 / fps);
    const total = Math.max(600, schedule.totalMs);

    const gif = new GIF({
      workers: 2,
      quality: 12,
      workerScript,
      background: "#ffffff",
      transparent: null,
    });

    // 프레임 생성
    for (let t = 0; t <= total; t += frameDelay) {
      applyStrokeStateAtTime(fgPaths, schedule, t, easing);
      const { canvas } = await svgToCanvas(clone, 320);
      gif.addFrame(canvas, { copy: true, delay: frameDelay });
      buttonEl.textContent = `GIF 생성… ${Math.min(99, Math.round((t / total) * 100))}%`;
      await waitMs(0);
    }

    const blob = await new Promise((resolve, reject) => {
      gif.on("finished", (b) => resolve(b));
      gif.on("abort", () => reject(new Error("GIF 생성이 중단되었습니다.")));
      gif.on("error", (e) => reject(e instanceof Error ? e : new Error("GIF 생성 오류")));
      gif.render();
    });

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${codePointHex5(ch)}_${encodeURIComponent(ch)}_stroke.gif`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      if (clone.parentNode) clone.remove();
    }, 2000);

    buttonEl.textContent = "완료!";
    await waitMs(800);
  } catch (e) {
    console.error(e);
    alert(`GIF 저장 실패: ${e?.message || "오류"}`);
  } finally {
    buttonEl.disabled = false;
    buttonEl.textContent = originalText;
  }
}

// (% 검증 기능 제거 요청으로 관련 코드는 삭제)

// 프레임 단위 검증: 특정 문자에 대해 "시간 t"별 렌더링을 만들고 픽셀 변화량을 반환
window.__verifyFramesForChar = async (ch, { frames = 20, sizePx = 160, speed = 1.0 } = {}) => {
  const svgText = await fetchKanjiVGSvgText(ch);
  const parsed = parseStrokePathsFromSvg(svgText);
  const built = buildStrokeSvg(parsed);
  const fgPaths = built.strokePaths;
  const schedule = computeStrokeSchedule(fgPaths, speed);
  const total = Math.max(600, schedule.totalMs);
  const counts = [];
  for (let i = 0; i < frames; i += 1) {
    const t = Math.round((total * i) / (frames - 1));
    applyStrokeStateAtTime(fgPaths, schedule, t);
    const m = await renderSvgToPixelMetrics(built.svg, sizePx);
    counts.push({ frame: i, t, darkPixels: m.darkPixels });
  }
  const deltas = counts.map((c, i) => (i === 0 ? 0 : c.darkPixels - counts[i - 1].darkPixels));
  const increasingSteps = deltas.filter((d) => d > 0).length;
  return {
    ch,
    frames,
    sizePx,
    speed,
    totalMs: total,
    counts,
    deltas,
    increasingSteps,
    ok: increasingSteps >= Math.floor(frames * 0.4) && counts[counts.length - 1].darkPixels > counts[0].darkPixels,
  };
};

// 실제 "재생" 중인 DOM SVG를 특정 시점에 샘플링해서 픽셀 변화량을 확인 (재생 검증용)
window.__verifyLivePlayback = async (ch, { samples = 6, intervalMs = 250, sizePx = 160 } = {}) => {
  const svg = document.querySelector(`svg[data-char="${CSS.escape(ch)}"]`);
  if (!svg) throw new Error("해당 문자 SVG를 찾지 못했습니다.");
  const out = [];
  for (let i = 0; i < samples; i += 1) {
    const m = await renderSvgToPixelMetrics(svg, sizePx);
    out.push({ i, darkPixels: m.darkPixels });
    // eslint-disable-next-line no-await-in-loop
    await waitMs(intervalMs);
  }
  const deltas = out.map((c, i) => (i === 0 ? 0 : c.darkPixels - out[i - 1].darkPixels));
  const increasingSteps = deltas.filter((d) => d > 0).length;
  return { ch, samples, intervalMs, sizePx, out, deltas, increasingSteps, ok: increasingSteps >= 2 };
};

async function main() {
  const form = $("#form");
  const input = $("#text");
  const cards = $("#cards");
  const speed = $("#speed");
  const speedValue = $("#speedValue");
  const gapMs = $("#gapMs");
  const gapMsValue = $("#gapMsValue");
  const easing = $("#easing");
  const loop = $("#loop");
  const grid = $("#grid");
  const mode = $("#mode");

  /** @type {Array<{ animator: StrokeAnimator, gridEl: HTMLElement }>} */
  const instances = [];

  function applyGlobalSettings() {
    const sp = Number(speed.value) || 1;
    const gms = gapMs.value !== "" ? Number(gapMs.value) : 60;
    const es = easing.value;
    speedValue.textContent = `${sp.toFixed(1)}×`;
    gapMsValue.textContent = `${gms}ms`;
    for (const it of instances) {
      it.animator.setSpeed(sp);
      it.animator.setGapMs(gms);
      it.animator.setEasing(es);
      it.animator.setLoop(loop.checked);
      it.gridEl.style.display = grid.checked ? "block" : "none";
    }
  }

  speed.addEventListener("input", applyGlobalSettings);
  gapMs.addEventListener("input", applyGlobalSettings);
  easing.addEventListener("change", applyGlobalSettings);
  loop.addEventListener("change", applyGlobalSettings);
  grid.addEventListener("change", applyGlobalSettings);
  mode.addEventListener("change", () => renderText(input.value));

  async function renderText(raw) {
    cards.innerHTML = "";
    instances.length = 0;

    const text = normalizeInput(raw);
    if (!text) {
      setStatus("문자를 입력해 주세요.", "info");
      return;
    }

    const chars = uniqChars(text);
    const modeLabel = mode.value === "cn" ? "중국어(CN)" : "일본어(JP)";
    setStatus(`불러오는 중… (${chars.length}개, ${modeLabel})`, "info");

    const sp = Number(speed.value) || 1;
    const gms = gapMs.value !== "" ? Number(gapMs.value) : 60;
    const es = easing.value;
    const lp = loop.checked;

    let ok = 0;
    let fail = 0;

    // 순차 로드(과한 동시 fetch 방지)
    for (const ch of chars) {
      try {
        let strokeData;
        if (mode.value === "cn") {
          const data = await fetchHanziWriterCharData(ch);
          const built = buildHanziMaskedSvg({ strokes: data.strokes, medians: data.medians, idPrefix: `cn-${codePointHex5(ch)}` });
          const animator = new StrokeAnimator(built.strokePaths, { speed: sp, gapMs: gms, easing: es, loop: lp });
          animator.reset();

          const inst = { animator, gridEl: null, svgEl: built.svg };
          const { card, gridEl } = createCard({
            ch,
            svgEl: built.svg,
            animator,
            onPlay: () => {
              animator.play();
            },
            onStop: () => {
              animator.stop();
            },
            onReset: () => {
              animator.reset();
            },
          });
          cards.appendChild(card);
          inst.gridEl = gridEl;
          instances.push(inst);
          ok += 1;
          continue;
        } else {
          const svgText = await fetchKanjiVGSvgText(ch);
          strokeData = parseStrokePathsFromSvg(svgText);
        }

        const built = buildStrokeSvg(strokeData);
        const animator = new StrokeAnimator(built.strokePaths, { speed: sp, gapMs: gms, easing: es, loop: lp });
        animator.reset();

        const inst = { animator, gridEl: null, svgEl: built.svg };
        const { card, gridEl } = createCard({
          ch,
          svgEl: built.svg,
          animator,
          onPlay: () => {
            animator.play();
          },
          onStop: () => {
            animator.stop();
          },
          onReset: () => {
            animator.reset();
          },
        });
        cards.appendChild(card);
        inst.gridEl = gridEl;
        instances.push(inst);
        ok += 1;
      } catch (e) {
        fail += 1;
        const card = document.createElement("div");
        card.className = "card";
        card.innerHTML = `<div class="cardHeader"><div class="charLabel">${escapeHtml(ch)}</div></div>
          <div class="status error">불러오기 실패: ${escapeHtml(e?.message || "오류")}</div>`;
        cards.appendChild(card);
      }
    }

    applyGlobalSettings();

    const msg =
      fail === 0
        ? `완료! ${ok}개 문자를 표시했어요.`
        : `완료! ${ok}개 성공 / ${fail}개 실패 (데이터가 없는 문자일 수 있어요).`;
    setStatus(msg, fail ? "error" : "info");

    // 자동 재생(첫 로드 UX)
    for (const it of instances) it.animator.play();
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    renderText(input.value);
  });

  // 데모 기본값
  input.value = "書き順 あア水 你";
  renderText(input.value);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => {
    switch (c) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#039;";
      default:
        return c;
    }
  });
}

main().catch((e) => {
  console.error(e);
  setStatus("치명적 오류가 발생했습니다. 콘솔을 확인해 주세요.", "error");
});


