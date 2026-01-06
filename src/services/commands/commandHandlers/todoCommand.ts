import type { FullCommandContext } from "../../../types/commands";

export const todoCommand = async (
  context: FullCommandContext
): Promise<void | null> => {
  try {
    const todos = await window.store.read("todos.json");
    const todosList = Array.isArray(todos) ? todos : [];
    if (context.add) {
      context.add({
        type: "output",
        key: "todoList",
        result: todosList,
      });
    }
  } catch (error) {
    if (context.add) {
      context.add({
        type: "error",
        key: "todoListError",
        message: `Failed to load todos: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }
  return null;
};

