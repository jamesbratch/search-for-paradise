import { useSyncExternalStore } from "react";
import { localToday } from "./trip-logic";

const subscribe = () => () => {};

/** The user's local date, or null on the server, which cannot know it. */
export const useToday = (): string | null =>
  useSyncExternalStore(
    subscribe,
    () => localToday(),
    () => null,
  );
