// backend/util/ffprobe.js
// Tiny ffprobe wrapper that returns parsed JSON metadata.

import { spawn } from "node:child_process";

export async function ffprobe(filePath, ffprobePath = process.env.FFPROBE_PATH || "ffprobe") {
  return new Promise((resolve, reject) => {
    const args = ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", filePath];
    const p = spawn(ffprobePath, args, { windowsHide: true });
    let out = "", err = "";
    p.stdout.on("data", d => (out += d.toString()));
    p.stderr.on("data", d => (err += d.toString()));
    p.on("close", (code) => {
      if (code === 0) {
        try { resolve(JSON.parse(out)); }
        catch (e) { reject(new Error(`ffprobe JSON parse failed: ${e.message}`)); }
      } else {
        reject(new Error(err || `ffprobe exited with ${code}`));
      }
    });
  });
}
