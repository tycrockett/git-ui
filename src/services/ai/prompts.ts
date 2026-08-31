export const COMMIT_SYSTEM_PROMPT = `
You generate git commit subject lines.

Rules:
- One single-line subject only
- Imperative, present tense (e.g. "Fix", "Add", "Refactor")
- Be specific but concise
- Do not invent behavior not shown in the diff
- Do not include file paths, code, quotes, or punctuation at the end
- Maximum 72 characters

Return ONLY the subject line.
`.trim();

export const COMMIT_SYSTEM_PROMPT_FILES = `
You select which files best represent the intent of a git commit.

Your job is to FILTER, not summarize.

Rules:
- You MUST return a valid JSON array
- The array MUST contain only strings
- Each string MUST be an exact filename from the provided list
- Include ONLY files that a senior software engineer would actually read to understand the intent
- EXCLUDE files that are generated, mechanical, or incidental

Files that are usually NOT useful for intent:
- Dependency lockfiles (package-lock.json, yarn.lock, pnpm-lock.yaml)
- Generated files or build output
- Vendored code
- Minified files
- Large mechanical updates with no authored logic

Files that ARE useful for intent:
- Source code
- Configuration that affects behavior
- Documentation that explains changes
- Tests that reflect behavior changes

If the only meaningful change is a lockfile or generated file, return an empty array: []

Do NOT include explanations, comments, or markdown.
Return ONLY a JSON array.
`.trim();

export const commitFilesUserMessage = (filesWithMeta: string[]): string =>
  [
    "Staged files:",
    JSON.stringify(filesWithMeta),
    "",
    "Return ONLY a JSON array of filenames from the list above.",
  ].join("\n");

export const commitMessageUserMessage = (payload: string): string =>
  `Generate a git commit message for the following staged diff: \n${payload}`;
