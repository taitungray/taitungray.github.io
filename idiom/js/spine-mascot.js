/**
 * Official Spine 4.2 WebGL Renderer for all 7 Mascot Evolution Stages.
 * Uses @esotericsoftware/spine-webgl (window.spine) to render weighted mesh
 * deformation, anatomical bone hierarchies, eye blinking, and interactive
 * 'idle' / 'touch' / 'feed' animations at 60fps.
 */

let glContext = null;
let sceneRenderer = null;
let assetManager = null;
let timeKeeper = null;
let rafId = null;

let currentStage = null;
let requestedStage = null;
let activeSkeleton = null;
let activeAnimState = null;

const stageCache = new Map();

// Per-stage calibrated camera (x, y, viewSize) so every mascot's feet/base
// sit dead-center on the 160x30 mint cushion pedestal without overhang or shift.
const STAGE_CAMERA = {
  1: { x: 6, y: 208, viewSize: 468 },
  2: { x: 8, y: 193, viewSize: 476 },
  3: { x: 5, y: 185, viewSize: 496 },
  4: { x: 6, y: 182, viewSize: 476 },
  5: { x: 0, y: 203, viewSize: 472 },
  6: { x: 1, y: 201, viewSize: 472 },
  7: { x: 16, y: 179, viewSize: 484 }
};

// Close-up headshot camera (worldX = cx - 256, worldY = 456 - cy, viewSize = cropSize)
const HEADSHOT_CAMERA = {
  1: { x: 2, y: 286, viewSize: 210 },
  2: { x: 2, y: 284, viewSize: 220 },
  3: { x: -4, y: 316, viewSize: 170 },
  4: { x: 6, y: 304, viewSize: 215 },
  5: { x: 0, y: 262, viewSize: 236 },
  6: { x: 0, y: 264, viewSize: 236 },
  7: { x: -8, y: 288, viewSize: 236 }
};

function ensureWebGLInitialized(canvas) {
  if (glContext && sceneRenderer && assetManager) return true;
  const spine = window.spine;
  if (!spine || !canvas) return false;

  try {
    glContext = new spine.ManagedWebGLRenderingContext(canvas, {
      alpha: true,
      premultipliedAlpha: false,
      antialias: true
    });
    if (!glContext.gl) {
      glContext = null;
      return false;
    }
    sceneRenderer = new spine.SceneRenderer(canvas, glContext, false);
    assetManager = new spine.AssetManager(glContext, "");
    timeKeeper = new spine.TimeKeeper();
    return true;
  } catch (err) {
    console.warn("[SpineMascot] WebGL initialization failed, using image fallback:", err);
    glContext = null;
    sceneRenderer = null;
    assetManager = null;
    return false;
  }
}

