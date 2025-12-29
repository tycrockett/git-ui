export const Help = {};

Help.branch = () => {
  return (
    <div className="text-white space-y-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        Branch
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">List branches</p>
        <div className="flex items-center justify-between gap-6">
          <code className="font-mono text-sm text-indigo-400">branch</code>
          <code className="font-mono text-sm text-neutral-400 text-right">
            git branch
          </code>
        </div>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Create branch</p>
        <div className="flex items-start justify-between gap-6">
          <code className="font-mono text-sm text-indigo-400">
            branch &lt;branch-name&gt; --new | -n
          </code>
          <div className="text-right space-y-1">
            <code className="block font-mono text-sm text-neutral-400">
              git checkout -b &lt;branch-name&gt;
            </code>
          </div>
        </div>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Switch branch</p>
        <div className="flex items-center justify-between gap-6">
          <code className="font-mono text-sm text-indigo-400">
            branch &lt;branch-name&gt;
          </code>
          <code className="font-mono text-sm text-neutral-400 text-right">
            git checkout &lt;branch-name&gt;
          </code>
        </div>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Branch status</p>
        <div className="flex items-center justify-between gap-6">
          <code className="font-mono text-sm text-indigo-400">
            branch --status | -s
          </code>
          <code className="font-mono text-sm text-neutral-400 text-right">
            git status --porcelain
          </code>
        </div>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Stash changes</p>
        <div className="flex items-center justify-between gap-6">
          <code className="font-mono text-sm text-indigo-400">
            branch --stash
          </code>
          <code className="font-mono text-sm text-neutral-400 text-right">
            git stash
          </code>
        </div>
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Apply stash</p>
        <div className="flex items-center justify-between gap-6">
          <code className="font-mono text-sm text-indigo-400">
            branch --apply
          </code>
          <code className="font-mono text-sm text-neutral-400 text-right">
            git stash apply
          </code>
        </div>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Prune branches</p>
        <div className="flex items-center justify-between gap-6">
          <code className="font-mono text-sm text-indigo-400">
            branch --prune
          </code>
          <code className="font-mono text-sm text-neutral-500 text-right">
            built-in
          </code>
        </div>
        <p className="text-sm text-neutral-400">
          Remove local branches with no remote counterpart.
        </p>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Delete local branch
        </p>
        <div className="flex items-center justify-between gap-6">
          <code className="font-mono text-sm text-indigo-400">
            branch --delete | -d
          </code>
          <code className="font-mono text-sm text-neutral-400 text-right">
            git branch -D &lt;current-branch&gt;
          </code>
        </div>
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">
          Delete remote branch
        </p>
        <div className="flex items-center justify-between gap-6">
          <code className="font-mono text-sm text-indigo-400">
            branch --delete --remote | -dr
          </code>
          <code className="font-mono text-sm text-neutral-400 text-right">
            git push origin -d &lt;current-branch&gt;
          </code>
        </div>
      </div>

      <div className="h-px bg-neutral-700" />

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-neutral-200">Open repo</p>
        <div className="flex items-center justify-between gap-6">
          <code className="font-mono text-sm text-indigo-400">
            branch --remote
          </code>
          <code className="font-mono text-sm text-neutral-500 text-right">
            built-in
          </code>
        </div>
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
