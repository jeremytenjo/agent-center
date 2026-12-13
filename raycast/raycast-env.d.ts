/// <reference types="@raycast/api">

/* 🚧 🚧 🚧
 * This file is auto-generated from the extension's manifest.
 * Do not modify manually. Instead, update the `package.json` file.
 * 🚧 🚧 🚧 */

/* eslint-disable @typescript-eslint/ban-types */

type ExtensionPreferences = {
  /** Agent Center repository - Absolute path to the Agent Center development repository. */
  "repository": string
}

/** Preferences accessible in all the extension's commands */
declare type Preferences = ExtensionPreferences

declare namespace Preferences {
  /** Preferences accessible in the `open-agent-center` command */
  export type OpenAgentCenter = ExtensionPreferences & {}
  /** Preferences accessible in the `open-agent-center-dev` command */
  export type OpenAgentCenterDev = ExtensionPreferences & {}
  /** Preferences accessible in the `projects` command */
  export type Projects = ExtensionPreferences & {}
}

declare namespace Arguments {
  /** Arguments passed to the `open-agent-center` command */
  export type OpenAgentCenter = {}
  /** Arguments passed to the `open-agent-center-dev` command */
  export type OpenAgentCenterDev = {}
  /** Arguments passed to the `projects` command */
  export type Projects = {}
}

