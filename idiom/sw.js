/**
 * 成語大冒險 - Service Worker
 * 提供離線遊玩與資源快取
 */

const CACHE_NAME = "idiom-adventure-cache-v83-1798762245";
const ASSETS_TO_CACHE = [
  "index.html",
  "styles.css",
  "app.js",
  "idioms.json",
  "js/state.js",
  "js/cloud-save.js",
  "js/firebase-config.js",
  "js/audio.js",
  "js/confetti.js",
  "js/ui.js",
  "js/mascot.js",
  "js/social-rewards.js",
  "js/checkin.js",
  "js/minigames.js",
  "js/duel.js",
  "js/duel-rounds.js",
  "assets/idioms/play_cow.webp",
  "assets/idioms/pull_seedling.webp",
  "assets/idioms/fox_tiger.webp",
  "assets/idioms/blind_elephant.webp",
  "assets/idioms/cover_ears_steal.webp",
  "assets/idioms/carve_boat.webp",
  "assets/idioms/paint_dragon.webp",
  "assets/idioms/cup_snake.webp",
  "js/minigames/helpers.js",
  "js/minigames/shape_sound.js",
  "js/minigames/meaning_assoc.js",
  "js/minigames/reaction_memory.js",
  "manifest.json",
  "assets/app_icon.png",
  "assets/icons/boss_level_icon.jpg",
  "assets/icons/nav_achievements.svg",
  "assets/icons/mode_duel.webp",
  "assets/icons/duel_arena.webp",
  "assets/icons/ui_celebrate.webp",
  "assets/maps/zone-forest-map.webp",
  "assets/idioms/frog_well.webp",
  "assets/idioms/lost_sheep.webp",
  "assets/idioms/snake_feet.webp",
  "assets/idioms/rabbit_tree.webp"
];

// 安裝時快取靜態資源
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log("[Service Worker] 快取所有靜態資源");
      return cache.addAll(ASSETS_TO_CACHE);
    }).then(() => self.skipWaiting())
  );
});

// 啟動時清除舊快取
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            console.log("[Service Worker] 刪除舊快取:", key);
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// 攔截網路請求：有網路時優先拿新版，離線時才回快取。
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || e.request.headers.has("range")) {
    e.respondWith(fetch(e.request));
    return;
  }

  const requestUrl = new URL(e.request.url);
  const isSameOrigin = requestUrl.origin === self.location.origin;

  e.respondWith(
    fetch(e.request)
      .then((response) => {
        if (isSameOrigin && response.ok && response.status !== 206) {
          const responseClone = response.clone();
          caches.open(CACHE_NAME)
            .then((cache) => cache.put(e.request, responseClone))
            .catch((error) => console.warn("[Service Worker] 無法快取資源", error));
        }
        return response;
      })
      .catch(() => caches.match(e.request))
  );
});
