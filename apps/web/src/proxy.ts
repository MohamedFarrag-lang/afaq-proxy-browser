import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

export default createMiddleware(routing);

export const config = {
  // Exclude API routes, Next.js internals, static files, and future Scramjet SW prefix (/~/sj).
  matcher: ["/((?!api|trpc|_next|_vercel|~/sj|.*\\..*).*)"],
};
