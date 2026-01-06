import { atom } from "jotai";

// Type for the todos data structure
type TodosData = unknown;

const DEFAULT_TODOS_DATA: TodosData = null;

const todosFileBaseAtom = atom<TodosData>(DEFAULT_TODOS_DATA);

// Load persisted todos from file once (call this on startup)
export const loadTodosFileAtom = atom(null, async (_get, set) => {
  try {
    const stored = await window.store.read("todos.json");
    const data = stored ?? DEFAULT_TODOS_DATA;
    set(todosFileBaseAtom, data);
  } catch (error) {
    console.error("Failed to load todos.json:", error);
    set(todosFileBaseAtom, DEFAULT_TODOS_DATA);
  }
});

// The atom your UI uses
export const todosFileAtom = atom(
  (get) => get(todosFileBaseAtom),
  async (_get, set, next: TodosData) => {
    set(todosFileBaseAtom, next); // UI updates immediately
    try {
      await window.store.write("todos.json", next); // then persist
    } catch (error) {
      console.error("Failed to write todos.json:", error);
    }
  }
);
