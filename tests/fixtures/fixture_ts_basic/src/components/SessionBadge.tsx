import { createSession } from "../session_store";

export function SessionBadge(props: { token: string }) {
  const session = createSession(props.token, "u_1");
  return session.userId;
}
