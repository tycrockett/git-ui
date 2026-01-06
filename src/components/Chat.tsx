import { ArrowBendDownLeftIcon } from "@phosphor-icons/react";
import clsx from "clsx";

import { Editable, Slate } from "slate-react";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { useSlateProps } from "./useSlateProps";

interface ChatProps {
  disabled?: boolean;
  placeholder?: string;
  submitChat: (text: string) => void;
  className?: string;
  size?: string;
  color?: string;
  plugins?: unknown[];
  children?: ReactNode;
  editableRef?:
    | React.RefObject<HTMLElement>
    | React.MutableRefObject<HTMLElement | null>;
  value?: string;
  onChange?: (text: string) => void;
}

export const Chat = ({
  disabled,
  placeholder,
  submitChat,
  className,
  size = "w-10 h-10",
  color = "text-white",
  plugins = [],
  children = null,
  editableRef,
  value,
  onChange,
}: ChatProps) => {
  const submit = (text: string) => submitChat(text);

  const slateProps = useSlateProps(submit, plugins);
  const editableWrapperRef = useRef<HTMLDivElement>(null);

  // Attach ref to the editable DOM node
  useEffect(() => {
    if (editableRef && editableWrapperRef.current) {
      // Find the contenteditable element (the actual Editable component)
      const editableElement = editableWrapperRef.current.querySelector(
        '[contenteditable="true"]'
      ) as HTMLElement;
      if (editableElement && editableRef && "current" in editableRef) {
        editableRef.current = editableElement;
      }
    }
  }, [editableRef]);

  const inputClassName =
    className ??
    "relative flex items-center justify-between rounded-xl bg-neutral-500 w-full max-w-[800px] shadow-lg py-0 px-4";

  return (
    <Slate {...slateProps.slate}>
      <div className={inputClassName}>
        <div ref={editableWrapperRef} className="w-full grow">
          <Editable
            className="w-full outline-none py-2"
            {...slateProps.editable}
          />
        </div>
        <button
          type="submit"
          className={clsx(
            "rounded-full bg-transparent hover:brightness-110 cursor-pointer flex items-center justify-center",
            size
          )}
          disabled={disabled}
        >
          <ArrowBendDownLeftIcon className={clsx("w-5 h-5", color)} />
        </button>
        {children}
      </div>
    </Slate>
  );
};
