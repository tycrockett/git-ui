import React from "react";

export const Help: Record<string, () => React.JSX.Element> = {};

Help.branch = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Branch
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">List branches</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">branch</code>
          <div className="rounded bg-neutral-800/50 px-3 py-2">
            <code className="block font-mono text-sm text-neutral-400">
              git branch
            </code>
          </div>
        </div>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Show default branch</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            branch --default
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Displays the default branch name for the repository.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Create branch</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            branch &lt;branch-name&gt; --new | -n
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2 space-y-1">
            <code className="block font-mono text-sm text-neutral-400">
              git checkout &lt;parent&gt;
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git branch &lt;branch-name&gt;
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git checkout &lt;branch-name&gt;
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Checks out parent branch (default branch or --parent=), creates new
          branch, then switches to it.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Switch branch</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            branch &lt;branch-name&gt;
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2">
            <code className="block font-mono text-sm text-neutral-400">
              git checkout &lt;branch-name&gt;
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          If branch has a worktree, switches to that directory instead of
          checking out. From a worktree, switching to the default branch returns
          to the main repo.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Create worktree
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            branch &lt;branch-name&gt; --worktree | -w
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2 space-y-1">
            <code className="block font-mono text-sm text-neutral-400">
              git worktree add ~/.worktrees/&lt;repo&gt;/&lt;branch&gt; &lt;branch&gt;
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Creates a worktree for an existing branch at
          ~/.worktrees/&lt;repo&gt;/&lt;branch&gt; and switches to that directory.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Create branch with worktree
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            branch &lt;branch-name&gt; -n --worktree
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2 space-y-1">
            <code className="block font-mono text-sm text-neutral-400">
              git worktree add -b &lt;branch&gt; ~/.worktrees/&lt;repo&gt;/&lt;branch&gt;
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Creates a new branch and worktree together at
          ~/.worktrees/&lt;repo&gt;/&lt;branch&gt;, then switches to that directory.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Rename branch</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            branch --rename &lt;new-name&gt;
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2 space-y-1">
            <code className="block font-mono text-sm text-neutral-400">
              git branch -m &lt;new-name&gt;
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git push origin --delete &lt;old-name&gt;
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git push origin -u &lt;new-name&gt;
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Renames local branch. If remote exists, deletes old remote branch and
          pushes new one.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Prune branches</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            branch --prune | -p
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2 space-y-1">
            <code className="block font-mono text-sm text-neutral-400">
              git checkout &lt;default-branch&gt;
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git branch -d &lt;branch&gt; (for each)
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Switches to default branch, then removes local branches with no remote
          counterpart.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Delete branch
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            branch --delete | -d
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2 space-y-1">
            <code className="block font-mono text-sm text-neutral-400">
              git checkout &lt;default-branch&gt;
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git branch -D &lt;current-branch&gt;
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Switches to default branch, then deletes the current branch. If the
          branch has a worktree, automatically removes the worktree and its
          tab, then deletes the branch.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Verify no remote, then delete
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            branch -vd | --verify --delete
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2 space-y-1">
            <code className="block font-mono text-sm text-neutral-400">
              git fetch -p
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git branch -D &lt;current-branch&gt;
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Fetches and prunes, then deletes the current branch only if it has
          no remote origin. Aborts with a warning if a remote still exists.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Delete remote branch
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            branch -d --remote | -r
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2">
            <code className="block font-mono text-sm text-neutral-400">
              git push origin -d &lt;current-branch&gt;
            </code>
          </div>
        </div>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Fetch remote status
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            branch --fetch | -f
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2">
            <code className="block font-mono text-sm text-neutral-400">
              git fetch -p
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Fetches and prunes, then reports whether the current branch still
          has a remote origin. Refreshes the branch list's remote indicator.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Open repo</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            branch --origin | -o
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Opens GitHub compare page for current branch.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Trace ancestry</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            branch --trace
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2 space-y-1">
            <code className="block font-mono text-sm text-neutral-400">
              git merge-base --is-ancestor &lt;branch&gt; HEAD
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git rev-list --count &lt;branch&gt;..HEAD
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Shows all branches whose tips are in the ancestry of the current
          branch, sorted by commit distance (closest first).
        </p>
      </div>
    </div>
  );
};

Help.clear = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Clear
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Clear Terminal Results
        </p>
      </div>
    </div>
  );
};

