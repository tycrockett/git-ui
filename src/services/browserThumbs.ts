export type ThumbSource = { name: string; dataUrl: string };

type Matchable = { key: string; title: string; windowId: number | null };

// desktopCapturer lists windows in the same front-to-back order as AppleScript's
// `windows`, so identical titles ("New Tab", "New Tab") pair up by position —
// each source is consumed once instead of every duplicate claiming the first.
export function matchThumbnails(
  targets: Matchable[],
  sources: ThumbSource[]
): Record<string, string> {
  const pool = sources.slice();
  const thumbs: Record<string, string> = {};

  for (const target of targets) {
    if (target.windowId === null || !target.title) continue;
    let i = pool.findIndex((s) => s.name === target.title);
    if (i < 0) i = pool.findIndex((s) => s.name.startsWith(target.title));
    if (i < 0) continue;
    thumbs[target.key] = pool[i].dataUrl;
    pool.splice(i, 1);
  }

  return thumbs;
}