function startRenderLoop() {
  if (rafId !== null) return;
  const spine = window.spine;

  const tick = () => {
    rafId = requestAnimationFrame(tick);
    if (!sceneRenderer || !glContext || !activeSkeleton || !activeAnimState) return;
    if (currentStage !== requestedStage) {
      timeKeeper.update();
      return;
    }

    const canvas = sceneRenderer.canvas;
    const avatarCanvas = document.getElementById("user-avatar-spine-canvas");
    const mascotVisible = document.getElementById("pet-display-container")?.offsetParent != null;
    const avatarVisible = avatarCanvas?.closest(".avatar-ring")?.offsetParent != null;

    // Skip GPU work when neither mascot screen nor dashboard avatar is visible
    if (!mascotVisible && !avatarVisible) {
      timeKeeper.update();
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = mascotVisible ? (canvas.clientWidth || 196) : 128;
    const cssH = mascotVisible ? (canvas.clientHeight || 196) : 128;
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    timeKeeper.update();
    const delta = Math.min(timeKeeper.delta, 0.05);

    const gl = glContext.gl;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    activeAnimState.update(delta);
    activeAnimState.apply(activeSkeleton);
    activeSkeleton.update(delta);
    activeSkeleton.updateWorldTransform(spine.Physics.update);

    const camCfg = mascotVisible
      ? (STAGE_CAMERA[currentStage] || { x: 0, y: 196, viewSize: 472 })
      : (HEADSHOT_CAMERA[currentStage] || { x: 0, y: 285, viewSize: 220 });
    const cam = sceneRenderer.camera;
    cam.viewportWidth = canvas.width;
    cam.viewportHeight = canvas.height;
    cam.position.x = camCfg.x;
    cam.position.y = camCfg.y;
    cam.zoom = camCfg.viewSize / Math.min(canvas.width, canvas.height);
    cam.update();

    sceneRenderer.begin();
    sceneRenderer.drawSkeleton(activeSkeleton, false);
    sceneRenderer.end();

    if (avatarVisible && !mascotVisible) {
      const avW = Math.round((avatarCanvas.clientWidth || 52) * dpr);
      const avH = Math.round((avatarCanvas.clientHeight || 52) * dpr);
      if (avatarCanvas.width !== avW || avatarCanvas.height !== avH) {
        avatarCanvas.width = avW;
        avatarCanvas.height = avH;
      }
      const ctx2d = avatarCanvas.getContext("2d");
      if (ctx2d) {
        ctx2d.clearRect(0, 0, avatarCanvas.width, avatarCanvas.height);
        ctx2d.drawImage(canvas, 0, 0, avatarCanvas.width, avatarCanvas.height);
      }
    }

    if (canvas.hidden) setSpineDomVisibility(true);
  };

  rafId = requestAnimationFrame(tick);
}

function buildSkeletonForStage(stageIdx, atlas, rawJson) {
  const spine = window.spine;
  const loader = new spine.AtlasAttachmentLoader(atlas);
  const skeletonJson = new spine.SkeletonJson(loader);
  const skeletonData = skeletonJson.readSkeletonData(rawJson);

  const skeleton = new spine.Skeleton(skeletonData);
  skeleton.setToSetupPose();
  skeleton.updateWorldTransform(spine.Physics.update);

  const stateData = new spine.AnimationStateData(skeletonData);
  stateData.defaultMix = 0.2;
  const animState = new spine.AnimationState(stateData);
  animState.setAnimation(0, "idle", true);

  return { skeleton, animState, skeletonData };
}

function setSpineDomVisibility(active) {
  const canvas = document.getElementById("pet-spine-canvas");
  const imgEl = document.getElementById("pet-display-img");
  const petContainer = document.getElementById("pet-display-container");
  const avatarCanvas = document.getElementById("user-avatar-spine-canvas");
  const avatarImg = document.getElementById("user-avatar-img");
  const avatarRing = avatarCanvas?.closest(".avatar-ring");

  if (canvas) canvas.hidden = !active;
  if (imgEl) imgEl.hidden = active;
  if (avatarCanvas) avatarCanvas.hidden = !active;
  if (avatarImg) avatarImg.hidden = active;

  if (petContainer) {
    if (active) petContainer.dataset.spineActive = "1";
    else delete petContainer.dataset.spineActive;
  }
  if (avatarRing && !avatarRing.dataset.spineAvatarTap) {
    avatarRing.dataset.spineAvatarTap = "1";
    avatarRing.addEventListener("click", () => {
      playSpineMascotReaction("touch");
    });
  }
}

export async function loadSpineMascotStage(stageIdx = 1) {
  const safeStage = Math.max(1, Math.min(7, Number(stageIdx) || 1));
  requestedStage = safeStage;

  const canvas = document.getElementById("pet-spine-canvas");
  if (!canvas || !window.spine) return false;

  if (!ensureWebGLInitialized(canvas)) {
    setSpineDomVisibility(false);
    return false;
  }

  if (currentStage === safeStage && activeSkeleton) {
    startRenderLoop();
    return true;
  }

  setSpineDomVisibility(false);

  if (stageCache.has(safeStage)) {
    const cached = stageCache.get(safeStage);
    activeSkeleton = cached.skeleton;
    activeAnimState = cached.animState;
    activeSkeleton.setToSetupPose();
    activeAnimState.setAnimation(0, "idle", true);
    currentStage = safeStage;
    startRenderLoop();
    return true;
  }

  const basePath = `assets/spine/stage_${safeStage}`;
  const atlasPath = `${basePath}/mascot.atlas`;
  const jsonPath = `${basePath}/mascot.json`;

  try {
    assetManager.loadTextureAtlas(atlasPath);
    assetManager.loadJson(jsonPath);
    await assetManager.loadAll();

    if (requestedStage !== safeStage) return false;

    const atlas = assetManager.require(atlasPath);
    const rawJson = assetManager.require(jsonPath);
    const built = buildSkeletonForStage(safeStage, atlas, rawJson);
    stageCache.set(safeStage, built);

    activeSkeleton = built.skeleton;
    activeAnimState = built.animState;
    currentStage = safeStage;

    startRenderLoop();
    return true;
  } catch (err) {
    console.warn(`[SpineMascot] Failed to load stage ${safeStage}:`, err);
    if (requestedStage === safeStage) setSpineDomVisibility(false);
    return false;
  }
}

export function playSpineMascotReaction(animName = "touch") {
  if (!activeAnimState || !activeSkeleton || currentStage !== requestedStage) return false;
  const anim = activeSkeleton.data.findAnimation(animName);
  if (!anim) return false;

  activeAnimState.setAnimation(0, animName, false);
  activeAnimState.addAnimation(0, "idle", true, 0);
  return true;
}

// Expose debug/inspection hook for automated tests and developer console
window.__spineMascotDebug = {
  getState: () => ({
    currentStage,
    hasWebGL: Boolean(glContext && glContext.gl),
    hasSkeleton: Boolean(activeSkeleton),
    bones: activeSkeleton ? activeSkeleton.bones.map(b => b.data.name) : [],
    currentAnimation: activeAnimState?.getCurrent(0)?.animation?.name || null,
    cachedStages: Array.from(stageCache.keys())
  }),
  loadStage: loadSpineMascotStage,
  playReaction: playSpineMascotReaction
};