Help.sync = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Sync
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Sync current branch
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            sync [&lt;branch&gt;] [--from=&lt;branch&gt;]
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2 space-y-1">
            <code className="block font-mono text-sm text-neutral-400">
              git checkout &lt;from-branch&gt;
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git pull origin &lt;from-branch&gt;
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git checkout &lt;current-branch&gt;
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git merge &lt;from-branch&gt;
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Syncs the current branch from the default branch, or from a branch
          given positionally (sync main) or with --from=. Pulls that branch,
          then merges it into the current branch. If the from-branch is checked
          out in another worktree, it is pulled there instead of by checkout.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Sync and push
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            sync --push | -p [--force]
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2 space-y-1">
            <code className="block font-mono text-sm text-neutral-400">
              (sync steps above)
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git push [--force] [--set-upstream origin &lt;branch&gt;]
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Runs the normal sync, then pushes the current branch. Sets upstream
          if the branch has no remote yet. Add --force to force-push.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Merge a branch in
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            sync --merge=&lt;branch&gt; | -m=&lt;branch&gt;
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2">
            <code className="block font-mono text-sm text-neutral-400">
              git merge &lt;branch&gt;
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Merges the specified branch into the current branch.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Fetch from remote
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            sync --fetch | -f
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2">
            <code className="block font-mono text-sm text-neutral-400">
              git fetch -p
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Fetches from remote and prunes deleted remote branches.
        </p>
      </div>
    </div>
  );
};

Help.status = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Status
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Git status</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">status</code>
          <div className="rounded bg-neutral-800/50 px-3 py-2">
            <code className="block font-mono text-sm text-neutral-400">
              git status --porcelain
            </code>
          </div>
        </div>
      </div>
    </div>
  );
};


Help.stash = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Stash
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Stash changes</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">stash</code>
          <div className="rounded bg-neutral-800/50 px-3 py-2">
            <code className="block font-mono text-sm text-neutral-400">
              git stash -u
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Stashes all changes including untracked files.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Apply stash</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">stash apply</code>
          <div className="rounded bg-neutral-800/50 px-3 py-2">
            <code className="block font-mono text-sm text-neutral-400">
              git stash apply
            </code>
          </div>
        </div>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Hard reset</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            stash --hard
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2 space-y-1">
            <code className="block font-mono text-sm text-neutral-400">
              git reset --hard
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git clean -fd
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Destructively resets working directory. Discards all changes and
          removes untracked files.
        </p>
      </div>
    </div>
  );
};

Help.commit = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Commit
      </div>

      <div
        className="flex items-start gap-2 rounded-md px-3 py-2 text-sm"
        style={{
          background: "color-mix(in srgb, var(--theme-gutter-modified) 15%, var(--theme-bg))",
          border: "1px solid color-mix(in srgb, var(--theme-gutter-modified) 30%, transparent)",
          color: "var(--theme-fg-muted)",
        }}
      >
        <span style={{ color: "var(--theme-gutter-modified)" }}>&#9888;</span>
        <span>
          Commit "<code className="font-mono text-xs" style={{ color: "var(--theme-accent)" }}>&lt;message&gt;</code>" will
          add and commit. Additionally, if a remote tracking branch exists it
          will also push in one step.
          Use <code className="font-mono text-xs" style={{ color: "var(--theme-accent)" }}>--push</code> to
          set-upstream on branches without a remote.
        </span>
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Commit changes</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            commit [&lt;path&gt;] ["&lt;message&gt;"] [--push | -p]
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2 space-y-1">
            <code className="block font-mono text-sm text-neutral-400">
              git add &lt;path&gt;
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git commit -m &quot;&lt;message&gt;&quot;
            </code>
            <code className="block font-mono text-sm text-neutral-400">
              git push [--set-upstream origin &lt;branch&gt;]
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Stages changes at path (defaults to "."), commits with message, then
          pushes if branch has remote or --push flag is used.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Undo last commit
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            commit --undo
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2">
            <code className="block font-mono text-sm text-neutral-400">
              git reset HEAD~
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Resets HEAD to previous commit, keeping changes in working directory.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Reset to specific commit
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            commit --undo=&lt;commit-hash&gt;
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2">
            <code className="block font-mono text-sm text-neutral-400">
              git reset &lt;commit-hash&gt;
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Resets HEAD to the specified commit (full or short hash). Keeps changes
          in working directory.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Restore file from default branch
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            commit --undo=&lt;filepath&gt;
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2">
            <code className="block font-mono text-sm text-neutral-400">
              git checkout &lt;default-branch&gt; -- &lt;filepath&gt;
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Checks out the specified file from the default branch, restoring it to
          the version from that branch.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">List commits</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            commit --list | -l [--list=&lt;n&gt; | -l=&lt;n&gt;]
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Shows commit log. Optionally specify number of commits with
          --list=&lt;n&gt; or -l=&lt;n&gt;.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          AI commit
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            commit --ai
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Generates a commit message using AI based on staged changes, then
          auto-commits and pushes if remote exists. Uses the default provider
          from Settings &rarr; AI Providers.
        </p>
      </div>
    </div>
  );
};


