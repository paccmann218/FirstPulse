import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
type MLMap = maplibregl.Map;
type Marker = maplibregl.Marker;
import type { AppConfig, Team } from '@/lib/config';
import { mapStyleUrl } from '@/lib/config';
import type { ReportSummary } from '@/lib/api';
import { PENDING, PRIORITY } from '@/lib/meta';

const HOUSTON: [number, number] = [-95.39, 29.79];
// Self-contained module worker copied to /public by scripts-copy-maplibre.mjs (stable URL in dev and prod).
maplibregl.setWorkerUrl('/maplibre/maplibre-gl-worker.mjs');

export interface MapViewProps {
  cfg: AppConfig;
  reports?: ReportSummary[];
  teams?: Team[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  center?: [number, number];
  zoom?: number;
  style?: 'Standard' | 'Monochrome';
  className?: string;
  interactive?: boolean;
  /** draggable single pin (citizen location picker) */
  pin?: [number, number] | null;
  onPinMove?: (lonLat: [number, number]) => void;
}

export default function MapView({
  cfg, reports = [], teams = [], selectedId, onSelect, center = HOUSTON, zoom = 9.6, style = 'Monochrome',
  className, interactive = true, pin, onPinMove,
}: MapViewProps) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const markers = useRef(new Map<string, { m: Marker; el: HTMLDivElement; key: string }>());
  const pinMarker = useRef<Marker | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    if (!el.current) return;
    const m = new maplibregl.Map({
      container: el.current,
      style: mapStyleUrl(cfg, style),
      center,
      zoom,
      interactive,
      attributionControl: { compact: true },
      validateStyle: false,
    });
    if (interactive) m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    m.on('load', () => {
      loaded.current = true;
      if (teams.length) {
        m.addSource('teams', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: teams.map(t => ({
              type: 'Feature', properties: { id: t.id, name: t.name, color: t.color },
              geometry: { type: 'Polygon', coordinates: [t.polygon] },
            })),
          },
        });
        m.addLayer({ id: 'teams-fill', type: 'fill', source: 'teams', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.07 } });
        m.addLayer({ id: 'teams-line', type: 'line', source: 'teams', paint: { 'line-color': ['get', 'color'], 'line-width': 1.6, 'line-opacity': 0.55, 'line-dasharray': [3, 2] } });
        m.addLayer({
          id: 'teams-label', type: 'symbol', source: 'teams',
          layout: { 'text-field': ['get', 'name'], 'text-size': 11, 'text-font': ['Amazon Ember Medium'], 'text-letter-spacing': 0.04 },
          paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 },
        });
      }
    });
    map.current = m;
    return () => {
      m.remove(); map.current = null; markers.current.clear(); loaded.current = false;
      // The pin belonged to this map instance; drop it so the pin effect re-creates it on the next map.
      pinMarker.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.mapKey, style]);

  // report pins
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const seen = new Set<string>();
    for (const r of reports) {
      seen.add(r.reportId);
      const meta = r.priority ? PRIORITY[r.priority] : null;
      const color = meta?.color ?? PENDING.color;
      const key = `${r.priority}|${r.reportId === selectedId}`;
      const existing = markers.current.get(r.reportId);
      if (existing && existing.key === key) continue;
      existing?.m.remove();
      const div = document.createElement('div');
      div.className = `fs-pin${r.reportId === selectedId ? ' selected' : ''}`;
      div.innerHTML = `${r.priority === 'P1' ? `<span class="halo" style="background:${color}"></span>` : ''}<span class="dot" style="background:${color}"></span>`;
      div.title = r.summary || '';
      div.addEventListener('click', e => { e.stopPropagation(); onSelect?.(r.reportId); });
      const marker = new maplibregl.Marker({ element: div }).setLngLat([r.location.lon, r.location.lat]).addTo(m);
      if (r.priority === 'P1') div.style.zIndex = '3';
      markers.current.set(r.reportId, { m: marker, el: div, key });
    }
    for (const [id, v] of markers.current) {
      if (!seen.has(id)) { v.m.remove(); markers.current.delete(id); }
    }
  }, [reports, selectedId, onSelect]);

  // fly to selected
  useEffect(() => {
    const m = map.current;
    const r = reports.find(x => x.reportId === selectedId);
    if (m && r) m.flyTo({ center: [r.location.lon, r.location.lat], zoom: Math.max(m.getZoom(), 12.5), speed: 1.4 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // draggable pin
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!pin) { pinMarker.current?.remove(); pinMarker.current = null; return; }
    if (!pinMarker.current) {
      const div = document.createElement('div');
      div.className = 'fs-pin fs-me';
      div.innerHTML = '<span class="halo" style="background:#E5372B"></span><span class="dot" style="background:#E5372B"></span>';
      pinMarker.current = new maplibregl.Marker({ element: div, draggable: !!onPinMove }).setLngLat(pin).addTo(m);
      pinMarker.current.on('dragend', () => {
        const ll = pinMarker.current!.getLngLat();
        onPinMove?.([ll.lng, ll.lat]);
      });
      if (onPinMove) m.on('click', e => onPinMove([e.lngLat.lng, e.lngLat.lat]));
    } else {
      pinMarker.current?.setLngLat(pin);
    }
    m.easeTo({ center: pin, zoom: Math.max(m.getZoom(), 13), duration: 600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin?.[0], pin?.[1]]);

  return <div ref={el} className={className} />;
}
