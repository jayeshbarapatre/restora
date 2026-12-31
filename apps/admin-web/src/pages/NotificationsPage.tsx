import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { NotificationItem } from '@restora/shared-types';
import { CheckCheck } from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  SkeletonBlock,
} from '../components/ui';
import { apiClient } from '../lib/api';

interface NotificationsPayload {
  items: NotificationItem[];
  unreadCount: number;
}

export const NotificationsPage: React.FC = () => {
  const queryClient = useQueryClient();

  const { data, isLoading, error } = useQuery({
    queryKey: ['notifications', 'list'],
    queryFn: () =>
      apiClient.request<NotificationsPayload>(
        'GET',
        '/notifications?page=1&limit=50'
      ),
  });

  const markOne = useMutation({
    mutationFn: (id: string) =>
      apiClient.request('PATCH', `/notifications/${id}/read`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAll = useMutation({
    mutationFn: () => apiClient.request('POST', '/notifications/read-all'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Notifications"
        subtitle="Security alerts, grant notices, and branch lifecycle updates."
        actions={
          (data?.unreadCount ?? 0) > 0 ? (
            <Button
              size="sm"
              variant="secondary"
              icon={<CheckCheck className="h-4 w-4" />}
              loading={markAll.isPending}
              onClick={() => markAll.mutate()}
            >
              Mark all read ({data?.unreadCount})
            </Button>
          ) : undefined
        }
      />

      {isLoading ? (
        <SkeletonBlock rows={4} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title="You're all caught up"
          description="No notifications have been recorded for your account yet."
        />
      ) : (
        <Card className="divide-y divide-base-300 p-0 sm:p-0">
          {data.items.map((n) => (
            <div
              key={n.id}
              className={`flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between ${
                !n.isRead ? 'bg-primary/10' : ''
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-base-content">{n.title}</span>
                  {!n.isRead ? <Badge tone="accent">Unread</Badge> : null}
                  <Badge tone="neutral">{n.type}</Badge>
                </div>
                <p className="text-xs text-base-content/70 sm:text-sm">{n.body}</p>
                <div className="text-[11px] text-base-content/70 tabular-nums">
                  {new Date(n.createdAt).toLocaleString()}
                </div>
              </div>

              {!n.isRead ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => markOne.mutate(n.id)}
                >
                  Mark read
                </Button>
              ) : null}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
};
