import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { AppEnv } from '../../config/env.js';
import { AuthenticationError } from '../../common/errors.js';

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  tv: number;
  jti: string;
}

export class TokenService {
  private readonly secretKey: Uint8Array;
  private readonly env: AppEnv;

  constructor(env: AppEnv) {
    this.env = env;
    this.secretKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
  }

  public async signAccessToken(claims: {
    userId: string;
    sessionId: string;
    tokenVersion: number;
  }): Promise<string> {
    const jti = crypto.randomUUID();
    return new SignJWT({
      sid: claims.sessionId,
      tv: claims.tokenVersion,
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(claims.userId)
      .setIssuer(this.env.JWT_ISSUER)
      .setAudience(this.env.JWT_AUDIENCE)
      .setJti(jti)
      .setIssuedAt()
      .setExpirationTime(`${this.env.JWT_ACCESS_TTL_SECONDS}s`)
      .sign(this.secretKey);
  }

  public async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    try {
      const { payload } = await jwtVerify(token, this.secretKey, {
        issuer: this.env.JWT_ISSUER,
        audience: this.env.JWT_AUDIENCE,
      });

      if (
        typeof payload.sub !== 'string' ||
        typeof payload.sid !== 'string' ||
        typeof payload.tv !== 'number' ||
        typeof payload.jti !== 'string'
      ) {
        throw new AuthenticationError('UNAUTHORIZED', 'Invalid access token claims');
      }

      return {
        sub: payload.sub,
        sid: payload.sid,
        tv: payload.tv,
        jti: payload.jti,
      };
    } catch (error) {
      if (error instanceof AuthenticationError) {
        throw error;
      }
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: string }).code === 'ERR_JWT_EXPIRED'
      ) {
        throw new AuthenticationError('TOKEN_EXPIRED', 'Access token has expired');
      }
      throw new AuthenticationError('UNAUTHORIZED', 'Invalid access token');
    }
  }

  public generateOpaqueToken(): string {
    return crypto.randomBytes(32).toString('base64url');
  }

  public hashOpaqueToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }
}
