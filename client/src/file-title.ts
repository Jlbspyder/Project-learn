export function fileTitle(filename: string): string {
  const title = filename.replace(/\.[^.]+$/, '') || filename
  return title.charAt(0).toUpperCase() + title.slice(1)
}
