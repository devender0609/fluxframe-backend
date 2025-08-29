// backend/processor.js
import { spawn } from "child_process";
import path from "path";
import fs from "fs";

const FFMPEG_PATH = process.env.FFMPEG_PATH || "ffmpeg";

function clamp(n, lo, hi){ return Math.max(lo, Math.min(hi, n)); }

function buildFilters({ style, intensity, tier }) {
  const m = 0.5 + (clamp(intensity,1,100) / 100) * 1.5; // 0.5..2.0
  const parts = [];

  switch (style) {
    case "anime": {
      parts.push(
        `bilateral=sigmaS=${clamp(3*m,1,15)}:sigmaR=${clamp(0.08*(m/1.2),0.01,0.9)}:planes=7`,
        `eq=saturation=${clamp(1.15*m,0.5,2.0)}:contrast=${clamp(1.05*m,0.8,1.5)}`,
        `unsharp=lx=5:ly=5:la=${clamp(0.7*m,0.2,1.2)}`
      );
      break;
    }
    case "scifi": {
      parts.push(
        `colorbalance=bs=${clamp(0.10*m,-1,1)}:rs=${clamp(-0.06*m,-1,1)}`,
        `eq=contrast=${clamp(1.12*m,0.8,1.6)}:saturation=${clamp(1.2*m,0.8,2.0)}:gamma=${clamp(0.98,0.8,1.2)}`,
        `unsharp=lx=5:ly=5:la=${clamp(0.6*m,0.2,1.0)}`
      );
      break;
    }
    case "cartoon": {
      parts.push(
        `bilateral=sigmaS=${clamp(2*m,1,10)}:sigmaR=${clamp(0.06*m,0.01,0.8)}:planes=7`,
        `edgedetect=mode=colormix:low=${clamp(0.05*m,0.01,0.5)}:high=${clamp(0.20*m,0.05,1)}`,
        `eq=saturation=${clamp(1.25*m,0.8,2.2)}:contrast=${clamp(1.05*m,0.8,1.6)}`
      );
      break;
    }
    case "cool": {
      parts.push(
        `colorbalance=bs=${clamp(0.08*m,-1,1)}:gs=${clamp(0.02*m,-1,1)}:rs=${clamp(-0.05*m,-1,1)}`,
        `eq=saturation=${clamp(0.9,0.6,1.2)}:contrast=${clamp(1.05*m,0.8,1.4)}`
      );
      break;
    }
    case "retro": {
      parts.push(
        `hue=h=${clamp(10*m,-45,45)}:s=${clamp(1.1,0.7,1.4)}`,
        `vignette=PI/6`,
        `noise=alls=${clamp(6*m,1,12)}:allf=t+u`
      );
      break;
    }
    case "cinematic": {
      parts.push(
        `colorbalance=bs=${clamp(0.12*m,-1,1)}:rs=${clamp(-0.08*m,-1,1)}`,
        `eq=contrast=${clamp(1.12*m,0.8,1.6)}:saturation=${clamp(1.05,0.7,1.4)}:gamma=${clamp(0.98,0.8,1.2)}`,
        `unsharp=lx=5:ly=5:la=${clamp(0.6*m,0.2,1.0)}`,
        `noise=alls=${clamp(6*m,1,12)}:allf=t+u`
      );
      break;
    }
    case "noir": {
      parts.push(
        `format=gray`,
        `eq=contrast=${clamp(1.35*m,1.0,2.0)}:brightness=${clamp(0.02*m,-0.1,0.2)}`,
        `noise=alls=${clamp(4*m,1,10)}:allf=t+u`,
        `unsharp=lx=7:ly=7:la=${clamp(0.6*m,0.2,1.2)}`
      );
      break;
    }
    case "vhs": {
      parts.push(
        `boxblur=${clamp(1*m,0.5,3)}`,
        `hue=h=${clamp(-5*m,-20,0)}:s=${clamp(1.05,0.8,1.3)}`,
        `eq=contrast=${clamp(1.05*m,0.9,1.4)}:brightness=${clamp(0.02*m,-0.1,0.2)}`,
        `noise=alls=${clamp(10*m,3,20)}:allf=t+u`,
        `vignette=PI/8`
      );
      break;
    }
    case "bloom": {
      parts.push(
        `boxblur=${clamp(1.2*m,0.8,4)}`,
        `eq=gamma=${clamp(1.05*m,0.9,1.3)}:saturation=${clamp(1.12*m,0.9,1.6)}`,
        `unsharp=lx=3:ly=3:la=${clamp(0.5*m,0.2,1.0)}`
      );
      break;
    }
    case "matrix": {
      parts.push(
        `hue=s=${clamp(0.8,0.5,1.0)}`,
        `colorbalance=gs=${clamp(0.20*m,-1,1)}:rs=${clamp(-0.10*m,-1,1)}:bs=${clamp(-0.05*m,-1,1)}`,
        `eq=contrast=${clamp(1.15*m,0.9,1.8)}`
      );
      break;
    }
    case "ink": {
      parts.push(
        `edgedetect=mode=colormix:low=${clamp(0.08*m,0.02,0.6)}:high=${clamp(0.25*m,0.05,1)}`,
        `eq=saturation=${clamp(0.5,0.2,1.0)}:contrast=${clamp(1.2*m,0.9,1.8)}`,
        `boxblur=${clamp(0.8*m,0.5,2)}`
      );
      break;
    }
    default: {
      parts.push(`eq=contrast=${clamp(1.1*m,0.9,1.5)}:saturation=${clamp(1.05,0.8,1.4)}`);
    }
  }

  // Resolution cap by tier
  const maxW = tier === "pro" ? 1920 : 1280;
  parts.push(`scale=min(${maxW}\\,iw):-2`, `scale=trunc(iw/2)*2:trunc(ih/2)*2`);

  // FREE-tier watermark (prominent, top-left)
  if (tier !== "pro") {
    parts.push(
      `drawtext=font='Arial':text='Reality Remix':fontcolor=white@0.95:fontsize=28:box=1:boxcolor=0x000000B0:boxborderw=10:x=24:y=24`
    );
  }

  // Encoder-friendly
  parts.push(`format=yuv420p`);
  return parts.join(",");
}

export async function processVideo({ inputPath, outputPath, style, intensity, tier }) {
  if (!fs.existsSync(inputPath)) throw new Error("Input file missing");

  const filter = buildFilters({ style, intensity, tier });
  const args = [
    "-y",
    "-hide_banner",
    "-loglevel", "error",
    "-i", inputPath,
    "-vf", filter,
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", tier === "pro" ? "20" : "23",
    "-c:a", "aac",
    "-b:a", "128k",
    outputPath
  ];

  await new Promise((resolve, reject) => {
    const proc = spawn(FFMPEG_PATH, args, { stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    proc.stderr.on("data", d => { err += d.toString(); });
    proc.on("error", e => reject(new Error(`ffmpeg spawn error: ${e.message}`)));
    proc.on("close", code => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}. ${err.trim()}`))));
  });

  if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size < 1024) {
    throw new Error("Output seems invalid or too small");
  }
}
