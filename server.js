// backend/server.js (EPHEMERAL)
// Stores in OS temp, deletes uploads immediately, auto-deletes exports, no-cache media.

import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "path";
import fs from "fs";
import os from "os";
import { fileURLToPath } from "url";
import multer from "multer";
import crypto from "crypto";
import { spawn, spawnSync } from "child_process";
import cookieParser from "cookie-parser";
import Stripe from "stripe";

/* ---------------- paths / dirs ---------------- */
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const USE_OS_TMPDIR = String(process.env.USE_OS_TMPDIR || process.env.USE_TMPDIR || "true").toLowerCase() === "true";
// Base folder for ephemeral work
const BASE_DIR = USE_OS_TMPDIR ? path.join(os.tmpdir(), "fluxframe-remix") : path.join(__dirname);
const STORAGE_DIR = path.join(BASE_DIR, "storage");
const INPUT_DIR = path.join(STORAGE_DIR, "input");
const OUTPUT_DIR = path.join(STORAGE_DIR, "output");
fs.mkdirSync(INPUT_DIR, { recursive: true });
fs.mkdirSync(OUTPUT_DIR, { recursive: true });

/* ---------------- env ---------------- */
const PORT = Number(process.env.PORT || 8081);
const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/+$/, "");
const APP_BASE_URL = (process.env.APP_BASE_URL || FRONTEND_URL).replace(/\/+$/, "");
const FFMPEG_PATH = process.env.FFMPEG_PATH || "ffmpeg";

const DEV_FORCE_WATERMARK = String(process.env.DEV_FORCE_WATERMARK || "false").toLowerCase() === "true";
const WM_DEBUG_BAR        = String(process.env.WM_DEBUG_BAR || "false").toLowerCase() === "true";
const DEBUG_FFMPEG        = String(process.env.DEBUG_FFMPEG || "false").toLowerCase() === "true";
const DOWNLOAD_PRO_ONLY   = String(process.env.DOWNLOAD_PRO_ONLY || "false").toLowerCase() === "true";
const WM_PNG_PATH         = process.env.WM_PNG_PATH || "";
const COOKIE_SECRET       = process.env.COOKIE_SECRET || "dev-secret-change-me";

// Ephemeral behavior
const EPHEMERAL_TTL_SECONDS = Number(process.env.EPHEMERAL_TTL_SECONDS || 600); // 10 min default
const DELETE_AFTER_DOWNLOAD = String(process.env.DELETE_AFTER_DOWNLOAD || "true").toLowerCase() === "true";

// Stripe (optional)
const STRIPE_SECRET   = process.env.STRIPE_SECRET || "";
const STRIPE_PRICE_ID = process.env.STRIPE_PRICE_ID || "";
const stripe = STRIPE_SECRET ? new Stripe(STRIPE_SECRET) : null;

