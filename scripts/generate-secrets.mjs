#!/usr/bin/env node
/**
 * Generates three distinct 256-bit cryptographic hex secrets required by Afaq:
 *   - BETTER_AUTH_SECRET   (Vercel apps/web only)
 *   - WISP_TICKET_SECRET   (Shared between Vercel apps/web and Render apps/gateway)
 *   - GATEWAY_INTERNAL_KEY (Shared between Vercel apps/web and Render apps/gateway)
 */
import { randomBytes } from "node:crypto";

const betterAuthSecret = randomBytes(32).toString("hex");
const wispTicketSecret = randomBytes(32).toString("hex");
const gatewayInternalKey = randomBytes(32).toString("hex");

console.log("# Paste these unique secrets into your hosting dashboards (never commit them):");
console.log(`BETTER_AUTH_SECRET=${betterAuthSecret}`);
console.log(`WISP_TICKET_SECRET=${wispTicketSecret}`);
console.log(`GATEWAY_INTERNAL_KEY=${gatewayInternalKey}`);
