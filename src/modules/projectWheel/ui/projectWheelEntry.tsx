import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "../../../styles.css";
import { ProjectWheelOverlay } from "./ProjectWheelOverlay/ProjectWheelOverlay";

const root = document.getElementById("root");
if (!root) throw new Error("Root element not found.");
createRoot(root).render(
  <StrictMode>
    <ProjectWheelOverlay />
  </StrictMode>,
);
