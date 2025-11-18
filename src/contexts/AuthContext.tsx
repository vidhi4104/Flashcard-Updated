import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { authAPI } from '../utils/api';

interface User {
  id: string;
  email: string;
  name: string;
  stats?: {
    streak: number;
    total_cards: number;
    level: number;
    total_decks: number;
    cards_studied_today: number;
  };
}

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, name: string) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  // Check for existing session on mount
  useEffect(() => {
    checkSession();
  }, []);

  const checkSession = async () => {
    try {
      const session = authAPI.getSession();
      if (session && session.access_token) {
        try {
          const response = await authAPI.getCurrentUser();
          if (response.success && response.user) {
            setUser(response.user);
            setIsAuthenticated(true);
          } else {
            authAPI.logout();
          }
        } catch (fetchError) {
          // If backend is not available, just clear the session silently
          console.warn('Could not reach backend, clearing local session');
          authAPI.logout();
        }
      }
    } catch (error) {
      console.warn('Session check failed, continuing as unauthenticated:', error);
      authAPI.logout();
    } finally {
      setIsLoading(false);
    }
  };

  const login = async (email: string, password: string) => {
    try {
      const response = await authAPI.login(email, password);
      if (response.success) {
        // Fetch full user data
        const userResponse = await authAPI.getCurrentUser();
        if (userResponse.success) {
          setUser(userResponse.user);
          setIsAuthenticated(true);
        }
      }
    } catch (error: any) {
      console.error('Login error:', error);
      // Provide user-friendly error messages
      if (error.message?.toLowerCase().includes('fetch')) {
        throw new Error('Cannot reach server. Please check your connection and try again.');
      }
      throw error;
    }
  };

  const signup = async (email: string, password: string, name: string) => {
    try {
      const response = await authAPI.signup(email, password, name);
      if (response.success) {
        // If auto-login was successful (access_token provided), fetch user data
        if (response.access_token) {
          const userResponse = await authAPI.getCurrentUser();
          if (userResponse.success && userResponse.user) {
            setUser(userResponse.user);
            setIsAuthenticated(true);
          }
        } else {
          // No auto-login, user needs to sign in manually
          throw new Error('Account created. Please sign in.');
        }
      }
    } catch (error: any) {
      console.error('Signup error:', error);
      // Provide user-friendly error messages
      if (error.message?.toLowerCase().includes('fetch')) {
        throw new Error('Cannot reach server. Please check your connection and try again.');
      }
      throw error;
    }
  };

  const logout = () => {
    authAPI.logout();
    setUser(null);
    setIsAuthenticated(false);
  };

  const refreshUser = async () => {
    try {
      const response = await authAPI.getCurrentUser();
      if (response.success) {
        setUser(response.user);
      }
    } catch (error) {
      console.error('Error refreshing user:', error);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated,
        login,
        signup,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}