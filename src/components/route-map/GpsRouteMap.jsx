import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const DEFAULT_CENTER = [18.7883, 98.9853];

function markerHtml(station, passedCount, inSegmentCount, color) {
  const segment = inSegmentCount > 0
    ? `<span class="rm-pin-seg">${inSegmentCount} ในช่วง</span>`
    : '';
  return `
    <div class="rm-pin" style="--pin:${color}">
      <strong>${station.name}</strong>
      <span>${passedCount} ผ่าน</span>
      ${segment}
    </div>
  `;
}

export default function GpsRouteMap({
  points,
  stations,
  pins,
  progressByStation,
  routeColor,
  pinMode,
  selectedStationId,
  onPin,
  onSelectStation,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const fittedKeyRef = useRef('');
  const pinModeRef = useRef(pinMode);
  const selectedStationRef = useRef(selectedStationId);
  const onPinRef = useRef(onPin);
  const onSelectRef = useRef(onSelectStation);

  pinModeRef.current = pinMode;
  selectedStationRef.current = selectedStationId;
  onPinRef.current = onPin;
  onSelectRef.current = onSelectStation;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;
    const map = L.map(containerRef.current, { zoomControl: true }).setView(DEFAULT_CENTER, 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const onClick = (event) => {
      if (!pinModeRef.current || !selectedStationRef.current) return;
      onPinRef.current?.(selectedStationRef.current, {
        lat: event.latlng.lat,
        lng: event.latlng.lng,
      });
    };
    map.on('click', onClick);

    const resize = () => map.invalidateSize();
    const timer = setTimeout(resize, 80);
    window.addEventListener('resize', resize);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', resize);
      map.off('click', onClick);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const bounds = [];
    const line = (points || [])
      .filter((pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lng))
      .map((pt) => [pt.lat, pt.lng]);

    if (line.length > 0) {
      L.polyline(line, { color: routeColor || '#0f172a', weight: 4, opacity: 0.9 }).addTo(layer);
      line.forEach((latlng) => bounds.push(latlng));
    }

    (stations || []).forEach((station) => {
      const pin = pins?.[station.id];
      if (!pin || !Number.isFinite(pin.lat) || !Number.isFinite(pin.lng)) return;
      const stats = progressByStation?.[station.id] || { passed: 0, inSegment: 0 };
      const color = station.type === 'START'
        ? '#8b2df6'
        : station.type === 'FINISH'
          ? '#020b5e'
          : (routeColor || '#6366f1');
      const icon = L.divIcon({
        className: 'rm-pin-wrap',
        html: markerHtml(station, stats.passed, stats.inSegment, color),
        iconSize: [132, 54],
        iconAnchor: [66, 54],
      });
      const marker = L.marker([pin.lat, pin.lng], {
        icon,
        draggable: Boolean(pinMode),
      }).addTo(layer);
      marker.on('click', (event) => {
        L.DomEvent.stopPropagation(event);
        onSelectRef.current?.(station);
      });
      marker.on('dragend', () => {
        const latlng = marker.getLatLng();
        onPinRef.current?.(station.id, { lat: latlng.lat, lng: latlng.lng });
      });
      bounds.push([pin.lat, pin.lng]);
    });

    const fitKey = JSON.stringify({
      points: line,
      pins: pins || {},
      stations: (stations || []).map((st) => st.id),
    });
    if (bounds.length > 0 && fitKey !== fittedKeyRef.current) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
      fittedKeyRef.current = fitKey;
    }
    setTimeout(() => map.invalidateSize(), 40);
  }, [points, stations, pins, progressByStation, routeColor, pinMode]);

  return <div ref={containerRef} className="rm-map" />;
}
