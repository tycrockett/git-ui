import { useEffect, useState } from "react";

export const StatusView = () => {
  const [status, setStatus] = useState<string>("");
  const [files, setFiles] = useState<string[]>([]);

  useEffect(() => {
    const getStatus = async () => {
      const result = await window.cli.run("git diff --shortstat", []);
      setStatus(result.stdout);
    };
    getStatus();
  }, []);
  console.log(status);

  return <div className="grow"></div>;
};
