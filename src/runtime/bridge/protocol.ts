export type RpcErrorCode =
  | 'INSTANCE_INACTIVE'
  | 'PERMISSION_DENIED'
  | 'INVALID_METHOD'
  | 'INVALID_PARAMS'
  | 'RATE_LIMITED'
  | 'EXECUTION_ERROR';

export interface RpcRequest {
  kind: 'tb:rpc-req';
  id: number;
  method: string;
  params?: unknown;
}

export interface RpcResponse {
  kind: 'tb:rpc-res';
  id: number;
  ok: boolean;
  result?: unknown;
  error?: { code: RpcErrorCode; message: string };
}

export interface RpcHostEvent {
  kind: 'tb:host-event';
  event: 'theme' | 'suspend' | 'resume' | 'before-close' | 'ping' | 'menu-action';
  payload?: unknown;
}

export interface RpcAppIntentRequest {
  kind: 'tb:host-intent';
  id: number;
  action: string;
  payload?: unknown;
}

export interface RpcAppIntentResponse {
  kind: 'tb:app-intent-res';
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface RpcAppLogFrame {
  kind: 'tb:app-log';
  level: 'info' | 'warn' | 'error';
  message: string;
  detail?: string;
}

export interface RpcPongFrame {
  kind: 'tb:pong';
}

export interface RpcReadyFrame {
  kind: 'tb:ready';
}

export class BridgeRpcError extends Error {
  readonly code: RpcErrorCode;

  constructor(code: RpcErrorCode, message: string) {
    super(message);
    this.name = 'BridgeRpcError';
    this.code = code;
  }
}
