/**
 * Lists directory contents
 */
export const ls = async (directory: string): Promise<string[]> => {
  const result = await window.cli.run("ls", [], directory);
  return result.stdout.split("\n").filter((item: string) => item.trim());
};

/**
 * Creates a directory
 */
export const createDirectory = async (
  directory: string,
  args: string[]
): Promise<void> => {
  await window.cli.run("mkdir", args, directory);
};

/**
 * Changes directory and returns new directory listing
 */
export const changeDirectory = async (
  directory: string,
  context: {
    directory: string;
    args: string[];
    setDirectory: (dir: string) => void;
  }
): Promise<string[] | { type: string; data: string; id: number }> => {
  if (directory === "..") {
    const parent = context.directory.split("/").slice(0, -1).join("/");
    context.setDirectory(parent);
    return await ls(parent);
  } else {
    let path = `${context.directory}/${directory}`;
    if (context.args.includes("--absolute")) {
      path = directory;
    }
    // Use a direct fs.stat (fast IPC) rather than a shell `ls` spawn so the
    // directory switch — and the tab highlight that keys off it — is immediate
    // instead of waiting on a spawn that contends with git processes.
    const stat = await window.file.stat(path);
    if (stat.exists && !stat.isFile) {
      context.setDirectory(path);
      return await ls(path);
    }
    return {
      type: "error",
      data: "Directory does not exist",
      id: Date.now(),
    };
  }
};
