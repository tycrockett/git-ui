import React from "react";

export const Help: Record<string, () => React.JSX.Element> = {};

type HelpSection = {
  title: string;
  usage: string;
  runs?: string[];
  builtIn?: boolean;
  note?: string;
};

const helpPage =
  (title: string, sections: HelpSection[], callout?: React.ReactNode) =>
  () => (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        {title}
      </div>

      {callout}

      {sections.map((section, index) => (
        <React.Fragment key={section.usage}>
          {index > 0 ? <div className="h-px bg-neutral-700" /> : null}
          <div className="grid gap-2">
            <p className="text-sm font-semibold text-neutral-200">
              {section.title}
            </p>
            <div className="grid gap-1">
              <code className="font-mono text-sm text-indigo-400">
                {section.usage}
              </code>
              {section.runs ? (
                <div className="rounded bg-neutral-800/50 px-3 py-2 space-y-1">
                  {section.runs.map((run) => (
                    <code
                      key={run}
                      className="block font-mono text-sm text-neutral-400"
                    >
                      {run}
                    </code>
                  ))}
                </div>
              ) : null}
              {section.builtIn ? (
                <code className="font-mono text-sm text-neutral-500">
                  built-in
                </code>
              ) : null}
            </div>
            {section.note ? (
              <p className="text-sm text-neutral-400">{section.note}</p>
            ) : null}
          </div>
        </React.Fragment>
      ))}
    </div>
  );

Help.new = helpPage("New", [
  {
    title: "Create branch",
    usage: "new <branch-name> -b",
    runs: ["git branch <branch-name> <parent>", "git checkout <branch-name>"],
    note: "Branches from the default branch, or from --parent=<branch>, then switches to it.",
  },
  {
    title: "Create worktree for an existing branch",
    usage: "new <branch-name> -w",
    runs: ["git worktree add ~/.worktrees/<repo>/<branch> <branch>"],
    note: "Creates the worktree, adds it as a workspace tab, and switches to that directory.",
  },
  {
    title: "Create branch with worktree",
    usage: "new <branch-name>",
    runs: ["git worktree add -b <branch> ~/.worktrees/<repo>/<branch>"],
    note: "Same as -bw. Creates a new branch and its worktree together, then switches to that directory.",
  },
  {
    title: "Worktree for the current branch",
    usage: "new -w",
    runs: [
      "git checkout <default-branch>",
      "git worktree add ~/.worktrees/<repo>/<branch> <branch>",
    ],
    note: "Moves the main repo to the default branch first — git refuses to check out one branch in two worktrees.",
  },
]);

Help.go = helpPage("Go", [
  {
    title: "Switch branch",
    usage: "go <branch-name>",
    runs: ["git checkout <branch-name>"],
    note: "If the branch has a worktree, switches to that directory instead of checking out. From a worktree, switching to the default branch returns to the main repo.",
  },
  {
    title: "Take branch here",
    usage: "go <branch-name> --here",
    runs: ["git -C <holder> switch --detach", "git checkout <branch-name>"],
    note: "Checks the branch out in this directory even when another worktree has it — that worktree is left on a detached HEAD.",
  },
  {
    title: "Show default branch",
    usage: "go --default",
    builtIn: true,
    note: "Prints the repository's default branch name. Does not switch to it.",
  },
]);

Help.list = helpPage("List", [
  {
    title: "List branches",
    usage: "list",
    runs: ["git branch -v --no-abbrev", "git branch -r --no-abbrev"],
    note: "The default target. Shows every local branch with its last commit and whether it has a remote.",
  },
  {
    title: "List commits",
    usage: "list -c [<n>]",
    builtIn: true,
    note: "Shows the commit log. An optional number caps how many commits are listed.",
  },
  {
    title: "List stashes",
    usage: "list -s",
    runs: ["git stash list"],
  },
]);

