import type { Tab } from "../../stores/editorStore";

interface ImageTabProps {
  tab: Tab;
}

export function ImageTab({ tab }: ImageTabProps) {
  const fileName = tab.filePath.split("/").pop() || "Image";
  return (
    <div
      className="h-full w-full flex items-center justify-center overflow-auto p-8"
      style={{ background: "var(--theme-bg)" }}
    >
      <img
        src={`file://${tab.filePath}`}
        alt={fileName}
        style={{
          maxWidth: "100%",
          maxHeight: "100%",
          objectFit: "contain",
        }}
        draggable={false}
      />
    </div>
  );
}
