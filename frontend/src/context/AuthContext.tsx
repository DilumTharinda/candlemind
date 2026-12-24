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
  type TwoFactorChallengeResponse,
  type UserProfile,
  loginUser,
  logoutUser,
  refreshSession,
  registerAuthRefreshHandler,
  signupUser,
  verifyTwoFactorLogin,
} from "../lib/api";

const REFRESH_TOKEN_STORAGE_KEY = "candlemind_refresh_token";

export type LoginResult =
  | { requires_2fa: false }
  | TwoFactorChallengeResponse;

interface AuthContextValue {
  user: UserProfile | null;
  accessToken: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  verify2FA: (twoFactorToken: string, code: string) => Promise<void>;
  signup: (email: string, password: string) => Promise<void>;
  completeOAuthWithRefreshToken: (refreshToken: string) => Promise<void>;
  setUserProfile: (profile: UserProfile) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const applySession = useCallback((session: AuthTokenResponse) => {
    setUser(session.user);
    setAccessToken(session.access_token);
    localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, session.refresh_token);
  }, []);

  const clearSession = useCallback(() => {
    setUser(null);
    setAccessToken(null);
    localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
  }, []);

  useEffect(() => {
    registerAuthRefreshHandler(async () => {
      const storedRefresh = localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
      if (!storedRefresh) {
        clearSession();
        return null;
      }
      try {
        const session = await refreshSession(storedRefresh);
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
      const storedRefresh = localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
      if (!storedRefresh) return;
      void refreshSession(storedRefresh)
        .then((session) => applySession(session))
        .catch(() => {
          // 401 retry handler will clear session if refresh token is no longer valid
        });
    }, 12 * 60_000);
    return () => window.clearInterval(interval);
  }, [accessToken, applySession]);

  useEffect(() => {
    let active = true;
    const storedRefresh = localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);

    if (!storedRefresh) {
      setIsLoading(false);
      return;
    }

    refreshSession(storedRefresh)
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
    async (twoFactorToken: string, code: string) => {
      const session = await verifyTwoFactorLogin(twoFactorToken, code);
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

  const completeOAuthWithRefreshToken = useCallback(
    async (refreshToken: string) => {
      const session = await refreshSession(refreshToken);
      applySession(session);
    },
    [applySession]
  );

  const logout = useCallback(async () => {
    const storedRefresh = localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
    if (accessToken && storedRefresh) {
      try {
        await logoutUser(accessToken, storedRefresh);
      } catch {
        // Clear local session even if token already expired
      }
    }
    clearSession();
  }, [accessToken, clearSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        isLoading,
        login,
        verify2FA,
        signup,
        completeOAuthWithRefreshToken,
        setUserProfile: setUser,
        logout,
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
