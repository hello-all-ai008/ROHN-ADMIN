import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { computePinDistances, formatKm } from '../../lib/routeDistance';

const DEFAULT_CENTER = [18.7883, 98.9853];

function markerHtml(station, passedCount, inSegmentCount, color, distance) {
  const segment = inSegmentCount > 0
    ? `<span class="rm-pin-seg">${inSegmentCount} ในช่วง</span>`
    : '';
  const dist = distance
    ? `<span class="rm-pin-dist">กม. ${formatKm(distance.cumulativeKm)}${distance.segmentKm > 0 ? ` · +${formatKm(distance.segmentKm)} กม.` : ''}</span>`
    : '';
  return `
    <div class="rm-pin" style="--pin:${color}">
      <strong>${station.name}</strong>
      <span>${passedCount} ผ่าน</span>
      ${segment}
      ${dist}
    </div>
  `;
}

function updateMarkerDistance(iconEl, distance) {
  const pin = iconEl?.querySelector('.rm-pin');
  if (!pin) return;
  let dist = pin.querySelector('.rm-pin-dist');
  if (!distance) {
    dist?.remove();
    return;
  }
  const text = `กม. ${formatKm(distance.cumulativeKm)}${distance.segmentKm > 0 ? ` · +${formatKm(distance.segmentKm)} กม.` : ''}`;
  if (!dist) {
    dist = document.createElement('span');
    dist.className = 'rm-pin-dist';
    pin.appendChild(dist);
  }
  dist.textContent = text;
}

function distanceByStation(pinDistances) {
  const map = {};
  (pinDistances?.rows || []).forEach((row) => {
    map[row.station.id] = row;
  });
  return map;
}

export default function GpsRouteMap({
  points,
  stations,
  pins,
  progressByStation,
  pinDistances,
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
  const pinsRef = useRef(pins);
  const stationsRef = useRef(stations);
  const pointsRef = useRef(points);

  pinModeRef.current = pinMode;
  selectedStationRef.current = selectedStationId;
  onPinRef.current = onPin;
  onSelectRef.current = onSelectStation;
  pinsRef.current = pins;
  stationsRef.current = stations;
  pointsRef.current = points;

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

    const distances = distanceByStation(pinDistances);
    if (pinDistances?.mode === 'straight') {
      pinDistances.rows.forEach((row) => {
        if (!row.previousStation) return;
        const from = pins?.[row.previousStation.id];
        const to = row.pin;
        if (!from || !to) return;
        L.polyline([[from.lat, from.lng], [to.lat, to.lng]], {
          color: routeColor || '#64748b',
          weight: 2,
          opacity: 0.55,
          dashArray: '6 6',
        }).addTo(layer);
        L.marker([(from.lat + to.lat) / 2, (from.lng + to.lng) / 2], {
          interactive: false,
          icon: L.divIcon({
            className: 'rm-seg-label',
            html: `<span>+${formatKm(row.segmentKm)} กม.</span>`,
            iconSize: [72, 20],
            iconAnchor: [36, 10],
          }),
        }).addTo(layer);
      });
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
        html: markerHtml(station, stats.passed, stats.inSegment, color, distances[station.id]),
        iconSize: [148, 68],
        iconAnchor: [74, 68],
      });
      const marker = L.marker([pin.lat, pin.lng], {
        icon,
        draggable: Boolean(pinMode),
      }).addTo(layer);
      marker.on('click', (event) => {
        L.DomEvent.stopPropagation(event);
        onSelectRef.current?.(station);
      });
      marker.on('drag', () => {
        const latlng = marker.getLatLng();
        const live = computePinDistances(
          stationsRef.current,
          { ...(pinsRef.current || {}), [station.id]: { lat: latlng.lat, lng: latlng.lng } },
          pointsRef.current
        );
        const row = live.rows.find((item) => item.station.id === station.id);
        updateMarkerDistance(marker.getElement(), row);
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
  }, [points, stations, pins, progressByStation, pinDistances, routeColor, pinMode]);

  return <div ref={containerRef} className="rm-map" />;
}
