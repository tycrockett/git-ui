import type { CommandResult } from "../types/commands";

/**
 * Creates an error result for command execution
 */
export const createErrorResult = (error: unknown): CommandResult => {
  return {
    type: "error",
    key: "",
    message: error instanceof Error ? error.message : String(error),
    id: Date.now(),
  };
};

/**
 * Formats error message for display
 */
export const formatError = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
};