Help.delete = helpPage("Delete", [
  {
    title: "Delete branch",
    usage: "delete <branch-name> -b",
    runs: ["git checkout <default-branch>", "git branch -D <branch-name>"],
    note: "Switches to the default branch, then deletes. With no name given, deletes the current branch. If the branch has a worktree, the worktree and its tab are removed first.",
  },
  {
    title: "Verify no remote, then delete",
    usage: "delete <branch-name> -bv",
    runs: ["git fetch -p", "git branch -D <branch-name>"],
    note: "Fetches and prunes first, then deletes only if the branch has no remote origin. Aborts with a warning if a remote still exists.",
  },
  {
    title: "Delete remote branch",
    usage: "delete <branch-name> -br",
    runs: ["git push origin -d <branch-name>"],
  },
  {
    title: "Drop stash",
    usage: "delete -s [<n>]",
    runs: ["git stash drop stash@{<n>}"],
    note: "Drops stash 0 unless an index is given.",
  },
]);

Help.commit = helpPage(
  "Commit",
  [
    {
      title: "Commit changes",
      usage: 'commit [<path>] ["<message>"] [-p]',
      runs: [
        "git add <path>",
        'git commit -m "<message>"',
        "git push [--set-upstream origin <branch>]",
      ],
      note: 'Stages changes at path (defaults to "."), commits with the message, then pushes if the branch has a remote or -p is used.',
    },
    {
      title: "AI commit",
      usage: "commit --ai",
      builtIn: true,
      note: "Generates a commit message from the staged changes, then auto-commits and pushes if a remote exists.",
    },
    {
      title: "Undo last commit",
      usage: "commit pop",
      runs: ["git reset HEAD~"],
      note: "Resets HEAD to the previous commit, keeping the changes in the working directory.",
    },
    {
      title: "Drop a commit from history",
      usage: "commit pop <commit-hash>",
      runs: ["git rebase --onto <hash>~ <hash>"],
      note: "Removes that commit from history entirely. Pauses and reports if the rebase hits a conflict.",
    },
    {
      title: "Restore file from default branch",
      usage: "commit pop <filepath>",
      runs: ["git checkout <default-branch> -- <filepath>"],
      note: "Restores the file to the version on the default branch. If it doesn't exist there, the file is removed instead.",
    },
  ],
  <div
    className="flex items-start gap-2 rounded-md px-3 py-2 text-sm"
    style={{
      background:
        "color-mix(in srgb, var(--theme-gutter-modified) 15%, var(--theme-bg))",
      border:
        "1px solid color-mix(in srgb, var(--theme-gutter-modified) 30%, transparent)",
      color: "var(--theme-fg-muted)",
    }}
  >
    <span style={{ color: "var(--theme-gutter-modified)" }}>&#9888;</span>
    <span>
      Commit "
      <code
        className="font-mono text-xs"
        style={{ color: "var(--theme-accent)" }}
      >
        &lt;message&gt;
      </code>
      " will add and commit. Additionally, if a remote tracking branch exists it
      will also push in one step. Use{" "}
      <code
        className="font-mono text-xs"
        style={{ color: "var(--theme-accent)" }}
      >
        -p
      </code>{" "}
      to set-upstream on branches without a remote.
    </span>
  </div>
);

Help.amend = helpPage("Amend", [
  {
    title: "Amend last commit message",
    usage: 'amend "<message>"',
    runs: ['git commit --amend -m "<message>"'],
  },
  {
    title: "Reword a specific commit",
    usage: 'amend "<message>" --hash=<sha>',
    runs: ["git rebase -i <sha>~1"],
    note: "Rewrites that commit's message in place via a non-interactive reword.",
  },
]);

Help.push = helpPage("Push", [
  {
    title: "Push current branch",
    usage: "push [-f]",
    runs: ["git push [--force] [--set-upstream origin <branch>]"],
    note: "Sets upstream if the branch has no remote yet. Add -f to force-push.",
  },
]);

Help.fetch = helpPage("Fetch", [
  {
    title: "Fetch and report remote status",
    usage: "fetch",
    runs: ["git fetch -p"],
    note: "Fetches and prunes, then reports whether the current branch still has a remote origin. Refreshes the branch list's remote indicator.",
  },
]);

Help.merge = helpPage("Merge", [
  {
    title: "Merge a branch in",
    usage: "merge <branch>",
    runs: ["git merge <branch>"],
    note: "Merges the branch into the current one. On conflict, lists the files that need resolution.",
  },
]);

