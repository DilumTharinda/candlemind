import { Navigate } from "react-router-dom";
import type { ReactNode } from "react";

import { FullScreenSessionSkeleton } from "./LoadingSkeletons";
import { useAuth } from "../context/AuthContext";

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <FullScreenSessionSkeleton label="Verifying your session..." />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}
