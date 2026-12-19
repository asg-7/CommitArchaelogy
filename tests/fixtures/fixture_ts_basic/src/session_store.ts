export interface SessionState {
  token: string;
  userId: string;
}

export function createSession(token: string, userId: string): SessionState {
  return { token, userId };
}

export function clearSession(): SessionState {
  return { token: "", userId: "" };
}

export function hasSession(state: SessionState): boolean {
  return state.token.length > 0;
}
