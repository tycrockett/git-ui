import React from "react";

export const Help: Record<string, () => React.JSX.Element> = {};

const HelpSection = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="space-y-1">
    <div className="text-xs uppercase tracking-wider mb-2" style={{ color: "var(--theme-fg-faint)" }}>{title}</div>
    {children}
  </div>
);

const HelpEntry = ({
  usage,
  git,
  description,
}: {
  usage: string;
  git?: string | string[];
  description?: string;
}) => (
  <div className="py-2" style={{ borderBottom: "1px solid var(--theme-border-subtle)" }}>
    <code className="font-mono text-sm" style={{ color: "var(--theme-accent)" }}>{usage}</code>
    {description && <p className="text-sm mt-0.5" style={{ color: "var(--theme-fg-muted)" }}>{description}</p>}
    {git && (
      <div
        className="mt-1.5 rounded px-2 py-1.5 font-mono text-sm"
        style={{ background: "var(--theme-bg-lighter)", color: "var(--theme-fg-faint)" }}
      >
        {(Array.isArray(git) ? git : [git]).map((cmd, i) => (
          <div key={i}>{cmd}</div>
        ))}
      </div>
    )}
  </div>
);

Help.branch = () => (
  <HelpSection title="branch">
    <HelpEntry usage="branch" git="git branch" description="List all local branches." />
    <HelpEntry usage="branch <name>" git="git checkout <name>" description="Switches to worktree directory if one exists for that branch." />
    <HelpEntry
      usage="branch <name> -n"
      git={["git checkout <parent>", "git branch <name>", "git checkout <name>"]}
      description="Parent defaults to default branch. Override with --parent=<branch>."
    />
    <HelpEntry
      usage="branch <name> -w"
      git="git worktree add ~/.worktrees/<repo>/<name> <name>"
      description="Adds worktree at ~/.worktrees/<repo>/<name> and cd's into it."
    />
    <HelpEntry
      usage="branch <name> -n -w"
      git="git worktree add -b <name> ~/.worktrees/<repo>/<name>"
      description="Creates branch and worktree in one step."
    />
    <HelpEntry
      usage="branch --rename <new>"
      git={["git branch -m <new>", "git push origin --delete <old>", "git push origin -u <new>"]}
      description="Renames locally. If remote tracking exists, deletes old and pushes new."
    />
    <HelpEntry
      usage="branch --prune"
      git={["git checkout <default>", "git branch -d ... (each)"]}
      description="Deletes local branches whose remote has been deleted."
    />
    <HelpEntry
      usage="branch -d"
      git={["git checkout <default>", "git branch -D <current>"]}
      description="Also cleans up worktree and tab if they exist."
    />
    <HelpEntry usage="branch -d -r" git="git push origin -d <current>" />
    <HelpEntry usage="branch --default" description="Prints the default branch name." />
    <HelpEntry usage="branch -o" description="Opens GitHub compare page in browser." />
  </HelpSection>
);

Help.commit = () => (
  <HelpSection title="commit">
    <HelpEntry
      usage='commit [<path>] ["<msg>"] [-p]'
      git={["git add <path>", 'git commit -m "<msg>"', "git push"]}
      description="Path defaults to `.` — pushes automatically if tracking branch exists. Use -p to force push even without remote."
    />
    <HelpEntry
      usage="commit --ai"
      description="Generates message from diff, commits, and pushes."
    />
    <HelpEntry
      usage="commit --undo"
      git="git reset HEAD~"
      description="Soft reset — changes stay in working tree."
    />
    <HelpEntry
      usage="commit --undo=<hash>"
      git="git reset <hash>"
      description="Soft reset to any commit."
    />
    <HelpEntry
      usage="commit --undo=<file>"
      git="git checkout <default> -- <file>"
      description="Restores a single file from the default branch."
    />
    <HelpEntry
      usage="commit -l [=<n>]"
      git="git log --oneline"
      description="Defaults to 10. Use -l=<n> to show more."
    />
  </HelpSection>
);

