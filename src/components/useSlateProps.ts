import { useState, useCallback, useMemo } from "react";
import { withReact, ReactEditor } from "slate-react";
import {
  createEditor,
  Editor,
  Transforms,
  Node,
  Descendant,
  BaseEditor,
} from "slate";
import type { KeyboardEvent } from "react";

type CustomEditor = BaseEditor & ReactEditor;

interface ParagraphElement {
  type: "paragraph";
  children: Array<{ text: string }>;
}

interface OnChangePlugin {
  type: "onChange";
  executeFunction: (editor: CustomEditor) => unknown;
  onResult: (result: unknown) => void;
}

interface OnKeyDownPlugin {
  type: "onKeyDown";
  executeFunction: (editor: CustomEditor, event: KeyboardEvent) => unknown;
  onResult: (result: unknown) => void;
}

type Plugin = OnChangePlugin | OnKeyDownPlugin;

const createEmptyParagraph = (): ParagraphElement => ({
  type: "paragraph",
  children: [{ text: "" }],
});

const initialValue: Descendant[] = [createEmptyParagraph()];

export function useSlateProps(
  submitChat: (text: string) => void,
  plugins: Plugin[] = []
) {
  const editor = useMemo(() => withReact(createEditor()) as CustomEditor, []);
  const [value, setValue] = useState<Descendant[]>(initialValue);

  const { onChangePlugins, onKeyDownPlugins } = useMemo(() => {
    const onChangePlugins = plugins.filter(
      (p): p is OnChangePlugin => p.type === "onChange"
    );
    const onKeyDownPlugins = plugins.filter(
      (p): p is OnKeyDownPlugin => p.type === "onKeyDown"
    );
    return {
      onChangePlugins,
      onKeyDownPlugins,
    };
  }, [plugins]);

  const onChange = useCallback(
    (newValue: Descendant[]) => {
      setValue(newValue);

      onChangePlugins.forEach((p) => {
        const result = p.executeFunction(editor);
        p.onResult(result);
      });
    },
    [editor, onChangePlugins]
  );

  const resetEditor = useCallback(() => {
    const range = Editor.range(editor, []);

    Editor.withoutNormalizing(editor, () => {
      Transforms.select(editor, range);
      Transforms.delete(editor);
    });

    Transforms.select(editor, Editor.start(editor, []));
  }, [editor]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      onKeyDownPlugins.forEach((p) => {
        const result = p.executeFunction(editor, event);
        p.onResult(result);
      });

      if (event.key === "Enter" && !event.metaKey) {
        event.preventDefault();
        event.stopPropagation();
        const text = editor.children
          .map((child) => Node.string(child))
          .join("\n");
        submitChat(text);
        resetEditor();
      }
    },
    [editor, submitChat, resetEditor, onKeyDownPlugins]
  );

  return {
    slate: { editor, value, initialValue, onChange },
    editable: { onKeyDown },
  };
}
