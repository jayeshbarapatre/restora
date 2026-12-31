import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, LogOut, Save, Trash2 } from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  PageHeader,
  SkeletonBlock,
  TextField,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiClient, setAccessToken } from '../lib/api';

interface ActiveSessionRow {
  id: string;
  clientType: string;
  deviceName: string | null;
  ipAddress: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export const ProfileSecurityPage: React.FC = () => {
  const { me, refreshMe, logout } = useAuth();
  const queryClient = useQueryClient();

  const [fullName, setFullName] = useState(me?.user.fullName ?? '');
  const [phone, setPhone] = useState(me?.user.phone ?? '');
  const [profMsg, setProfMsg] = useState<string | null>(null);
  const [profErr, setProfErr] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);

  useEffect(() => {
    if (me?.user) {
      setFullName(me.user.fullName);
      setPhone(me.user.phone ?? '');
    }
  }, [me?.user]);

  const { data: sessions, isLoading: sessionsLoading } = useQuery({
    queryKey: ['auth', 'sessions'],
    queryFn: () => apiClient.request<ActiveSessionRow[]>('GET', '/auth/sessions'),
  });

  const profileMutation = useMutation({
    mutationFn: () =>
      apiClient.request('PATCH', '/auth/profile', {
        body: {
          fullName,
          phone: phone.trim() ? phone.trim() : null,
        },
      }),
    onSuccess: async () => {
      setProfErr(null);
      setProfMsg('Profile saved.');
      await refreshMe();
    },
    onError: (err) => {
      setProfMsg(null);
      setProfErr(err instanceof Error ? err.message : 'Failed to update profile');
    },
  });

  const passwordMutation = useMutation({
    mutationFn: () =>
      apiClient.request<{ accessToken: string }>('POST', '/auth/change-password', {
        body: { currentPassword, newPassword },
      }),
    onSuccess: (res) => {
      setAccessToken(res.accessToken);
      setPwErr(null);
      setPwMsg('Password updated. Other active sessions were revoked.');
      setCurrentPassword('');
      setNewPassword('');
      queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => {
      setPwMsg(null);
      setPwErr(err instanceof Error ? err.message : 'Failed to update password');
    },
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (sessionId: string) =>
      apiClient.request('DELETE', `/auth/sessions/${sessionId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] });
    },
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Profile & Security Settings"
        subtitle="Manage account identity, strong password rotation, and active sessions."
        actions={
          <Button
            variant="danger"
            size="sm"
            icon={<LogOut className="h-4 w-4" />}
            onClick={() => void logout(true)}
          >
            Sign Out All Devices
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-sm font-semibold text-base-content">Account Profile</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              profileMutation.mutate();
            }}
            className="space-y-3"
          >
            {profMsg ? <AlertBanner tone="success">{profMsg}</AlertBanner> : null}
            {profErr ? <AlertBanner tone="error">{profErr}</AlertBanner> : null}
            <TextField
              label="Email"
              value={me?.user.email ?? '—'}
              disabled
            />
            <TextField
              label="Full Name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
            <TextField
              label="Phone Number"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <Button
              type="submit"
              loading={profileMutation.isPending}
              icon={<Save className="h-4 w-4" />}
            >
              Save Profile
            </Button>
          </form>
        </Card>

        <Card>
          <h2 className="mb-3 text-sm font-semibold text-base-content">Change Password</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              passwordMutation.mutate();
            }}
            className="space-y-3"
          >
            {pwMsg ? <AlertBanner tone="success">{pwMsg}</AlertBanner> : null}
            {pwErr ? <AlertBanner tone="error">{pwErr}</AlertBanner> : null}
            <TextField
              label="Current Password"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
            <TextField
              label="New Strong Password"
              type="password"
              hint="Min 10 chars, uppercase, lowercase, digit, and symbol."
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <Button
              type="submit"
              loading={passwordMutation.isPending}
              icon={<KeyRound className="h-4 w-4" />}
            >
              Update Password
            </Button>
          </form>
        </Card>
      </div>

      <Card>
        <h2 className="mb-3 text-sm font-semibold text-base-content">Active Sessions</h2>
        {sessionsLoading ? (
          <SkeletonBlock rows={3} />
        ) : (
          <ul className="divide-y divide-base-300 text-xs sm:text-sm">
            {(sessions ?? []).map((s) => (
              <li
                key={s.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="neutral">{s.clientType}</Badge>
                    {s.isCurrent ? <Badge tone="success">Current Session</Badge> : null}
                    <span className="font-medium text-base-content">
                      {s.deviceName ?? 'Browser / Client'}
                    </span>
                  </div>
                  <div className="text-xs text-base-content/70">
                    IP: {s.ipAddress ?? '—'} · Created{' '}
                    {new Date(s.createdAt).toLocaleString()}
                  </div>
                </div>
                {!s.isCurrent ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Trash2 className="h-3.5 w-3.5" />}
                    onClick={() => revokeSessionMutation.mutate(s.id)}
                  >
                    Revoke
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
};
