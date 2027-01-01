export function saveDownload(file: { name: string; bytes: string }) {
  const bytes = Uint8Array.from(atob(file.bytes), (v) => v.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }))
  const link = document.createElement('a')
  link.download = file.name
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
