/**
 * 成語大冒險 - SSR / SR Spine 4.2 分層骨骼與眨眼動態卡渲染器
 *
 * 使用官方 @esotericsoftware/spine-webgl (window.spine) 渲染拆層後的：
 *   - 修補後乾淨背景層 (bg slot，含雲層/旗幟等獨立背景網格)
 *   - 獨立前景角色與關鍵道具圖層 (fg_* slots，加權骨骼網格大幅度肢體/道具動作)
 *   - 像素級對位閉眼眼皮組件 (eyelid_* slots，自然眨眼與點擊互動反應)
 * 不疊加任何多餘粒子或流光遮罩；圖鑑縮圖維持靜態，視窗關閉即自動停止渲染迴圈。
 */

const SPINE_CARD_RARITY = {
  // 5 SSR
  wan_bi: "SSR",
  foolish_mountain: "SSR",
  one_cry: "SSR",
  sai_weng: "SSR",
  wo_xin: "SSR",
  // 8 SR
  paint_dragon: "SR",
  iron_needle: "SR",
  scared_bird: "SR",
  qi_ren: "SR",
  plum_thirst: "SR",
  cup_snake: "SR",
  po_fu: "SR",
  he_li: "SR"
};

export function isLivingCardId(idiomId) {
  return Boolean(idiomId && Object.prototype.hasOwnProperty.call(SPINE_CARD_RARITY, idiomId));
}

export function getLivingCardRarity(idiomId) {
  return SPINE_CARD_RARITY[idiomId] || null;
}

let sharedGL = null;
let sharedRenderer = null;
let sharedAssets = null;
let offscreenCanvas = null;

const cardDataCache = new Map();
const loadingPromises = new Map();
const activeInstances = new Set();
let rafHandle = null;
let lastFrameMs = 0;

const RENDER_RES = 640;

function ensureSpineCardEngine() {
  if (sharedGL && sharedRenderer && sharedAssets && offscreenCanvas) return true;
  const spine = window.spine;
  if (!spine) return false;

  try {
    offscreenCanvas = document.createElement("canvas");
    offscreenCanvas.width = RENDER_RES;
    offscreenCanvas.height = RENDER_RES;

    sharedGL = new spine.ManagedWebGLRenderingContext(offscreenCanvas, {
      alpha: true,
      premultipliedAlpha: false,
      antialias: true
    });
    if (!sharedGL.gl) {
      sharedGL = null;
      return false;
    }

    sharedRenderer = new spine.SceneRenderer(offscreenCanvas, sharedGL, false);
    sharedAssets = new spine.AssetManager(sharedGL, "");
    return true;
  } catch (err) {
    console.warn("[SpineCards] WebGL initialization failed, falling back to static card:", err);
    sharedGL = null;
    sharedRenderer = null;
    sharedAssets = null;
    return false;
  }
}

async function loadCardSkeletonData(idiomId) {
  if (cardDataCache.has(idiomId)) {
    return cardDataCache.get(idiomId);
  }
  if (loadingPromises.has(idiomId)) {
    return loadingPromises.get(idiomId);
  }
  if (!ensureSpineCardEngine()) return null;

  const spine = window.spine;
  const basePath = `assets/spine/cards/${idiomId}`;
  const atlasPath = `${basePath}/card.atlas`;
  const jsonPath = `${basePath}/card.json`;

  const promise = (async () => {
    try {
      sharedAssets.loadTextureAtlas(atlasPath);
      sharedAssets.loadJson(jsonPath);
      await sharedAssets.loadAll();

      const atlas = sharedAssets.require(atlasPath);
      const rawJson = sharedAssets.require(jsonPath);
      const loader = new spine.AtlasAttachmentLoader(atlas);
      const skeletonJson = new spine.SkeletonJson(loader);
      const skeletonData = skeletonJson.readSkeletonData(rawJson);
      const stateData = new spine.AnimationStateData(skeletonData);
      stateData.defaultMix = 0.22;

      const entry = { skeletonData, stateData };
      cardDataCache.set(idiomId, entry);
      return entry;
    } catch (err) {
      console.warn(`[SpineCards] Failed to load Spine card '${idiomId}':`, err);
      return null;
    } finally {
      loadingPromises.delete(idiomId);
    }
  })();

  loadingPromises.set(idiomId, promise);
  return promise;
}

function createCardInstance(idiomId, dataEntry, host, canvas, ctx, fitMode) {
  const spine = window.spine;
  const skeleton = new spine.Skeleton(dataEntry.skeletonData);
  skeleton.setToSetupPose();
  skeleton.updateWorldTransform(spine.Physics.update);

  const animState = new spine.AnimationState(dataEntry.stateData);
  animState.setAnimation(0, "idle", true);

  return {
    id: idiomId,
    host,
    canvas,
    ctx,
    fitMode: fitMode || "cover",
    skeleton,
    animState,
    createdAt: performance.now(),
    seenActive: false
  };
}

