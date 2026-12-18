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
  type UserProfile,
  loginUser,
  logoutUser,
  refreshSession,
  signupUser,
} from "../lib/api";

const REFRESH_TOKEN_STORAGE_KEY = "candlemind_refresh_token";

interface AuthContextValue {
  user: UserProfile | null;
  accessToken: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string) => Promise<void>;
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

  // Restore session across page reloads using stored refresh token (FR-6)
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
    async (email: string, password: string) => {
      const session = await loginUser(email, password);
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

  const logout = useCallback(async () => {
    const storedRefresh = localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
    if (accessToken && storedRefresh) {
      try {
        await logoutUser(accessToken, storedRefresh);
      } catch {
        // Clear local session even if the token was already expired
      }
    }
    clearSession();
  }, [accessToken, clearSession]);

  return (
    <AuthContext.Provider
      value={{ user, accessToken, isLoading, login, signup, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
