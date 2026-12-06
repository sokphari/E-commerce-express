import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api, getStoredUser, setStoredSession } from "../api/client";
import { AuthContext } from "./auth-context";

export function AuthProvider({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState(() => getStoredUser());

  useEffect(() => {
    function handleExpiredSession() {
      setUser(null);
      navigate("/login", { replace: true, state: { from: `${location.pathname}${location.search}` } });
    }
    window.addEventListener("phonehub:session-expired", handleExpiredSession);
    return () => window.removeEventListener("phonehub:session-expired", handleExpiredSession);
  }, [location.pathname, location.search, navigate]);

  async function login(input) {
    const response = await api.login(input);
    setStoredSession(response.data);
    setUser(response.data.user);
    return response.data.user;
  }

  async function register(input) {
    const response = await api.register(input);
    setStoredSession(response.data);
    setUser(response.data.user);
    return response.data.user;
  }

  function logout() {
    setStoredSession(null);
    setUser(null);
  }

  const value = useMemo(() => ({ user, login, register, logout }), [user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
