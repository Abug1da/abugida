import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  fetchOptions: {
    // Someone who is turned away for trying too often gets told how long the wait is. The server only
    // says so in a header, which the forms never see.
    onResponse({ response }) {
      const seconds = Number(response.headers.get("X-Retry-After"));
      if (response.status !== 429 || !(seconds > 0)) return;
      const minutes = Math.ceil(seconds / 60);
      const message = `Too many tries. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
      return new Response(JSON.stringify({ message }), response);
    },
  },
});
