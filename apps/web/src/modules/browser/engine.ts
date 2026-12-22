"use client";

import type { ProxyTransport } from "@mercuryworkshop/proxy-transports";
import {
  isDownloadableResponse,
  parseContentDispositionFilename,
  sanitizeDownloadFilename,
} from "./downloads";
import type { DownloadRecord, ProxyTransportId } from "./storage";
import { isTrackerHostname } from "./trackers";

export type EngineStatus =
  | "idle"
  | "registering_sw"
  | "authenticating"
  | "loading_engine"
  | "ready"
  | "auth_required"
  | "error";

export interface EngineSnapshot {
  readonly status: EngineStatus;
  readonly transport: ProxyTransportId;
  readonly swActive: boolean;
  readonly ticketExpiresAt: string | null;
  readonly ticketRefreshCount: number;
  readonly retryAttempt: number;
  readonly errorMessage: string | null;
}

export interface ProxyPrivacyConfig {
  readonly blockTrackers: boolean;
  readonly stripReferer: boolean;
}

export interface ProxyFrameCallbacks {
  readonly onUrlObserved?: (targetUrl: string) => void;
  readonly onDownloadUpdate?: (record: DownloadRecord) => void;
  readonly onTrackerBlocked?: () => void;
  readonly getMaxDownloadBytes: () => number;
  readonly getPrivacyConfig?: () => ProxyPrivacyConfig;
}

export interface ManagedProxyFrame {
  readonly go: (url: string) => void;
  readonly back: () => void;
  readonly forward: () => void;
  readonly reload: () => void;
  readonly getCurrentTargetUrl: () => string | null;
}

interface ScramjetGlobalApi {
  readonly versionInfo: { readonly version: string };
  readonly Tap: {
    tap(
      hook: unknown,
      callback: (
        context: {
          request: { rawDestination: string; rawUrl: URL };
          parsed: { url: URL; destination: string };
        },
        props: {
          init?: { headers?: [string, string][] };
          url?: URL;
          earlyResponse?: Response;
          response?: {
            body: BodyInit | ReadableStream<Uint8Array> | ArrayBuffer | Blob | string;
            headers: {
              get(name: string): string | null;
              toRawHeaders(): [string, string][];
            };
            status: number;
            statusText: string;
          };
        },
      ) => void | Promise<void>,
    ): void;
  };
  readonly ScramjetHeaders: {
    fromRawHeaders(raw: [string, string][]): unknown;
  };
  readonly unrewriteUrl: (url: string, context: unknown) => string;
}

interface ScramjetFrameApi {
  readonly element: HTMLIFrameElement;
  readonly prefix: string;
  readonly context: unknown;
  readonly hooks: {
    readonly fetch: {
      readonly request: unknown;
      readonly response: unknown;
    };
  };
  go(url: string): void;
  back(): void;
  forward(): void;
  reload(): void;
}

interface ScramjetControllerInstance {
  wait(): Promise<void>;
  setTransport(transport: ProxyTransport): void;
  createFrame(element?: HTMLIFrameElement): ScramjetFrameApi;
}

interface ScramjetControllerGlobalApi {
  readonly Controller: new (init: {
    serviceworker: ServiceWorker;
    transport: ProxyTransport;
    config?: {
      prefix?: string;
      scramjetPath?: string;
      injectPath?: string;
      wasmPath?: string;
    };
  }) => ScramjetControllerInstance;
}

interface TicketApiResponse {
  readonly ticket: string;
  readonly gatewayWsUrl: string;
  readonly expiresAt: string;
  readonly ttlSeconds: number;
}

declare global {
  interface Window {
    $scramjet?: ScramjetGlobalApi;
    $scramjetController?: ScramjetControllerGlobalApi;
  }
}

const MAX_AUTO_RETRIES = 5;

