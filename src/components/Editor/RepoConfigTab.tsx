import { useEffect, useState } from "react";
import { useAtomValue } from "jotai";
import { settingsAtom } from "../../stores/directoryStore";
import {
  getWorktreeContext,
  readRepoConfig,
  writeRepoConfig,
} from "../../services/git/gitWorktreeOperations";

const fieldStyle = {
  background: "var(--theme-bg-input)",
  color: "var(--theme-fg)",
  border: "1px solid var(--theme-border)",
};

export function RepoConfigTab() {
  const { directory } = useAtomValue(settingsAtom);
  const [repo, setRepo] = useState<string | null>(null);
  const [include, setInclude] = useState("");
  const [postSetup, setPostSetup] = useState("");

  useEffect(() => {
    let live = true;
    (async () => {
      const { mainRepoPath } = await getWorktreeContext(directory);
      const config = await readRepoConfig(mainRepoPath);
      if (!live) return;
      setRepo(mainRepoPath);
      setInclude(config.worktreeInclude || "");
      setPostSetup((config.postSetup || []).join("\n"));
    })();
    return () => {
      live = false;
    };
  }, [directory]);

  const save = () => {
    if (!repo) return;
    writeRepoConfig(repo, {
      worktreeInclude: include,
      postSetup: postSetup.split("\n").map((l) => l.trim()).filter(Boolean),
    });
  };

  return (
    <div className="h-full overflow-y-auto p-6" data-hint-group="repo-config" style={{ color: "var(--theme-fg)" }}>
      <h2 className="text-sm font-medium mb-1" style={{ color: "var(--theme-fg-muted)" }}>
        Repo config
      </h2>
      <div className="text-xs mb-6 font-mono" style={{ color: "var(--theme-fg-faint)" }}>
        {repo}
      </div>

      <div className="mb-6 max-w-xl">
        <div className="text-xs font-medium" style={{ color: "var(--theme-fg)" }}>.worktreeinclude</div>
        <div className="text-xs mt-0.5 mb-2" style={{ color: "var(--theme-fg-faint)" }}>
          Gitignore-style patterns. Untracked matches in the main checkout are symlinked into every new worktree.
        </div>
        <textarea
          value={include}
          onChange={(e) => setInclude(e.target.value)}
          onBlur={save}
          rows={8}
          spellCheck={false}
          placeholder={".env*\n.claude/settings.local.json"}
          className="w-full rounded px-2 py-1.5 text-xs font-mono outline-none"
          style={fieldStyle}
        />
      </div>

      <div className="mb-6 max-w-xl">
        <div className="text-xs font-medium" style={{ color: "var(--theme-fg)" }}>Post-create commands</div>
        <div className="text-xs mt-0.5 mb-2" style={{ color: "var(--theme-fg-faint)" }}>
          One per line, run in the new worktree after linking. $MAIN and $HERE point at the main checkout and the worktree.
        </div>
        <textarea
          value={postSetup}
          onChange={(e) => setPostSetup(e.target.value)}
          onBlur={save}
          rows={4}
          spellCheck={false}
          placeholder="pnpm install"
          className="w-full rounded px-2 py-1.5 text-xs font-mono outline-none"
          style={fieldStyle}
        />
      </div>
    </div>
  );
}
