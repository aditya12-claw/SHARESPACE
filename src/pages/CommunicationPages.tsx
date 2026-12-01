import React, { useEffect, useState } from 'react';
import { Bell, CheckCheck, Send } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { messagingService, notificationsService } from '../lib/supabaseServices';
import { WorkspaceLayout } from '../components/WorkspaceLayout';
import { ResourceCard } from '../components/ResourceCard';
import type { ConversationMessage } from '../shared/types';

export const MessagesPage: React.FC = () => {
  const { user, conversations, viewParam, refreshUserData, pushToast, supabaseConnected } = useApp();
  const [selectedId, setSelectedId] = useState<string | null>(
    viewParam || conversations[0]?.id || null
  );
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (viewParam) setSelectedId(viewParam);
    else if (!selectedId && conversations[0]) setSelectedId(conversations[0].id);
  }, [viewParam, conversations, selectedId]);

  const activeConvRef = React.useRef<string | null>(selectedId);
  activeConvRef.current = selectedId;

  const loadMessages = async (convId: string) => {
    if (!user) return;
    try {
      if (supabaseConnected) {
        const res = await messagingService.listMessages(convId, user.id);
        if (activeConvRef.current === convId) {
          setMessages(res.ok && res.data ? res.data : []);
        }
      } else {
        const res = await apiFetch<{ messages: ConversationMessage[] }>(
          `/api/conversations/${convId}/messages`
        );
        if (activeConvRef.current === convId) {
          setMessages(res.messages);
        }
      }
    } catch {
      if (activeConvRef.current === convId) {
        setMessages([]);
      }
    }
  };

  useEffect(() => {
    if (!selectedId || !user) return;
    loadMessages(selectedId);
    const timer = window.setInterval(() => loadMessages(selectedId), 4000);
    return () => window.clearInterval(timer);
  }, [selectedId, user, supabaseConnected]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !draft.trim() || !user) return;
    setSending(true);
    try {
      if (supabaseConnected) {
        const res = await messagingService.sendMessage({
          conversationId: selectedId,
          senderId: user.id,
          body: draft.trim(),
        });
        if (!res.ok || !res.data) throw new Error(res.error || 'Message failed.');
        setMessages(res.data);
      } else {
        const res = await apiFetch<{ messages: ConversationMessage[] }>(
          `/api/conversations/${selectedId}/messages`,
          {
            method: 'POST',
            body: JSON.stringify({ body: draft.trim() }),
          }
        );
        setMessages(res.messages);
      }
      setDraft('');
      await refreshUserData();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Message failed.');
    } finally {
      setSending(false);
    }
  };

  return (
    <WorkspaceLayout
      title="Messages"
      subtitle="Coordinate safe public handovers without exposing private phone numbers."
    >
      <div className="grid grid-cols-1 md:grid-cols-12 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] overflow-hidden min-h-[460px]">
        {/* Thread List */}
        <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/10">
          {conversations.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
              No conversations yet. Message an owner from any resource page.
            </p>
          ) : (
            conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedId(c.id)}
                className={`w-full p-4 text-left hover:bg-slate-50 dark:hover:bg-white/5 transition-colors ${
                  selectedId === c.id ? 'bg-violet-50 dark:bg-white/10' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {c.otherPartyName}
                  </span>
                  {c.unreadCount > 0 && (
                    <span className="font-mono text-[11px] font-bold text-cyan-600 dark:text-cyan-400">
                      {c.unreadCount} new
                    </span>
                  )}
                </div>
                {c.resourceTitle && (
                  <p className="text-[11px] text-violet-600 dark:text-cyan-400 truncate mt-0.5">
                    {c.resourceTitle}
                  </p>
                )}
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-1">
                  {c.lastMessage || 'Start the conversation'}
                </p>
              </button>
            ))
          )}
        </div>

        {/* Active Chat */}
        <div className="md:col-span-8 flex flex-col justify-between">
          <div className="p-4 space-y-3 overflow-y-auto max-h-[380px]">
            {!selectedId ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 p-4">
                Select a conversation to view message history.
              </p>
            ) : messages.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 p-4">
                No messages yet. Say hello and propose a public meetup spot.
              </p>
            ) : (
              messages.map((m) => {
                const mine = m.senderId === user?.id;
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[80%] px-3.5 py-2.5 rounded-xl text-sm ${
                        mine
                          ? 'bg-violet-600 text-white'
                          : 'bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {m.body}
                    </div>
                    <span className="mt-1 text-[10px] font-mono text-slate-400">
                      {m.senderName} · {m.createdAt.slice(11, 16)} {mine && (m.isRead ? '· Read' : '· Sent')}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          {selectedId && (
            <form
              onSubmit={handleSend}
              className="p-3 border-t border-slate-200 dark:border-white/10 flex gap-2"
            >
              <label htmlFor="chat-input" className="sr-only">
                Message text
              </label>
              <input
                id="chat-input"
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Write a message..."
                className="flex-1 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#070B14] text-sm"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold hover:bg-violet-500 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                Send
              </button>
            </form>
          )}
        </div>
      </div>
    </WorkspaceLayout>
  );
};

export const NotificationsPage: React.FC = () => {
  const { user, notifications, refreshUserData, navigate, pushToast, supabaseConnected } = useApp();

  const markAllRead = async () => {
    if (supabaseConnected && user) {
      const res = await notificationsService.markAllRead(user.id);
      if (!res.ok) {
        pushToast('error', res.error || 'Could not mark notifications read.');
        return;
      }
    } else {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
    }
    await refreshUserData();
    pushToast('success', 'All notifications marked as read.');
  };

  return (
    <WorkspaceLayout
      title="Notifications"
      subtitle="Booking requests, match alerts, messages, and moderation updates."
      action={
        <button
          type="button"
          onClick={markAllRead}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-white/10"
        >
          <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
          Mark All Read
        </button>
      }
    >
      {notifications.length === 0 ? (
        <div className="p-10 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-center">
          <Bell className="w-7 h-7 text-slate-400 mx-auto mb-2" aria-hidden="true" />
          <p className="text-sm text-slate-600 dark:text-slate-400">You&apos;re all caught up.</p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-white/10 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424]">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex items-start justify-between gap-4 ${
                !n.isRead ? 'bg-violet-50/40 dark:bg-violet-950/20' : ''
              }`}
            >
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {n.title} {!n.isRead && <span className="text-xs text-cyan-500 ml-1">· Unread</span>}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{n.body}</p>
                <p className="text-[11px] font-mono text-slate-400 mt-1">
                  {n.createdAt.slice(0, 16).replace('T', ' ')}
                </p>
              </div>
              {n.linkView && (
                <button
                  type="button"
                  onClick={() => navigate(n.linkView as never, n.linkId || null)}
                  className="text-xs font-semibold text-violet-600 dark:text-cyan-400 hover:underline shrink-0"
                >
                  Open
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </WorkspaceLayout>
  );
};

export const FavoritesPage: React.FC = () => {
  const { resources, favoriteIds, navigate } = useApp();
  const saved = resources.filter((r) => favoriteIds.includes(r.id));

  return (
    <WorkspaceLayout
      title="Saved Favorites"
      subtitle="Keep track of listings and check availability updates anytime."
    >
      {saved.length === 0 ? (
        <div className="p-10 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] text-center space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            No saved resources yet. Tap the heart icon on any listing to save it here.
          </p>
          <button
            type="button"
            onClick={() => navigate('explore')}
            className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-semibold"
          >
            Browse Resources
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {saved.map((item) => (
            <ResourceCard key={item.id} resource={item} />
          ))}
        </div>
      )}
    </WorkspaceLayout>
  );
};
