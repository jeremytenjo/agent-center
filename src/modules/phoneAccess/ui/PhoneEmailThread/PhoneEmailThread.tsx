import { useEffect, useId, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
  AlertCircle,
  ArchiveIcon,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Loader2Icon,
  PaperclipIcon,
  SparklesIcon,
  StarIcon,
  X,
} from "lucide-react";

import { GlassButton } from "../../../../../vendor/liquid-glass";
import { Badge } from "../../../../components/ui/badge";
import { ErrorState } from "../../../../components/ui/Ui";
import { cn } from "../../../../lib/utils";
import { apiGet, apiPost } from "../../../../utils/api";
import {
  archiveThread,
  EmailMessageBody,
  emailThreadPath,
  formatEmailDate,
  formatSenderName,
  loadEmailAttachment,
  modifyThreadLabels,
  replyToThread,
  type EmailThreadResponse,
} from "../../../email/ui";
import {
  PhoneAttachmentViewer,
  type PhoneAttachment,
} from "../PhoneAttachmentViewer/PhoneAttachmentViewer";
import { useVisualViewport } from "../PhoneChat/useVisualViewport/useVisualViewport";
import { PhoneEmailThreadSkeleton } from "../PhoneEmailSkeleton/PhoneEmailSkeleton";
import { PhonePullToRefresh } from "../PhonePullToRefresh/PhonePullToRefresh";
import { PhoneHeader } from "../PhoneHeader/PhoneHeader";
import { phoneHref } from "../phoneRoute/phoneRoute";
import { formatFileSize } from "../utils/phoneFormat/phoneFormat";

/**
 * One email conversation on the phone PWA: read messages, reply inline, and
 * open its dedicated agent conversation from the floating bottom-right button.
 */
