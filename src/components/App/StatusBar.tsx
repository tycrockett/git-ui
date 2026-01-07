import React, { useEffect } from "react";

interface StatusBarProps {
  currentBranch?: string;
  defaultBranch?: string;
  message?: string;
}

export const StatusBar: React.FC<StatusBarProps> = ({ message }) => {
  // Explicitly track message changes to ensure component updates
  useEffect(() => {
    // Component will re-render when message prop changes
  }, [message]);

  return (
    <div className="flex items-center" key={message}>
      {message && <p className="text-sm text-white">{message}</p>}
    </div>
  );
};
