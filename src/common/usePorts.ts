import { useEffect, useRef, useState } from "react";

export const usePorts = (directory: string) => {
  const [data, setData] = useState<any>({});
  // Listening ports are system-wide, not directory-specific. Keep the latest
  // directory in a ref so the polling effect doesn't restart on every cd.
  const directoryRef = useRef(directory);
  directoryRef.current = directory;

  const update = async () => {
    const directory = directoryRef.current;
    // omp listens on a loopback port for its eval tool bridge (token-gated, not
    // browsable); listing it would offer a kill that ends the agent session.
    const list = await window.cli.run(
      `lsof -iTCP -sTCP:LISTEN -n -P | grep $(whoami) | awk '$1 != "omp" {print $9, $2}'`,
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
    const id = setInterval(() => { void update(); }, 30000);
    return () => clearInterval(id);
  }, []);

  return { data, update };
};
