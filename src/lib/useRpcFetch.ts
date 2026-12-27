"use client";
/**
 * useRpcFetch — React hook that wraps rpcFetch with toast notifications.
 *
 * On a 429 rate-limit it shows:
 *   "Rate limited — retrying in Xs"
 * The message updates every second as the countdown progresses.
 * On successful retry the toast is dismissed and a brief success notice shown.
 */
import { useCallback, useEffect, useRef } from "react";
import { rpcFetch, type RpcClientOptions } from "./rpcClient";
import { useToast } from "./toast";

const RATE_LIMIT_TOAST_KEY = "rpc-rate-limit";

interface RpcToastState {
  countdowns: Map<symbol, number>;
  activeToastId: number | null;
}

// Scope countdowns and activeToastId per ToastProvider (or mocked toast context)
// so independent toast roots or parallel tests never leak state into each other.
const toastStates = new WeakMap<object, RpcToastState>();

function getToastState(toast: object): RpcToastState {
  let state = toastStates.get(toast);
  if (!state) {
    state = { countdowns: new Map<symbol, number>(), activeToastId: null };
    toastStates.set(toast, state);
  }
  return state;
}

/**
 * Wrap RPC calls with retry handling and rate-limit toast notifications.
 *
 * @returns {<T>(fn: () => Promise<T>) => Promise<T>} A function that executes the given RPC call.
 */
export function useRpcFetch() {
  const toast = useToast();
  const { upsertPersistentToast, removeToast, addToast } = toast;
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    return () => {
      controller.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const fetch = useCallback(
    <T>(fn: () => Promise<T>): Promise<T> => {
      const state = getToastState(toast);
      const caller = Symbol("rpc-caller");
      const signal = abortControllerRef.current?.signal;
      const update = () => {
        if (state.countdowns.size === 0) {
          if (state.activeToastId !== null) removeToast(state.activeToastId);
          state.activeToastId = null;
          return;
        }
        const remaining = Math.max(...state.countdowns.values());
        state.activeToastId = upsertPersistentToast(
          RATE_LIMIT_TOAST_KEY,
          remaining > 0 ? `Rate limited — retrying in ${remaining}s` : "Rate limited — retrying…",
          "warning",
        );
      };
      const release = () => {
        if (state.countdowns.delete(caller)) update();
      };
      const opts: RpcClientOptions = {
        signal,
        onRateLimit(secondsLeft) {
          state.countdowns.set(caller, secondsLeft);
          update();
        },
        onRetrySuccess() {
          release();
          if (state.countdowns.size === 0) addToast("Request succeeded after rate-limit retry", "success");
        },
      };

      return rpcFetch(fn, opts).finally(release);
    },
    [toast, upsertPersistentToast, removeToast, addToast],
  );

  return fetch;
}
