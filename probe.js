// backend/probe.js
import { spawn } from "node:child_process";
import path from "node:path";

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const ffDir   = path.dirname(FFMPEG);
const FFPROBE = path.join(ffDir, process.platform === "win32" ? "ffprobe.exe" : "ffprobe");

export function probeDurationSec(inputPath) {
  return new Promise((resolve, reject) => {
    const args = [
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=nw=1:nk=1",
      inputPath
    ];
    const p = spawn(FFPROBE, args, { shell: false });
    let out = "", err = "";
    p.stdout.on("data", d => out += d.toString());
    p.stderr.on("data", d => err += d.toString());
    p.on("close", code => {
      if (code !== 0) return reject(new Error(`ffprobe exited ${code}: ${err}`));
      const sec = parseFloat((out || "").trim());
      resolve(Number.isFinite(sec) ? sec : 0);
    });
  });
}
