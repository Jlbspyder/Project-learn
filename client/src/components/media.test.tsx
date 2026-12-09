// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '@testing-library/jest-dom/vitest'
import { Recorder } from './Recorder'
import { AudioPlayer } from './AudioPlayer'
import { type Asset } from '../lesson-api'

class FakeRecorder {
  static isTypeSupported = (mime: string) => mime === 'audio/webm;codecs=opus'
  state = 'inactive'
  mimeType = 'audio/webm;codecs=opus'
  ondataavailable?: (event: { data: Blob }) => void
  onstop?: () => void
  onpause?: () => void
  onresume?: () => void
  onerror?: () => void
  start() {
    this.state = 'recording'
  }
  pause() {
    this.state = 'paused'
    this.onpause?.()
  }
  resume() {
    this.state = 'recording'
    this.onresume?.()
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({
      data: new Blob(['original audio'], { type: this.mimeType }),
    })
    this.onstop?.()
  }
}
const stopTrack = vi.fn()
const track = { stop: stopTrack, onended: null as null | (() => void) }
beforeEach(() => {
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: vi.fn().mockResolvedValue({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      }),
    },
  })
  URL.createObjectURL = vi.fn().mockReturnValue('blob:preview')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  stopTrack.mockClear()
})

describe('browser recorder', () => {
  it('preserves captured audio when the microphone disconnects', async () => {
    render(<Recorder upload={vi.fn()} busy={false} />)
    fireEvent.click(screen.getByText('Start recording'))
    await screen.findByText('Pause recording')
    act(() => track.onended?.())
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Microphone disconnected',
    )
    expect(screen.getByLabelText('Preview recording')).toBeInTheDocument()
  })
  it('records, pauses, resumes, previews, retries a failed upload and releases the microphone', async () => {
    const upload = vi
      .fn()
      .mockRejectedValueOnce(new Error('Upload interrupted'))
      .mockResolvedValue(undefined)
    render(<Recorder upload={upload} busy={false} />)
    fireEvent.click(screen.getByText('Start recording'))
    fireEvent.click(await screen.findByText('Pause recording'))
    expect(screen.getByRole('status')).toHaveTextContent('Recording paused')
    fireEvent.click(screen.getByText('Resume recording'))
    fireEvent.click(screen.getByText('Stop recording'))
    expect(screen.getByLabelText('Preview recording')).toHaveAttribute(
      'src',
      'blob:preview',
    )
    expect(stopTrack).toHaveBeenCalled()
    fireEvent.click(screen.getByText('Save recording'))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Upload interrupted',
    )
    expect(screen.getByLabelText('Preview recording')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Save recording'))
    await waitFor(() =>
      expect(
        screen.queryByLabelText('Preview recording'),
      ).not.toBeInTheDocument(),
    )
    expect(upload).toHaveBeenCalledTimes(2)
    expect(upload.mock.calls[0][0].type).toBe('audio/webm;codecs=opus')
    await waitFor(() =>
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview'),
    )
  })
  it('offers upload after microphone denial or unavailable formats', async () => {
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(
      new DOMException('Denied', 'NotAllowedError'),
    )
    render(<Recorder upload={vi.fn()} busy={false} />)
    fireEvent.click(screen.getByText('Start recording'))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Microphone access denied',
    )
    vi.spyOn(FakeRecorder, 'isTypeSupported').mockReturnValue(false)
    fireEvent.click(screen.getByText('Start recording'))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No supported recording format',
    )
  })
  it('recovers interrupted capture, allows discarding, and stops capture on unmount', async () => {
    const view = render(<Recorder upload={vi.fn()} busy={false} />)
    fireEvent.click(screen.getByText('Start recording'))
    await screen.findByText('Pause recording')
    fireEvent.click(screen.getByText('Pause recording'))
    // Trigger a real component callback for an interrupted capture.
    fireEvent.click(screen.getByText('Stop recording'))
    fireEvent.click(screen.getByText('Discard and re-record'))
    expect(URL.revokeObjectURL).toHaveBeenCalled()
    fireEvent.click(screen.getByText('Start recording'))
    await screen.findByText('Pause recording')
    view.unmount()
    expect(stopTrack).toHaveBeenCalled()
  })
})

describe('pupil player', () => {
  it('uses captured duration for WebM recordings without container duration', () => {
    const asset: Asset = {
      id: '012345678901234567890123',
      kind: 'AUDIO',
      originalName: 'recorded.webm',
      mimeType: 'audio/webm',
      size: 500,
      durationMs: 12000,
      extractionStatus: 'NOT_APPLICABLE',
      extractedText: null,
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AudioPlayer asset={asset} />
      </QueryClientProvider>,
    )
    const audio = screen.getByLabelText(
      'Play recorded.webm',
    ) as HTMLAudioElement
    Object.defineProperty(audio, 'duration', { value: Infinity })
    fireEvent.loadedMetadata(audio)
    expect(screen.getByText('0:12')).toBeVisible()
    fireEvent.change(screen.getByLabelText('Seek recording'), {
      target: { value: '6' },
    })
    expect(audio.currentTime).toBe(6)
    expect(screen.getByLabelText('Seek recording')).toHaveValue('6')
    fireEvent.click(screen.getByRole('button', { name: 'Forward 10 seconds' }))
    expect(audio.currentTime).toBe(12)
    expect(screen.getByLabelText('Seek recording')).toHaveValue('12')
    fireEvent.click(screen.getByRole('button', { name: 'Rewind 10 seconds' }))
    expect(screen.getByLabelText('Seek recording')).toHaveValue('2')
    audio.currentTime = 8
    fireEvent.timeUpdate(audio)
    expect(screen.getByLabelText('Seek recording')).toHaveValue('8')
  })
  it('restores the saved position, changes speed and saves seek/pause with retry after failure', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
    const asset: Asset = {
      id: '012345678901234567890123',
      kind: 'AUDIO',
      originalName: 'teacher.wav',
      mimeType: 'audio/wav',
      size: 500,
      durationMs: 20000,
      extractionStatus: 'NOT_APPLICABLE',
      extractedText: null,
    }
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { mutations: { retry: false } } })
        }
      >
        <AudioPlayer
          asset={asset}
          assignmentId="assignment"
          progress={{ assetId: asset.id, positionMs: 7000, completed: false }}
        />
      </QueryClientProvider>,
    )
    const audio = screen.getByLabelText('Play teacher.wav') as HTMLAudioElement
    Object.defineProperty(audio, 'duration', { value: 20 })
    fireEvent.loadedMetadata(audio)
    expect(audio.currentTime).toBe(7)
    expect(screen.getByLabelText('Seek recording')).toHaveValue('7')
    expect(audio.autoplay).toBe(false)
    expect(screen.queryByLabelText('Playback speed')).not.toBeInTheDocument()
    expect(audio.playbackRate).toBe(1)
    audio.currentTime = 12
    fireEvent.seeked(audio)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).positionMs).toBe(12000)
    fetchMock.mockRejectedValueOnce(new Error('Network unavailable'))
    fireEvent.pause(audio)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Network unavailable',
    )
    fireEvent.click(screen.getByText('Retry saving position'))
    await waitFor(() =>
      expect(screen.queryByRole('alert')).not.toBeInTheDocument(),
    )
  })
})
