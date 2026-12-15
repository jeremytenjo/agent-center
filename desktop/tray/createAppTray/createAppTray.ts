import { nativeImage, Tray } from 'electron'

import { buildIdentity, type AgentCenterBuild } from '../../buildIdentity/buildIdentity'
import { appTrayIconPath } from '../appTrayIconPath/appTrayIconPath'

/** The Agent Center menu bar item; clicking it opens the tray menu. */
export function createAppTray(props: {
  home: string
  build: AgentCenterBuild
  onOpen: () => void
}): Tray {
  const icon = nativeImage
    .createFromPath(appTrayIconPath(props).iconPath)
    .resize({ width: 18, height: 18 })
  const tray = new Tray(icon)
  tray.setToolTip(buildIdentity(props).appName)
  tray.on('click', props.onOpen)
  tray.on('right-click', props.onOpen)
  return tray
}
