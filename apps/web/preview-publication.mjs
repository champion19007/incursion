import { copyFile, rename } from "node:fs/promises";
import { setTimeout } from "node:timers/promises";

export async function replacePreviewIndex(
  nextPath,
  indexPath,
  {
    renameFile = rename,
    copyIndex = copyFile,
    pause = setTimeout,
    maxAttempts = 15,
    allowCopyFallback = process.platform === "win32",
  } = {}
) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- retries must run one at a time
      await renameFile(nextPath, indexPath);
      return "rename";
    } catch (error) {
      if (!["EPERM", "EACCES", "EBUSY"].includes(error?.code)) throw error;
      if (attempt === maxAttempts - 1) {
        if (!allowCopyFallback) throw error;
        // Some Windows readers deny deletion for their lifetime but permit overwriting the small HTML entry.
        // oxlint-disable-next-line no-await-in-loop -- final fallback after the last retry
        await copyIndex(nextPath, indexPath);
        return "copy";
      }
      // Windows readers and antivirus scanners can briefly deny replacing an open file.
      // oxlint-disable-next-line no-await-in-loop -- backoff between retries
      await pause(Math.min(100 * (attempt + 1), 500));
    }
  }
}
