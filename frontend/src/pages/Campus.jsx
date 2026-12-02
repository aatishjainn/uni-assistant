import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { api } from '../api.js';
import {
  Compass,
  MapPin,
  Route as RouteIcon,
  Accessibility,
  ArrowRight,
  Search,
  Building,
  Layers,
  ChevronRight,
  Footprints,
  Clock,
  X,
  Stairs,
  Elevator,
  CheckCircle2,
} from '../components/Icons.jsx';

const CENTER = [23.2602, 77.413];

const splitLabel = (name, maxLen = 13) => {
  const words = name.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= maxLen) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 3);
};

function getRoomTheme(name = '') {
  const s = name.toLowerCase();
  if (/restroom/.test(s)) return { fill: '#ecfeff', stroke: '#0ea5e9', badge: 'WC' };
  if (/cafeteria/.test(s)) return { fill: '#fffbeb', stroke: '#f59e0b', badge: 'CAFE' };
  if (/lab|studio|server|robotics/.test(s)) return { fill: '#eef2ff', stroke: '#6366f1', badge: 'LAB' };
  if (/library|reading|study|lounge/.test(s)) return { fill: '#ecfdf5', stroke: '#10b981', badge: 'STUDY' };
  if (/seminar|hall|conference|common|sports/.test(s)) return { fill: '#f0fdfa', stroke: '#14b8a6', badge: 'HALL' };
  if (/office|hod|head|department|staff|faculty|admissions|helpdesk|support|cell|medical|bookstore|reprographics/.test(s)) {
    return { fill: '#f5f3ff', stroke: '#8b5cf6', badge: 'OFFICE' };
  }
  return { fill: '#eff6ff', stroke: '#3b82f6', badge: 'CLASS' };
}

