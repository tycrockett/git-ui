import React, { useEffect, useRef, useState } from "react";
import { loadSettingsAtom, settingsAtom } from "./stores/directoryStore";
import { useAtom } from "jotai";
import { Results } from "./components/SwitchResults";
import { usePorts } from "./common/usePorts";
import { CommandInput, Header } from "./components/App";
import {
  useCommandExecution,
  useKeyboardShortcuts,
  useGitStatus,
} from "./hooks";
import { createCommandRegistry } from "./services/commands";
import type { CommandResult } from "./types/commands";

function App() {
  const [settings, setSettings] = useAtom(settingsAtom);
  const [cmd, setCmd] = useState<string>("");
  const inputRef = useRef<HTMLInputElement>(null);

  const [, loadSettings] = useAtom(loadSettingsAtom);
  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const ports = usePorts(settings.directory);
  const {
    status: gitStatus,
    setStatus,
    getStatus,
  } = useGitStatus(settings.directory);
  const { loading, results, setResults, submit } = useCommandExecution({
    settings,
    setSettings,
    ports,
    setStatus,
    getStatus,
  });

  const commands = createCommandRegistry();

  useKeyboardShortcuts({
    cmd,
    setCmd,
    settings,
    commands,
    status: gitStatus,
    submit: (cmd: string) => submit(cmd, setCmd),
    inputRef,
  });

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await submit(cmd, setCmd);
  };

  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setCmd(e.target.value);
  };

  const handleTabClick = (tab: string) => {
    void submit(`cd ${tab} --absolute`, setCmd);
  };

  const removeTab = (e: React.MouseEvent<HTMLButtonElement>, tab: string) => {
    e.stopPropagation();
    const tabs = (settings.tabs || []).filter((item: string) => item !== tab);
    setSettings({ ...settings, tabs });
  };

  const resultsList = Object.values(results).sort(
    (a: CommandResult, b: CommandResult) => (b.id || 0) - (a.id || 0)
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-zinc-950 to-zinc-800">
      <Header
        directory={settings.directory}
        home={settings.home}
        tabs={settings.tabs || []}
        defaultBranch={gitStatus.branches?.defaultBranch}
        currentBranch={gitStatus.branches?.current}
        statusMessage={gitStatus.message}
        onTabClick={handleTabClick}
        onTabRemove={removeTab}
      />
      <div className="p-2">
        <div className="mb-2">
          <CommandInput
            cmd={cmd}
            loading={loading}
            onChange={onChange}
            onSubmit={handleSubmit}
            inputRef={inputRef}
          />
        </div>
        <Results
          query={cmd}
          settings={settings}
          status={gitStatus}
          results={resultsList}
          key={resultsList[0]?.id}
          metadata={{ ports: ports.data }}
        />
      </div>
    </div>
  );
}

export default App;