export function PhoneEmailThread(props: {
  accountId: string;
  threadId: string;
}) {
  const path = emailThreadPath({
    accountId: props.accountId,
    threadId: props.threadId,
  });
  const { mutate: globalMutate } = useSWRConfig();
  const revalidateEmailLists = (): void => {
    void globalMutate(
      (key) =>
        Array.isArray(key) &&
        key[0] === "personal" &&
        typeof key[1] === "string" &&
        key[1].startsWith("/api/email/threads"),
    );
  };
  const thread = useSWR<EmailThreadResponse>(
    ["personal", path],
    ([, url]: [string, string]) => apiGet<EmailThreadResponse>({ path: url }),
    { revalidateOnFocus: true },
  );
  const [expanded, setExpanded] = useState<string[]>([]);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [openingAgent, setOpeningAgent] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [preview, setPreview] = useState<
    (PhoneAttachment & { messageId: string; index: number }) | null
  >(null);
  const markedRead = useRef(false);
  const scrollRef = useRef<HTMLElement>(null);
  const replyId = useId();
  const viewport = useVisualViewport();

  const messages = thread.data?.messages ?? [];
  const latest = messages[messages.length - 1];
  const subject = latest?.subject || "(No subject)";
  const isUnread = messages.some((message) =>
    message.labelIds.includes("UNREAD"),
  );
  const isStarred = messages.some((message) =>
    message.labelIds.includes("STARRED"),
  );

  // Mark unread email threads as read once opened.
  useEffect(() => {
    if (!isUnread || markedRead.current) return;
    markedRead.current = true;
    void modifyThreadLabels({
      accountId: props.accountId,
      threadId: props.threadId,
      unread: false,
    })
      .then(() => {
        revalidateEmailLists();
      })
      .catch(() => undefined);
  }, [isUnread, props.accountId, props.threadId]);

  const sendReply = async (): Promise<void> => {
    const body = reply.trim();
    if (!body || sending) return;
    setSending(true);
    setActionError(null);
    try {
      await replyToThread({
        accountId: props.accountId,
        threadId: props.threadId,
        body,
      });
      setReply("");
      await thread.mutate();
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSending(false);
    }
  };

  const openAgent = async (): Promise<void> => {
    if (openingAgent) return;
    setOpeningAgent(true);
    setActionError(null);
    try {
      const { conversation } = await apiPost<{ conversation: { id: string } }>({
        path: `/api/email/threads/${encodeURIComponent(props.threadId)}/conversation`,
        body: {
          accountId: props.accountId,
          ...(latest?.subject ? { subject: latest.subject } : {}),
        },
      });
      window.location.hash = phoneHref({
        name: "emailAgent",
        accountId: props.accountId,
        threadId: props.threadId,
        conversationId: conversation.id,
      });
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason));
      setOpeningAgent(false);
    }
  };

  const archive = async (): Promise<void> => {
    if (archiving) return;
    setArchiving(true);
    setActionError(null);
    try {
      await archiveThread({
        accountId: props.accountId,
        threadId: props.threadId,
      });
      revalidateEmailLists();
      window.location.hash = phoneHref({ name: "email" });
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason));
      setArchiving(false);
    }
  };

  const toggleStar = async (): Promise<void> => {
    setActionError(null);
    const nextStarred = !isStarred;
    const applyStar = (
      current?: EmailThreadResponse,
    ): EmailThreadResponse | undefined =>
      current
        ? {
            ...current,
            messages: current.messages.map((message) => ({
              ...message,
              labelIds: nextStarred
                ? message.labelIds.includes("STARRED")
                  ? message.labelIds
                  : [...message.labelIds, "STARRED"]
                : message.labelIds.filter((label) => label !== "STARRED"),
            })),
          }
        : current;
    try {
      await thread.mutate(
        async (current) => {
          await modifyThreadLabels({
            accountId: props.accountId,
            threadId: props.threadId,
            starred: nextStarred,
          });
          return applyStar(current);
        },
        {
          optimisticData: (current) => applyStar(current) ?? { messages: [] },
          rollbackOnError: true,
          populateCache: true,
          revalidate: true,
        },
      );
      revalidateEmailLists();
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const toggleMessage = (id: string): void => {
    setExpanded((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  };

  const canSend = Boolean(reply.trim()) && !sending && Boolean(latest);

  return (
    <div
      className="flex h-dvh flex-col overflow-hidden"
      style={viewport.height ? { height: `${viewport.height}px` } : undefined}
    >
      <PhoneHeader
        title={latest ? subject : "Email"}
        {...(latest
          ? { subtitle: formatSenderName({ from: latest.from }).name }
          : {})}
        backHref={phoneHref({ name: "email" })}
        action={
          latest ? (
            <>
              <GlassButton
                size="md"
                icon={
                  <StarIcon
                    className={cn(isStarred && "fill-warning text-warning")}
                  />
                }
                aria-label={
                  isStarred ? "Unstar conversation" : "Star conversation"
                }
                className="size-11 touch-manipulation !px-0"
                onClick={() => void toggleStar()}
              />
              <GlassButton
                size="md"
                icon={
                  archiving ? (
                    <Loader2Icon className="motion-safe:animate-spin" />
                  ) : (
                    <ArchiveIcon />
                  )
                }
                aria-label="Archive conversation"
                disabled={archiving}
                className="size-11 touch-manipulation !px-0"
                onClick={() => void archive()}
              />
            </>
          ) : undefined
        }
      />

      <div className="relative flex min-h-0 flex-1 flex-col">
        <main
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain"
        >
          <PhonePullToRefresh
            scrollRef={scrollRef}
            onRefresh={() => thread.mutate()}
            className="min-h-full px-3 pt-3 pb-20"
          >
            {thread.error ? (
              <ErrorState
                message={
                  thread.error instanceof Error
                    ? thread.error.message
                    : String(thread.error)
                }
                onRetry={() => void thread.mutate()}
              />
            ) : !thread.data ? (
              <PhoneEmailThreadSkeleton />
            ) : messages.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">
                No messages in this conversation.
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-baseline gap-2 px-1">
                  <h2 className="text-lg font-semibold text-balance">
                    {subject}
                  </h2>
                  {messages.length > 1 ? (
                    <Badge variant="secondary">
                      {messages.length} messages
                    </Badge>
                  ) : null}
                </div>

                {messages.map((message, index) => {
                  const isLast = index === messages.length - 1;
                  const isOpen = isLast || expanded.includes(message.id);
                  const sender = formatSenderName({ from: message.from }).name;
                  const date = formatEmailDate({ date: message.date }).label;
                  return (
                    <article
                      key={message.id}
                      className="flex flex-col rounded-xl border bg-card"
                    >
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        disabled={isLast}
                        onClick={() => {
                          if (!isLast) toggleMessage(message.id);
                        }}
                        className="flex min-h-14 w-full touch-manipulation items-center gap-3 px-4 py-3 text-left disabled:cursor-default"
                      >
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-semibold">
                              {sender}
                            </span>
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {date}
                            </span>
                          </span>
                          {isOpen ? (
                            <span className="truncate text-xs text-muted-foreground">
                              To: {message.to}
                            </span>
                          ) : (
                            <span className="truncate text-xs text-muted-foreground">
                              {message.snippet}
                            </span>
                          )}
                        </span>
                        {!isLast ? (
                          isOpen ? (
                            <ChevronUp
                              aria-hidden="true"
                              className="size-4 shrink-0 text-muted-foreground"
                            />
                          ) : (
                            <ChevronDown
                              aria-hidden="true"
                              className="size-4 shrink-0 text-muted-foreground"
                            />
                          )
                        ) : null}
                      </button>

                      {isOpen ? (
                        <div className="flex flex-col gap-3 border-t border-border/60 px-4 py-3.5">
                          <EmailMessageBody
                            html={message.html}
                            rawMime={message.rawMime}
                            text={message.body || message.snippet}
                            fallback="(empty message)"
                            title={`Email from ${sender}`}
                            className="text-sm leading-relaxed text-foreground"
                          />
                          {message.attachments.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {message.attachments.map((file, fileIndex) => (
                                <Badge
                                  key={`${file.filename}-${fileIndex}`}
                                  asChild
                                  variant="secondary"
                                  className="min-h-9 gap-1 px-3 text-xs font-normal"
                                >
                                  <button
                                    type="button"
                                    aria-label={`Preview ${file.filename}`}
                                    className="touch-manipulation"
                                    onClick={() =>
                                      setPreview({
                                        ...file,
                                        messageId: message.id,
                                        index: fileIndex,
                                      })
                                    }
                                  >
                                    <PaperclipIcon
                                      aria-hidden="true"
                                      className="size-3"
                                    />
                                    <span className="max-w-44 truncate">
                                      {file.filename}
                                    </span>
                                    {file.size > 0 ? (
                                      <span className="text-muted-foreground">
                                        {
                                          formatFileSize({ bytes: file.size })
                                            .label
                                        }
                                      </span>
                                    ) : null}
                                  </button>
                                </Badge>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </PhonePullToRefresh>
        </main>

        {/* Floating bottom-right Agent button for this email conversation */}
        {latest ? (
          <GlassButton
            type="button"
            size="lg"
            material="tinted"
            icon={
              openingAgent ? (
                <Loader2Icon className="motion-safe:animate-spin" />
              ) : (
                <SparklesIcon />
              )
            }
            aria-label="Open agent conversation for this email"
            disabled={openingAgent}
            onClick={() => void openAgent()}
            className="absolute right-4 bottom-4 z-20 size-14 touch-manipulation !px-0 bg-primary text-primary-foreground shadow-xl"
          />
        ) : null}
      </div>

      {actionError ? (
        <div
          role="alert"
          className="mx-3 mb-2 flex shrink-0 items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-pretty text-destructive"
        >
          <AlertCircle
            aria-hidden="true"
            className="mt-0.5 size-3.5 shrink-0"
          />
          <span className="min-w-0 flex-1">{actionError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setActionError(null)}
            className="-my-1 -mr-1 flex size-7 shrink-0 touch-manipulation items-center justify-center rounded-lg hover:bg-destructive/15"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ) : null}

      <PhoneAttachmentViewer
        attachment={preview}
        onClose={() => setPreview(null)}
        load={async (signal) => {
          if (!preview) throw new Error("No attachment selected.");
          const { file } = await loadEmailAttachment({
            accountId: props.accountId,
            threadId: props.threadId,
            messageId: preview.messageId,
            index: preview.index,
            filename: preview.filename,
            mimeType: preview.mimeType,
            signal,
          });
          return file;
        }}
      />

      {/* Inline reply composer */}
      <form
        className={cn(
          "shrink-0 border-t bg-background pt-2 pr-[max(env(safe-area-inset-right,0px),0.75rem)] pl-[max(env(safe-area-inset-left,0px),0.75rem)]",
          viewport.keyboardOpen
            ? "pb-2"
            : "pb-[calc(env(safe-area-inset-bottom,0px)+0.5rem)]",
        )}
        onSubmit={(event) => {
          event.preventDefault();
          void sendReply();
        }}
      >
        <div className="flex items-end gap-2 rounded-2xl border bg-card py-1.5 pr-1.5 pl-3 transition-shadow focus-within:border-ring/40 focus-within:ring-2 focus-within:ring-ring/25">
          <label htmlFor={replyId} className="sr-only">
            Reply to email
          </label>
          <textarea
            id={replyId}
            rows={1}
            value={reply}
            disabled={!latest || sending}
            placeholder={
              latest
                ? `Reply to ${formatSenderName({ from: latest.from }).name}…`
                : "Reply…"
            }
            enterKeyHint="enter"
            autoComplete="off"
            autoCorrect="on"
            autoCapitalize="sentences"
            spellCheck
            className="max-h-36 min-h-10 w-full flex-1 resize-none bg-transparent py-2 text-base leading-6 text-foreground outline-none [field-sizing:content] placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
            onChange={(event) => setReply(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey))
                return;
              event.preventDefault();
              if (event.nativeEvent.isComposing || event.keyCode === 229)
                return;
              if (canSend) void sendReply();
            }}
          />
          <GlassButton
            type="submit"
            size="md"
            material="tinted"
            icon={
              sending ? (
                <Loader2Icon className="motion-safe:animate-spin" />
              ) : (
                <ArrowUp />
              )
            }
            aria-label={sending ? "Sending reply" : "Send reply"}
            disabled={!canSend}
            className="size-10 shrink-0 touch-manipulation !px-0 bg-primary text-primary-foreground"
          />
        </div>
      </form>
    </div>
  );
}
