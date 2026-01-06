import React from "react";

interface StatusBarProps {
  currentBranch?: string;
  defaultBranch?: string;
  message?: string;
}

export const StatusBar: React.FC<StatusBarProps> = ({ message }) => {
  return (
    <div className="flex items-center">
      {message && <p className="text-sm text-white">{message}</p>}
    </div>
  );
};