function loadClassicScriptOnce(src: string): Promise<void> {
  const existing = document.querySelector<HTMLScriptElement>(
    `script[data-afaq-src="${src}"]`,
  );
  if (existing) {
    if (existing.dataset.loaded === "true") {
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => reject(new Error(`Failed to load ${src}`)),
        { once: true },
      );
    });
  }

  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = false;
    script.dataset.afaqSrc = src;
    script.addEventListener(
      "load",
      () => {
        script.dataset.loaded = "true";
        resolve();
      },
      { once: true },
    );
    script.addEventListener(
      "error",
      () => reject(new Error(`Failed to load ${src}`)),
      { once: true },
    );
    document.head.appendChild(script);
  });
}

async function loadRuntimeEsmModule(url: string): Promise<Record<string, unknown>> {
  return (await import(/* webpackIgnore: true */ url)) as Record<string, unknown>;
}

async function createTransportInstance(
  transportId: ProxyTransportId,
  wispUrl: string,
): Promise<ProxyTransport> {
  if (transportId === "epoxy") {
    const mod = (await loadRuntimeEsmModule(
      "/scramjet/epoxy-transport.mjs",
    )) as {
      default: new (opts: { wisp: string; wisp_v2?: boolean }) => ProxyTransport;
    };
    const EpoxyClient = mod.default;
    const instance = new EpoxyClient({ wisp: wispUrl, wisp_v2: false });
    await instance.init();
    return instance;
  }

  const mod = (await loadRuntimeEsmModule(
    "/scramjet/libcurl-transport.mjs",
  )) as {
    LibcurlClient?: new (opts: { wisp: string }) => ProxyTransport;
    default?: new (opts: { wisp: string }) => ProxyTransport;
  };
  const Libcurl = mod.LibcurlClient ?? mod.default;
  if (!Libcurl) {
    throw new Error("LibcurlClient export missing from libcurl-transport");
  }
  const instance = new Libcurl({ wisp: wispUrl });
  await instance.init();
  return instance;
}

async function fetchWispTicket(): Promise<
  | { readonly ok: true; readonly data: TicketApiResponse }
  | { readonly ok: false; readonly status: number; readonly error: string }
> {
  const response = await fetch("/api/proxy/ticket", {
    method: "POST",
    credentials: "include",
    cache: "no-store",
  });

  if (!response.ok) {
    let errorCode = `http_${response.status}`;
    try {
      const json = (await response.json()) as { error?: string };
      if (json.error) errorCode = json.error;
    } catch {
      // Ignore non-JSON bodies
    }
    return { ok: false, status: response.status, error: errorCode };
  }

  const data = (await response.json()) as TicketApiResponse;
  return { ok: true, data };
}

function triggerBrowserFileDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 15_000);
}

/**
 * Coordinates Service Worker registration, Scramjet v2 WASM + Controller boot,
 * Libcurl/Epoxy Wisp transport lifecycle, automatic ticket rotation, and
 * streaming download interception without blocking the UI thread.
 */
export class ScramjetBrowserEngine {
  private controller: ScramjetControllerInstance | null = null;
  private refreshTimer: number | null = null;
  private retryTimer: number | null = null;
  private disposed = false;
  private bootPromise: Promise<boolean> | null = null;

  private snapshot: EngineSnapshot;
  private readonly listeners = new Set<(snap: EngineSnapshot) => void>();

  constructor(initialTransport: ProxyTransportId = "libcurl") {
    this.snapshot = {
      status: "idle",
      transport: initialTransport,
      swActive: false,
      ticketExpiresAt: null,
      ticketRefreshCount: 0,
      retryAttempt: 0,
      errorMessage: null,
    };
  }

  getSnapshot(): EngineSnapshot {
    return this.snapshot;
  }

