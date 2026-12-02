export interface CalendarFile { content: string; filename: string }
export type CalendarExportResult = 'download-started' | 'shared' | 'cancelled' | 'failed'
export interface CalendarExporter {
  exportFile(file: CalendarFile): Promise<{ status: 'shared' | 'cancelled' }>
}

export function calendarFilename(name: string) {
  const stem = [...name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')].slice(0, 80).join('')
  return `${stem || 'plan'}.ics`
}

/** A started download is not proof of saving or importing into a calendar. */
export function startCalendarDownload(file: CalendarFile) {
  const url = URL.createObjectURL(new Blob([file.content], { type: 'text/calendar;charset=utf-8' }))
  const link = document.createElement('a')
  try {
    link.href = url
    link.download = file.filename
    document.body.append(link)
    link.click()
  } finally {
    link.remove()
    // Let the browser consume the URL before releasing it, including on slow devices.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}

/** Native failures never fall back to a WebView blob download or send a second export. */
export async function exportCalendarFile(file: CalendarFile, native: CalendarExporter | null,
  download: (file: CalendarFile) => void = startCalendarDownload): Promise<CalendarExportResult> {
  try {
    if (native) {
      const { status } = await native.exportFile(file)
      return status === 'shared' || status === 'cancelled' ? status : 'failed'
    }
    download(file)
    return 'download-started'
  } catch {
    return 'failed'
  }
}
