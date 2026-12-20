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
    <div data-testid="messages-conversation-preview" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 py-1 text-[#e9edef]">
      {avatarUrl ? (
        <img data-conversation-avatar src={avatarUrl} alt="" className={`h-11 w-11 shrink-0 object-cover ring-1 ring-white/10 ${isGroup ? "rounded-2xl" : "rounded-full"}`} />
      ) : (
        <div data-conversation-avatar className={`flex h-11 w-11 shrink-0 items-center justify-center bg-[#005c4b] font-bold text-white ${isGroup ? "rounded-2xl" : "rounded-full"}`}>
          {title.charAt(0).toUpperCase()}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2 truncate text-sm font-semibold">
          <span className="truncate">{title}</span>
          {isOnline && <span className="h-2 w-2 shrink-0 rounded-full bg-green-500" aria-label="Online" />}
        </p>
        <p className="truncate text-xs text-[#aebac1]">{lastMessage}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="text-[10px] text-[#8696a0]">{lastMessageTime}</span>
        {unreadCount > 0 && (
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </div>
    </div>
  );
}
