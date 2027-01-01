import { importPKCS8, SignJWT } from 'jose';
import { z } from 'zod';

export interface PushMessage {
  title: string;
  body: string;
  /** A later message with the same tag replaces the earlier one on the phone. */
  tag: string;
  data: Record<string, string>;
}

/** UNREGISTERED means the app was uninstalled or the token expired. */
export type PushSendResult = 'SENT' | 'UNREGISTERED';

export interface PushSender {
  send(token: string, message: PushMessage): Promise<PushSendResult>;
}

const serviceAccountSchema = z.object({
  project_id: z.string().min(1),
  client_email: z.string().email(),
  private_key: z.string().min(1),
});

export type FirebaseServiceAccount = z.infer<typeof serviceAccountSchema>;

/** Accepts the service account file as raw JSON or base64-encoded JSON. */
export function parseServiceAccount(raw: string): FirebaseServiceAccount {
  const trimmed = raw.trim();
  const json = trimmed.startsWith('{')
    ? trimmed
    : Buffer.from(trimmed, 'base64').toString('utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    // The parser's own message can quote the input, which holds a private key.
    throw new Error('Firebase service account is not valid JSON or base64 JSON');
  }
  const result = serviceAccountSchema.safeParse(parsed);
  if (!result.success) {
    const fields = result.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Firebase service account has missing or invalid fields: ${fields}`);
  }
  return result.data;
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const MESSAGING_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const REQUEST_TIMEOUT_MS = 10_000;

/** Must match the channel created in the Android app's MainActivity. */
const ANDROID_CHANNEL_ID = 'restora_orders';

export class FcmPushSender implements PushSender {
  private accessToken: { value: string; expiresAtMs: number } | null = null;
  private pendingAccessToken: Promise<string> | null = null;

  constructor(
    private readonly account: FirebaseServiceAccount,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly retryDelayMs = 1000
  ) {}

  public async send(token: string, message: PushMessage): Promise<PushSendResult> {
    const payload = JSON.stringify({
      message: {
        token,
        notification: { title: message.title, body: message.body },
        data: message.data,
        android: {
          priority: 'HIGH',
          ttl: '14400s',
          notification: {
            channel_id: ANDROID_CHANNEL_ID,
            sound: 'default',
            tag: message.tag,
          },
        },
      },
    });

    let res = await this.post(payload);
    if (res.status === 429 || res.status >= 500) {
      await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
      res = await this.post(payload);
    }
    if (res.ok) return 'SENT';

    const errorBody = await res.text();
    if (errorBody.includes('"UNREGISTERED"')) return 'UNREGISTERED';
    throw new Error(`FCM send failed (${res.status}): ${errorBody.slice(0, 300)}`);
  }

  private async post(payload: string): Promise<Response> {
    const accessToken = await this.getAccessToken();
    return this.fetchFn(
      `https://fcm.googleapis.com/v1/projects/${this.account.project_id}/messages:send`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: payload,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }
    );
  }

  private async getAccessToken(): Promise<string> {
    if (this.accessToken && this.accessToken.expiresAtMs > Date.now()) {
      return this.accessToken.value;
    }
    this.pendingAccessToken ??= this.fetchAccessToken().finally(() => {
      this.pendingAccessToken = null;
    });
    return this.pendingAccessToken;
  }

  private async fetchAccessToken(): Promise<string> {
    const key = await importPKCS8(this.account.private_key, 'RS256');
    const assertion = await new SignJWT({ scope: MESSAGING_SCOPE })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(this.account.client_email)
      .setAudience(TOKEN_URL)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(key);

    const res = await this.fetchFn(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`Google sign-in for FCM failed (${res.status})`);
    }
    const json = (await res.json()) as { access_token: string; expires_in: number };
    this.accessToken = {
      value: json.access_token,
      // Renew a minute early so a token never expires mid-request.
      expiresAtMs: Date.now() + (json.expires_in - 60) * 1000,
    };
    return json.access_token;
  }
}