Help.sync = helpPage("Sync", [
  {
    title: "Sync current branch",
    usage: "sync [--from=<branch>]",
    runs: [
      "git checkout <from-branch>",
      "git pull origin <from-branch>",
      "git checkout <current-branch>",
      "git merge <from-branch>",
    ],
    note: "Updates the default branch (or --from=<branch>), then merges it into the current branch.",
  },
]);

Help.stash = helpPage("Stash", [
  {
    title: "Stash changes",
    usage: "stash",
    runs: ["git stash -u"],
    note: "Stashes all changes including untracked files.",
  },
]);

Help.apply = helpPage("Apply", [
  {
    title: "Apply the latest stash",
    usage: "apply",
    runs: ["git stash apply"],
    note: "Applies the stash without dropping it.",
  },
]);

Help.pop = helpPage("Pop", [
  {
    title: "Pop a stash",
    usage: "pop [<n>]",
    runs: ["git stash pop stash@{<n>}"],
    note: "Pops stash 0 unless an index is given.",
  },
]);

Help.show = helpPage("Show", [
  {
    title: "Show a stash as a diff",
    usage: "show [<n>]",
    runs: ["git stash show -p stash@{<n>}"],
    note: "Opens the stash contents in a diff tab. Shows stash 0 unless an index is given.",
  },
]);

Help.reset = helpPage("Reset", [
  {
    title: "Discard all uncommitted work",
    usage: "reset --hard",
    runs: ["git reset --hard", "git clean -fd"],
    note: "Destructive and unrecoverable — discards all changes and removes untracked files. The --hard flag is the confirmation; reset alone does nothing.",
  },
  {
    title: "Drop every commit on this branch",
    usage: "reset --hard <branch-name>",
    runs: ["git fetch origin", "git merge-base HEAD origin/<branch-name>", "git reset --hard <merge-base>", "git clean -fd"],
    note: "Destructive — moves the branch back to where it split from origin/<branch-name>, dropping its commits and all uncommitted work. git reflog can recover the commits.",
  },
]);

Help.rename = helpPage("Rename", [
  {
    title: "Rename the current branch",
    usage: "rename <new-name>",
    runs: [
      "git branch -m <new-name>",
      "git push origin --delete <old-name>",
      "git push origin -u <new-name>",
    ],
    note: "Renames the local branch. If a remote exists, deletes the old remote branch and pushes the new one. A matching worktree is moved and its tab updated.",
  },
]);

Help.prune = helpPage("Prune", [
  {
    title: "Prune branches",
    usage: "prune",
    runs: ["git checkout <default-branch>", "git branch -d <branch> (for each)"],
    note: "Switches to the default branch, then removes local branches with no remote counterpart.",
  },
]);

Help.trace = helpPage("Trace", [
  {
    title: "Trace ancestry",
    usage: "trace",
    runs: [
      "git merge-base --is-ancestor <branch> HEAD",
      "git rev-list --count <branch>..HEAD",
    ],
    note: "Shows all branches whose tips are in the ancestry of the current branch, sorted by commit distance (closest first).",
  },
]);

Help.open = helpPage("Open", [
  {
    title: "Open the branch's PR or compare page",
    usage: "open",
    builtIn: true,
    note: "Opens the branch's pull request if one exists, otherwise the compare page. Renders in an editor tab.",
  },
  {
    title: "Open in the external browser",
    usage: "open --browser",
    builtIn: true,
    note: "Same target, handed to the system browser instead of an editor tab.",
  },
]);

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
        <p className="text-sm font-semibold text-neutral-200">Browse bookmarks</p>
        <div className="grid gap-1">
          <code className="font-mono text-sm text-indigo-400">bm</code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Opens the bookmark browser: click a folder to go deeper, or open it as
          a workspace tab.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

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
          Opens the bookmark browser at the directory saved in the bookmark.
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
            help [&lt;category&gt; [&lt;command&gt;]]
          </code>
          <code className="font-mono text-sm text-neutral-500">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          No arguments lists the categories: git, navigation, tools. A category
          lists its commands. A command shows its page — the category is
          optional, so help commit works too.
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
