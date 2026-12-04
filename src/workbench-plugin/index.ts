/**
 * Host entry for the DSH Desktop Pro Workbench plugin.
 * Phase 1 acts as the Loader anchor so ClientModuleRegistry serves `./client`
 * over `/plugins/` without touching the user's profile manifest.
 * @module dsh-desktop-pro/workbench-plugin
 */

export const name = 'dsh-desktop-workbench'

export function apply(): void {}