function renderCardInstance(inst, delta) {
  const spine = window.spine;
  if (!sharedRenderer || !sharedGL || !offscreenCanvas) return;

  const { host, canvas, ctx, skeleton, animState } = inst;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = host.clientWidth || 300;
  const cssH = host.clientHeight || 225;
  if (cssW <= 0 || cssH <= 0) return;

  const targetW = Math.max(64, Math.round(cssW * dpr));
  const targetH = Math.max(64, Math.round(cssH * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  animState.update(delta);
  animState.apply(skeleton);
  skeleton.update(delta);
  skeleton.updateWorldTransform(spine.Physics.update);

  const gl = sharedGL.gl;
  gl.viewport(0, 0, RENDER_RES, RENDER_RES);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);

  const cam = sharedRenderer.camera;
  cam.viewportWidth = RENDER_RES;
  cam.viewportHeight = RENDER_RES;
  cam.position.x = 0;
  cam.position.y = 0;
  cam.zoom = 512 / RENDER_RES;
  cam.update();

  sharedRenderer.begin();
  sharedRenderer.drawSkeleton(skeleton, false);
  sharedRenderer.end();

  ctx.clearRect(0, 0, targetW, targetH);
  const scale = inst.fitMode === "contain"
    ? Math.min(targetW / RENDER_RES, targetH / RENDER_RES)
    : Math.max(targetW / RENDER_RES, targetH / RENDER_RES);
  const drawW = RENDER_RES * scale;
  const drawH = RENDER_RES * scale;
  const dx = (targetW - drawW) * 0.5;
  const dy = (targetH - drawH) * 0.5;

  ctx.drawImage(offscreenCanvas, dx, dy, drawW, drawH);
}

function startSpineCardLoop() {
  if (rafHandle !== null) return;
  lastFrameMs = performance.now();

  const step = (now) => {
    const delta = Math.min(0.05, Math.max(0.001, (now - lastFrameMs) * 0.001));
    lastFrameMs = now;

    for (const inst of Array.from(activeInstances)) {
      if (!inst.canvas.isConnected) {
        activeInstances.delete(inst);
        continue;
      }

      const modal = inst.host.closest(".modal-overlay");
      if (modal) {
        if (modal.classList.contains("active")) {
          inst.seenActive = true;
        } else {
          if (inst.seenActive || now - inst.createdAt > 700) {
            activeInstances.delete(inst);
          }
          continue;
        }
      }

      const screen = inst.host.closest(".screen");
      if (screen) {
        if (screen.classList.contains("active")) {
          inst.seenActive = true;
        } else {
          if (inst.seenActive || now - inst.createdAt > 700) {
            activeInstances.delete(inst);
          }
          continue;
        }
      }

      if (inst.host.offsetParent === null) {
        continue;
      }

      renderCardInstance(inst, delta);
    }

    if (activeInstances.size > 0) {
      rafHandle = requestAnimationFrame(step);
    } else {
      rafHandle = null;
    }
  };

  rafHandle = requestAnimationFrame(step);
}

/**
 * Mounts the multi-layer Spine 4.2 character/prop animation for the 13 SSR & SR cards.
 * R and N cards remain clean static illustrations with zero added VFX overlays.
 */
export async function enhanceIdiomCardVisual(host, idiomItem, options = {}) {
  if (!host || !idiomItem || !isLivingCardId(idiomItem.id)) return;
  if (!window.spine) return;

  const rarity = SPINE_CARD_RARITY[idiomItem.id];
  host.classList.add("living-card-host", `rarity-${rarity}`);

  // Remove any stale canvas bound to this host before mounting
  for (const prev of Array.from(activeInstances)) {
    if (prev.host === host) activeInstances.delete(prev);
  }

  let canvas = host.querySelector(".living-card-canvas");
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.className = "living-card-canvas";
    canvas.setAttribute("aria-hidden", "true");
    host.insertBefore(canvas, host.firstChild);
  }

  if (options.showBadge !== false && !host.querySelector(".living-card-pill")) {
    const pill = document.createElement("span");
    pill.className = `living-card-pill pill-${rarity}`;
    pill.innerText = "動態卡";
    host.appendChild(pill);
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const dataEntry = await loadCardSkeletonData(idiomItem.id);
  if (!dataEntry || !host.isConnected) return;

  const inst = createCardInstance(
    idiomItem.id,
    dataEntry,
    host,
    canvas,
    ctx,
    options.fitMode || "cover"
  );

  // Tapping the card plays its Spine 'touch' story burst reaction (without blocking unflipped gacha card click)
  if (!canvas.dataset.spineTapBound) {
    canvas.dataset.spineTapBound = "1";
    canvas.addEventListener("click", (e) => {
      const flashCard = host.closest(".flash-card-3d");
      if (flashCard && !flashCard.classList.contains("flipped")) {
        return; // Allow unflipped gacha card click to flip the card first
      }
      for (const active of activeInstances) {
        if (active.canvas === canvas && active.skeleton.data.findAnimation("touch")) {
          e.stopPropagation();
          active.animState.setAnimation(0, "touch", false);
          active.animState.addAnimation(0, "idle", true, 0);
          break;
        }
      }
    });
  }

  host.classList.add("is-living-active");
  activeInstances.add(inst);
  renderCardInstance(inst, 0.016);
  startSpineCardLoop();
}

window.__livingCardsDebug = {
  getActiveCount: () => activeInstances.size,
  getActiveIds: () => Array.from(activeInstances).map((i) => i.id),
  getActiveBones: () => {
    const first = Array.from(activeInstances)[0];
    return first ? first.skeleton.bones.map((b) => b.data.name) : [];
  },
  getActiveSlots: () => {
    const first = Array.from(activeInstances)[0];
    return first ? first.skeleton.slots.map((s) => s.data.name) : [];
  },
  presets: Object.keys(SPINE_CARD_RARITY)
};
