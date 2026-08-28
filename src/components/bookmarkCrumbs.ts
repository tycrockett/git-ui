export const crumbs = (path: string, root: string): { label: string; path: string }[] => {
  const base = root.replace(/\/+$/, "");
  const rest = path.slice(base.length).split("/").filter(Boolean);
  return [
    { label: base.split("/").pop() || "/", path: base || "/" },
    ...rest.map((name, i) => ({ label: name, path: [base, ...rest.slice(0, i + 1)].join("/") })),
  ];
};

export const join = (dir: string, name: string) => (dir.endsWith("/") ? dir + name : `${dir}/${name}`);