/* ---------------- styles (FREE + PRO) ---------------- */
const STYLE_CATALOG = [
  // FREE
  { key: "anime",      label: "Anime",            proOnly: false, color: { from: "#a78bfa", to: "#6366f1" } },
  { key: "cartoon",    label: "Cartoon",          proOnly: false, color: { from: "#f59e0b", to: "#ef4444" } },
  { key: "cin_lite",   label: "Cinematic (Lite)", proOnly: false, color: { from: "#64748b", to: "#334155" } },
  { key: "cool",       label: "Cool Tone",        proOnly: false, color: { from: "#06b6d4", to: "#3b82f6" } },
  { key: "warm",       label: "Warm Film",        proOnly: false, color: { from: "#f97316", to: "#f43f5e" } },
  { key: "noir",       label: "Noir",             proOnly: false, color: { from: "#9ca3af", to: "#4b5563" } },
  { key: "vhs",        label: "VHS",              proOnly: false, color: { from: "#f43f5e", to: "#f59e0b" } },
  { key: "pop",        label: "Pop Color",        proOnly: false, color: { from: "#67e8f9", to: "#0ea5e9" } },
  // PRO
  { key: "anime_plus", label: "Anime+",           proOnly: true,  color: { from: "#8b5cf6", to: "#22d3ee" } },
  { key: "scifi_hud",  label: "Sci-Fi HUD",       proOnly: true,  color: { from: "#00e5ff", to: "#0061ff" } },
  { key: "neonwave",   label: "Neonwave",         proOnly: true,  color: { from: "#ff00cc", to: "#3333ff" } },
  { key: "cin_pro",    label: "Cinematic Pro",    proOnly: true,  color: { from: "#b08d57", to: "#6b4f2a" } },
  { key: "vintage",    label: "Vintage Film",     proOnly: true,  color: { from: "#d97706", to: "#b45309" } },
  { key: "comic",      label: "Comic Halftone",   proOnly: true,  color: { from: "#f43f5e", to: "#22c55e" } },
  { key: "cyberpunk",  label: "Cyberpunk",        proOnly: true,  color: { from: "#ff00aa", to: "#00e5ff" } },
  { key: "watercolor", label: "Watercolor",       proOnly: true,  color: { from: "#93c5fd", to: "#a7f3d0" } },
  { key: "glitch",     label: "Glitch",           proOnly: true,  color: { from: "#0ea5e9", to: "#6366f1" } },
  { key: "sports",     label: "Sports Hype",      proOnly: true,  color: { from: "#10b981", to: "#22c55e" } },
  { key: "wedding",    label: "Wedding Glow",     proOnly: true,  color: { from: "#f5d0fe", to: "#fde68a" } },
  { key: "kids",       label: "Kids Cartoon",     proOnly: true,  color: { from: "#f9a8d4", to: "#a7f3d0" } },
  { key: "stream",     label: "Stream Overlay",   proOnly: true,  color: { from: "#3b82f6", to: "#0ea5e9" } },
  { key: "nightcity",  label: "Night City",       proOnly: true,  color: { from: "#0ea5e9", to: "#7c3aed" } },
  { key: "desert",     label: "Desert Gold",      proOnly: true,  color: { from: "#f59e0b", to: "#eab308" } },
  { key: "arctic",     label: "Arctic Blue",      proOnly: true,  color: { from: "#67e8f9", to: "#60a5fa" } },
];
const STYLE_KEYS = new Set(STYLE_CATALOG.map((s) => s.key));

/* ---------------- app + CORS ---------------- */
const app = express();
app.set("trust proxy", 1);

const allowlist = new Set(
  [FRONTEND_URL, APP_BASE_URL, "http://localhost:3000", "http://localhost:3001", "https://app.fluxframe.org"]
  .filter(Boolean).map((u) => u.replace(/\/+$/, ""))
);

function originAllowed(origin) {
  if (!origin) return true;
  const clean = origin.replace(/\/+$/, "");
  if (allowlist.has(clean)) return true;
  try {
    const rootHost = new URL(APP_BASE_URL).hostname;
    const apex = rootHost.split(".").slice(-2).join(".");
    const oHost = new URL(origin).hostname;
    if (oHost === rootHost || oHost.endsWith(`.${apex}`)) return true;
  } catch {}
  return false;
}

app.use(
  cors({
    origin(origin, cb) {
      if (originAllowed(origin)) return cb(null, true);
      console.warn("[CORS] blocked origin:", origin);
      cb(new Error("CORS: origin not allowed: " + origin));
    },
    credentials: true,
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 86400,
  })
);
app.options("*", (req, res) => {
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.status(204).end();
});

app.use(express.json({ limit: "10mb" }));
app.use(cookieParser(COOKIE_SECRET));

/* ---------------- no-cache media (still needed for <video>) ---------------- */
app.use(
  "/media",
  express.static(OUTPUT_DIR, {
    fallthrough: false,
    setHeaders(res) {
      // Do NOT let browsers/Cloudflare cache exports
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
    },
  })
);

/* ---------------- health & styles & me ---------------- */
app.get("/", (req, res) => res.json({ ok: true, service: "remix-backend" }));
app.get("/healthz", (req, res) => res.json({ ok: true }));
app.get("/api/styles", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ ok: true, styles: STYLE_CATALOG });
});
app.get("/api/me", (req, res) => {
  const pro = req.signedCookies?.pro === "1";
  res.json({ ok: true, pro });
});

