// Face mesh detection with MediaPipe Face Landmarker (468 points).
// Exposes the detection as feature groups already resolved in image pixels:
// face outline, eyes, brows, lips and nose. Also live detection
// (video) for the camera guide.

const VISION_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// --- indices of MediaPipe's face mesh topology (stable) ---
// Face oval, in order to form a closed polygon.
export const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379,
  378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127,
  162, 21, 54, 103, 67, 109,
];
// Eyelid outlines (eye on the right and left side of the image).
export const EYE_R = [33, 160, 158, 133, 153, 144]; // eye on the right of the image
export const EYE_L = [362, 385, 387, 263, 373, 380]; // eye on the left of the image
// Brows
export const BROW_R = [70, 63, 105, 66, 107];
export const BROW_L = [336, 296, 334, 293, 300];
// Lips (outer outline)
export const LIPS_OUT = [
  61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0,
  37, 39, 40, 185,
];
// Nose: bridge (top) and base/wings
export const NOSE_BRIDGE = [168, 6, 197, 195, 5, 4];
export const NOSE_BASE = [98, 97, 2, 326, 327];
// Useful single points
export const PT = { noseTip: 4, chin: 152, foreheadTop: 10, betweenEyes: 168 };

const HAIR_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/latest/hair_segmenter.tflite';
let hairPromise = null;
let lmImagePromise = null;
let lmVideoPromise = null;

async function loadModule() {
  const mod = await import(`${VISION_URL}/vision_bundle.mjs`);
  const fileset = await mod.FilesetResolver.forVisionTasks(`${VISION_URL}/wasm`);
  return { mod, fileset };
}

function getImageLandmarker() {
  if (!lmImagePromise) {
    lmImagePromise = (async () => {
      const { mod, fileset } = await loadModule();
      return mod.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL },
        runningMode: 'IMAGE',
        numFaces: 1,
      });
    })();
    lmImagePromise.catch(() => (lmImagePromise = null));
  }
  return lmImagePromise;
}

function getVideoLandmarker() {
  if (!lmVideoPromise) {
    lmVideoPromise = (async () => {
      const { mod, fileset } = await loadModule();
      return mod.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL },
        runningMode: 'VIDEO',
        numFaces: 1,
      });
    })();
    lmVideoPromise.catch(() => (lmVideoPromise = null));
  }
  return lmVideoPromise;
}

const centroid = (pts) => {
  let x = 0, y = 0;
  for (const p of pts) { x += p.x; y += p.y; }
  return { x: x / pts.length, y: y / pts.length };
};

/** Converts normalized landmarks (0..1) to pixels and builds the feature groups. */
function toFeatures(norm, w, h) {
  const P = norm.map((p) => ({ x: p.x * w, y: p.y * h }));
  const pick = (idx) => idx.map((i) => ({ ...P[i] }));
  const faceOval = pick(FACE_OVAL);
  const eyeRpts = pick(EYE_R), eyeLpts = pick(EYE_L);
  return {
    all: P,                       // all 468 points in px (in case they are needed)
    faceOval,                     // face outline polygon
    eyeR: eyeRpts, eyeL: eyeLpts, // eyelid outlines
    eyeRc: centroid(eyeRpts), eyeLc: centroid(eyeLpts), // eye centers
    browR: pick(BROW_R), browL: pick(BROW_L),
    lips: pick(LIPS_OUT),
    noseBridge: pick(NOSE_BRIDGE), noseBase: pick(NOSE_BASE),
    noseTip: { ...P[PT.noseTip] },
    chin: { ...P[PT.chin] },
    foreheadTop: { ...P[PT.foreheadTop] },
    betweenEyes: { ...P[PT.betweenEyes] },
  };
}

/** Detects the face mesh in a canvas/image. Returns features or null. */
export async function detectImage(canvas) {
  const lm = await getImageLandmarker();
  const res = lm.detect(canvas);
  if (!res.faceLandmarks || !res.faceLandmarks.length) return null;
  return toFeatures(res.faceLandmarks[0], canvas.width, canvas.height);
}

/** Live detection on a <video> (for the camera guide). ts: performance.now(). */
export async function detectVideo(video, ts) {
  const lm = await getVideoLandmarker();
  const res = lm.detectForVideo(video, ts);
  if (!res.faceLandmarks || !res.faceLandmarks.length) return null;
  return toFeatures(res.faceLandmarks[0], video.videoWidth, video.videoHeight);
}

function getHairSegmenter() {
  if (!hairPromise) {
    hairPromise = (async () => {
      const { mod, fileset } = await loadModule();
      return mod.ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: HAIR_MODEL_URL },
        runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false,
      });
    })();
    hairPromise.catch(() => (hairPromise = null));
  }
  return hairPromise;
}

/**
 * Segments the HAIR of a photo (MediaPipe's hair_segmenter model, ~0.8 MB).
 * Returns a canvas the size of the photo whose alpha is the hair confidence (soft edge),
 * or null if there is no hair / the model could not be loaded (the face works fine without hair).
 */
export async function segmentHair(canvas) {
  const seg = await getHairSegmenter();
  const res = seg.segment(canvas);
  try {
    const masks = res.confidenceMasks;
    const m = masks[masks.length - 1]; // last class = hair
    const f = m.getAsFloat32Array(), w = m.width, h = m.height;
    const out = document.createElement('canvas'); out.width = w; out.height = h;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    const img = ctx.createImageData(w, h);
    let any = 0;
    for (let i = 0; i < f.length; i++) {
      const a = Math.max(0, Math.min(1, (f[i] - 0.3) / 0.4)); // slightly hardens the edge
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = Math.round(a * 255);
      if (a > 0.5) any++;
    }
    ctx.putImageData(img, 0, 0);
    return any > w * h * 0.004 ? out : null;
  } finally { res.confidenceMasks?.forEach((m) => m.close?.()); }
}

/** Preloads the models (so the first photo does not wait as long). */
export function warmup() { getImageLandmarker().catch(() => {}); getHairSegmenter().catch(() => {}); }
