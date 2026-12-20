import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Archive, Bell, Moon, Search, Star, Sun } from "lucide-react";

export type MessagesInboxFilter = "all" | "unread" | "groups" | "channels" | "requests" | "hidden" | "archived";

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
  unreadCount: number;
  groupCount: number;
  channelCount: number;
  children?: ReactNode;
  actions?: ReactNode;
};

const filters: { value: MessagesInboxFilter; label: string }[] = [
  { value: "all", label: "Chats" },
  { value: "unread", label: "Unread" },
  { value: "groups", label: "Groups" },
  { value: "channels", label: "Channels" },
  { value: "requests", label: "Requests" },
  { value: "archived", label: "Archived" },
  { value: "hidden", label: "Hidden" },
];

const pill = "inline-flex h-[38px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-violet-400/20 bg-[#1b1430]/95 px-4 text-[13px] font-bold text-[#e2e0f3] transition active:scale-[.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400";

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
  unreadCount,
  groupCount,
  channelCount,
  children,
  actions,
}: MessagesInboxToolbarProps) {
  return (
    <section className="messages-inbox-toolbar z-20 shrink-0 border-b border-white/[0.06] bg-[#0b0816]/95 text-white backdrop-blur-xl">
      <header className="sticky top-0 z-30 flex min-h-[58px] items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0b0816]/90 px-[14px] py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[11px] bg-gradient-to-br from-indigo-500 via-violet-500 to-pink-500 text-base font-extrabold">N</span>
          <span className="whitespace-nowrap text-[15px] font-extrabold tracking-[.04em]">NEXORA</span>
          <h1 className="sr-only">Messages</h1>
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="inline-flex h-[29px] items-center gap-[5px] rounded-full border border-teal-400/40 bg-emerald-500/[0.14] px-2.5 text-xs font-bold text-emerald-300"><span className="h-1.5 w-1.5 rounded-full bg-current" />Online</span>
            <Link to="/live" className="inline-flex h-[29px] items-center gap-[5px] rounded-full border border-rose-400/40 bg-rose-600/20 px-2.5 text-xs font-bold text-rose-300"><span className="h-1.5 w-1.5 rounded-full bg-current" />LIVE</Link>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={onToggleTheme} aria-label={messagesTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"} className="grid h-[34px] w-[34px] place-items-center rounded-[10px] text-base text-white hover:bg-white/10">
            {messagesTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <Link to="/notifications" aria-label="Notifications" className="relative grid h-[34px] w-[34px] place-items-center rounded-[10px] text-white hover:bg-white/10">
            <Bell className="h-4 w-4" />
          </Link>
        </div>
      </header>

      <div className="flex gap-2.5 overflow-x-auto px-[14px] py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="shrink-0 [&>button]:h-[38px] [&>button]:rounded-full [&>button]:border [&>button]:border-transparent [&>button]:bg-gradient-to-r [&>button]:from-sky-400 [&>button]:to-violet-500 [&>button]:px-4 [&>button]:text-[13px] [&>button]:font-bold [&>button]:text-white [&>button]:shadow-none">{actions}</div>
        <button type="button" aria-label="Show starred messages" onClick={onToggleStarredMessages} aria-pressed={showStarredMessages} className={pill}><Star className="h-4 w-4" />Starred</button>
        <button type="button" aria-label="Go to Status" onClick={onGoToStatus} className={pill}>Status</button>
        <Link to="/calls" className={pill}>Calls</Link>
        <button type="button" aria-label="Show archived chats" onClick={onShowArchived} className={pill}><Archive className="h-4 w-4" />Archive</button>
        <Link to="/settings" className={pill}>Settings</Link>
      </div>

      <div className="px-[14px]">
        <label className="flex h-12 items-center gap-2.5 rounded-2xl border border-violet-400/20 bg-[#151026]/95 px-3.5">
          <Search className="h-4 w-4 shrink-0 text-[#787496]" />
          <input
            type="search"
            value={inboxSearch}
            onChange={(event) => onInboxSearchChange(event.target.value)}
            placeholder="Search messages, channels, people..."
            aria-label="Search conversations"
            className="min-w-0 flex-1 border-0 bg-transparent text-sm text-[#f8fafc] outline-none placeholder:text-[#787496] focus:ring-0"
          />
        </label>
      </div>

      {children}

      <div className="flex gap-1.5 overflow-x-auto px-[14px] pb-3 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Filter conversations">
        {filters.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            onClick={() => onInboxFilterChange(value)}
            aria-label={label}
            aria-pressed={inboxFilter === value}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
              inboxFilter === value
                ? "border-indigo-400/70 bg-blue-600/25 text-white"
                : "border-violet-400/20 bg-[#171128]/90 text-[#d6d3eb]"
            }`}
          >
            {label}
            {value === "unread" && unreadCount > 0 && <span className="rounded-full bg-sky-400/20 px-1.5 py-0.5 text-[11px] font-extrabold text-sky-300">{unreadCount > 99 ? "99+" : unreadCount}</span>}
            {value === "groups" && groupCount > 0 && <span className="rounded-full bg-sky-400/20 px-1.5 py-0.5 text-[11px] font-extrabold text-sky-300">{groupCount > 99 ? "99+" : groupCount}</span>}
            {value === "channels" && channelCount > 0 && <span className="rounded-full bg-sky-400/20 px-1.5 py-0.5 text-[11px] font-extrabold text-sky-300">{channelCount > 99 ? "99+" : channelCount}</span>}
            {value === "requests" && requestCount > 0 && <span className="rounded-full bg-sky-400/20 px-1.5 py-0.5 text-[11px] font-extrabold text-sky-300">{requestCount > 99 ? "99+" : requestCount}</span>}
          </button>
        ))}
      </div>
    </section>
  );
}