/* ---------------- upload (multer) ---------------- */
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, INPUT_DIR),
  filename: (req, file, cb) => {
    const safe = `${Date.now()}-${(file.originalname || "upload").replace(/[^\w.\-]+/g, "_").slice(0, 120)}`;
    cb(null, safe);
  },
});
const ALLOWED_EXT = /\.(mp4|mov|mkv|webm|3gp|3g2)$/i;
const ALLOWED_MIME = new Set([
  "video/mp4", "video/quicktime", "video/x-matroska", "video/webm",
  "video/3gpp", "video/3gpp2", "application/octet-stream",
]);
const upload = multer({
  storage,
  limits: { fileSize: 200 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME.has(file.mimetype) || ALLOWED_EXT.test(file.originalname)) return cb(null, true);
    cb(new multer.MulterError("LIMIT_UNEXPECTED_FILE", "video"));
  },
});
const ACCEPT_FIELDS = [
  { name: "video",  maxCount: 1 },
  { name: "file",   maxCount: 1 },
  { name: "clip",   maxCount: 1 },
  { name: "media",  maxCount: 1 },
  { name: "upload", maxCount: 1 },
];
const uploadMulti = upload.fields(ACCEPT_FIELDS);

/* ---------------- jobs & helpers ---------------- */
const jobs = new Map();      // id -> job state
const fileIndex = new Map(); // filename -> { pro: boolean }
const deletionTimers = new Map(); // filePath -> timeoutId
const newJobId = () => crypto.randomUUID();
const toPosix = (p) => p.replace(/\\/g, "/");

function scheduleDelete(filePath, seconds) {
  try { if (deletionTimers.has(filePath)) clearTimeout(deletionTimers.get(filePath)); } catch {}
  const t = setTimeout(() => {
    fs.unlink(filePath, () => {});
    deletionTimers.delete(filePath);
  }, Math.max(1, Number(seconds)) * 1000);
  deletionTimers.set(filePath, t);
}

function escapeDrawtextText(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}
function escapePathForFFmpeg(p) {
  return String(p).replace(/\\/g, "/").replace(/:/g, "\\:");
}
function styleToFilters(styleKey) {
  switch (styleKey) {
    // FREE
    case "anime":      return "bilateral=sigmaS=4:sigmaR=0.09:planes=7,eq=saturation=1.6:contrast=1.45,unsharp=lx=5:ly=5:la=0.98";
    case "cartoon":    return "gradfun=20:30,unsharp=lx=3:ly=3:la=0.7,eq=saturation=1.3:contrast=1.2";
    case "cin_lite":   return "eq=gamma=0.98:contrast=1.08:saturation=1.05,unsharp=lx=3:ly=3:la=0.6";
    case "cool":       return "colorbalance=bs=0.12:rs=-0.08,eq=contrast=1.12:saturation=1.05:gamma=0.98,unsharp=lx=5:ly=5:la=0.6";
    case "warm":       return "eq=saturation=1.15:gamma=1.02,unsharp=lx=3:ly=3:la=0.4";
    case "noir":       return "hue=s=0,eq=contrast=1.25:gamma=0.95";
    case "vhs":        return "eq=saturation=1.2,noise=alls=12:allf=t+u,unsharp=lx=4:ly=4:la=0.4";
    case "pop":        return "eq=contrast=1.2:saturation=1.35";
    // PRO
    case "anime_plus": return "bilateral=sigmaS=5:sigmaR=0.1:planes=7,eq=saturation=1.7:contrast=1.5,unsharp=lx=5:ly=5:la=1.0";
    case "scifi_hud":  return "eq=contrast=1.18:saturation=1.1,unsharp=lx=4:ly=4:la=0.7";
    case "neonwave":   return "eq=contrast=1.25:saturation=1.5,unsharp=lx=5:ly=5:la=0.8";
    case "cin_pro":    return "eq=contrast=1.1:saturation=1.08,gblur=sigma=0.2";
    case "vintage":    return "colorbalance=rs=0.06:gs=-0.02:bs=-0.06,eq=gamma=1.02:saturation=0.92";
    case "comic":      return "eq=contrast=1.25:saturation=1.25,unsharp=lx=3:ly=3:la=0.6";
    case "cyberpunk":  return "hue=h=-20:s=1.25,eq=contrast=1.15,unsharp=lx=4:ly=4:la=0.7";
    case "watercolor": return "gblur=sigma=0.8,eq=saturation=1.15:gamma=1.02";
    case "glitch":     return "noise=alls=18:allf=t+u,eq=contrast=1.08:saturation=1.05";
    case "sports":     return "eq=contrast=1.25:saturation=1.2,unsharp=lx=5:ly=5:la=0.8";
    case "wedding":    return "eq=saturation=1.1:gamma=0.98,gblur=sigma=0.2";
    case "kids":       return "eq=saturation=1.35:contrast=1.05";
    case "stream":     return "eq=contrast=1.15:saturation=1.05";
    case "nightcity":  return "colorbalance=bs=0.15:rs=-0.05,eq=saturation=1.1:contrast=1.1";
    case "desert":     return "colorbalance=rs=0.12:bs=-0.08,eq=saturation=1.08:contrast=1.06";
    case "arctic":     return "colorbalance=bs=0.18:rs=-0.1,eq=saturation=0.95:contrast=1.08";
    default:           return "eq=contrast=1.1:saturation=1.1";
  }
}

