import { useEffect, useRef, useState } from 'react'
import { CircleMarker, Polyline, useMap } from 'react-leaflet'
import L from 'leaflet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, toastError } from '@/api'

export type TrackPoint = { timestampMs: number; lat: number; lon: number; areaId: string | null }
type Page = { points: TrackPoint[]; nextCursor?: string }

// datetime-local wants local time without a zone: shift by the offset, then cut the ISO string.
const toInput = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

// Draws the track inside the map; fits the view once, when the first page arrives.
export function TrackLayer({ points }: { points: TrackPoint[] }) {
  const map = useMap()
  const had = useRef(false)
  useEffect(() => {
    if (points.length && !had.current) map.fitBounds(L.latLngBounds(points.map(p => [p.lat, p.lon])), { maxZoom: 18, padding: [40, 40] })
    had.current = points.length > 0
  }, [map, points])
  const line = points.map(p => [p.lat, p.lon] as [number, number])
  return (
    <>
      <Polyline positions={line} pathOptions={{ color: '#7c3aed', weight: 3 }} />
      {points.map((p, i) => i < points.length - 1 &&
        <CircleMarker key={i} center={[p.lat, p.lon]} radius={3} pathOptions={{ color: '#7c3aed', weight: 1, fillOpacity: 1 }} />)}
      {points.length > 0 && <CircleMarker center={line[line.length - 1]} radius={8} pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#dc2626', fillOpacity: 1 }} />}
    </>
  )
}

// Remount with key={deviceId}: unmounting clears the track from the map.
export default function TrackPanel({ deviceId, onPoints }: { deviceId: string; onPoints: (p: TrackPoint[]) => void }) {
  const [from, setFrom] = useState(() => toInput(Date.now() - 3_600_000))
  const [to, setTo] = useState(() => toInput(Date.now()))
  const [points, setPoints] = useState<TrackPoint[]>([])
  const [cursor, setCursor] = useState<string>()
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const range = useRef({ fromMs: 0, toMs: 0 }) // "Load more" keeps the range of the first page, even if the inputs change
  const req = useRef(0) // a newer request or Clear makes older answers stale

  useEffect(() => { onPoints(points) }, [points, onPoints])
  useEffect(() => () => { req.current++; onPoints([]) }, [onPoints])

  async function load(more: boolean) {
    if (!more) {
      const fromMs = new Date(from).getTime(), toMs = new Date(to).getTime()
      if (!(fromMs < toMs)) return toastError(new Error('"From" must be before "To"'))
      range.current = { fromMs, toMs }
    }
    const id = ++req.current
    const q = new URLSearchParams({ fromMs: String(range.current.fromMs), toMs: String(range.current.toMs) })
    if (more && cursor) q.set('cursor', cursor)
    setBusy(true)
    try {
      const { data } = await api<Page>('GET', `/devices/${encodeURIComponent(deviceId)}/track?${q}`)
      if (id !== req.current) return
      setPoints(p => more ? [...p, ...data.points] : data.points)
      setCursor(data.nextCursor)
      setLoaded(true)
    } catch (e) { if (id === req.current) toastError(e) } finally { if (id === req.current) setBusy(false) }
  }

  function clear() { req.current++; setPoints([]); setCursor(undefined); setLoaded(false); setBusy(false) }

  return (
    <div className="absolute top-12 right-2 grid w-60 gap-2 rounded-md border bg-background/95 p-2 text-xs shadow" style={{ zIndex: 1000 }}>
      <div className="truncate font-medium">Track: {deviceId}</div>
      <div className="grid gap-1"><Label htmlFor="track-from">From</Label><Input id="track-from" type="datetime-local" value={from} onChange={e => setFrom(e.target.value)} /></div>
      <div className="grid gap-1"><Label htmlFor="track-to">To</Label><Input id="track-to" type="datetime-local" value={to} onChange={e => setTo(e.target.value)} /></div>
      <div className="flex flex-wrap gap-1">
        <Button type="button" size="sm" disabled={busy} onClick={() => load(false)} aria-label="Show track">Show track</Button>
        {cursor && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => load(true)} aria-label="Load more points">Load more</Button>}
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={clear} aria-label="Clear track">Clear</Button>
      </div>
      <div role="status" className="text-muted-foreground">
        {busy ? 'Loading…' : loaded ? (points.length ? `${points.length} points loaded` : 'No points in this range') : null}
      </div>
    </div>
  )
}