Help.settings = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Settings
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Set setting</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            settings set &lt;key&gt; &lt;value&gt;
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Sets a configuration value. Boolean values should be &quot;true&quot; or
          &quot;false&quot;.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Per-directory setting
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            settings set pwd.&lt;property&gt; &lt;value&gt;
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Sets a value for the current directory only. Use empty value to remove.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Custom command
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            settings set commands.&lt;name&gt; &lt;command&gt;
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Registers a custom command. Name gets a &quot;/&quot; prefix if omitted. Use empty value to remove.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">List settings</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            settings list
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Outputs all current settings.
        </p>
      </div>
    </div>
  );
};

Help.bm = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Bookmark
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Add bookmark</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            bm add &lt;name&gt;
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Creates a bookmark for the current directory.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Go to bookmark</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            bm go &lt;name&gt;
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Switches to the directory saved in the bookmark.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">List bookmarks</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">bm list</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">Shows all saved bookmarks.</p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Remove bookmark
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            bm rm &lt;name&gt;
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">Deletes a bookmark.</p>
      </div>
    </div>
  );
};

Help.tab = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Tab
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Add to tabs</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">tab</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Adds the current directory to tabs.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Add to tabs with name</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">tab --name &lt;name&gt;</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Adds the current directory to tabs with a custom name.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Remove from tabs
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">tab rm</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Removes the current directory from tabs.
        </p>
      </div>
    </div>
  );
};

Help.ports = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Ports
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">List ports</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">ports</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">Shows active ports.</p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Kill port</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            ports kill &lt;port&gt;
          </code>
          <div className="rounded bg-neutral-800/50 px-3 py-2">
            <code className="block font-mono text-sm text-neutral-400">
              kill -9 &lt;port&gt;
            </code>
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Kills the process on the specified port.
        </p>
      </div>
    </div>
  );
};

Help.help = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Help
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Show help</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            help [&lt;command&gt;]
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Shows help for a specific command. Without arguments, lists all
          available commands.
        </p>
      </div>
    </div>
  );
};

Help["@"] = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        @ — Open File
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Open file in editor</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            @&lt;file&gt;
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Opens a file in the editor. Accepts a path or partial filename to search for.
          If multiple matches are found, displays a list to choose from.
        </p>
      </div>
    </div>
  );
};

Help.pwd = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Print Working Directory
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Show current directory
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">pwd</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Displays the current working directory path.
        </p>
      </div>
    </div>
  );
};

Help.mkdir = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Make Directory
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Create directory
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            mkdir &lt;directory-name&gt;
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Creates a new directory in the current location.
        </p>
      </div>
    </div>
  );
};

Help.cd = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Change Directory
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Change directory
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            cd &lt;directory&gt;
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Changes to the specified directory.
        </p>
      </div>
    </div>
  );
};

Help[".."] = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Parent Directory
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Go to parent directory
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">..</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Changes to the parent directory (one level up).
        </p>
      </div>
    </div>
  );
};

Help.notes = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Notes
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Open project notes
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">notes</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Opens a markdown notes file specific to the current directory. The
          file is stored in the app data directory and created automatically
          on first use.
        </p>
      </div>
    </div>
  );
};

Help.ls = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        List
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">List directory</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">ls</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Lists files and directories in the current directory.
        </p>
      </div>
    </div>
  );
};

Help.terminal = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Terminal
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Open interactive terminal
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">terminal</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Opens an interactive terminal tab in the current directory.
        </p>
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          List orphan terminals
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            terminal -o, --orphan
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Shows live PTY sessions whose working directory no longer exists or
          that aren't attached to any tab. Each row can be killed or
          reattached.
        </p>
      </div>
    </div>
  );
};

Help.todo = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Todo
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Manage todo items
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">todo</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Displays a list of todo items. Items can be added, toggled, and
          removed from the list.
        </p>
      </div>
    </div>
  );
};

Help.changes = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Changes
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Review working tree changes
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">changes</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Opens a diff view of uncommitted changes. Falls back to the last
          commit if the working tree is clean.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Review commit changes
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            changes --commit | -c [&lt;ref&gt;]
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Opens a diff view for a specific commit. Defaults to HEAD if no ref
          is given.
        </p>
      </div>
    </div>
  );
};

Help.edit = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Edit
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Open file in editor
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">
            edit &lt;file&gt;
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Opens a file in the editor. Accepts a path or partial filename to
          search for. If multiple matches are found, displays a list to choose
          from.
        </p>
      </div>
    </div>
  );
};

Help.debug = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Debug
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Open debug panel
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">debug</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Opens the debug panel for inspecting application state.
        </p>
      </div>
    </div>
  );
};

Help.snippets = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Snippets
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Edit code snippets
        </p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">snippets</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Opens snippets.json in the editor. Define custom snippets with
          prefix triggers, tab stops, and language scopes.
        </p>
      </div>
    </div>
  );
};