/* ---------------- capability check ---------------- */
let CAPS = { drawtext: false, engine: "none" };
function detectDrawtext() {
  try {
    const out = spawnSync(FFMPEG_PATH, ["-hide_banner", "-filters"], { encoding: "utf8" });
    CAPS.drawtext = out.status === 0 && /drawtext/.test(out.stdout || "");
  } catch {}
  CAPS.engine = CAPS.drawtext ? "drawtext" : (WM_PNG_PATH ? "overlay" : "none");
  console.log(`[CAPS] drawtext=${CAPS.drawtext} engine=${CAPS.engine}${WM_PNG_PATH ? " (png fallback enabled)" : ""}`);
}

/* ---------------- ffmpeg ---------------- */
async function processWithFfmpeg({ inputPath, styleKey, watermark = false }) {
  const inPosix = toPosix(inputPath);
  const outName = `${crypto.randomUUID()}.mp4`;
  const outPath = path.join(OUTPUT_DIR, outName);
  const outPosix = toPosix(outPath);

  const core = styleToFilters(styleKey);

  const isWin = process.platform === "win32";
  const defaultFont = isWin ? "C:/Windows/Fonts/segoeui.ttf" : "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";
  const fontFileEsc = escapePathForFFmpeg(process.env.WM_FONT_PATH || defaultFont);

  const wmText = "Reality Remix";
  const wmEnabled = DEV_FORCE_WATERMARK || watermark;

  const debugBar = WM_DEBUG_BAR ? "drawbox=x=0:y=h*0.55:w=w:h=72:color=black@0.45:t=fill," : "";

  function buildRibbon() {
    const speed = 140;
    const yPos = "h*0.58";
    const phrase = Array.from({ length: 40 }, () => `${wmText}   •   `).join("");
    const safePhrase = escapeDrawtextText(phrase);
    return (
      `drawtext=fontfile='${fontFileEsc}':text='${safePhrase}'` +
      `:fontcolor=white@0.18:fontsize='min(60\\,h*0.12)'` +
      `:borderw=2:bordercolor=0x00000044:shadowcolor=0x00000066:shadowx=2:shadowy=2` +
      `:x='-mod(t*${speed}, text_w)':y='${yPos}'`
    );
  }
  const wmFilter = buildRibbon();

  let args = ["-y", "-i", inPosix];

  if (!wmEnabled) {
    const vf = `${core},scale=min(1280\\,iw):-2,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p`;
    args.push("-vf", vf);
  } else if (CAPS.drawtext) {
    const vf =
      `${core},` +
      `scale=min(1280\\,iw):-2,` +
      `scale=trunc(iw/2)*2:trunc(ih/2)*2,` +
      `${debugBar}${wmFilter},` +
      `format=yuv420p`;
    args.push("-vf", vf);
  } else if (WM_PNG_PATH && fs.existsSync(WM_PNG_PATH)) {
    args = [
      "-y", "-i", inPosix, "-i", WM_PNG_PATH,
      "-filter_complex",
      `[0:v]${core},scale=min(1280\\,iw):-2,scale=trunc(iw/2)*2:trunc(ih/2)*2[base];` +
      `[1:v]format=rgba,scale=min(1280\\,iw):-1[wm];` +
      `[base][wm]overlay=x=(W-w)/2:y=H*0.58-h/2:format=auto,format=yuv420p`,
    ];
  } else {
    console.warn("[WARN] No drawtext in FFmpeg and WM_PNG_PATH not set. Watermark skipped.");
    const vf = `${core},scale=min(1280\\,iw):-2,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p`;
    args.push("-vf", vf);
  }

  args.push(
    "-c:v","libx264","-preset","veryfast","-crf","22",
    "-c:a","aac","-b:a","128k",
    "-movflags","+faststart",
    outPosix
  );

  if (DEBUG_FFMPEG) console.log("[FFmpeg]", FFMPEG_PATH, args.join(" "));

  await new Promise((resolve, reject) => {
    const child = spawn(FFMPEG_PATH, args, { windowsHide: true });
    let err = "";
    child.stderr.on("data", (d) => (err += d.toString()));
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}. ${err}`))));
  });

  const wmEngineUsed = !wmEnabled ? "none" : CAPS.drawtext ? "drawtext" : (WM_PNG_PATH && fs.existsSync(WM_PNG_PATH) ? "overlay" : "none");
  return { fileName: outName, url: `/media/${outName}`, path: outPath, wmEngineUsed };
}

/* ---------------- /api/remix ---------------- */
app.post("/api/remix", (req, res) => {
  uploadMulti(req, res, async (err) => {
    if (err) {
      console.error("[Upload error]", err);
      return res.status(400).json({ ok: false, error: err.message || String(err) });
    }

    const f =
      req.files?.video?.[0] ||
      req.files?.file?.[0] ||
      req.files?.clip?.[0] ||
      req.files?.media?.[0] ||
      req.files?.upload?.[0];

    if (!f) {
      return res.status(400).json({
        ok: false,
        error: `No file uploaded. Expected one of: ${ACCEPT_FIELDS.map((x) => x.name).join(", ")}`,
      });
    }

    try {
      let style = String(req.body?.style || "anime");
      if (!STYLE_KEYS.has(style)) style = "anime";

      const proFlag = req.signedCookies?.pro === "1";
      const forced  = ["1", "true", "yes"].includes(String(req.body?.pro || "").toLowerCase());
      const watermark = DEV_FORCE_WATERMARK || !(proFlag || forced);

      const jobId = newJobId();
      const expiresAt = Date.now() + EPHEMERAL_TTL_SECONDS * 1000;

      jobs.set(jobId, {
        id: jobId,
        status: "queued",
        style,
        input: f.path,
        error: null,
        mediaUrl: null,
        mediaPath: null,
        pro: proFlag || forced,
        watermarkApplied: watermark,
        wmStyle: "ribbon",
        wmEngine: "tbd",
        expiresAt,
      });

      (async () => {
        try {
          jobs.set(jobId, { ...jobs.get(jobId), status: "processing" });
          const result = await processWithFfmpeg({ inputPath: f.path, styleKey: style, watermark });
          // delete the upload ASAP
          fs.unlink(jobs.get(jobId)?.input || f.path, () => {});

          jobs.set(jobId, {
            ...jobs.get(jobId),
            status: "completed",
            mediaUrl: result.url,
            mediaPath: result.path,
            wmEngine: result.wmEngineUsed,
          });

          // schedule auto-delete of the output
          scheduleDelete(result.path, EPHEMERAL_TTL_SECONDS);
          const fname = (result.url || "").split("/").pop();
          if (fname) fileIndex.set(fname, { pro: proFlag || forced });
        } catch (e) {
          console.error("[Remix error]", e);
          // delete upload if something failed
          fs.unlink(f.path, () => {});
          jobs.set(jobId, { ...jobs.get(jobId), status: "failed", error: String(e) });
        }
      })();

      res.json({ ok: true, jobId, expiresAt });
    } catch (e) {
      console.error("[/api/remix]", e);
      // ensure upload is removed on unexpected errors
      fs.unlink(f.path, () => {});
      res.status(500).json({ ok: false, error: String(e) });
    }
  });
});

/* ---------------- /api/status/:id ---------------- */
app.get("/api/status/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ ok: false, error: "Job not found" });
  res.json({
    ok: true,
    jobId: job.id,
    status: job.status,
    style: job.style,
    mediaUrl: job.mediaUrl,
    error: job.error,
    pro: !!job.pro,
    watermarkApplied: !!job.watermarkApplied,
    wmStyle: job.wmStyle || "ribbon",
    wmEngine: job.wmEngine || "none",
    caps: CAPS,
    expiresAt: job.expiresAt || null,
  });
});

/* ---------------- downloads (optional PRO-only) ---------------- */
app.get("/api/download/:file", (req, res) => {
  try {
    const name = String(req.params.file || "");
    if (!/^[0-9a-fA-F-]{36}\.mp4$/.test(name)) {
      return res.status(400).json({ ok: false, error: "Bad filename" });
    }
    const abs = path.resolve(OUTPUT_DIR, name);
    if (!abs.startsWith(path.resolve(OUTPUT_DIR))) {
      return res.status(400).json({ ok: false, error: "Invalid path" });
    }
    if (!fs.existsSync(abs)) {
      return res.status(404).json({ ok: false, error: "File not found" });
    }
    if (DOWNLOAD_PRO_ONLY && req.signedCookies?.pro !== "1") {
      return res.status(403).json({ ok: false, error: "Download is PRO-only" });
    }

    res.setHeader("Cache-Control", "no-store");
    const suggested = `Reality-Remix-${name}`;
    res.download(abs, suggested, (err) => {
      // If download callback fires with error, still consider deletion based on TTL timers.
      if (!err && DELETE_AFTER_DOWNLOAD) {
        fs.unlink(abs, () => {});
        // also clear any pending timer
        if (deletionTimers.has(abs)) {
          clearTimeout(deletionTimers.get(abs));
          deletionTimers.delete(abs);
        }
      }
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e?.message || "Server error" });
  }
});

/* ---------------- debug helpers ---------------- */
app.get("/api/ping", (req, res) => res.json({ ok: true, pong: Date.now() }));
app.get("/api/debug", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    ok: true,
    env: {
      PORT, FRONTEND_URL, APP_BASE_URL, FFMPEG_PATH,
      EPHEMERAL_TTL_SECONDS, DELETE_AFTER_DOWNLOAD, USE_OS_TMPDIR,
    },
    stylesCount: STYLE_CATALOG.length,
    caps: CAPS,
    baseDirs: { BASE_DIR, STORAGE_DIR, INPUT_DIR, OUTPUT_DIR },
  });
});

/* ---------------- JSON 404 for /api/* ---------------- */
app.use("/api", (req, res) => res.status(404).json({ ok: false, error: "Not found" }));

/* ---------------- last error handler ---------------- */
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  res.status(500).json({ ok: false, error: err?.message || "Server error" });
});

/* ---------------- startup: ffmpeg + sweep old temp files ---------------- */
function checkFfmpeg() {
  try {
    const out = spawnSync(FFMPEG_PATH, ["-version"], { encoding: "utf8" });
    if (out.status !== 0) {
      console.warn("[WARN] FFmpeg not responding. PATH:", FFMPEG_PATH, "code:", out.status);
    } else {
      console.log("[OK] FFmpeg:", (out.stdout || "").split("\n")[0]);
    }
  } catch (e) {
    console.warn("[WARN] FFmpeg check failed:", e?.message);
  }
}
function detectAndLog() { detectDrawtext(); }
function sweepOld() {
  try {
    for (const dir of [INPUT_DIR, OUTPUT_DIR]) {
      for (const n of fs.readdirSync(dir)) {
        const p = path.join(dir, n);
        const st = fs.statSync(p);
        const age = (Date.now() - st.mtimeMs) / 1000;
        if (age > EPHEMERAL_TTL_SECONDS) fs.unlink(p, () => {});
      }
    }
  } catch {}
}

app.listen(PORT, () => {
  console.log(`Backend listening on http://localhost:${PORT}`);
  console.log(`Frontend allowed: ${FRONTEND_URL}`);
  console.log(`FFmpeg path: ${FFMPEG_PATH}`);
  console.log(`Ephemeral: TTL=${EPHEMERAL_TTL_SECONDS}s, deleteAfterDownload=${DELETE_AFTER_DOWNLOAD}, tmpdir=${USE_OS_TMPDIR}`);
  checkFfmpeg();
  detectAndLog();
  sweepOld();
  setInterval(sweepOld, 15 * 60 * 1000); // safety every 15 min
});
