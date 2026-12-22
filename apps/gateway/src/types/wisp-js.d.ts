declare module "@mercuryworkshop/wisp-js/server" {
  import type WebSocket from "ws";

  export namespace logging {
    export const DEBUG: number;
    export const INFO: number;
    export const WARN: number;
    export const ERROR: number;
    export const NONE: number;
    export function set_level(level: number): void;
  }

  export namespace packet {
    export const packet_types: {
      readonly CONNECT: 1;
      readonly DATA: 2;
      readonly CONTINUE: 3;
      readonly CLOSE: 4;
      readonly INFO: 5;
    };

    export const stream_types: {
      readonly TCP: 1;
      readonly UDP: 2;
    };

    export const close_reasons: {
      readonly Unknown: 1;
      readonly Voluntary: 2;
      readonly NetworkError: 3;
      readonly IncompatibleExtensions: 4;
      readonly InvalidInfo: 65;
      readonly UnreachableHost: 66;
      readonly NoResponse: 67;
      readonly ConnRefused: 68;
      readonly TransferTimeout: 71;
      readonly HostBlocked: 72;
      readonly ConnThrottled: 73;
      readonly ClientError: 129;
      readonly AuthBadPassword: 192;
      readonly AuthBadSignature: 193;
      readonly AuthMissingCredentials: 194;
    };

    export class WispBuffer {
      readonly size: number;
      readonly bytes: Uint8Array;
      readonly view: DataView;
      constructor(input: Uint8Array | number | string);
      get_string(): string;
    }

    export class ConnectPayload {
      static readonly type: 1;
      readonly stream_type: number;
      readonly port: number;
      readonly hostname: string;
      constructor(params: { stream_type: number; port: number; hostname: string });
      serialize(): WispBuffer;
    }

    export class DataPayload {
      static readonly type: 2;
      readonly data: WispBuffer;
      constructor(params: { data: WispBuffer });
      serialize(): WispBuffer;
    }

    export class ContinuePayload {
      static readonly type: 3;
      readonly buffer_remaining: number;
      constructor(params: { buffer_remaining: number });
      serialize(): WispBuffer;
    }

    export class ClosePayload {
      static readonly type: 4;
      readonly reason: number;
      constructor(params: { reason: number });
      serialize(): WispBuffer;
    }

    export class InfoPayload {
      static readonly type: 5;
      readonly major_ver: number;
      readonly minor_ver: number;
      readonly extensions: WispBuffer;
      constructor(params: {
        major_ver: number;
        minor_ver: number;
        extensions: WispBuffer;
      });
      serialize(): WispBuffer;
    }

    export class WispPacket {
      readonly type: number;
      readonly stream_id: number;
      readonly payload:
        | ConnectPayload
        | DataPayload
        | ContinuePayload
        | ClosePayload
        | InfoPayload;
      constructor(params: {
        type: number;
        stream_id: number;
        payload:
          | ConnectPayload
          | DataPayload
          | ContinuePayload
          | ClosePayload
          | InfoPayload;
      });
      static parse_all(buffer: WispBuffer): WispPacket;
      serialize(): WispBuffer;
    }
  }

  export namespace server {
    export interface WispServerOptions {
      hostname_blacklist: RegExp[] | null;
      hostname_whitelist: RegExp[] | null;
      port_blacklist: Array<number | [number, number]> | null;
      port_whitelist: Array<number | [number, number]> | null;
      allow_direct_ip: boolean;
      allow_private_ips: boolean;
      allow_loopback_ips: boolean;
      allow_udp_streams: boolean;
      allow_tcp_streams: boolean;
      dns_ttl: number;
      send_buffer_size: number;
      wisp_version: number;
      wisp_motd: string | null;
    }

    export const options: WispServerOptions;

    export interface WispSocketLike {
      readonly hostname: string;
      readonly port: number;
      connect(pinnedIp?: string | null): Promise<void>;
      recv(): Promise<Uint8Array | Buffer | null | undefined>;
      send(data: Uint8Array | Buffer): Promise<void>;
      close(): Promise<void> | void;
      pause(): void;
      resume(): void;
    }

    export class ServerStream {
      readonly conn: ServerConnection;
      readonly stream_id: number;
      readonly stream_type: number;
      readonly socket: WispSocketLike;
      constructor(
        conn: ServerConnection,
        stream_id: number,
        stream_type: number,
        socket: WispSocketLike,
      );
      setup(pinnedIp: string): Promise<void>;
      close_buffers(): Promise<void>;
      close(reason?: number): Promise<void>;
      put_data(data: Uint8Array): Promise<void>;
    }

    export class ServerConnection {
      readonly conn_id: string;
      readonly streams: Record<number, ServerStream>;
      readonly ws: {
        readonly ws: WebSocket;
        send(data: packet.WispPacket | Uint8Array): Promise<void>;
        close(code?: number, reason?: string): void;
      };
      constructor(
        ws: WebSocket,
        path: string,
        opts?: {
          TCPSocket?: new (hostname: string, port: number) => WispSocketLike;
          UDPSocket?: new (hostname: string, port: number) => WispSocketLike;
          ping_interval?: number;
          wisp_version?: number;
          wisp_extensions?: unknown[];
        },
      );
      setup(): Promise<void>;
      run(): Promise<void>;
      create_stream(
        stream_id: number,
        type: number,
        hostname: string,
        port: number,
      ): void;
      close_stream(
        stream_id: number,
        reason?: number | null,
        send_packet?: boolean,
      ): Promise<void>;
      send_close_packet(stream_id: number, reason: number): Promise<void>;
      cleanup(): Promise<void>;
    }
  }
}
