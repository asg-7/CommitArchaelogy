import { createSession, clearSession } from "./session_store";

test("createSession sets token", () => {
  const s = createSession("abc", "u1");
  if (!s.token) throw new Error("missing");
});

test("clearSession resets state", () => {
  const s = clearSession();
  if (s.token !== "") throw new Error("not empty");
});
