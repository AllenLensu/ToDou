// This worker only probes the empty lease database. Task data lives in SQLite.
// Probe in a disposable worker so the waiting tab can abandon this operation.
self.onmessage = ({ data: leaseName }: MessageEvent<string>) => {
  const request = indexedDB.deleteDatabase(leaseName)
  request.onblocked = () => self.postMessage('busy')
  request.onerror = () => self.postMessage('error')
  request.onsuccess = () => self.postMessage('available')
}
