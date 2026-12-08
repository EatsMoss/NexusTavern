/** Downloads a ZIP response produced by the shared server archive builder. */
export function downloadZipResponse(response, fallbackName = 'archive.zip') {
  if (!response?.zipBase64) throw new Error('Failed to build ZIP archive');
  const binary = window.atob(response.zipBase64);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const objectUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = response.fileName || fallbackName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
  return { fileName: response.fileName || fallbackName, count: response.count };
}