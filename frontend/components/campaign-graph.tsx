'use client';

import { Link2, Minus, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Campaign } from '../lib/contracts';
import { label } from './ui';

type Graph = NonNullable<Campaign['graph']>;
type Point = { x: number; y: number };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

function forceLayout(graph?: Graph) {
  const points = new Map<string, Point>();
  if (!graph?.nodes.length) return points;
  graph.nodes.forEach((node, index) => {
    const radius = Math.sqrt(index) * 11;
    const angle = index * 2.399963;
    points.set(node.id, { x: 50 + radius * Math.sin(angle), y: 47 + radius * Math.cos(angle) });
  });
  const positions = [...points.values()];
  const links = graph.edges.flatMap(({ source, target }) => {
    const a = points.get(source);
    const b = points.get(target);
    return a && b && a !== b ? [[a, b]] : [];
  });
  for (let tick = 0; tick < 90; tick++) {
    const cooling = 1 - tick / 95;
    for (let index = 0; index < positions.length; index++) {
      const a = positions[index];
      for (let other = index + 1; other < positions.length; other++) {
        const b = positions[other];
        const dx = b.x - a.x || 0.01;
        const dy = b.y - a.y;
        const distance = Math.max(1, Math.hypot(dx, dy));
        const push = cooling * 42 / (distance * distance);
        a.x -= dx * push; b.x += dx * push;
        a.y -= dy * push; b.y += dy * push;
      }
    }
    for (const [a, b] of links) {
      const distance = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      const pull = (distance - 36) / distance * cooling * 0.09;
      const dx = (b.x - a.x) * pull;
      const dy = (b.y - a.y) * pull;
      a.x += dx; b.x -= dx;
      a.y += dy; b.y -= dy;
    }
    for (const point of positions) {
      point.x = clamp(point.x + (50 - point.x) * 0.02, 13, 87);
      point.y = clamp(point.y + (48 - point.y) * 0.02, 14, 78);
    }
  }
  return points;
}

export function CampaignGraph({ campaign }: { campaign: Campaign }) {
  const { graph, evidence } = campaign;
  const [selected, select] = useState<string>();
  const [zoom, setZoom] = useState(1);
  const positions = useMemo(() => forceLayout(graph), [graph]);
  const nodes = graph?.nodes ?? [];
  const edges = graph?.edges ?? [];
  const indicatorCount = campaign.indicators.length;
  const names = new Map(nodes.map((node) => [node.id, node.label]));
  const currentEdge = edges.find((edge) => edge.id === selected);
  const shown = currentEdge ? evidence.filter((item) => item.id === currentEdge.evidenceId) : evidence;

  return <section className="investigation-graph" aria-labelledby="campaign-graph-title">
    <div className="investigation-toolbar">
      <div>
        <h2 id="campaign-graph-title">Campaign knowledge graph</h2>
        <p>{indicatorCount} {indicatorCount === 1 ? 'indicator' : 'indicators'} · {edges.length} {edges.length === 1 ? 'relationship' : 'relationships'}</p>
      </div>
      {!!nodes.length && <div className="graph-controls" role="group" aria-label="Graph zoom">
        <button type="button" className="icon-button" aria-label="Zoom out" disabled={zoom <= 0.6} onClick={() => setZoom(Math.max(0.6, zoom - 0.2))}><Minus size={18} aria-hidden="true" /></button>
        <span aria-label="Zoom level">{Math.round(zoom * 100)}%</span>
        <button type="button" className="icon-button" aria-label="Zoom in" disabled={zoom >= 1.8} onClick={() => setZoom(Math.min(1.8, zoom + 0.2))}><Plus size={18} aria-hidden="true" /></button>
        <button type="button" className="text-action" onClick={() => setZoom(1)}>Fit graph</button>
      </div>}
    </div>
    <div className="investigation-layout">
      {nodes.length ? <div className="network" aria-label="Indicator relationship graph">
        <div className="network-drawing" style={{ transform: 'scale(' + zoom + ')' }}>
          <svg className="network-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{edges.map((edge) => {
            const a = positions.get(edge.source);
            const b = positions.get(edge.target);
            return a && b && <line key={edge.id} x1={a.x} x2={b.x} y1={a.y} y2={b.y} className={selected === edge.id ? 'selected' : ''} vectorEffect="non-scaling-stroke" />;
          })}</svg>
          {nodes.map((node) => {
            const point = positions.get(node.id)!;
            const related = currentEdge?.source === node.id || currentEdge?.target === node.id;
            return <div className="network-node" key={node.id} data-related={related} style={{ left: point.x + '%', top: point.y + '%' }}>
              <span className="node-marker" aria-hidden="true" />
              <small title={node.label}><strong>{node.label}</strong><em>{node.type === 'ioc' ? 'Indicator' : label(node.type)}</em></small>
            </div>;
          })}
          {edges.map((edge) => {
            const a = positions.get(edge.source);
            const b = positions.get(edge.target);
            if (!a || !b) return null;
            return <button type="button" className="edge-button" key={edge.id} aria-label={'Inspect relationship between ' + names.get(edge.source) + ' and ' + names.get(edge.target)} aria-pressed={selected === edge.id}
              style={{ left: (a.x + b.x) / 2 + '%', top: (a.y + b.y) / 2 + '%' }} onClick={() => select(edge.id)}><Link2 size={15} aria-hidden="true" /></button>;
          })}
        </div>
      </div> : <div className="network network-empty"><p>No indicators are available to draw a graph.</p></div>}
      <aside className="relationship-inspector" aria-label="Relationship evidence">
        {!!edges.length && <label className="graph-relationship-picker">Inspect a relationship
          <select value={selected ?? ''} onChange={(event) => select(event.target.value || undefined)}>
            <option value="">All campaign evidence</option>
            {edges.map((edge) => <option key={edge.id} value={edge.id}>{names.get(edge.source)} ↔ {names.get(edge.target)}</option>)}
          </select>
        </label>}
        <div aria-live="polite">
          <h3>{currentEdge ? 'Selected relationship' : 'Campaign evidence'}</h3>
          {currentEdge && <p className="relationship-endpoints"><strong>{names.get(currentEdge.source)}</strong> ↔ <strong>{names.get(currentEdge.target)}</strong></p>}
          {shown.map((item) => <article className="evidence-card" key={item.id}>
            <h4>{label(item.relation)}</h4><p>{item.summary}</p><small>Evidence weight {Math.round(item.weight * 100)}%</small>
          </article>)}
          {!shown.length && <p className="evidence-empty">{currentEdge ? 'No evidence is recorded for this connection.' : 'Evidence will appear here when indicators are linked.'}</p>}
        </div>
      </aside>
    </div>
  </section>;
}
