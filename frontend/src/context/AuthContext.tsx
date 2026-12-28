import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import {
  type AuthTokenResponse,
  type MfaMethod,
  type TwoFactorChallengeResponse,
  type UserProfile,
  loginUser,
  logoutUser,
  refreshSession,
  registerAuthRefreshHandler,
  signupUser,
  verifyPasskeyMfa,
  verifyTwoFactorLogin,
} from "../lib/api";
import type { AssertionResult } from "../lib/webauthn";

// Legacy key — purged on boot so zero refresh tokens or user details ever remain in browser storage
const LEGACY_REFRESH_STORAGE_KEY = "candlemind_refresh_token";

export type LoginResult =
  | { requires_2fa: false }
  | TwoFactorChallengeResponse;

interface AuthContextValue {
  user: UserProfile | null;
  accessToken: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  verify2FA: (
    twoFactorToken: string,
    code: string,
    method?: "totp" | "email_otp"
  ) => Promise<void>;
  verifyPasskey2FA: (
    twoFactorToken: string,
    assertion: AssertionResult
  ) => Promise<void>;
  signup: (email: string, password: string) => Promise<void>;
  applySession: (session: AuthTokenResponse) => void;
  completeOAuthSession: () => Promise<void>;
  setUserProfile: (profile: UserProfile) => void;
  logout: () => Promise<void>;
  getMethodLabel: (method: MfaMethod) => string;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  // Both accessToken and user live strictly in React memory — never in localStorage/sessionStorage/JS cookies
  const [user, setUser] = useState<UserProfile | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const applySession = useCallback((session: AuthTokenResponse) => {
    setUser(session.user);
    setAccessToken(session.access_token);
  }, []);

  const clearSession = useCallback(() => {
    setUser(null);
    setAccessToken(null);
    try {
      localStorage.removeItem(LEGACY_REFRESH_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    // Purge any legacy refresh token from earlier versions immediately
    try {
      localStorage.removeItem(LEGACY_REFRESH_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    registerAuthRefreshHandler(async () => {
      try {
        const session = await refreshSession();
        applySession(session);
        return session.access_token;
      } catch {
        clearSession();
        return null;
      }
    });
    return () => {
      registerAuthRefreshHandler(null);
    };
  }, [applySession, clearSession]);

  // Proactive silent refresh every 12 minutes (access tokens expire at 15 min)
  useEffect(() => {
    if (!accessToken) return;
    const interval = window.setInterval(() => {
      void refreshSession()
        .then((session) => applySession(session))
        .catch(() => {
          // 401 retry handler will clear session if HttpOnly refresh cookie is no longer valid
        });
    }, 12 * 60_000);
    return () => window.clearInterval(interval);
  }, [accessToken, applySession]);

  useEffect(() => {
    let active = true;
    refreshSession()
      .then((session) => {
        if (active) applySession(session);
      })
      .catch(() => {
        if (active) clearSession();
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [applySession, clearSession]);

  const login = useCallback(
    async (email: string, password: string): Promise<LoginResult> => {
      const response = await loginUser(email, password);
      if ("requires_2fa" in response) {
        return response;
      }
      applySession(response);
      return { requires_2fa: false };
    },
    [applySession]
  );

  const verify2FA = useCallback(
    async (
      twoFactorToken: string,
      code: string,
      method?: "totp" | "email_otp"
    ) => {
      const session = await verifyTwoFactorLogin(twoFactorToken, code, method);
      applySession(session);
    },
    [applySession]
  );

  const verifyPasskey2FA = useCallback(
    async (twoFactorToken: string, assertion: AssertionResult) => {
      const session = await verifyPasskeyMfa(twoFactorToken, assertion);
      applySession(session);
    },
    [applySession]
  );

  const signup = useCallback(
    async (email: string, password: string) => {
      const session = await signupUser(email, password);
      applySession(session);
    },
    [applySession]
  );

  const completeOAuthSession = useCallback(async () => {
    const session = await refreshSession();
    applySession(session);
  }, [applySession]);

  const logout = useCallback(async () => {
    if (accessToken) {
      try {
        await logoutUser(accessToken);
      } catch {
        // Clear in-memory session even if token already expired
      }
    }
    clearSession();
  }, [accessToken, clearSession]);

  const getMethodLabel = useCallback((method: MfaMethod) => {
    if (method === "passkey") return "Passkey";
    if (method === "totp") return "Authenticator App";
    return "Email OTP";
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        isLoading,
        login,
        verify2FA,
        verifyPasskey2FA,
        signup,
        applySession,
        completeOAuthSession,
        setUserProfile: setUser,
        logout,
        getMethodLabel,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
