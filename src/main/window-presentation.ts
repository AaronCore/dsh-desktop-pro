import { app, type BrowserWindow } from 'electron'
import { devFlag } from './development-options.ts'

// Desktop integration tests render into hidden native windows. Packaged
// launches use the existing dev-flag gate.
export const backgroundTestWindows = (process.platform === 'darwin' || process.platform === 'win32')
  && devFlag('DSH_DESKTOP_TEST_BACKGROUND')

if (backgroundTestWindows && process.platform === 'darwin') app.setActivationPolicy('accessory')

// Hidden tests keep the parent relationship. CI exercises native modality.
export const useNativeWindowModals = !backgroundTestWindows

export function showDesktopWindow(window: BrowserWindow, refocus = false): void {
  if (backgroundTestWindows) {
    window.webContents.backgroundThrottling = false
    return
  }
  window.show()
  if (refocus) window.focus()
}
