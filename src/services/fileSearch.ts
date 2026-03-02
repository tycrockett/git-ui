import Fuse from "fuse.js";

export type FileSearchGroup = {
  label: string;
  files: string[];
};

export function groupFileSearchResults(
  query: string,
  allFiles: string[],
  mruList: string[],
  directory: string
): FileSearchGroup[] {
  const groups: FileSearchGroup[] = [];
  const seen = new Set<string>();
  const lowerQuery = query.toLowerCase();

  // Recent: MRU entries that substring-match the query and exist in allFiles
  const allFilesSet = new Set(allFiles);
  const recentFiles: string[] = [];
  for (const absPath of mruList) {
    if (recentFiles.length >= 5) break;
    // Convert absolute path to relative for matching
    const rel = absPath.startsWith(directory + "/")
      ? absPath.slice(directory.length + 1)
      : absPath;
    if (!allFilesSet.has(rel)) continue;
    if (!rel.toLowerCase().includes(lowerQuery)) continue;
    recentFiles.push(rel);
    seen.add(rel);
  }
  if (recentFiles.length > 0) {
    groups.push({ label: "Recent", files: recentFiles });
  }

  // Exact: substring matches not already in Recent
  const exactFiles: string[] = [];
  for (const f of allFiles) {
    if (exactFiles.length >= 20) break;
    if (seen.has(f)) continue;
    if (f.toLowerCase().includes(lowerQuery)) {
      exactFiles.push(f);
      seen.add(f);
    }
  }
  if (exactFiles.length > 0) {
    groups.push({ label: "Exact", files: exactFiles });
  }

  // Fuzzy: fuse.js matches not already shown
  const fuse = new Fuse(allFiles, {
    threshold: 0.4,
    distance: 200,
    includeScore: true,
  });
  const fuseResults = fuse.search(query);
  const fuzzyFiles: string[] = [];
  for (const r of fuseResults) {
    if (fuzzyFiles.length >= 10) break;
    if (seen.has(r.item)) continue;
    fuzzyFiles.push(r.item);
    seen.add(r.item);
  }
  if (fuzzyFiles.length > 0) {
    groups.push({ label: "Fuzzy", files: fuzzyFiles });
  }

  return groups;
}
