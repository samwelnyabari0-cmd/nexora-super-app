export type MessagesConversationPreviewProps = {
  title: string;
  avatarUrl: string | null;
  isGroup: boolean;
  isOnline: boolean;
  lastMessage: string;
  lastMessageTime: string;
  unreadCount: number;
};

export function MessagesConversationPreview({
  title,
  avatarUrl,
  isGroup,
  isOnline,
  lastMessage,
  lastMessageTime,
  unreadCount,
}: MessagesConversationPreviewProps) {
  return (
    <div data-testid="messages-conversation-preview" className="flex min-w-0 flex-1 items-center gap-3 text-[#f8fafc]">
      <span className="relative h-12 w-12 shrink-0">
        {avatarUrl ? (
          <img data-conversation-avatar src={avatarUrl} alt="" className={`h-full w-full object-cover ring-1 ring-white/10 ${isGroup ? "rounded-2xl" : "rounded-full"}`} />
        ) : (
          <span data-conversation-avatar className={`flex h-full w-full items-center justify-center bg-gradient-to-br from-violet-600 to-indigo-700 text-lg font-extrabold text-white ${isGroup ? "rounded-2xl" : "rounded-full"}`}>
            {title.charAt(0).toUpperCase()}
          </span>
        )}
        {isOnline && <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#140f24] bg-emerald-400" aria-label="Online" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-[15px] font-extrabold">{title}</span>
        </span>
        <span className="mt-0.5 block truncate text-[13px] text-[#a6a3c2]">{lastMessage}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1.5">
        <span className="text-xs text-[#a6a3c2]">{lastMessageTime}</span>
        {unreadCount > 0 && (
          <span className="flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-blue-600 px-1.5 text-[11px] font-extrabold text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </span>
    </div>
  );
}
