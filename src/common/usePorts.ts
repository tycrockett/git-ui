import { useEffect, useState } from "react";

export const usePorts = (directory: string) => {
  const [data, setData] = useState<any>({});

  const update = async () => {
    const list = await window.cli.run(
      `lsof -iTCP -sTCP:LISTEN -n -P | grep $(whoami) | awk '{print $9, $2}'`,
      [],
      directory
    );
    const ports = list.stdout.split("\n");
    let promises = [];
    for (const port of ports) {
      const [, pid] = port.split(" ");
      if (!!pid) {
        try {
          const promise = window.cli.run(
            `lsof -p ${pid} | grep cwd | awk '{print $9}'`,
            [],
            directory
          );
          promises.push(promise);
        } catch {}
      }
    }
    const results = await Promise.all(promises);
    const grouped = results.reduce((p, v, idx) => {
      const values = ports[idx].split(" ");
      const path = v.stdout.replace("\n", "");
      const portValue = values?.[0];
      const port = portValue?.includes(":")
        ? `:${portValue.split(":").pop()}`
        : portValue?.replace("*", "");
      const pid = values?.[1];
      if (path !== "/") {
        return {
          ...p,
          [path]: [
            ...((p as any)?.[path] || []),
            {
              path,
              port,
              pid,
              isClosing: false,
            },
          ],
        };
      }
      return p;
    }, {});
    setData(grouped);
  };

  useEffect(() => {
    void update();
    const id = setInterval(() => { void update(); }, 10000);
    return () => clearInterval(id);
  }, [directory]);

  return { data, update };
};
