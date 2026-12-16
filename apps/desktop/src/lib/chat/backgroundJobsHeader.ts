import { writable } from "svelte/store";

export type BackgroundJobsHeaderState = {
  visible: boolean;
  label: string;
  onOpen: (() => void) | null;
};

export const backgroundJobsHeader = writable<BackgroundJobsHeaderState>({
  visible: false,
  label: "",
  onOpen: null
});
