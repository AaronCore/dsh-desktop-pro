/** Whether a hash stays inside the editor scope that owns unsaved changes. */
export function sameDirtyScope(scope, nextHash) {
  return scope !== '' && (nextHash === scope || nextHash.startsWith(scope + '/') || nextHash.startsWith(scope + '?'))
}
