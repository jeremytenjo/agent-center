import type { ProjectWheelOpening, ProjectWheelSnapshot } from "../core";

/** The overlay page's bridge, exposed by desktop/projectWheel/projectWheelPreload. */
export type ProjectWheelBridge = {
  onOpen: (listener: (opening: ProjectWheelOpening) => void) => () => void;
  onState: (listener: (snapshot: ProjectWheelSnapshot) => void) => () => void;
  onCycle: (listener: (step: 1 | -1) => void) => () => void;
  onClose: (listener: () => void) => () => void;
  activate: (itemId: string) => Promise<void>;
  dismiss: () => void;
};

export function projectWheelBridge(): {
  bridge: ProjectWheelBridge | undefined;
} {
  return {
    bridge: (window as unknown as { projectWheel?: ProjectWheelBridge })
      .projectWheel,
  };
}
