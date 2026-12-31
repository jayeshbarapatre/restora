import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiClientError } from '@restora/api-client';
import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import {
  AlertBanner,
  Button,
  Card,
  Dialog,
  TextField,
} from '../components/ui';
import { ThemePicker } from '../components/ThemePicker';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPass, setResetNewPass] = useState('');
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [resetErr, setResetErr] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await login(identifier, password);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Unable to reach Restora API. Verify backend server is running.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetErr(null);
    setResetMsg(null);
    setResetBusy(true);
    try {
      const res = await apiClient.request<{ message: string }>(
        'POST',
        '/auth/password-reset/request',
        { body: { identifier: resetIdentifier }, retryOnUnauthorized: false }
      );
      setResetMsg(res.message);
      setResetStep('confirm');
    } catch (err) {
      setResetErr(err instanceof Error ? err.message : 'Reset request failed');
    } finally {
      setResetBusy(false);
    }
  };

  const handleResetConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetErr(null);
    setResetMsg(null);
    setResetBusy(true);
    try {
      await apiClient.request('POST', '/auth/password-reset/confirm', {
        body: { token: resetToken, newPassword: resetNewPass },
        retryOnUnauthorized: false,
      });
      setResetMsg('Password updated. You may now sign in with your new password.');
      setResetToken('');
      setResetNewPass('');
    } catch (err) {
      setResetErr(err instanceof Error ? err.message : 'Invalid or expired reset token');
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-base-200 px-4 py-8">
      <ThemePicker className="absolute right-3 top-3" />
      <div className="w-full max-w-md space-y-5">
        <div className="flex flex-col items-center text-center">
          <div className="flex size-12 items-center justify-center rounded-box bg-primary text-lg font-bold text-primary-content">
            R
          </div>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-base-content">
            Restora Admin Panel
          </h1>
          <p className="mt-1 text-sm text-base-content/70">
            Multi-restaurant operations & branch control console
          </p>
        </div>

        <Card>
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg ? <AlertBanner tone="error">{errorMsg}</AlertBanner> : null}

            <TextField
              label="Email or Phone"
              name="identifier"
              autoComplete="username"
              placeholder="jayesh@restora.local"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              required
            />

            <TextField
              label="Password"
              name="password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setResetErr(null);
                  setResetMsg(null);
                  setResetStep('request');
                  setResetOpen(true);
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 link link-primary text-xs font-medium"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Forgot / Reset password?
              </button>
            </div>

            <Button type="submit" loading={submitting} className="w-full" icon={<Lock className="h-4 w-4" />}>
              Sign in securely
            </Button>
          </form>
        </Card>

        <div className="flex items-center justify-center gap-2 text-xs text-base-content/70">
          <ShieldCheck className="size-4 text-primary" />
          <span>Backend-enforced tenant, branch & financial isolation</span>
        </div>
      </div>

      <Dialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Password Reset"
        description="Request a single-use expiring reset token or confirm an issued token."
      >
        <div className="mb-3 flex gap-2">
          <Button
            size="sm"
            variant={resetStep === 'request' ? 'primary' : 'secondary'}
            onClick={() => setResetStep('request')}
          >
            1. Request Token
          </Button>
          <Button
            size="sm"
            variant={resetStep === 'confirm' ? 'primary' : 'secondary'}
            onClick={() => setResetStep('confirm')}
          >
            2. Confirm Reset
          </Button>
        </div>

        {resetErr ? <AlertBanner tone="error">{resetErr}</AlertBanner> : null}
        {resetMsg ? <AlertBanner tone="success">{resetMsg}</AlertBanner> : null}

        {resetStep === 'request' ? (
          <form onSubmit={handleResetRequest} className="mt-3 space-y-3">
            <TextField
              label="Account Email or Phone"
              value={resetIdentifier}
              onChange={(e) => setResetIdentifier(e.target.value)}
              required
            />
            <Button type="submit" loading={resetBusy} className="w-full">
              Request Reset Token
            </Button>
          </form>
        ) : (
          <form onSubmit={handleResetConfirm} className="mt-3 space-y-3">
            <TextField
              label="Reset Token"
              value={resetToken}
              onChange={(e) => setResetToken(e.target.value)}
              required
            />
            <TextField
              label="New Strong Password"
              type="password"
              hint="Min 10 chars, uppercase, lowercase, digit, and special character."
              value={resetNewPass}
              onChange={(e) => setResetNewPass(e.target.value)}
              required
            />
            <Button type="submit" loading={resetBusy} className="w-full">
              Confirm Password Reset
            </Button>
          </form>
        )}
      </Dialog>
    </div>
  );
};
