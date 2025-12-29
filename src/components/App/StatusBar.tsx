import React from "react";

interface StatusBarProps {
  currentBranch?: string;
  message?: string;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  currentBranch,
  message,
}) => {
  return (
    <div className="flex items-center gap-2">
      {currentBranch && <p className="text-indigo-500">{currentBranch}</p>}
      {message && (
        <p className="text-sm text-white border-l border-neutral-500 pl-2">
          {message}
        </p>
      )}
    </div>
  );
};
