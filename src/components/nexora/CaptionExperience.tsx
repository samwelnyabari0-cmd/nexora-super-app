import { useId, useState } from "react";

export const NEXORA_CAPTION_MAX_LENGTH = 2200;

export function isCaptionWithinLimit(value: string) {
  return value.length <= NEXORA_CAPTION_MAX_LENGTH;
}

export function CaptionText({ caption, className = "" }: { caption: string; className?: string }) {
  const [expanded, setExpanded] = useState(false);
  const canExpand = caption.length > 110;
  return (
    <div className={className}>
      <p className={expanded ? "whitespace-pre-wrap break-words" : "line-clamp-2 whitespace-pre-wrap break-words"}>
        {caption}
      </p>
      {canExpand && (
        <button type="button" onClick={() => setExpanded((value) => !value)}
          className="mt-1 text-xs font-semibold text-current/80 underline-offset-2 hover:underline"
          aria-expanded={expanded}>
          {expanded ? "Less" : "More"}
        </button>
      )}
    </div>
  );
}

export function CaptionField({
  value, onChange, rows = 4, placeholder = "Write a caption…", className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  placeholder?: string;
  className?: string;
}) {
  const counterId = useId();
  return (
    <div className="space-y-1.5">
      <textarea
        value={value}
        maxLength={NEXORA_CAPTION_MAX_LENGTH}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        placeholder={placeholder}
        className={className}
        aria-describedby={counterId}
      />
      <p id={counterId} className="text-right text-[11px] text-muted-foreground" aria-live="polite">
        {value.length.toLocaleString()} / {NEXORA_CAPTION_MAX_LENGTH.toLocaleString()}
      </p>
    </div>
  );
}