  subscribe(listener: (snap: EngineSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(patch: Partial<EngineSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  async initialize(transportOverride?: ProxyTransportId): Promise<boolean> {
    if (transportOverride) {
      this.emit({ transport: transportOverride });
    }
    if (this.controller && this.snapshot.status === "ready") {
      return true;
    }
    if (this.bootPromise) {
      return this.bootPromise;
    }

    this.bootPromise = this.runInitialize().finally(() => {
      this.bootPromise = null;
    });
    return this.bootPromise;
  }

  private async runInitialize(): Promise<boolean> {
    if (this.disposed) return false;
    this.clearTimers();

    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      this.emit({
        status: "error",
        errorMessage: "Service Workers are not supported in this browser context.",
      });
      return false;
    }

    try {
      // 1. Register Service Worker (non-blocking UI)
      this.emit({ status: "registering_sw", errorMessage: null });
      const registration = await navigator.serviceWorker.register("/sw.js", {
        scope: "/",
      });
      await navigator.serviceWorker.ready;
      const activeWorker =
        registration.active ?? registration.waiting ?? registration.installing;

      if (!activeWorker) {
        throw new Error("Service Worker failed to reach active state");
      }
      this.emit({ swActive: true });

      // 2. Request short-lived HMAC-SHA256 Wisp ticket from authenticated session
      this.emit({ status: "authenticating" });
      const ticketResult = await fetchWispTicket();
      if (!ticketResult.ok) {
        if (ticketResult.status === 401 || ticketResult.status === 403) {
          this.emit({
            status: "auth_required",
            errorMessage: ticketResult.error,
          });
          return false;
        }
        throw new Error(`Ticket request failed (${ticketResult.error})`);
      }

      // 3. Load Scramjet 2.1.0 + Controller scripts + chosen WASM transport
      this.emit({ status: "loading_engine" });
      await loadClassicScriptOnce("/scramjet/scramjet.js");
      await loadClassicScriptOnce("/scramjet/controller.api.js");

      const controllerApi = window.$scramjetController;
      if (!controllerApi) {
        throw new Error("Scramjet controller failed to initialize on window");
      }

      const wispUrl = this.buildWispUrl(ticketResult.data);
      const transport = await createTransportInstance(
        this.snapshot.transport,
        wispUrl,
      );

      const controller = new controllerApi.Controller({
        serviceworker: activeWorker,
        transport,
        config: {
          prefix: "/~/sj/",
          scramjetPath: "/scramjet/scramjet.js",
          injectPath: "/scramjet/controller.inject.js",
          wasmPath: "/scramjet/scramjet.wasm",
        },
      });
      await controller.wait();

      this.controller = controller;
      this.emit({
        status: "ready",
        ticketExpiresAt: ticketResult.data.expiresAt,
        retryAttempt: 0,
        errorMessage: null,
      });

      this.scheduleTicketRefresh(ticketResult.data.ttlSeconds);
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Proxy initialization failed";
      const nextRetry = this.snapshot.retryAttempt + 1;
      this.emit({
        status: "error",
        retryAttempt: nextRetry,
        errorMessage: message,
      });

      if (!this.disposed && nextRetry <= MAX_AUTO_RETRIES) {
        const delayMs = Math.min(10_000, 1_500 * 2 ** (nextRetry - 1));
        this.retryTimer = window.setTimeout(() => {
          void this.initialize();
        }, delayMs);
      }
      return false;
    }
  }

  async switchTransport(nextTransport: ProxyTransportId): Promise<boolean> {
    this.emit({ transport: nextTransport });
    if (!this.controller) {
      return this.initialize(nextTransport);
    }
    return this.refreshTicketAndSwapTransport();
  }

  async refreshTicketAndSwapTransport(): Promise<boolean> {
    if (this.disposed || !this.controller) return false;
    try {
      const ticketResult = await fetchWispTicket();
      if (!ticketResult.ok) {
        if (ticketResult.status === 401 || ticketResult.status === 403) {
          this.emit({
            status: "auth_required",
            errorMessage: ticketResult.error,
          });
        }
        return false;
      }

      const wispUrl = this.buildWispUrl(ticketResult.data);
      const nextTransport = await createTransportInstance(
        this.snapshot.transport,
        wispUrl,
      );
      this.controller.setTransport(nextTransport);
      this.emit({
        status: "ready",
        ticketExpiresAt: ticketResult.data.expiresAt,
        ticketRefreshCount: this.snapshot.ticketRefreshCount + 1,
        errorMessage: null,
      });
      this.scheduleTicketRefresh(ticketResult.data.ttlSeconds);
      return true;
    } catch {
      return false;
    }
  }

  attachFrame(
    iframeElement: HTMLIFrameElement,
    callbacks: ProxyFrameCallbacks,
  ): ManagedProxyFrame {
    if (!this.controller || !window.$scramjet) {
      throw new Error("Scramjet engine is not ready yet");
    }

    const sj = window.$scramjet;
    const frame = this.controller.createFrame(iframeElement);

    // 1. Enforce live privacy preferences (Tracker Blocking & Referer Stripping) before network fetch
    sj.Tap.tap(frame.hooks.fetch.request, (context, props) => {
      const privacy = callbacks.getPrivacyConfig?.() ?? {
        blockTrackers: true,
        stripReferer: true,
      };

      const targetHost = (props.url ?? context.parsed.url).hostname;
      if (privacy.blockTrackers && isTrackerHostname(targetHost)) {
        props.earlyResponse = new Response(null, {
          status: 204,
          statusText: "Blocked Tracker",
        });
        callbacks.onTrackerBlocked?.();
        return;
      }

      if (privacy.stripReferer && props.init?.headers) {
        props.init.headers = props.init.headers.filter(
          ([headerName]) => headerName.toLowerCase() !== "referer",
        );
      }
    });

    // 2. Hook into Scramjet's response tap for navigation tracking + streaming downloads
    sj.Tap.tap(frame.hooks.fetch.response, async (context, props) => {
      if (!props.response) return;
      const destination = context.parsed.destination || context.request.rawDestination;
      const targetUrl = context.parsed.url.href;

      const contentDisposition = props.response.headers.get("content-disposition");
      const contentType = props.response.headers.get("content-type");
      const contentLengthHeader = props.response.headers.get("content-length");
      const declaredLength = contentLengthHeader
        ? Number.parseInt(contentLengthHeader, 10)
        : null;
      const totalBytes =
        declaredLength !== null && Number.isFinite(declaredLength) && declaredLength >= 0
          ? declaredLength
          : null;

      if (
        (destination === "document" || destination === "iframe") &&
        isDownloadableResponse(contentDisposition, contentType)
      ) {
        const downloadId = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const rawFilename = parseContentDispositionFilename(contentDisposition);
        const filename = sanitizeDownloadFilename(rawFilename, targetUrl);
        const mimeType =
          (contentType ?? "application/octet-stream").split(";", 1)[0]?.trim() ||
          "application/octet-stream";
        const maxBytes = callbacks.getMaxDownloadBytes();
        const startedAt = Date.now();

        if (totalBytes !== null && totalBytes > maxBytes) {
          callbacks.onDownloadUpdate?.({
            id: downloadId,
            filename,
            sourceUrl: targetUrl,
            mimeType,
            bytesReceived: 0,
            totalBytes,
            status: "blocked_size",
            errorMessage: "File exceeds configured maximum download limit",
            startedAt,
            completedAt: Date.now(),
          });
          props.response = {
            body: "",
            status: 204,
            statusText: "No Content",
            headers: sj.ScramjetHeaders.fromRawHeaders([]) as typeof props.response.headers,
          };
          return;
        }

        callbacks.onDownloadUpdate?.({
          id: downloadId,
          filename,
          sourceUrl: targetUrl,
          mimeType,
          bytesReceived: 0,
          totalBytes,
          status: "in_progress",
          startedAt,
        });

        try {
          const chunks: Uint8Array<ArrayBuffer>[] = [];
          let bytesReceived = 0;

          if (props.response.body instanceof ReadableStream) {
            const reader = props.response.body.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                bytesReceived += value.byteLength;
                if (bytesReceived > maxBytes) {
                  await reader.cancel("max_download_size_exceeded");
                  callbacks.onDownloadUpdate?.({
                    id: downloadId,
                    filename,
                    sourceUrl: targetUrl,
                    mimeType,
                    bytesReceived,
                    totalBytes,
                    status: "blocked_size",
                    errorMessage: "Download aborted: exceeded maximum size limit",
                    startedAt,
                    completedAt: Date.now(),
                  });
                  props.response = {
                    body: "",
                    status: 204,
                    statusText: "No Content",
                    headers: sj.ScramjetHeaders.fromRawHeaders([]) as typeof props.response.headers,
                  };
                  return;
                }
                const copy = new Uint8Array(new ArrayBuffer(value.byteLength));
                copy.set(value);
                chunks.push(copy);
                callbacks.onDownloadUpdate?.({
                  id: downloadId,
                  filename,
                  sourceUrl: targetUrl,
                  mimeType,
                  bytesReceived,
                  totalBytes,
                  status: "in_progress",
                  startedAt,
                });
              }
            }
          } else if (props.response.body instanceof ArrayBuffer) {
            const view = new Uint8Array(props.response.body.slice(0));
            bytesReceived = view.byteLength;
            chunks.push(view);
          } else if (props.response.body instanceof Blob) {
            const buf = await props.response.body.arrayBuffer();
            const view = new Uint8Array(buf);
            bytesReceived = view.byteLength;
            chunks.push(view);
          } else if (typeof props.response.body === "string") {
            const encoded = new TextEncoder().encode(props.response.body);
            const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength));
            copy.set(encoded);
            bytesReceived = copy.byteLength;
            chunks.push(copy);
          }

          const blob = new Blob(chunks, { type: mimeType });
          triggerBrowserFileDownload(blob, filename);

          callbacks.onDownloadUpdate?.({
            id: downloadId,
            filename,
            sourceUrl: targetUrl,
            mimeType,
            bytesReceived,
            totalBytes: totalBytes ?? bytesReceived,
            status: "completed",
            startedAt,
            completedAt: Date.now(),
          });
        } catch (err) {
          callbacks.onDownloadUpdate?.({
            id: downloadId,
            filename,
            sourceUrl: targetUrl,
            mimeType,
            bytesReceived: 0,
            totalBytes,
            status: "failed",
            errorMessage: err instanceof Error ? err.message : "Download failed",
            startedAt,
            completedAt: Date.now(),
          });
        }

        // Return 204 so the iframe stays on the current document cleanly.
        props.response = {
          body: "",
          status: 204,
          statusText: "No Content",
          headers: sj.ScramjetHeaders.fromRawHeaders([]) as typeof props.response.headers,
        };
        return;
      }

      if (destination === "document" || destination === "iframe") {
        callbacks.onUrlObserved?.(targetUrl);
      }
    });

    return {
      go(url: string) {
        frame.go(url);
      },
      back() {
        frame.back();
      },
      forward() {
        frame.forward();
      },
      reload() {
        frame.reload();
      },
      getCurrentTargetUrl() {
        try {
          const href = iframeElement.contentWindow?.location.href;
          if (!href || href === "about:blank") return null;
          if (href.includes(frame.prefix)) {
            return sj.unrewriteUrl(href, frame.context);
          }
          return null;
        } catch {
          return null;
        }
      },
    };
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
    this.listeners.clear();
  }

  private buildWispUrl(ticketData: TicketApiResponse): string {
    // Path-encoded ticket ending with "/" ensures full compatibility with libcurl & epoxy Wisp URL parsing.
    const base = ticketData.gatewayWsUrl.replace(/\/+$/, "");
    return `${base}/wisp/t/${encodeURIComponent(ticketData.ticket)}/`;
  }

  private scheduleTicketRefresh(ttlSeconds: number): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
    }
    const refreshDelayMs = Math.max(
      15_000,
      Math.floor(ttlSeconds * 0.75) * 1_000,
    );
    this.refreshTimer = window.setTimeout(() => {
      void this.refreshTicketAndSwapTransport();
    }, refreshDelayMs);
  }

  private clearTimers(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }
}
