// Lädt MediaPipe Pose Landmarker (läuft komplett im Browser per WebAssembly/GPU).
// Es werden nur Programmcode und Modell geladen – keine Kamerabilder verlassen das Gerät.
// Nach dem ersten Laden liegen die Dateien im Offline-Cache (sw.js).

export const MP_VERSION = '1.2.3';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODELS = {
  lite: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  full: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
};

const cache = new Map(); // quality → Promise<PoseLandmarker>

export function loadLandmarker(quality = 'lite') {
  if (cache.has(quality)) return cache.get(quality);
  const p = (async () => {
    const vision = await import(/* @vite-ignore */ `${BASE}/vision_bundle.mjs`);
    const fileset = await vision.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    const options = (delegate) => ({
      baseOptions: { modelAssetPath: MODELS[quality] || MODELS.lite, delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    try {
      return await vision.PoseLandmarker.createFromOptions(fileset, options('GPU'));
    } catch (err) {
      console.warn('GPU nicht verfügbar, nutze CPU:', err);
      return await vision.PoseLandmarker.createFromOptions(fileset, options('CPU'));
    }
  })();
  p.catch(() => cache.delete(quality));
  cache.set(quality, p);
  return p;
}
