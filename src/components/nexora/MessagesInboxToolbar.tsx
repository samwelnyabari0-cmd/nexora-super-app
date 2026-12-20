import type { ReactNode } from "react";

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
};

export function MessagesInboxToolbar(_props: MessagesInboxToolbarProps) {
  return null;
}
