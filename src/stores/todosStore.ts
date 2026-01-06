import { atom } from "jotai";

export type CommitRef = {
  hash: string;
  message?: string;
};

export type Todo = {
  id: string;
  description: string;
  status: "open" | "in_progress" | "done";
  confidence: number; // 0–1
  evidence: CommitRef[];
  createdAt: number;
  directory: string;
  branch: string;
};

// Structure: Array of Todos, each with directory and branch properties
type Todos = Todo[];

const DEFAULT_TODOS: Todos = [];

const todosBaseAtom = atom<Todos>(DEFAULT_TODOS);

// load persisted todos once (call this on startup)
export const loadTodosAtom = atom(null, async (_get, set) => {
  const stored = await window.store.read("todos.json");
  const data = Array.isArray(stored) ? stored : DEFAULT_TODOS;
  set(todosBaseAtom, data as Todos);
});

// the one your UI uses
export const todosAtom = atom(
  (get) => get(todosBaseAtom),
  async (_get, set, next: Todos) => {
    set(todosBaseAtom, next); // <-- UI updates immediately
    await window.store.write("todos.json", next); // <-- then persist
  }
);