// ---------------------------------------------------------------- floor plan (drawn from graph)
function FloorPlan({ plan, route, from, to, onPick }) {
  if (!plan) {
    return (
      <div className="h-64 grid place-items-center text-xs text-slate-400 bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
        Select a building and floor level above to view its architectural layout.
      </div>
    );
  }

  const byId = new Map(plan.nodes.map((n) => [n.id, n]));
  const xs = plan.nodes.map((n) => n.x);
  const ys = plan.nodes.map((n) => n.y);
  const padX = 11;
  const padY = 8;
  const minX = Math.min(...xs) - padX;
  const maxX = Math.max(...xs) + padX;
  const minY = Math.min(...ys) - padY;
  const maxY = Math.max(...ys) + padY;

  const shellX = Math.min(...xs) - 7;
  const shellW = Math.max(...xs) - Math.min(...xs) + 14;
  const shellY = Math.min(...ys) - 5.2;
  const shellH = Math.max(...ys) - Math.min(...ys) + 10.4;

  const junctions = plan.nodes.filter((n) => n.type === 'junction' || n.type === 'stairs' || n.type === 'lift');
  const corridorY = junctions.length ? junctions.reduce((s, n) => s + n.y, 0) / junctions.length : 15;
  const corrLeft = junctions.length ? Math.min(...junctions.map((n) => n.x)) - 2.6 : shellX + 2;
  const corrRight = junctions.length ? Math.max(...junctions.map((n) => n.x)) + 2.6 : shellX + shellW - 2;

  const runs = [];
  if (route) {
    let run = [];
    for (const n of route.path) {
      if (n.building_id === plan.building.id && n.floor === plan.floor) run.push(n);
      else {
        if (run.length > 1) runs.push(run);
        run = [];
      }
    }
    if (run.length > 1) runs.push(run);
  }

  const isFrom = (n) => from && n.id === from.id;
  const isTo = (n) => to && n.id === to.id;

  return (
    <div className="space-y-2.5">
      <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
        <svg
          viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`}
          className="w-full h-auto max-h-[480px] bg-slate-50"
          role="img"
          aria-label={`Floor layout: ${plan.building.name}, ${plan.floor_label}`}
        >
          <defs>
            <pattern id="blueprint-grid" width="4" height="4" patternUnits="userSpaceOnUse">
              <path d="M 4 0 L 0 0 0 4" fill="none" stroke="#e2e8f0" strokeWidth="0.16" />
            </pattern>
          </defs>

          {/* Subtle CAD blueprint grid */}
          <rect x={minX} y={minY} width={maxX - minX} height={maxY - minY} fill="url(#blueprint-grid)" />

          {/* Building outer architectural footprint */}
          <rect
            x={shellX}
            y={shellY}
            width={shellW}
            height={shellH}
            rx="1.6"
            fill="#ffffff"
            fillOpacity="0.92"
            stroke="#334155"
            strokeWidth="0.6"
          />
          <rect
            x={shellX + 0.55}
            y={shellY + 0.55}
            width={shellW - 1.1}
            height={shellH - 1.1}
            rx="1.2"
            fill="none"
            stroke="#cbd5e1"
            strokeWidth="0.22"
          />

          {/* Main floor corridor band */}
          <rect
            x={corrLeft}
            y={corridorY - 2.6}
            width={corrRight - corrLeft}
            height="5.2"
            rx="1"
            fill="#f1f5f9"
            stroke="#cbd5e1"
            strokeWidth="0.25"
          />
          <line
            x1={corrLeft + 2}
            y1={corridorY}
            x2={corrRight - 2}
            y2={corridorY}
            stroke="#cbd5e1"
            strokeWidth="0.22"
            strokeDasharray="1.2 1.2"
          />
          <text
            x={(corrLeft + corrRight) / 2}
            y={corridorY + 0.5}
            fontSize="1.35"
            textAnchor="middle"
            fill="#94a3b8"
            letterSpacing="0.5"
            fontWeight="600"
          >
            MAIN CORRIDOR
          </text>

          {/* Doorway connectors & graph edges */}
          {plan.edges.map((e, i) => {
            const a = byId.get(e.a);
            const b = byId.get(e.b);
            return a && b ? (
              <line
                key={i}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke="#cbd5e1"
                strokeWidth="0.85"
                strokeLinecap="round"
              />
            ) : null;
          })}

          {/* Active route path (halo + dashed path) */}
          {runs.map((run, i) => (
            <g key={i}>
              <polyline
                points={run.map((n) => `${n.x},${n.y}`).join(' ')}
                fill="none"
                stroke="#a5b4fc"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.7"
              />
              <polyline
                points={run.map((n) => `${n.x},${n.y}`).join(' ')}
                fill="none"
                stroke="#4338ca"
                strokeWidth="1.05"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="1.8 0.9"
              />
            </g>
          ))}

          {/* Compass & Floor Title Stamp inside frame */}
          <g transform={`translate(${shellX + shellW - 3.6}, ${shellY + 2.3})`}>
            <circle cx="0" cy="0" r="1.65" fill="#f8fafc" stroke="#94a3b8" strokeWidth="0.22" />
            <path d="M 0 -1.1 L 0.5 0.6 L 0 0.2 L -0.5 0.6 Z" fill="#475569" />
            <text x="0" y="2.6" fontSize="1.05" textAnchor="middle" fill="#64748b" fontWeight="700">
              N
            </text>
          </g>
          <text
            x={shellX + 1.6}
            y={shellY - 1.1}
            fontSize="1.65"
            fill="#334155"
            fontWeight="700"
          >
            {plan.building.name.toUpperCase()} &middot; {plan.floor_label.toUpperCase()}
          </text>

          {/* Rooms, Stairs, Lift & Entrance */}
          {plan.nodes.map((n) => {
            if (n.type === 'junction') return null;
            const clickable = n.type === 'room' || n.type === 'entrance';
            const theme = getRoomTheme(n.name);
            const selectedFrom = isFrom(n);
            const selectedTo = isTo(n);

            const fill = selectedTo
              ? '#fee2e2'
              : selectedFrom
              ? '#dcfce7'
              : n.type === 'room'
              ? theme.fill
              : n.type === 'entrance'
              ? '#fef3c7'
              : '#f8fafc';

            const stroke = selectedTo
              ? '#dc2626'
              : selectedFrom
              ? '#16a34a'
              : n.type === 'entrance'
              ? '#d97706'
              : n.type === 'room'
              ? theme.stroke
              : '#64748b';

            if (n.type === 'stairs' || n.type === 'lift') {
              const s = 5;
              return (
                <g key={n.id}>
                  <title>{n.name}</title>
                  <rect
                    x={n.x - s / 2}
                    y={n.y - s / 2}
                    width={s}
                    height={s}
                    rx="0.7"
                    fill="#f8fafc"
                    stroke="#475569"
                    strokeWidth="0.38"
                  />
                  {n.type === 'stairs' ? (
                    <g stroke="#475569" strokeWidth="0.28">
                      <line x1={n.x - 1.7} y1={n.y - 1.2} x2={n.x + 1.7} y2={n.y - 1.2} />
                      <line x1={n.x - 1.7} y1={n.y - 0.4} x2={n.x + 1.7} y2={n.y - 0.4} />
                      <line x1={n.x - 1.7} y1={n.y + 0.4} x2={n.x + 1.7} y2={n.y + 0.4} />
                      <line x1={n.x - 1.7} y1={n.y + 1.2} x2={n.x + 1.7} y2={n.y + 1.2} />
                    </g>
                  ) : (
                    <g>
                      <rect
                        x={n.x - 1.4}
                        y={n.y - 1.4}
                        width="2.8"
                        height="2.8"
                        rx="0.3"
                        fill="#e0e7ff"
                        stroke="#4f46e5"
                        strokeWidth="0.28"
                      />
                      <path d={`M ${n.x - 0.55} ${n.y - 0.1} L ${n.x} ${n.y - 0.85} L ${n.x + 0.55} ${n.y - 0.1} Z`} fill="#4338ca" />
                      <path d={`M ${n.x - 0.55} ${n.y + 0.2} L ${n.x} ${n.y + 0.95} L ${n.x + 0.55} ${n.y + 0.2} Z`} fill="#4338ca" />
                    </g>
                  )}
                  <text
                    x={n.x}
                    y={n.y + s / 2 + 1.8}
                    fontSize="1.35"
                    textAnchor="middle"
                    fill="#334155"
                    fontWeight="600"
                  >
                    {n.type === 'lift' ? 'LIFT' : 'STAIRS'}
                  </text>
                </g>
              );
            }

            if (n.type === 'entrance') {
              return (
                <g
                  key={n.id}
                  onClick={() => onPick(n)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onPick(n);
                    }
                  }}
                  className="cursor-pointer group"
                  role="button"
                  tabIndex={0}
                >
                  <title>{n.name} (Click to select)</title>
                  <rect
                    x={n.x - 4.8}
                    y={n.y - 2.2}
                    width="9.6"
                    height="4.4"
                    rx="1"
                    fill={fill}
                    stroke={stroke}
                    strokeWidth="0.45"
                    className="group-hover:stroke-indigo-600"
                  />
                  <text
                    x={n.x}
                    y={n.y + 0.45}
                    fontSize="1.35"
                    textAnchor="middle"
                    fill="#92400e"
                    fontWeight="700"
                  >
                    ENTRANCE FOYER
                  </text>
                  {(selectedFrom || selectedTo) && (
                    <circle cx={n.x + 3.8} cy={n.y - 1.3} r="0.95" fill={selectedTo ? '#dc2626' : '#16a34a'} />
                  )}
                </g>
              );
            }

            const w = 11.4;
            const h = 7.4;
            const lines = splitLabel(n.name, 14);
            const doorY = n.y < corridorY ? n.y + h / 2 : n.y - h / 2;
            const startTextY = n.y - ((lines.length - 1) * 1.65) / 2 + 0.45;

            return (
              <g
                key={n.id}
                onClick={() => onPick(n)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onPick(n);
                  }
                }}
                className="cursor-pointer group"
                role="button"
                tabIndex={0}
              >
                <title>{n.name} (Click to set as start/destination)</title>
                <rect
                  x={n.x - w / 2}
                  y={n.y - h / 2}
                  width={w}
                  height={h}
                  rx="0.7"
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={selectedFrom || selectedTo ? '0.65' : '0.42'}
                  className="transition-colors group-hover:stroke-indigo-600"
                />
                {/* Doorway threshold on corridor wall */}
                <line
                  x1={n.x - 1.4}
                  y1={doorY}
                  x2={n.x + 1.4}
                  y2={doorY}
                  stroke="#ffffff"
                  strokeWidth="0.7"
                />
                <line
                  x1={n.x - 1.2}
                  y1={doorY}
                  x2={n.x + 1.2}
                  y2={doorY}
                  stroke={stroke}
                  strokeWidth="0.25"
                  strokeDasharray="0.5 0.35"
                />

                {lines.map((t, i) => (
                  <text
                    key={i}
                    x={n.x}
                    y={startTextY + i * 1.65}
                    fontSize="1.35"
                    textAnchor="middle"
                    fill="#0f172a"
                    fontWeight={selectedTo || selectedFrom ? '700' : '600'}
                  >
                    {t}
                  </text>
                ))}

                {(selectedFrom || selectedTo) && (
                  <g transform={`translate(${n.x + w / 2 - 1.2}, ${n.y - h / 2 + 1.2})`}>
                    <circle cx="0" cy="0" r="1.05" fill={selectedTo ? '#dc2626' : '#16a34a'} />
                    <text x="0" y="0.42" fontSize="1.15" textAnchor="middle" fill="#ffffff" fontWeight="700">
                      {selectedTo ? 'D' : 'S'}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Room Category Legend */}
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 px-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded border border-blue-500 bg-blue-50" /> Classrooms
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded border border-indigo-500 bg-indigo-50" /> Labs &amp; Studios
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded border border-violet-500 bg-violet-50" /> Offices &amp; Helpdesks
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded border border-emerald-500 bg-emerald-50" /> Library &amp; Study
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded border border-teal-500 bg-teal-50" /> Halls &amp; Common
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded border border-amber-500 bg-amber-50" /> Cafeteria / Entrance
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded border border-sky-500 bg-sky-50" /> Restrooms
        </span>
      </div>
    </div>
  );
}

export default function Campus({ initial = {}, onBack }) {
  const [buildings, setBuildings] = useState([]);
  const [places, setPlaces] = useState([]);
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState(null);
  const [to, setTo] = useState(null);
  const [youAreHere, setYouAreHere] = useState(null);
  const [accessible, setAccessible] = useState(Boolean(initial.accessible));
  const [route, setRoute] = useState(null);
  const [floorSel, setFloorSel] = useState(null);
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [viewTab, setViewTab] = useState('floor'); // 'floor' | 'map'
  const mapDiv = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [b, p] = await Promise.all([api.campusBuildings(), api.campusPlaces('')]);
        if (cancelled) return;
        setBuildings(b.buildings);
        setPlaces(p.places);

        const lookup = async (ref) => {
          if (!ref) return null;
          const hit = p.places.find((x) => x.id === ref || x.qr_code === ref);
          if (hit) return hit;
          try {
            return (await api.campusQr(ref)).place;
          } catch {
            return null;
          }
        };

        let pickedFloor = false;
        const hasFloor = (buildingId) => b.buildings.some((x) => x.id === buildingId && x.place_count > 0);

        if (initial.at) {
          const here = await lookup(initial.at);
          if (here) {
            setFrom(here);
            setYouAreHere(here);
            if (hasFloor(here.building_id)) {
              setFloorSel({ buildingId: here.building_id, floor: here.floor });
              pickedFloor = true;
            }
          } else setError('Scanned QR code was not recognised.');
        }
        if (initial.from) setFrom(await lookup(initial.from));
        if (initial.to) {
          const dest = await lookup(initial.to);
          if (dest) {
            setTo(dest);
            if (!pickedFloor && hasFloor(dest.building_id)) {
              setFloorSel({ buildingId: dest.building_id, floor: dest.floor });
              pickedFloor = true;
            }
          }
        }
        if (!initial.at && !initial.from && initial.to) {
          const gate = p.places.find((x) => x.qr_code === 'QR-GATE');
          if (gate) setFrom(gate);
        }
        if (!pickedFloor) {
          const firstBldg = b.buildings.find((x) => x.place_count > 0 && x.floors?.length);
          if (firstBldg) setFloorSel({ buildingId: firstBldg.id, floor: firstBldg.floors[0] });
        }
      } catch (e) {
        setError(e.message);
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!ready) return undefined;
    const t = setTimeout(() => {
      api
        .campusPlaces(query)
        .then((r) => setPlaces(r.places))
        .catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [query, ready]);

  useEffect(() => {
    if (!from || !to) {
      setRoute(null);
      return;
    }
    let cancelled = false;
    setError('');
    api
      .campusRoute(from.id, to.id, accessible)
      .then((r) => {
        if (cancelled) return;
        setRoute(r);
        const firstFloorNode = r.path.find((n) => buildings.some((b) => b.id === n.building_id && b.place_count > 0)) || r.to;
        if (firstFloorNode) setFloorSel({ buildingId: firstFloorNode.building_id, floor: firstFloorNode.floor });
      })
      .catch((e) => {
        if (!cancelled) {
          setRoute(null);
          setError(e.message);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [from, to, accessible]);

  useEffect(() => {
    if (!floorSel) {
      setPlan(null);
      return;
    }
    api
      .campusFloor(floorSel.buildingId, floorSel.floor)
      .then(setPlan)
      .catch(() => setPlan(null));
  }, [floorSel]);

  useEffect(() => {
    if (!mapDiv.current) return;
    const map = L.map(mapDiv.current, { scrollWheelZoom: false }).setView(CENTER, 17);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [viewTab]);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || !mapRef.current) return;
    layer.clearLayers();
    const pts = [];
    buildings.forEach((b) => {
      pts.push([b.lat, b.lng]);
      L.circleMarker([b.lat, b.lng], {
        radius: 8,
        color: '#4338ca',
        weight: 2,
        fillColor: '#6366f1',
        fillOpacity: 0.9,
      })
        .bindTooltip(b.name, { permanent: true, direction: 'top', offset: [0, -8] })
        .bindPopup(
          `<b>${b.name}</b><br>${b.description || ''}<br><span class="text-xs text-slate-500">${b.floors.length} floor(s), ${b.place_count} rooms</span>`
        )
        .on('click', () => {
          if (b.floors.length) setFloorSel({ buildingId: b.id, floor: b.floors[0] });
        })
        .addTo(layer);
    });

    if (route) {
      const line = [];
      route.path.forEach((n) => {
        const last = line[line.length - 1];
        if (!last || last[2] !== n.building_id) line.push([n.lat, n.lng, n.building_id]);
      });
      L.polyline(
        line.map((l) => [l[0], l[1]]),
        { color: '#8B1738', weight: 4, opacity: 0.88, dashArray: '6 6' }
      ).addTo(layer);
      L.circleMarker([route.from.lat, route.from.lng], {
        radius: 6,
        color: '#15803d',
        fillColor: '#22c55e',
        fillOpacity: 1,
      }).addTo(layer);
      L.circleMarker([route.to.lat, route.to.lng], {
        radius: 6,
        color: '#b91c1c',
        fillColor: '#ef4444',
        fillOpacity: 1,
      }).addTo(layer);
      mapRef.current.fitBounds(L.latLngBounds(line.map((l) => [l[0], l[1]])).pad(0.5), { maxZoom: 18 });
    } else if (pts.length) {
      mapRef.current.fitBounds(L.latLngBounds(pts).pad(0.4), { maxZoom: 18 });
    }
  }, [buildings, route, viewTab]);

  const floorBuildings = useMemo(() => buildings.filter((b) => b.place_count > 0), [buildings]);

  const stops = useMemo(() => {
    if (!route) return [];
    const out = [];
    route.path.forEach((n) => {
      if (!floorBuildings.some((b) => b.id === n.building_id)) return;
      const last = out[out.length - 1];
      if (!last || last.buildingId !== n.building_id || last.floor !== n.floor) {
        out.push({
          buildingId: n.building_id,
          floor: n.floor,
          label: `${n.building} · ${n.floor_label}`,
        });
      }
    });
    return out;
  }, [route, floorBuildings]);

  const floorsOf = (b) => buildings.find((x) => x.id === b)?.floors || [];
  const swap = () => {
    setFrom(to);
    setTo(from);
  };

  return (
    <div className="h-full flex flex-col bg-[#FAF8F6] overflow-hidden text-[#171415]">
      <div className="h-1 bg-[#641421] shrink-0" />
      {/* Top Header */}
      <header className="h-14 bg-white border-b border-[#ECE5E2] px-4 md:px-6 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5C9C4] bg-[#FAF8F6] hover:bg-[#fff1f3] hover:border-[#641421] text-xs font-semibold text-[#171415] hover:text-[#641421] transition-all shadow-2xs cursor-pointer"
          >
            ← Return to Chat
          </button>
          <div className="h-4 w-px bg-[#E5DDD9]" />
          <div className="flex items-center gap-2">
            <span className="p-1 rounded-sm bg-[#641421] text-white">
              <Compass className="w-4 h-4" />
            </span>
            <h1 className="font-semibold text-[#171415] text-sm tracking-tight">Campus Wayfinding &amp; Directory</h1>
          </div>
        </div>

        {/* View Toggle */}
        <div className="flex p-0.5 rounded-xl border border-[#E5DDD9] bg-[#f8f6f3] text-xs font-medium">
          <button
            type="button"
            onClick={() => setViewTab('floor')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg transition-all cursor-pointer ${
              viewTab === 'floor'
                ? 'bg-[#641421] text-white shadow-2xs font-semibold'
                : 'text-[#686868] hover:text-[#171415]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Floor Plan</span>
          </button>
          <button
            type="button"
            onClick={() => setViewTab('map')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg transition-all cursor-pointer ${
              viewTab === 'map'
                ? 'bg-[#641421] text-white shadow-2xs font-semibold'
                : 'text-[#686868] hover:text-[#171415]'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Campus Overview</span>
          </button>
        </div>
      </header>

      {/* Main Split Layout */}
      <div className="flex-1 overflow-hidden grid lg:grid-cols-[24rem_1fr]">
        {/* Left Control Panel */}
        <div className="h-full overflow-y-auto border-r border-[#ECE5E2] bg-white p-4 space-y-4">
          {youAreHere && (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <div>
                <span className="font-semibold">Position verified via QR: </span>
                {youAreHere.name} ({youAreHere.building}, {youAreHere.floor_label})
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-start justify-between gap-2 rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
              <span>{error}</span>
              <button onClick={() => setError('')} className="font-bold text-rose-600">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Route Origin & Destination */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                Walking Route Planner
              </span>
              <button
                type="button"
                onClick={swap}
                disabled={!from && !to}
                className="text-[11px] font-medium text-indigo-600 hover:text-indigo-800 disabled:opacity-40"
              >
                ⇅ Swap Start/End
              </button>
            </div>

            {/* From */}
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-200 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-[10px] text-slate-400 uppercase font-semibold">Origin</div>
                <div className="text-xs font-medium text-slate-900 truncate">
                  {from ? `${from.name} (${from.building})` : 'Select origin or scan QR'}
                </div>
              </div>
              {from && (
                <button onClick={() => setFrom(null)} className="text-slate-400 hover:text-slate-600 p-1">
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="h-px bg-slate-200/80 ml-5" />

            {/* To */}
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-rose-200 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-[10px] text-slate-400 uppercase font-semibold">Destination</div>
                <div className="text-xs font-medium text-slate-900 truncate">
                  {to ? `${to.name} (${to.building})` : 'Select destination room'}
                </div>
              </div>
              {to && (
                <button onClick={() => setTo(null)} className="text-slate-400 hover:text-slate-600 p-1">
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Accessible toggle */}
            <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between text-xs">
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={accessible}
                  onChange={(e) => setAccessible(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="flex items-center gap-1.5">
                  <Accessibility className="w-3.5 h-3.5 text-indigo-600" />
                  Step-free path (elevators only)
                </span>
              </label>
            </div>
          </div>

          {/* Turn-by-Turn Directions */}
          {route && (
            <div className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <Footprints className="w-4 h-4 text-indigo-600" />
                  <span>{route.distance_m} m</span>
                  <span className="text-slate-300">·</span>
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span>~{route.minutes} min walk</span>
                </div>
                {route.accessible && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    Step-Free
                  </span>
                )}
              </div>

              <ol className="space-y-2 text-xs text-slate-700 pl-1 border-l-2 border-indigo-200 ml-1.5">
                {route.steps.map((s, i) => (
                  <li key={i} className="pl-3 relative">
                    <span className="absolute -left-[5px] top-1.5 w-1.5 h-1.5 rounded-full bg-indigo-500" />
                    <span>{s.text}</span>
                  </li>
                ))}
              </ol>

              {/* Waypoint Floor Chips */}
              {stops.length > 0 && (
                <div className="pt-2 border-t border-indigo-100/80">
                  <div className="text-[10px] font-semibold text-slate-400 uppercase mb-1.5">
                    Layout by Floor Level
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {stops.map((s, i) => {
                      const active = floorSel?.buildingId === s.buildingId && floorSel?.floor === s.floor;
                      return (
                        <button
                          key={i}
                          onClick={() => {
                            setFloorSel({ buildingId: s.buildingId, floor: s.floor });
                            setViewTab('floor');
                          }}
                          className={`text-xs px-2.5 py-1 rounded-lg font-medium transition-all ${
                            active
                              ? 'bg-indigo-600 text-white shadow-2xs'
                              : 'bg-white border border-indigo-200/80 text-indigo-700 hover:bg-indigo-50'
                          }`}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Place Search Directory */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Search Campus Directory
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                id="place-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search room, lab, office, library…"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white transition-all"
              />
            </div>

            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {places.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-400">
                  No places found.
                </div>
              ) : (
                places.map((p) => (
                  <div key={p.id} className="p-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-900 truncate">{p.name}</div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {p.building} · {p.floor_label}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => setTo(p)}
                        className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold transition-all"
                      >
                        Destination
                      </button>
                      <button
                        onClick={() => setFrom(p)}
                        className="px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-medium transition-all"
                      >
                        Start
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right Map/Layout Canvas */}
        <div className="h-full overflow-hidden p-4 md:p-6 bg-slate-100/60 flex flex-col">
          {viewTab === 'floor' ? (
            <div className="h-full flex flex-col space-y-3">
              {/* Floor Level Selector */}
              <div className="bg-white p-3 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Building className="w-4 h-4 text-indigo-600" />
                  <select
                    aria-label="Building"
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 focus:outline-none focus:border-indigo-500"
                    value={floorSel?.buildingId || ''}
                    onChange={(e) => {
                      const f = floorsOf(e.target.value);
                      if (f.length) setFloorSel({ buildingId: e.target.value, floor: f[0] });
                    }}
                  >
                    <option value="" disabled>Select building…</option>
                    {floorBuildings.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  {floorSel &&
                    floorsOf(floorSel.buildingId).map((f) => {
                      const active = f === floorSel.floor;
                      return (
                        <button
                          key={f}
                          onClick={() => setFloorSel({ ...floorSel, floor: f })}
                          className={`text-xs px-3 py-1 rounded-xl font-semibold transition-all ${
                            active
                              ? 'bg-indigo-600 text-white shadow-2xs'
                              : 'bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {f === 0 ? 'Ground Floor' : `Floor ${f}`}
                        </button>
                      );
                    })}
                </div>
              </div>

              {/* Dynamic SVG Floor Plan */}
              <div className="flex-1 flex flex-col min-h-0">
                <FloorPlan
                  plan={plan}
                  route={route}
                  from={from}
                  to={to}
                  onPick={(n) => setTo(n)}
                />
                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 px-1">
                  <span>Click any room on the plan to target it as your destination.</span>
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" /> Origin
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-rose-500" /> Destination
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-3 h-0.5 bg-indigo-600" /> Route
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col bg-white rounded-2xl border border-slate-200/80 p-2 shadow-2xs">
              <div ref={mapDiv} className="w-full flex-1 rounded-xl z-0" aria-label="Campus geographic map" />
              <div className="p-2 text-xs text-slate-500 flex items-center justify-between">
                <span>Click building markers to view room counts and access floor blueprints.</span>
                <span>Coordinates: 23.2602° N, 77.4130° E</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
