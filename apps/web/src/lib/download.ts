import type { ExportDownload } from './api';

/** Saves an export blob through a temporary same-origin object URL. */
export function saveDownload({ blob, filename }: ExportDownload): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
