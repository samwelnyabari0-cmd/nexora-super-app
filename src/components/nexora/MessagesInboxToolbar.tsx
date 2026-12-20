import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Archive, Moon, Radio, Search, Star, Sun } from "lucide-react";

export type MessagesInboxFilter = "all" | "unread" | "groups" | "requests" | "hidden" | "archived";

export type MessagesInboxToolbarProps = {
  messagesTheme: "dark" | "light";
  onToggleTheme: () => void;
  showStarredMessages: boolean;
  onToggleStarredMessages: () => void;
  onShowArchived: () => void;
  onGoToStatus: () => void;
  inboxSearch: string;
  onInboxSearchChange: (value: string) => void;
  inboxFilter: MessagesInboxFilter;
  onInboxFilterChange: (value: MessagesInboxFilter) => void;
  requestCount: number;
  children?: ReactNode;
  actions?: ReactNode;
};

const filters: { value: MessagesInboxFilter; label: string }[] = [
  { value: "all", label: "Chats" },
  { value: "unread", label: "Unread" },
  { value: "groups", label: "Groups" },
  { value: "requests", label: "Requests" },
  { value: "hidden", label: "Hidden" },
  { value: "archived", label: "Archived" },
];

const shortcutClass = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-[#34434a] bg-[#17242b] px-2.5 py-2 text-[11px] font-semibold text-[#dce5e9] transition hover:border-[#00a884]/60 hover:bg-[#263840] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00a884] sm:text-xs";

export function MessagesInboxToolbar({
  messagesTheme,
  onToggleTheme,
  showStarredMessages,
  onToggleStarredMessages,
  onShowArchived,
  onGoToStatus,
  inboxSearch,
  onInboxSearchChange,
  inboxFilter,
  onInboxFilterChange,
  requestCount,
  children,
  actions,
}: MessagesInboxToolbarProps) {
  return (
    <section className="messages-inbox-toolbar shrink-0 border-b border-[#26343b] bg-[#111b21]">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#26343b] bg-[#202c33] px-3 py-3 sm:px-5">
        <h1 className="shrink-0 text-xl font-bold tracking-tight text-[#f2f7f8] sm:text-2xl">Messages</h1>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          <button type="button" onClick={onToggleStarredMessages} aria-label="Show starred messages" aria-pressed={showStarredMessages} title="Starred messages" className={shortcutClass}>
            <Star className="h-4 w-4 text-amber-400" /> <span>Starred</span>
          </button>
          <button type="button" onClick={onShowArchived} aria-label="Show archived chats" title="Archived chats" className={shortcutClass}>
            <Archive className="h-4 w-4" /> <span>Archive</span>
          </button>
          <button type="button" onClick={onGoToStatus} aria-label="Go to Status" title="Status" className={shortcutClass}>
            <Radio className="h-4 w-4 text-emerald-400" /> <span>Status</span>
          </button>
          <button type="button" onClick={onToggleTheme} aria-label={messagesTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"} title={messagesTheme === "dark" ? "Light mode" : "Dark mode"} className={shortcutClass}>
            {messagesTheme === "dark" ? <Sun className="h-4 w-4 text-amber-300" /> : <Moon className="h-4 w-4 text-indigo-300" />}
            <span>{messagesTheme === "dark" ? "Light" : "Dark"}</span>
          </button>
          <Link to="/calls" className={shortcutClass}>Calls</Link>
          <Link to="/profile-settings" className={shortcutClass}>Profile</Link>
          <Link to="/settings" className={shortcutClass}>Settings</Link>
          {actions}
        </div>
      </header>

      {children}

      <div className="space-y-2 px-3 py-3 sm:px-5 sm:py-3">
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#91a2aa]" />
          <input
            type="search"
            value={inboxSearch}
            onChange={(event) => onInboxSearchChange(event.target.value)}
            placeholder="Search messages"
            aria-label="Search conversations"
            className="h-10 w-full rounded-xl border border-[#34434a] bg-[#202c33] py-2 pl-10 pr-3 text-sm text-[#e9edef] outline-none placeholder:text-[#8696a0] transition focus:border-[#00a884] focus:ring-2 focus:ring-[#00a884]/20"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter conversations">
          {filters.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => onInboxFilterChange(value)}
              aria-label={label}
              aria-pressed={inboxFilter === value}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00a884] sm:text-xs ${
                inboxFilter === value
                  ? "border-[#00a884] bg-[#005c4b] text-white shadow-sm shadow-[#00a884]/10"
                  : "border-[#34434a] bg-[#202c33] text-[#c3cbd0] hover:border-[#4a606b] hover:bg-[#2a3942]"
              }`}
            >
              {label}
              {value === "requests" && requestCount > 0 && (
                <span className={`inline-flex min-w-4 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${inboxFilter === value ? "bg-white/20 text-white" : "bg-[#34434a] text-[#dce5e9]"}`}>
                  {requestCount > 99 ? "99+" : requestCount}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