Help.update = () => (
  <HelpSection title="update">
    <HelpEntry
      usage="update [--from=<branch>]"
      git={["git checkout <from>", "git pull origin <from>", "git checkout <current>", "git merge <from>", "git push"]}
      description="Pulls the source branch, merges into current, pushes. Defaults to default branch."
    />
    <HelpEntry
      usage="update -f"
      git="git fetch -p"
      description="Fetch + prune stale remote-tracking refs."
    />
  </HelpSection>
);

Help.status = () => (
  <HelpSection title="status">
    <HelpEntry usage="status" git="git status --porcelain" description="Grouped by modified, added, deleted, renamed, untracked." />
  </HelpSection>
);

Help.stash = () => (
  <HelpSection title="stash">
    <HelpEntry
      usage="stash"
      git={["git add .", "git stash"]}
      description="Stages everything first so untracked files are included."
    />
    <HelpEntry
      usage="stash --apply"
      git="git stash apply"
      description="Applies without dropping the stash entry."
    />
    <HelpEntry
      usage="stash --hard"
      git={["git reset --hard", "git clean -fd"]}
      description="Nuclear option — drops all changes and untracked files."
    />
  </HelpSection>
);

Help.clear = () => (
  <HelpSection title="clear">
    <HelpEntry usage="clear" description="Clears the results dropdown." />
  </HelpSection>
);

Help.settings = () => (
  <HelpSection title="settings">
    <HelpEntry usage="settings set <key> <value>" description="Booleans as true/false." />
    <HelpEntry usage="settings set pwd.<key> <value>" description="Scoped to current directory. Empty value removes it." />
    <HelpEntry usage="settings set commands.<name> <cmd>" description="Custom command alias. Gets / prefix. Empty value removes it." />
    <HelpEntry usage="settings list" description="Dump all settings." />
  </HelpSection>
);

Help.bm = () => (
  <HelpSection title="bookmark / tab">
    <HelpEntry usage="bm add <name>" description="Save current directory as a named bookmark." />
    <HelpEntry usage="bm go <name>" description="cd to bookmarked path." />
    <HelpEntry usage="bm list" />
    <HelpEntry usage="bm rm <name>" />
    <HelpEntry usage="tab" description="Pin current directory as a workspace tab." />
    <HelpEntry usage="tab --name <name>" description="Pin with a custom label." />
    <HelpEntry usage="tab rm" description="Remove current directory's tab." />
  </HelpSection>
);

Help.ports = () => (
  <HelpSection title="ports">
    <HelpEntry usage="ports" description="List listening ports for current project." />
    <HelpEntry usage="ports kill <port>" git="kill -9 <pid>" description="Kills the process bound to that port." />
  </HelpSection>
);

Help.help = () => (
  <HelpSection title="help">
    <HelpEntry usage="help" description="List all commands." />
    <HelpEntry usage="help <command>" description="Detailed help for a specific command." />
  </HelpSection>
);

Help.edit = () => (
  <HelpSection title="edit">
    <HelpEntry usage="edit <file>" description="Open by exact path. Cmd+S save, Cmd+W close, Cmd+E toggle editor." />
    <HelpEntry usage="edit <query>" description="Fuzzy search — if one match, opens it. Multiple matches shown as a list." />
  </HelpSection>
);

Help.pwd = () => (
  <HelpSection title="pwd">
    <HelpEntry usage="pwd" description="Print working directory." />
  </HelpSection>
);

Help.mkdir = () => (
  <HelpSection title="mkdir">
    <HelpEntry usage="mkdir <name>" description="Create directory in cwd." />
  </HelpSection>
);

Help.cd = () => (
  <HelpSection title="cd">
    <HelpEntry usage="cd <path>" description="Relative or absolute. Updates file tree and git context." />
  </HelpSection>
);

Help[".."] = () => (
  <HelpSection title="..">
    <HelpEntry usage=".." description="Shorthand for cd .." />
  </HelpSection>
);

Help.ls = () => (
  <HelpSection title="ls">
    <HelpEntry usage="ls" description="List cwd contents." />
  </HelpSection>
);

Help.todo = () => (
  <HelpSection title="todo">
    <HelpEntry usage="todo" description="Show todo list from todos.json." />
  </HelpSection>
);

Help.terminal = () => (
  <HelpSection title="terminal">
    <HelpEntry usage="terminal" description="Opens an interactive PTY tab in cwd." />
  </HelpSection>
);
